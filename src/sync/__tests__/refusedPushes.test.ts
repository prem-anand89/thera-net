import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import { domainToRow } from '@/repositories/rowMapping';
import type { Patient, Visit } from '@/domain/types';

/** A small server: rows by table and id, and the two rules these tests are about. */
const server = vi.hoisted(() => ({
  rows: new Map<string, Record<string, unknown>>(),
  sent: [] as { table: string; row: Record<string, unknown> }[],
  refuse: null as null | ((table: string, row: Record<string, unknown>) => { code: string; message: string } | null),
  offlineReads: false,
}));
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    from: (table: string) => ({
      upsert: async (row: Record<string, unknown>) => {
        server.sent.push({ table, row });
        const refused = server.refuse?.(table, row);
        if (refused) return { error: refused };
        const now = server.rows.get(`${table}:${row.id}`);
        // protect_invoiced_visit
        if (table === 'visits' && now?.invoice_id && ['invoice_id', 'actual_bill_paise', 'service_catalog_id', 'deleted'].some((c) => now[c] !== row[c])) {
          return { error: { code: 'P0001', message: `visit is on issued invoice ${now.invoice_id}; financial fields are frozen` } };
        }
        server.rows.set(`${table}:${row.id}`, { ...now, ...row });
        return { error: null };
      },
      select: () => ({
        in: async (col: string, ids: string[]) =>
          server.offlineReads
            ? { data: null, error: { message: 'boom' } }
            : { data: [...server.rows].filter(([k, r]) => k.startsWith(`${table}:`) && ids.includes(r[col] as string)).map(([, r]) => r), error: null },
        eq: (_: string, id: string) => ({
          maybeSingle: async () =>
            server.offlineReads ? { data: null, error: { message: 'boom' } } : { data: server.rows.get(`${table}:${id}`) ?? null, error: null },
        }),
      }),
    }),
  }),
}));
vi.mock('@/lib/notify', () => ({ notify: { info: vi.fn(), error: vi.fn() }, askConfirm: vi.fn() }));

import { repos } from '@/repositories/local';
import { SyncEngine } from '../engine';

async function push() {
  const engine = new SyncEngine() as unknown as { started: boolean; push: () => Promise<void> };
  engine.started = true;
  await engine.push();
}

const visit = {
  id: 'v1', clinicId: 'c1', patientId: 'p1', therapistId: 't1', visitDate: '2026-12-10', condition: 'Knee pain', treatmentNotes: null,
  treatmentIds: ['tr1'], serviceCatalogId: 's1', actualBillPaise: 50000, invoiceId: null, deleted: false, updatedAt: '2026-12-10T05:00:00.000Z',
} as unknown as Visit;
/** The desk bills the visit on another device. */
const bill = (over: Record<string, unknown> = {}) => server.rows.set('visits:v1', { ...domainToRow(visit as unknown as Record<string, unknown>), invoice_id: 'inv1', ...over });

beforeEach(async () => {
  server.rows.clear();
  server.sent = [];
  server.refuse = null;
  server.offlineReads = false;
  await Promise.all([db.visits.clear(), db.patients.clear(), db.outbox.clear()]);
});

