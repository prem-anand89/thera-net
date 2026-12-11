import { describe, expect, it } from 'vitest';
import { adjustmentSurvives, canChangePatient, draftLinesToVisitLines, initialRowsForPatient, lastPackageShare, PACKAGE_NOT_OPEN, rowsForNewPatient, therapistReason, visibleTreatmentOptions, lastFinishedPackage, repeatWouldOverwrite } from './draftVisit';
import { continuationLine, draftLinesToItems, draftSubtotalPaise, rowQuantity, type DraftLine, type OpenPackage } from './ServiceRows';
import type { Visit, VisitItem } from '@/domain/types';

const pkg = (logged: number): OpenPackage => ({
  packageGroupId: 'g1',
  serviceCatalogId: 'rehab',
  serviceName: 'Rehab',
  logged,
  packageTotal: 10,
  startedOn: '2026-09-01',
});
const plain = (id: string, assist: string | null = null): DraftLine => ({ key: id, serviceCatalogId: id, assistingTherapistId: assist });
const pkgRow = (p: OpenPackage): DraftLine => ({ key: 'p', continuation: p, assistingTherapistId: null });

describe('draftLinesToVisitLines', () => {
  it('uses the fresh session number, not the row snapshot', () => {
    const out = draftLinesToVisitLines([pkgRow(pkg(4)), plain('a', 't2')], [pkg(5)]);
    expect('lines' in out && out.lines).toEqual([
      { serviceCatalogId: 'rehab', assistingTherapistId: null, packageContinuation: { packageGroupId: 'g1', sessionIndex: 6, packageTotal: 10 } },
      { serviceCatalogId: 'a', assistingTherapistId: 't2' },
    ]);
  });
  it('blocks a package that is no longer open, on its row', () => {
    const out = draftLinesToVisitLines([plain('a'), pkgRow(pkg(4))], []);
    expect('errors' in out && out.errors.get(1)).toBe(PACKAGE_NOT_OPEN);
  });
  it('flags an empty row', () => {
    const out = draftLinesToVisitLines([{ key: 'x', assistingTherapistId: null }], []);
    expect('errors' in out && out.errors.get(0)).toBe('Choose a service.');
  });
});

describe('adjustmentSurvives', () => {
  it('keeps a discount that still fits', () => expect(adjustmentSurvives(50000, 'discount', 'amount', '200')).toBe(true));
  it('drops a rupee discount larger than the subtotal', () => expect(adjustmentSurvives(50000, 'discount', 'amount', '600')).toBe(false));
  it('keeps a percent discount and an extra', () => {
    expect(adjustmentSurvives(50000, 'discount', 'percent', '50')).toBe(true);
    expect(adjustmentSurvives(50000, 'extra', 'amount', '900')).toBe(true);
  });
  it('drops any adjustment at a zero subtotal', () => expect(adjustmentSurvives(0, 'extra', 'amount', '10')).toBe(false));
});

describe('initialRowsForPatient', () => {
  it('continues the only open package', () => {
    const rows = initialRowsForPatient([pkg(4)]);
    expect(rows).toHaveLength(1);
    expect(rows[0].continuation?.packageGroupId).toBe('g1');
  });
  it('starts empty with none or several', () => {
    for (const list of [[], [pkg(1), { ...pkg(2), packageGroupId: 'g2' }]]) {
      const rows = initialRowsForPatient(list);
      expect(rows).toHaveLength(1);
      expect(rows[0].continuation).toBeUndefined();
      expect(rows[0].serviceCatalogId).toBeUndefined();
    }
  });
});

