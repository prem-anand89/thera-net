import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ALL_SYNCED_TABLES, db } from '@/lib/db';
import type { Clinic, ConsultationNote, Patient, Visit } from '@/domain/types';

/** A small server: who belongs where, and the ways an answer can go wrong. */
const s = vi.hoisted(() => ({
  members: [] as { clinic_id: string; user_id: string; role: string }[],
  rows: new Map<string, Record<string, unknown>>(),
  sent: [] as { table: string; id: unknown }[],
  signedIn: true,
  token: 'tok-1',
  listError: null as null | { message: string },
  askError: null as null | { message: string },
  onAsk: null as null | (() => void),
  asked: 0,
}));
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    auth: {
      getSession: async () => ({ data: { session: { access_token: s.token, user: { id: 'u1' } } } }),
      getUser: async () => (s.signedIn ? { data: { user: { id: 'u1' } }, error: null } : { data: { user: null }, error: { message: 'invalid JWT' } }),
    },
    rpc: async (_: string, { p_clinic }: { p_clinic: string }) => {
      s.asked++;
      s.onAsk?.();
      if (s.askError) return { data: null, error: s.askError };
      // Without a valid sign-in the function answers "no", with no error.
      return { data: s.signedIn && s.members.some((m) => m.clinic_id === p_clinic && m.user_id === 'u1'), error: null };
    },
    from: (table: string) => ({
      upsert: async (row: Record<string, unknown>) => {
        s.sent.push({ table, id: row.id });
        s.rows.set(`${table}:${row.id}`, row);
        return { error: null };
      },
      select: () => ({
        in: async (_: string, ids: string[]) => ({ data: ids.flatMap((id) => s.rows.get(`${table}:${id}`) ?? []), error: null }),
        eq: (_: string, id: string) =>
          table === 'clinic_members'
            ? Promise.resolve(s.listError ? { data: null, error: s.listError } : { data: s.signedIn ? s.members.filter((m) => m.user_id === id) : [], error: null })
            : { maybeSingle: async () => ({ data: s.rows.get(`${table}:${id}`) ?? null, error: null }) },
      }),
    }),
  }),
}));
const notify = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/notify', () => ({ notify, askConfirm: vi.fn() }));

import { repos } from '@/repositories/local';
import { collectUnsyncedRows } from '@/app/unsyncedWork';
import { SyncEngine } from '../engine';
import { readRemoved } from '../lostClinic';
import { loadUnsentDetail } from '../unsentDetail';

/** One sync up to the pull. */
async function sync() {
  const engine = new SyncEngine() as unknown as { started: boolean; reconcileClinicMembership: (u: string) => Promise<void>; push: () => Promise<void> };
  engine.started = true;
  await engine.reconcileClinicMembership('u1');
  await engine.push();
}
const at = '2026-12-10T05:00:00.000Z';
const patient = (id: string, clinicId: string) => ({ id, clinicId, name: `Patient ${id}`, mrno: id, updatedAt: at }) as unknown as Patient;
const visit = (id: string, clinicId: string, patientId: string) =>
  ({ id, clinicId, patientId, therapistId: 't1', visitDate: '2026-12-10', treatmentNotes: null, treatmentIds: [], deleted: false, updatedAt: at }) as unknown as Visit;
const member = (clinic_id: string, role = 'therapist') => ({ clinic_id, user_id: 'u1', role });
const held = async (clinicId: string) => {
  let n = (await db.clinics.get(clinicId)) ? 1 : 0;
  for (const t of ALL_SYNCED_TABLES) if (t !== 'clinics') n += await db.table(t).where('clinicId').equals(clinicId).count();
  return n;
};

beforeEach(async () => {
  Object.assign(s, { members: [member('A'), member('B')], sent: [], signedIn: true, token: 'tok-1', listError: null, askError: null, onAsk: null, asked: 0 });
  s.rows.clear();
  notify.info.mockClear();
  for (const t of ALL_SYNCED_TABLES) await db.table(t).clear();
  await db.outbox.clear();
  await db.meta.clear();
  for (const c of ['A', 'B']) {
    await db.clinics.put({ id: c, name: `Clinic ${c}`, updatedAt: at } as unknown as Clinic);
    await db.patients.put(patient(`p${c}`, c));
    await db.visits.put(visit(`v${c}`, c, `p${c}`));
    s.rows.set(`patients:p${c}`, {});
    s.rows.set(`visits:v${c}`, {});
  }
  await sync();
  s.asked = 0;
});

