import { describe, expect, it } from 'vitest';
import { mergeEdit } from './mergeEdits';

const base = {
  id: 'v1', clinicId: 'c1', patientId: 'p1', therapistId: 't1', visitDate: '2026-12-30', condition: 'Knee', treatmentNotes: null, treatmentIds: ['a'], serviceCatalogId: 's1',
  catalogPricePaise: 1000, actualBillPaise: 1000, adjustmentPaise: 0, adjustmentReason: null, partnerSharePaise: 0, sessionIndex: null, serviceLinesCount: null, invoiceId: null, deleted: false,
  clinicalStatus: 'pending', updatedAt: '2026-12-30T04:00:00+00:00',
};
const m = (theirs: object, mine: object, b: object = base) => mergeEdit('visits', { ...b, updatedAt: '2026-12-30T05:00:00+00:00', ...theirs }, { ...b, updatedAt: '2026-12-30T06:00:00.000Z', ...mine }, b as never);

describe('mergeEdit', () => {
  it('leaves an edit alone when nobody else changed the row', () => {
    expect(m({}, { treatmentNotes: 'Mine' })).toMatchObject({ asIs: true, conflicts: [] });
  });
  it('keeps both when different things were changed', () => {
    const r = m({ actualBillPaise: 800, adjustmentPaise: -200, adjustmentReason: 'Staff' }, { treatmentNotes: 'Mine' });
    expect(r.merged).toMatchObject({ treatmentNotes: 'Mine', actualBillPaise: 800, adjustmentPaise: -200 });
    expect(r).toMatchObject({ asIs: false, conflicts: [], nothingToSend: false, keptServerBill: true });
  });
  it('the same change made twice is no conflict', () => {
    expect(m({ condition: 'Hip' }, { condition: 'Hip' })).toMatchObject({ conflicts: [], nothingToSend: true });
  });
  it('the same thing changed differently keeps the saved one and names it', () => {
    const r = m({ treatmentNotes: 'Theirs' }, { treatmentNotes: 'Mine', condition: 'Hip' });
    expect(r.merged).toMatchObject({ treatmentNotes: 'Theirs', condition: 'Hip' });
    expect(r.conflicts).toEqual([{ label: 'Notes', fields: ['treatmentNotes'] }]);
  });
  it('never mixes one person’s amount with the other’s service', () => {
    const r = m({ serviceCatalogId: 's2', catalogPricePaise: 2000, actualBillPaise: 2000 }, { actualBillPaise: 900, adjustmentPaise: -100, adjustmentReason: 'Friend' });
    expect(r.merged).toMatchObject({ serviceCatalogId: 's2', actualBillPaise: 2000, adjustmentPaise: 0, adjustmentReason: null });
    expect(r.conflicts[0].label).toBe('Service and amount');
  });
  it('takes this device’s service and amount whole when only it changed them', () => {
    const r = m({ condition: 'Hip' }, { actualBillPaise: 900, adjustmentPaise: -100, partnerSharePaise: 50 });
    expect(r.merged).toMatchObject({ condition: 'Hip', actualBillPaise: 900, adjustmentPaise: -100, partnerSharePaise: 50 });
    expect(r.keptServerBill).toBe(false);
  });
  it('a count filled in by saving is not a change of the bill', () => {
    const r = m({ actualBillPaise: 800 }, { treatmentNotes: 'Mine', serviceLinesCount: 1 });
    expect(r.conflicts).toEqual([]);
    expect(r.merged.actualBillPaise).toBe(800);
  });
  it('keeps the number the server gave a package session, and a bill made meanwhile', () => {
    const b = { ...base, sessionIndex: 5 };
    const r = m({ sessionIndex: 6, invoiceId: 'inv' }, { treatmentNotes: 'Mine' }, b);
    expect(r.merged).toMatchObject({ sessionIndex: 6, invoiceId: 'inv', treatmentNotes: 'Mine' });
  });
  it('says when the visit was removed meanwhile, not when it was removed here', () => {
    expect(m({ deleted: true }, { treatmentNotes: 'Mine' }).removedElsewhere).toBe(true);
    const mine = m({ condition: 'Hip' }, { deleted: true });
    expect(mine.removedElsewhere).toBe(false);
    expect(mine.merged.deleted).toBe(true);
  });
  it('is not fooled by key order, time spelling, or the ways of saying nothing', () => {
    const b = { id: 'p1', name: 'A', phone: '', deletedAt: '2026-12-30T04:00:00.000Z', athleteProfile: { sport: 'x', level: 'y', side: null } };
    const r = mergeEdit('patients', { ...b, phone: null, deletedAt: '2026-12-30T04:00:00+00:00', athleteProfile: { level: 'y', sport: 'x' } }, { ...b, name: 'B' }, b);
    expect(r).toMatchObject({ asIs: true, conflicts: [] });
  });
});