describe('rowsForNewPatient', () => {
  it('first pick keeps chosen services and adds the continuation in front', () => {
    const rows = rowsForNewPatient([plain('a'), { key: 'e', assistingTherapistId: null }], [pkg(4)], null);
    expect(rows.map((r) => r.continuation?.packageGroupId ?? r.serviceCatalogId)).toEqual(['g1', 'a']);
  });
  it('first pick with no open package keeps services, or one empty row when none', () => {
    expect(rowsForNewPatient([plain('a')], [], null).map((r) => r.serviceCatalogId)).toEqual(['a']);
    const empty = rowsForNewPatient([{ key: 'e', assistingTherapistId: null }], [], null);
    expect(empty).toHaveLength(1);
    expect(empty[0].serviceCatalogId).toBeUndefined();
  });
  it('several open packages add nothing', () => {
    const rows = rowsForNewPatient([plain('a')], [pkg(1), { ...pkg(2), packageGroupId: 'g2' }], null);
    expect(rows.map((r) => r.serviceCatalogId)).toEqual(['a']);
  });
  it('with two open packages leaves an empty row when nothing was selected', () => {
    const rows = rowsForNewPatient([{ key: 'e', assistingTherapistId: null }], [pkg(1), { ...pkg(2), packageGroupId: 'g2' }], null);
    expect(rows).toHaveLength(1);
    expect(rows[0].serviceCatalogId).toBeUndefined();
    expect(rows[0].continuation).toBeUndefined();
  });
  it('a pick after a different patient starts over', () => {
    const rows = rowsForNewPatient([plain('a'), pkgRow(pkg(4))], [], 'patient-a');
    expect(rows).toHaveLength(1);
    expect(rows[0].serviceCatalogId).toBeUndefined();
    expect(rows[0].continuation).toBeUndefined();
  });
  it('never duplicates a package row and never carries a continuation over', () => {
    const rows = rowsForNewPatient([pkgRow(pkg(4)), plain('a')], [pkg(4)], null);
    expect(rows.filter((r) => r.continuation)).toHaveLength(1);
    expect(rows.map((r) => r.continuation?.packageGroupId ?? r.serviceCatalogId)).toEqual(['g1', 'a']);
  });
  it('a hand-chosen package purchase is not joined by the auto continuation', () => {
    const rows = rowsForNewPatient([plain('bigpack'), plain('a')], [pkg(4)], null, (r) => r.serviceCatalogId === 'bigpack');
    expect(rows.map((r) => r.serviceCatalogId)).toEqual(['bigpack', 'a']);
    expect(rows.some((r) => r.continuation)).toBe(false);
  });
});

describe('canChangePatient', () => {
  it('is offered when the patient was picked on the page', () => {
    expect(canChangePatient({})).toBe(true);
  });
  it('is hidden for a linked patient and for the repeat-visit flow', () => {
    expect(canChangePatient({ patientId: 'p1' })).toBe(false);
    expect(canChangePatient({ repeatVisitId: 'v1' })).toBe(false);
  });
});

describe('a package session starts with the last session\'s share', () => {
  const visit = (id: string, visitDate: string, sessionIndex: number) => ({ id, visitDate, sessionIndex }) as unknown as Visit;
  const item = (visitId: string, share?: { id: string; pct: number }) =>
    ({
      id: `i-${visitId}`,
      visitId,
      isPackageLine: true,
      deleted: false,
      ...(share ? { sessionShareTherapistId: share.id, sessionSharePct: share.pct } : {}),
    }) as unknown as VisitItem;
  const group = [visit('v1', '2026-10-01', 1), visit('v2', '2026-10-08', 2), visit('v3', '2026-10-15', 3)];
  const active = () => true;

  it('takes the most recent session that had a share', () => {
    const items = [item('v1', { id: 'bm', pct: 20 }), item('v2', { id: 'bm', pct: 30 }), item('v3')];
    expect(lastPackageShare(group, items, active)).toEqual({ therapistId: 'bm', pct: 30 });
  });

  it('is null when no session had a share, or that colleague is no longer active', () => {
    expect(lastPackageShare(group, [item('v1'), item('v2')], active)).toBeNull();
    expect(lastPackageShare(group, [item('v2', { id: 'bm', pct: 30 })], () => false)).toBeNull();
  });

  it('the continuation row carries it, marked as copied, unless that colleague does the session', () => {
    const pkg = { packageGroupId: 'g', serviceCatalogId: 's', serviceName: 'P', logged: 2, packageTotal: 3, startedOn: '2026-10-01', lastShare: { therapistId: 'bm', pct: 30 } } as OpenPackage;
    const row = continuationLine(pkg);
    expect(row.sessionShare).toEqual({ therapistId: 'bm', pct: 30 });
    expect(row.sharePrefilled).toBe(true);
    expect(continuationLine(pkg, 'bm').sessionShare).toBeUndefined();
  });
});

describe('therapistReason', () => {
  const base = { therapistId: 't1', appointmentTherapistId: null, lastVisitTherapistId: null, myTherapistId: null };

  it('follows the order the page fills the therapist in: booked, then last visit, then you', () => {
    expect(therapistReason({ ...base, appointmentTherapistId: 't1', lastVisitTherapistId: 't1', myTherapistId: 't1' })).toBe('Booked');
    expect(therapistReason({ ...base, lastVisitTherapistId: 't1', myTherapistId: 't1' })).toBe('You');
    expect(therapistReason({ ...base, lastVisitTherapistId: 't1' })).toBeNull();
    expect(therapistReason({ ...base, myTherapistId: 't1' })).toBe('You');
  });

  it('says nothing for a therapist picked by hand, or before one is chosen', () => {
    expect(therapistReason({ ...base, lastVisitTherapistId: 't2', myTherapistId: 't3' })).toBeNull();
    expect(therapistReason({ ...base, therapistId: '' })).toBeNull();
  });
});