describe('someone removed from a clinic', () => {
  it.each(['therapist', 'admin', 'front_desk'])('takes that clinic off the device and leaves the other whole (%s)', async (role) => {
    s.members = [member('B', role)];
    await sync();
    expect(await held('A')).toBe(0);
    expect(await held('B')).toBe(3);
    expect(notify.info).toHaveBeenCalledWith(expect.stringContaining('no longer have access to Clinic A'));
  });

  it('clears the last clinic too, and remembers which one it was', async () => {
    s.members = [];
    await sync();
    expect(await held('A')).toBe(0);
    expect(await held('B')).toBe(0);
    expect((await readRemoved()).map((c) => c.name).sort()).toEqual(['Clinic A', 'Clinic B']);
  });

  it('asks nothing extra while nobody was removed', async () => {
    await sync();
    expect(s.asked).toBe(0);
  });

  it('says it once', async () => {
    s.members = [member('B')];
    await sync();
    await sync();
    expect(notify.info).toHaveBeenCalledTimes(1);
  });
});

describe('nothing is cleared on a doubtful answer', () => {
  it('an expired sign-in, answered as nobody with an empty list and no error', async () => {
    s.signedIn = false;
    await sync();
    expect((await held('A')) + (await held('B'))).toBe(6);
  });
  it('a list that failed', async () => {
    s.members = [];
    s.listError = { message: 'timeout' };
    await sync();
    expect(await held('A')).toBe(3);
  });
  it('a check that failed', async () => {
    s.members = [];
    s.askError = { message: 'Failed to fetch' };
    await sync();
    expect(await held('A')).toBe(3);
  });
  it('a sign-in that changed between the questions', async () => {
    s.members = [];
    s.onAsk = () => (s.token = 'tok-2');
    await sync();
    expect(await held('A')).toBe(3);
  });
  it('a short list, when the server still knows the person', async () => {
    // The list leaves A out; the direct question says they belong.
    const real = s.members;
    s.members = real.filter((m) => m.clinic_id === 'B');
    s.onAsk = () => (s.members = real);
    await sync();
    expect(await held('A')).toBe(3);
  });
});

describe('work that was not sent', () => {
  const newVisit = { ...visit('vNew', 'A', 'pA'), treatmentNotes: 'Typed offline' } as Visit;
  beforeEach(async () => {
    await repos.visits.put(newVisit);
    await repos.visits.put({ ...visit('vA', 'A', 'pA'), treatmentNotes: 'Added later' } as Visit);
    await repos.visits.put({ ...visit('vB', 'B', 'pB'), treatmentNotes: 'Other clinic' } as Visit);
    s.members = [member('B')];
    await sync();
  });

  it('is kept as a notice with its patient and text, never pushed, and the other clinic still sends', async () => {
    expect(await held('A')).toBe(0);
    expect(s.sent).toEqual([{ table: 'visits', id: 'vB' }]);
    const entries = await db.outbox.toArray();
    expect(entries.map((e) => [e.rowId, e.settled, e.errorCode])).toEqual([
      ['vNew', true, 'removed_from_clinic'],
      ['vA', true, 'removed_from_clinic'],
    ]);
    expect(await loadUnsentDetail(entries[0])).toMatchObject({ patientName: 'Patient pA', visitDate: '2026-12-10', text: expect.stringContaining('Typed offline') });
    expect((await collectUnsyncedRows())[0].row).toMatchObject({ id: 'vNew', treatmentNotes: 'Typed offline' });
    expect(notify.info).toHaveBeenCalledWith(expect.stringContaining('2 changes were not sent'));
  });

  it('goes by itself after being added back when new, and stays to copy from when the clinic has the record', async () => {
    s.members = [member('A'), member('B')];
    await sync();
    expect(s.sent.map((x) => x.id)).toEqual(['vB', 'vNew']);
    expect(await db.visits.get('vNew')).toMatchObject({ treatmentNotes: 'Typed offline' });
    expect((await db.outbox.toArray()).map((e) => [e.rowId, e.errorCode])).toEqual([['vA', 'removed_then_changed']]);
    expect(await readRemoved()).toEqual([]);
    // Everything is read again from the start, so the clinic comes back whole.
    expect(await db.meta.where('key').startsWith('cursor:').count()).toBe(0);
  });

  it('typed after the clinic was cleared is caught on the next sync', async () => {
    await repos.consultationNotes.put({ id: 'n1', clinicId: 'A', patientId: 'pA', status: 'draft', updatedAt: at } as unknown as ConsultationNote);
    await sync();
    expect(await held('A')).toBe(0);
    expect((await db.outbox.toArray()).find((e) => e.rowId === 'n1')).toMatchObject({ settled: true, mine: { id: 'n1' } });
  });
});

it('partner settlements leave the device of anyone who is not an admin or a manager', async () => {
  const put = (id: string, clinicId: string) => db.settlement_payments.put({ id, clinicId, year: 2026, month: 12, updatedAt: at } as never);
  await put('sA', 'A');
  await put('sB', 'B');
  s.members = [member('A', 'front_desk'), member('B', 'admin')];
  await sync();
  expect((await db.settlement_payments.toArray()).map((r) => r.id)).toEqual(['sB']);
});