describe('a visit edited here and billed on another device', () => {
  beforeEach(async () => {
    await db.visits.put(visit);
  });

  it('saves the notes on the billed visit and leaves nothing waiting', async () => {
    await repos.visits.put({ ...visit, treatmentNotes: 'Typed at a home visit', treatmentIds: ['tr1', 'tr2'] });
    bill();
    await push();
    expect(server.rows.get('visits:v1')).toMatchObject({ treatment_notes: 'Typed at a home visit', treatment_ids: ['tr1', 'tr2'], invoice_id: 'inv1', actual_bill_paise: 50000 });
    expect(await db.visits.get('v1')).toMatchObject({ treatmentNotes: 'Typed at a home visit', invoiceId: 'inv1' });
    expect(await db.outbox.count()).toBe(0);
  });

  it('does not undo what the desk changed on fields left alone here', async () => {
    await repos.visits.put({ ...visit, treatmentNotes: 'Mine' });
    bill({ condition: 'Knee pain, left' });
    await push();
    expect(server.rows.get('visits:v1')).toMatchObject({ treatment_notes: 'Mine', condition: 'Knee pain, left' });
  });

  it('says so when the bill was changed here as well, keeps the notes, and does not send it again', async () => {
    await repos.visits.put({ ...visit, treatmentNotes: 'Mine', actualBillPaise: 40000, visitDate: '2026-12-09' });
    bill();
    await push();
    expect(await db.visits.get('v1')).toMatchObject({ treatmentNotes: 'Mine', actualBillPaise: 50000, visitDate: '2026-12-10' });
    const [entry] = await db.outbox.toArray();
    expect(entry).toMatchObject({ settled: true, errorCode: 'billed_elsewhere' });
    expect(entry.error).toContain('the date and the amount could not be changed');
    expect(entry.mine).toMatchObject({ actualBillPaise: 40000 });
    server.sent = [];
    await push();
    expect(server.sent).toEqual([]);
    expect(await db.outbox.count()).toBe(1);
  });

  it('a visit removed here comes back billed, with a notice', async () => {
    await repos.visits.put({ ...visit, deleted: true });
    bill();
    await push();
    expect(await db.visits.get('v1')).toMatchObject({ deleted: false, invoiceId: 'inv1' });
    expect((await db.outbox.toArray())[0].error).toContain('removing the visit could not be changed');
  });

  it('an edit queued by the version before this one is saved too', async () => {
    await db.visits.put({ ...visit, treatmentNotes: 'Queued last week' });
    await db.outbox.add({ table: 'visits', rowId: 'v1', ts: 1 });
    bill();
    await push();
    expect(server.rows.get('visits:v1')).toMatchObject({ treatment_notes: 'Queued last week', invoice_id: 'inv1' });
    expect(await db.outbox.count()).toBe(0);
  });

  it('keeps the edit and tries again when the billed visit cannot be read', async () => {
    await repos.visits.put({ ...visit, treatmentNotes: 'Mine' });
    bill();
    server.offlineReads = true;
    await push();
    expect((await db.visits.get('v1'))?.treatmentNotes).toBe('Mine');
    // Not even tried: it could not be compared with the server's version.
    expect(server.sent).toEqual([]);
    expect(await db.outbox.count()).toBe(1);
    server.offlineReads = false;
    await push();
    expect(await db.outbox.count()).toBe(0);
    expect(server.rows.get('visits:v1')).toMatchObject({ treatment_notes: 'Mine' });
  });

  it('several edits while offline count as one, against the visit from before the first', async () => {
    await repos.visits.put({ ...visit, treatmentNotes: 'One' });
    await repos.visits.put({ ...visit, treatmentNotes: 'Two', condition: 'Hip pain' });
    const entries = await db.outbox.toArray();
    expect(entries.map((e) => e.base?.condition)).toEqual(['Knee pain', 'Knee pain']);
    expect(entries.map((e) => e.base?.treatmentNotes)).toEqual([null, null]);
    bill();
    await push();
    expect(server.rows.get('visits:v1')).toMatchObject({ treatment_notes: 'Two', condition: 'Hip pain' });
  });
});

describe('a change refused for good', () => {
  const patient = { id: 'p1', clinicId: 'c1', name: 'Anita Roy', phone: '1', address: null, updatedAt: '2026-12-10T05:00:00.000Z' } as unknown as Patient;
  beforeEach(async () => {
    await db.patients.put(patient);
    server.rows.set('patients:p1', domainToRow(patient as unknown as Record<string, unknown>));
    server.refuse = () => ({ code: '42501', message: 'new row violates row-level security policy' });
    await repos.patients.put({ ...patient, address: '12 Lake Road, typed on the phone' });
    await push();
  });

  it('goes back to the server version but keeps what was typed', async () => {
    expect((await db.patients.get('p1'))?.address ?? null).toBeNull();
    const [entry] = await db.outbox.toArray();
    expect(entry).toMatchObject({ settled: true, errorCode: '42501', mine: { address: '12 Lake Road, typed on the phone' } });
  });

  it('the notice stays until dismissed: it is not sent again, even when the server would take the row', async () => {
    server.refuse = null;
    server.sent = [];
    await push();
    expect(server.sent).toEqual([]);
    expect(await db.outbox.count()).toBe(1);
  });

  it('a new edit of the same patient replaces the notice and is sent', async () => {
    server.refuse = null;
    await repos.patients.put({ ...patient, phone: '2' });
    await push();
    expect(server.rows.get('patients:p1')).toMatchObject({ phone: '2' });
    expect(await db.outbox.count()).toBe(0);
  });
});
