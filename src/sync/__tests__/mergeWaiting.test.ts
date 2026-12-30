import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import { domainToRow } from '@/repositories/rowMapping';
import type { Patient, Visit, VisitItem } from '@/domain/types';

const s = vi.hoisted(() => ({ rows: new Map<string, Record<string, unknown>>(), sent: [] as string[], readError: null as null | string, onRead: null as null | (() => Promise<void>) }));
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    from: (table: string) => ({
      upsert: async (row: Record<string, unknown>) => {
        s.sent.push(`${table}:${row.id}`);
        s.rows.set(`${table}:${row.id}`, { ...s.rows.get(`${table}:${row.id}`), ...row });
        return { error: null };
      },
      select: () => ({
        in: async (col: string, ids: string[]) => {
          if (s.readError) return { data: null, error: { message: s.readError } };
          const data = [...s.rows].filter(([k, r]) => k.startsWith(`${table}:`) && ids.includes(r[col] as string)).map(([, r]) => ({ ...r }));
          await s.onRead?.();
          return { data, error: null };
        },
      }),
    }),
  }),
}));
vi.mock('@/lib/notify', () => ({ notify: { info: vi.fn(), error: vi.fn() }, askConfirm: vi.fn() }));

import { repos } from '@/repositories/local';
import { SyncEngine } from '../engine';
import { putMyVersionBack } from '../mergeWaiting';

async function push() {
  const engine = new SyncEngine() as unknown as { started: boolean; push: () => Promise<void> };
  engine.started = true;
  await engine.push();
}
const visit = {
  id: 'v1', clinicId: 'c1', patientId: 'p1', therapistId: 't1', visitDate: '2026-12-30', condition: 'Knee', treatmentNotes: null, treatmentIds: [], serviceCatalogId: 's1',
  catalogPricePaise: 100000, actualBillPaise: 100000, adjustmentPaise: 0, adjustmentReason: null, clinicSplitPct: 100, taxPct: 0, invoiceId: null, deleted: false, updatedAt: '2026-12-30T04:00:00.000Z',
} as unknown as Visit;
const item = (over: Partial<VisitItem> = {}) => ({ id: 'i1', clinicId: 'c1', visitId: 'v1', position: 0, serviceCatalogId: 's1', pricePaise: 100000, deleted: false, updatedAt: visit.updatedAt, ...over }) as unknown as VisitItem;
const row = (r: unknown) => domainToRow(r as Record<string, unknown>);
/** Someone else saves the visit from another device. */
const theirs = (over: Record<string, unknown>) => s.rows.set('visits:v1', { ...s.rows.get('visits:v1'), ...over, updated_at: '2026-12-30T05:00:00+00:00' });
const mine = (over: Partial<Visit>) => repos.visits.put({ ...visit, ...over, updatedAt: '2026-12-30T06:00:00.000Z' });

beforeEach(async () => {
  s.rows.clear();
  Object.assign(s, { sent: [], readError: null, onRead: null });
  await Promise.all([db.visits, db.patients, db.visit_items, db.visit_credits, db.outbox, db.service_catalog].map((t) => t.clear()));
  await db.visits.put(visit);
  await db.visit_items.put(item());
  s.rows.set('visits:v1', row(visit));
  s.rows.set('visit_items:i1', row(item()));
});