describe('visibleTreatmentOptions', () => {
  const all = Array.from({ length: 10 }, (_, i) => ({ id: `t${i}` }));

  it('shows the first eight, and never hides one that is ticked', () => {
    expect(visibleTreatmentOptions(all, [], false).map((t) => t.id)).toEqual([
      't0', 't1', 't2', 't3', 't4', 't5', 't6', 't7',
    ]);
    expect(visibleTreatmentOptions(all, ['t9'], false).map((t) => t.id)).toEqual([
      't0', 't1', 't2', 't3', 't4', 't5', 't6', 't7', 't9',
    ]);
  });

  it('shows every one on request, and everything when there are few', () => {
    expect(visibleTreatmentOptions(all, [], true)).toHaveLength(10);
    expect(visibleTreatmentOptions(all.slice(0, 4), [], false)).toHaveLength(4);
  });
});

describe('lastFinishedPackage', () => {
  const v = (group: string | null, total: number | null, date: string, svc = 'pkg') => ({
    packageGroupId: group,
    packageTotal: total,
    visitDate: date,
    serviceCatalogId: svc,
  });

  it('finds a package whose sessions are all logged, with the day it finished', () => {
    const visits = [v('g', 3, '2026-09-01'), v('g', 3, '2026-09-10'), v('g', 3, '2026-09-20')];
    expect(lastFinishedPackage(visits)).toEqual({ serviceCatalogId: 'pkg', total: 3, finishedOn: '2026-09-20' });
  });

  it('ignores a package that is still open, single-session visits and deleted visits', () => {
    expect(lastFinishedPackage([v('g', 3, '2026-09-01'), v('g', 3, '2026-09-10')])).toBeNull();
    expect(lastFinishedPackage([v(null, null, '2026-09-01'), v('s', 1, '2026-09-02')])).toBeNull();
    const gone = [{ ...v('g', 2, '2026-09-01'), deleted: true }, v('g', 2, '2026-09-02')];
    expect(lastFinishedPackage(gone)).toBeNull();
  });

  it('picks the one that finished most recently', () => {
    const visits = [v('a', 2, '2026-08-01', 'x'), v('a', 2, '2026-08-05', 'x'), v('b', 2, '2026-09-01', 'y'), v('b', 2, '2026-09-09', 'y')];
    expect(lastFinishedPackage(visits)?.serviceCatalogId).toBe('y');
  });
});

describe('repeatWouldOverwrite', () => {
  const empty = { servicesChosen: 0, treatmentCount: 0, notes: '', condition: '', defaultCondition: null };

  it('is false for a blank form, so Repeat visit fills it without asking', () => {
    expect(repeatWouldOverwrite(empty)).toBe(false);
    expect(repeatWouldOverwrite({ ...empty, notes: '   ' })).toBe(false);
  });

  it('is true once a service, treatment or note is in', () => {
    expect(repeatWouldOverwrite({ ...empty, servicesChosen: 1 })).toBe(true);
    expect(repeatWouldOverwrite({ ...empty, treatmentCount: 2 })).toBe(true);
    expect(repeatWouldOverwrite({ ...empty, notes: 'Left knee' })).toBe(true);
  });

  it("ignores the patient's own condition that the page filled in, but not one the person typed", () => {
    expect(repeatWouldOverwrite({ ...empty, condition: 'Neck Pain', defaultCondition: 'neck pain' })).toBe(false);
    expect(repeatWouldOverwrite({ ...empty, condition: 'Shoulder', defaultCondition: 'Neck Pain' })).toBe(true);
  });
});

describe('a row done several times (quantity)', () => {
  const cat = { id: 's1', clinicId: 'c1', name: 'Exercise Therapy', sessionCount: 1, basePricePaise: 100000, active: true } as unknown as import('@/domain/types').CatalogItem;

  it('becomes that many identical lines', () => {
    const built = draftLinesToVisitLines([{ key: 'r1', serviceCatalogId: 's1', assistingTherapistId: null, quantity: 3 }], []);
    expect('lines' in built && built.lines.map((l) => l.serviceCatalogId)).toEqual(['s1', 's1', 's1']);
  });
  it('is once when absent, and never more than the cap or less than one', () => {
    expect(rowQuantity({ key: 'r', assistingTherapistId: null })).toBe(1);
    expect(rowQuantity({ key: 'r', assistingTherapistId: null, quantity: 0 })).toBe(1);
    expect(rowQuantity({ key: 'r', assistingTherapistId: null, quantity: 99 })).toBe(10);
  });
  it('multiplies the subtotal and gives each copy its own item id', () => {
    const row = { key: 'r1', serviceCatalogId: 's1', assistingTherapistId: null, quantity: 2 };
    expect(draftSubtotalPaise([row], [cat])).toBe(200000);
    expect(draftLinesToItems([row], [cat]).map((i) => i.id)).toEqual(['r1', 'r1#2']);
  });
});
