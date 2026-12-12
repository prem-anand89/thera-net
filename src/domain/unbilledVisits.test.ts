import { describe, expect, it } from 'vitest';
import { unbilledVisitsFor } from './unbilledVisits';

const v = (id: string, visitDate: string, extra: Record<string, unknown> = {}) => ({
  id, visitDate, actualBillPaise: 100000, invoiceId: null, deleted: false, location: 'clinic', admissionId: null,
  packageGroupId: null, sessionIndex: null, packageTotal: null, ...extra,
}) as never;

describe('unbilledVisitsFor', () => {
  const today = '2026-12-12';
  const anchor = v('a', '2026-12-12');

  it('offers the same place\'s unbilled visits, recent ones ticked and older ones apart, oldest first', () => {
    const r = unbilledVisitsFor({
      anchor,
      visits: [anchor, v('b', '2026-12-01'), v('c', '2026-11-20'), v('old', '2026-09-01'), v('home', '2026-12-05', { location: 'home' })],
      partnerPaidByVisit: new Map(),
      today,
    });
    expect(r.recent.map((x: { id: string }) => x.id)).toEqual(['c', 'b', 'a']);
    expect(r.older.map((x: { id: string }) => x.id)).toEqual(['old']);
  });

  it('leaves out invoiced, deleted, partner-paid visits and ₹0 sessions of an invoiced package', () => {
    const r = unbilledVisitsFor({
      anchor,
      visits: [
        anchor,
        v('inv', '2026-12-01', { invoiceId: 'i1' }),
        v('del', '2026-12-02', { deleted: true }),
        v('partner', '2026-12-03'),
        v('pkg1', '2026-11-01', { invoiceId: 'i2', packageGroupId: 'g', sessionIndex: 1, packageTotal: 5 }),
        v('pkg2', '2026-12-04', { actualBillPaise: 0, packageGroupId: 'g', sessionIndex: 2, packageTotal: 5 }),
      ],
      partnerPaidByVisit: new Map([['partner', 100000]]),
      today,
    });
    expect(r.recent.map((x: { id: string }) => x.id)).toEqual(['a']);
    expect(r.older).toEqual([]);
  });

  it('offers nothing else for an inpatient visit', () => {
    const ward = v('w', '2026-12-12', { location: 'ward', admissionId: 's1' });
    const r = unbilledVisitsFor({ anchor: ward, visits: [ward, v('w2', '2026-12-10', { location: 'ward', admissionId: 's1' })], partnerPaidByVisit: new Map(), today });
    expect(r.recent.map((x: { id: string }) => x.id)).toEqual(['w']);
  });
});
