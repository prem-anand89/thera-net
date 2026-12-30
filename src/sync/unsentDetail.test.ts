import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/env', () => ({ hasSupabaseConfig: true }));
import { db } from '@/lib/db';
import type { Patient, Payment, Visit } from '@/domain/types';
import { loadUnsentDetail } from './unsentDetail';

describe('loadUnsentDetail', () => {
  beforeEach(async () => {
    await Promise.all([db.patients.clear(), db.visits.clear(), db.payments.clear()]);
    await db.patients.put({ id: 'p1', clinicId: 'c1', name: 'Anita Roy' } as Patient);
    await db.visits.put({ id: 'v1', clinicId: 'c1', patientId: 'p1', visitDate: '2026-12-30', treatmentNotes: 'Server text' } as Visit);
  });
  it('reads the refused version, not the server version now on this device', async () => {
    const d = await loadUnsentDetail({ table: 'visits', rowId: 'v1', ts: 1, settled: true, base: { visitDate: '2026-12-30', treatmentNotes: 'Server text' }, mine: { id: 'v1', patientId: 'p1', visitDate: '2026-12-30', treatmentNotes: 'Mine' } });
    expect(d).toMatchObject({ patientName: 'Anita Roy', visitDate: '2026-12-30', changed: ['Notes'], text: 'Notes: Mine' });
  });
  it('finds the patient of a payment through its visit', async () => {
    await db.payments.put({ id: 'pay1', clinicId: 'c1', visitId: 'v1' } as Payment);
    expect(await loadUnsentDetail({ table: 'payments', rowId: 'pay1', ts: 1 })).toMatchObject({ patientName: 'Anita Roy', visitDate: '2026-12-30', text: null });
  });
  it('a new patient has a name and is marked new', async () => {
    expect(await loadUnsentDetail({ table: 'patients', rowId: 'p1', ts: 1, base: null })).toMatchObject({ patientName: 'Anita Roy', isNew: true });
  });
  it('says little, without failing, when the row is gone', async () => {
    expect(await loadUnsentDetail({ table: 'visits', rowId: 'x', ts: 1 })).toMatchObject({ patientName: null, text: null });
  });
});