describe('two people editing the same visit', () => {
  it('saves both when they changed different things', async () => {
    await mine({ treatmentNotes: 'Typed offline' });
    theirs({ actual_bill_paise: 80000, adjustment_paise: -20000, adjustment_reason: 'Staff' });
    await push();
    expect(s.rows.get('visits:v1')).toMatchObject({ treatment_notes: 'Typed offline', actual_bill_paise: 80000, adjustment_reason: 'Staff' });
    expect(await db.visits.get('v1')).toMatchObject({ treatmentNotes: 'Typed offline', actualBillPaise: 80000 });
    expect(await db.outbox.count()).toBe(0);
  });

  it('keeps the saved notes when both wrote some, and hands the other back with both shown', async () => {
    await mine({ treatmentNotes: 'Mine', condition: 'Hip' });
    theirs({ treatment_notes: 'Theirs' });
    await push();
    expect(s.rows.get('visits:v1')).toMatchObject({ treatment_notes: 'Theirs', condition: 'Hip' });
    const [entry] = await db.outbox.toArray();
    expect(entry).toMatchObject({ settled: true, errorCode: 'edited_elsewhere', conflict: [{ label: 'Notes', mine: 'Mine', theirs: 'Theirs' }], detail: { text: 'Notes: Mine' } });

    // Not sent again, and a later edit of something else does not throw it away.
    s.sent = [];
    await push();
    expect(s.sent).toEqual([]);
    await repos.visits.put({ ...(await db.visits.get('v1'))!, condition: 'Shoulder' });
    await push();
    expect(s.rows.get('visits:v1')).toMatchObject({ treatment_notes: 'Theirs', condition: 'Shoulder' });
    expect((await db.outbox.toArray()).map((e) => e.errorCode)).toEqual(['edited_elsewhere']);

    await putMyVersionBack(entry);
    await push();
    expect(s.rows.get('visits:v1')).toMatchObject({ treatment_notes: 'Mine', condition: 'Shoulder' });
    expect(await db.outbox.count()).toBe(0);
  });

  it('two different amounts: the saved one stays with its own service lines, and can’t be swapped from the list', async () => {
    await repos.visits.putWithChildren({ ...visit, actualBillPaise: 70000, adjustmentPaise: -30000 }, [item({ pricePaise: 70000 })], []);
    theirs({ actual_bill_paise: 90000, adjustment_paise: -10000 });
    s.rows.set('visit_items:i1', row(item({ pricePaise: 90000 })));
    await push();
    expect(s.rows.get('visits:v1')).toMatchObject({ actual_bill_paise: 90000 });
    expect(s.rows.get('visit_items:i1')).toMatchObject({ price_paise: 90000 });
    expect(await db.visit_items.get('i1')).toMatchObject({ pricePaise: 90000 });
    const [entry] = await db.outbox.toArray();
    expect(entry.conflict?.[0]).toMatchObject({ label: 'Service and amount', mine: expect.stringContaining('700'), theirs: expect.stringContaining('900') });
    expect(entry.conflictValues).toBeUndefined();
    expect(s.sent).toEqual([]);
  });

  it('a visit removed by someone else stays removed, and the typed text is kept', async () => {
    await mine({ treatmentNotes: 'Typed offline' });
    theirs({ deleted: true });
    await push();
    expect(await db.visits.get('v1')).toMatchObject({ deleted: true });
    expect(s.sent).toEqual([]);
    expect((await db.outbox.toArray())[0]).toMatchObject({ settled: true, error: expect.stringContaining('removed this visit'), detail: { text: 'Notes: Typed offline' } });
  });

  it('waits rather than overwrite when the visit cannot be compared', async () => {
    await mine({ treatmentNotes: 'Mine' });
    s.readError = 'boom';
    await push();
    expect(s.sent).toEqual([]);
    s.readError = null;
    await push();
    expect(s.rows.get('visits:v1')).toMatchObject({ treatment_notes: 'Mine' });
  });

  it('typing on while it compares loses nothing', async () => {
    await mine({ treatmentNotes: 'One' });
    theirs({ condition: 'Hip' });
    s.onRead = async () => {
      s.onRead = null;
      await repos.visits.put({ ...visit, treatmentNotes: 'One and two' });
    };
    await push();
    await push();
    expect(s.rows.get('visits:v1')).toMatchObject({ treatment_notes: 'One and two', condition: 'Hip' });
    expect(await db.outbox.count()).toBe(0);
  });

  it('a new visit is sent as it is', async () => {
    await repos.visits.put({ ...visit, id: 'v2' });
    await push();
    expect(s.sent).toEqual(['visits:v2']);
  });
});

it('a patient: the phone number changed here and the address changed there both stay', async () => {
  const p = { id: 'p1', clinicId: 'c1', name: 'Anita', phone: '1', address: null, updatedAt: visit.updatedAt } as unknown as Patient;
  await db.patients.put(p);
  s.rows.set('patients:p1', { ...row(p), address: '12 Lake Road' });
  await repos.patients.put({ ...p, phone: '2' });
  await push();
  expect(s.rows.get('patients:p1')).toMatchObject({ phone: '2', address: '12 Lake Road' });
  expect(await db.patients.get('p1')).toMatchObject({ phone: '2', address: '12 Lake Road' });
});
