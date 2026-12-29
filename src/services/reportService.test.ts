import { describe, expect, it, vi } from 'vitest';
import { createReportService } from './reportService';
import type { Repos, VisitFilter } from '@/repositories/types';
import { clinicShareLabels, type Clinic, type Therapist, type Visit, type VisitCredit, type VisitItem } from '@/domain/types';
import { roundToRupeeHalfUp, rupeesToPaise as rs } from '@/domain/money';

const CLINIC = 'clinic-1';
const PREM = 'th-prem';
const AISH = 'th-aish';

function makeFakeRepos(
  visitList: Visit[],
  lines: { items?: VisitItem[]; credits?: VisitCredit[]; clinic?: Partial<Clinic> } = {},
) {
  const ofVisits = <T extends { visitId: string; deleted: boolean }>(rows: T[] = []) => ({
    calls: 0,
    async listByVisitIds(ids: string[]) {
      this.calls += 1;
      return rows.filter((r) => ids.includes(r.visitId) && !r.deleted);
    },
    async listByClinic() {
      return rows.filter((r) => !r.deleted);
    },
  });
  const therapists: Therapist[] = [
    { id: PREM, clinicId: CLINIC, name: 'Prem', active: true, updatedAt: '' },
    { id: AISH, clinicId: CLINIC, name: 'Aishwarya', active: true, updatedAt: '' },
  ];
  const repos = {
    therapists: { list: async () => therapists },
    visits: {
      list: async (f: VisitFilter) =>
        visitList.filter((v) => v.clinicId === f.clinicId && (!f.from || v.visitDate >= f.from) && (!f.to || v.visitDate <= f.to)),
      listByPackageGroup: async (groupId: string) =>
        visitList.filter((v) => v.packageGroupId === groupId && !v.deleted),
    },
    visitItems: ofVisits(lines.items),
    visitCredits: ofVisits(lines.credits),
    clinics: { get: async () => ({ id: CLINIC, ...lines.clinic }) },
  } as unknown as Repos;
  return repos;
}

function visit(over: Partial<Visit>): Visit {
  const bill = over.actualBillPaise ?? rs(5400);
  return {
    id: crypto.randomUUID(),
    clinicId: CLINIC,
    patientId: 'pat-1',
    therapistId: PREM,
    visitDate: '2026-07-04',
    condition: null,
    treatmentNotes: null,
    serviceCatalogId: 'svc-1',
    catalogPricePaise: bill,
    actualBillPaise: bill,
    adjustmentPaise: 0,
    adjustmentReason: null,
    sessionIndex: null,
    packageTotal: null,
    packageGroupId: null,
    clinicSplitPct: 75,
    taxPct: 10,
    tdsBasis: 'gross_bill',
    clinicSharePaise: rs(4050),
    postTaxPaise: rs(3645),
    tdsPaise: rs(540),
    partnerSharePaise: rs(1350),
    invoiceId: null,
    deleted: false,
    updatedAt: '',
    ...over,
  };
}

const JUNE = { year: 2026, month: 6 };
const JULY = { year: 2026, month: 7 };

describe('reportService.monthly — therapist split', () => {
  it('shifts sharedPaise from primary to assistant, netting to zero, rounded to whole rupees', async () => {
    const repos = makeFakeRepos([
      visit({ therapistId: PREM, actualBillPaise: rs(5400), sharedTherapistId: AISH, sharedPct: 33.33 }),
    ]);
    const report = await createReportService(repos).monthly(CLINIC, JULY);
    const prem = report.rows.find((r) => r.therapistId === PREM)!;
    const aish = report.rows.find((r) => r.therapistId === AISH)!;
    const shared = roundToRupeeHalfUp((rs(5400) * 33.33) / 100);
    expect(shared).toBe(rs(1800)); // whole-rupee clean number, not ₹1799.82
    expect(prem.sharedPaise).toBe(-shared);
    expect(aish.sharedPaise).toBe(shared);
    expect(report.total.sharedPaise).toBe(0);
  });

  it('shifts netPostTaxPaise using Post-Tax BM as the base, not the bill-based Shared amount', async () => {
    const repos = makeFakeRepos([
      visit({ therapistId: PREM, actualBillPaise: rs(5400), postTaxPaise: rs(3645), sharedTherapistId: AISH, sharedPct: 33.33 }),
    ]);
    const report = await createReportService(repos).monthly(CLINIC, JULY);
    const prem = report.rows.find((r) => r.therapistId === PREM)!;
    const aish = report.rows.find((r) => r.therapistId === AISH)!;
    const netShift = roundToRupeeHalfUp((rs(3645) * 33.33) / 100);
    const billBasedShift = Math.abs(prem.sharedPaise);
    expect(netShift).not.toBe(billBasedShift); // different base (Post-Tax BM vs. bill) yields a different amount
    expect(prem.netPostTaxPaise).toBe(rs(3645) - netShift);
    expect(aish.netPostTaxPaise).toBe(netShift);
    expect(report.total.netPostTaxPaise).toBe(report.total.postTaxPaise);
  });

  it('leaves every billed column identical whether or not a split is set', async () => {
    const withSplit = await createReportService(
      makeFakeRepos([visit({ sharedTherapistId: AISH, sharedPct: 33.33 })])
    ).monthly(CLINIC, JULY);
    const without = await createReportService(makeFakeRepos([visit({})])).monthly(CLINIC, JULY);
    // The primary therapist row and the total row must reconcile identically —
    // splits never move the billed figures the hospital audits.
    for (const key of ['billPaise', 'clinicSharePaise', 'tdsPaise', 'postTaxPaise', 'partnerSharePaise'] as const) {
      expect(withSplit.total[key]).toBe(without.total[key]);
    }
  });

  it('gives an assist-only therapist a row even with no visits of their own', async () => {
    const repos = makeFakeRepos([
      visit({ therapistId: PREM, sharedTherapistId: AISH, sharedPct: 50 }),
    ]);
    const report = await createReportService(repos).monthly(CLINIC, JULY);
    const aish = report.rows.find((r) => r.therapistId === AISH)!;
    expect(aish).toBeDefined();
    expect(aish.visitCount).toBe(0);
    expect(aish.billPaise).toBe(0);
    expect(aish.sharedPaise).toBe(rs(2700));
    expect(aish.netPostTaxPaise).toBe(roundToRupeeHalfUp(rs(3645) / 2));
  });

  it('reports zero shared and unchanged Net for a month with no splits', async () => {
    const repos = makeFakeRepos([visit({}), visit({ therapistId: AISH })]);
    const report = await createReportService(repos).monthly(CLINIC, JULY);
    expect(report.rows.every((r) => r.sharedPaise === 0)).toBe(true);
    expect(report.total.sharedPaise).toBe(0);
    for (const r of report.rows) expect(r.netPostTaxPaise).toBe(r.postTaxPaise);
    expect(report.total.netPostTaxPaise).toBe(report.total.postTaxPaise);
  });

  it('makes Net Total equal Bill Total for a simple (non-hospital-split) clinic', async () => {
    // In simple mode visitService bills self-consistently: share=bill,
    // post-tax=bill, tds=0, hv=0 (no hospital to split with or withhold
    // for). Net should therefore reconcile to the plain bill total, with
    // no tax/split machinery to obscure it — this is the guarantee behind
    // "for clinics with no TDS and partner, Net should match the bill."
    const repos = makeFakeRepos([
      visit({ therapistId: PREM, actualBillPaise: rs(2000), clinicSharePaise: rs(2000), postTaxPaise: rs(2000), tdsPaise: 0, partnerSharePaise: 0 }),
      visit({ therapistId: AISH, actualBillPaise: rs(3000), clinicSharePaise: rs(3000), postTaxPaise: rs(3000), tdsPaise: 0, partnerSharePaise: 0 }),
    ]);
    const report = await createReportService(repos).monthly(CLINIC, JULY);
    expect(report.total.netPostTaxPaise).toBe(report.total.billPaise);
    expect(report.total.netPostTaxPaise).toBe(rs(5000));
  });
});

describe('reportService.monthly — netPostTaxPaise package attribution', () => {
  it("leaves a non-package visit's Post-Tax BM attribution unchanged", async () => {
    const repos = makeFakeRepos([
      visit({ therapistId: PREM, actualBillPaise: rs(5400), postTaxPaise: rs(3645) }),
    ]);
    const report = await createReportService(repos).monthly(CLINIC, JULY);
    const prem = report.rows.find((r) => r.therapistId === PREM)!;
    expect(prem.netPostTaxPaise).toBe(rs(3645));
    expect(report.total.netPostTaxPaise).toBe(rs(3645));
  });

  it("splits a package's Post-Tax BM evenly across the therapists who actually ran its sessions", async () => {
    const groupId = 'pkg-1';
    const repos = makeFakeRepos([
      // Session 1: billed (and Post-Tax BM'd) for the whole 3-session
      // package, logged by Prem.
      visit({
        id: 'v1',
        therapistId: PREM,
        visitDate: '2026-07-01',
        actualBillPaise: rs(6000),
        postTaxPaise: rs(6000),
        packageGroupId: groupId,
        packageTotal: 3,
        sessionIndex: 1,
      }),
      // Sessions 2-3: ₹0 continuations, run by Aishwarya.
      visit({
        id: 'v2',
        therapistId: AISH,
        visitDate: '2026-07-08',
        actualBillPaise: 0,
        postTaxPaise: 0,
        packageGroupId: groupId,
        packageTotal: 3,
        sessionIndex: 2,
      }),
      visit({
        id: 'v3',
        therapistId: AISH,
        visitDate: '2026-07-15',
        actualBillPaise: 0,
        postTaxPaise: 0,
        packageGroupId: groupId,
        packageTotal: 3,
        sessionIndex: 3,
      }),
    ]);
    const report = await createReportService(repos).monthly(CLINIC, JULY);
    const prem = report.rows.find((r) => r.therapistId === PREM)!;
    const aish = report.rows.find((r) => r.therapistId === AISH)!;
    // ₹6000 / 3 sessions = ₹2000 each; Prem ran 1, Aishwarya ran 2.
    expect(prem.netPostTaxPaise).toBe(rs(2000));
    expect(aish.netPostTaxPaise).toBe(rs(4000));
    // Attribution redistributes rows only — the clinic-wide total always
    // stays exactly what was actually billed and split this period.
    expect(report.total.netPostTaxPaise).toBe(report.total.postTaxPaise);
    expect(report.total.netPostTaxPaise).toBe(rs(6000));
    // The actual billed figures are untouched — still 100% on the billing visit.
    expect(prem.billPaise).toBe(rs(6000));
    expect(aish.billPaise).toBe(0);
  });

  it("keeps an in-progress package's un-logged share with the biller instead of dropping it", async () => {
    // The bug this guards against: a 3-session, ₹1500 package with only 2
    // sessions logged used to divide by the declared total (3) but only
    // ever assign shares to the sessions actually in the group, silently
    // leaving the 3rd slot's ₹500 unattributed to anyone. The fix: the
    // biller keeps everything not explicitly claimed by another
    // therapist's logged session — including the not-yet-logged share.
    const groupId = 'pkg-4';
    const repos = makeFakeRepos([
      visit({
        id: 'v1',
        therapistId: PREM,
        visitDate: '2026-07-01',
        actualBillPaise: rs(1500),
        postTaxPaise: rs(1500),
        packageGroupId: groupId,
        packageTotal: 3,
        sessionIndex: 1,
      }),
      // Session 2, run by a different therapist. Session 3 hasn't happened
      // yet — it doesn't exist as a visit at all.
      visit({
        id: 'v2',
        therapistId: AISH,
        visitDate: '2026-07-08',
        actualBillPaise: 0,
        postTaxPaise: 0,
        packageGroupId: groupId,
        packageTotal: 3,
        sessionIndex: 2,
      }),
    ]);
    const report = await createReportService(repos).monthly(CLINIC, JULY);
    const prem = report.rows.find((r) => r.therapistId === PREM)!;
    const aish = report.rows.find((r) => r.therapistId === AISH)!;
    // ₹1500 / 3 = ₹500 per session. Aishwarya logged 1 session → ₹500.
    // Prem billed it and keeps the rest — ₹1000, not just his own ₹500 —
    // because session 3's share hasn't been claimed by anyone yet.
    expect(aish.netPostTaxPaise).toBe(rs(500));
    expect(prem.netPostTaxPaise).toBe(rs(1000));
    // Nothing vanishes: every rupee of this period's total lands on some row.
    expect(prem.netPostTaxPaise + aish.netPostTaxPaise).toBe(report.total.netPostTaxPaise);
  });

  it('distributes an uneven package total in whole rupees with zero rounding drift', async () => {
    const groupId = 'pkg-3';
    const repos = makeFakeRepos([
      visit({
        id: 'v1',
        therapistId: PREM,
        visitDate: '2026-07-01',
        actualBillPaise: rs(100),
        postTaxPaise: rs(100),
        packageGroupId: groupId,
        packageTotal: 3,
        sessionIndex: 1,
      }),
      visit({
        id: 'v2',
        therapistId: AISH,
        visitDate: '2026-07-08',
        actualBillPaise: 0,
        postTaxPaise: 0,
        packageGroupId: groupId,
        packageTotal: 3,
        sessionIndex: 2,
      }),
      visit({
        id: 'v3',
        therapistId: AISH,
        visitDate: '2026-07-15',
        actualBillPaise: 0,
        postTaxPaise: 0,
        packageGroupId: groupId,
        packageTotal: 3,
        sessionIndex: 3,
      }),
    ]);
    const report = await createReportService(repos).monthly(CLINIC, JULY);
    const prem = report.rows.find((r) => r.therapistId === PREM)!;
    const aish = report.rows.find((r) => r.therapistId === AISH)!;
    // ₹100 / 3 = ₹33.33 — not evenly divisible into whole rupees. Each
    // other-therapist session gets a whole-rupee floor share (₹33); the
    // biller (v1) keeps whatever's left, ₹34 — not an independently
    // rounded (and therefore drifting) share of their own.
    expect(prem.netPostTaxPaise).toBe(rs(34));
    expect(aish.netPostTaxPaise).toBe(rs(66));
    expect(prem.netPostTaxPaise + aish.netPostTaxPaise).toBe(rs(100));
  });

  it('resolves a package spanning two report periods, settling incrementally', async () => {
    const groupId = 'pkg-2';
    const repos = makeFakeRepos([
      // Billed in June — outside this report's July window.
      visit({
        id: 'v1',
        therapistId: PREM,
        visitDate: '2026-06-28',
        actualBillPaise: rs(4500),
        postTaxPaise: rs(4500),
        packageGroupId: groupId,
        packageTotal: 3,
        sessionIndex: 1,
      }),
      // Session run in July by a different therapist. Only 2 of the
      // package's 3 sessions have been logged so far — attribution still
      // divides by the declared packageTotal (3), not the 2 logged.
      visit({
        id: 'v2',
        therapistId: AISH,
        visitDate: '2026-07-03',
        actualBillPaise: 0,
        postTaxPaise: 0,
        packageGroupId: groupId,
        packageTotal: 3,
        sessionIndex: 2,
      }),
    ]);
    const report = await createReportService(repos).monthly(CLINIC, JULY);
    // Only v2 is inside July's window, but its attribution still reflects
    // the whole package's ₹4500 Post-Tax BM (not ₹0, and not something
    // derived only from what's visible in this month).
    const aish = report.rows.find((r) => r.therapistId === AISH)!;
    const prem = report.rows.find((r) => r.therapistId === PREM)!;
    expect(aish.netPostTaxPaise).toBe(roundToRupeeHalfUp(rs(4500) / 3));
    // Prem billed the package in June but ran no session this period — he
    // still gets a row in July, with zero visits, carrying the debit for
    // the share Aishwarya's July session claimed. Dropping this row would
    // silently overcredit Aishwarya without debiting anyone.
    expect(prem).toBeDefined();
    expect(prem.visitCount).toBe(0);
    expect(prem.netPostTaxPaise).toBe(-roundToRupeeHalfUp(rs(4500) / 3));
    // The invariant this whole fix exists for: every rupee attributed this
    // period lands on some row, summing exactly to the period's total.
    const sumRows = report.rows.reduce((s, r) => s + r.netPostTaxPaise, 0);
    expect(sumRows).toBe(report.total.netPostTaxPaise);
  });

  it("keeps a past month's report byte-identical after a later month's session moves money", async () => {
    // The exact scenario the user raised: does re-viewing June's report
    // after July happens change what June shows? It must not — June's
    // numbers are fixed the moment June's own window has no more visits
    // to add, regardless of what a package's later sessions do elsewhere.
    const groupId = 'pkg-immutable';
    const visits = [
      visit({
        id: 'v1',
        therapistId: PREM,
        visitDate: '2026-06-05',
        actualBillPaise: rs(1500),
        postTaxPaise: rs(1500),
        packageGroupId: groupId,
        packageTotal: 3,
        sessionIndex: 1,
      }),
      visit({
        id: 'v2',
        therapistId: AISH,
        visitDate: '2026-06-12',
        actualBillPaise: 0,
        postTaxPaise: 0,
        packageGroupId: groupId,
        packageTotal: 3,
        sessionIndex: 2,
      }),
    ];
    const reposBeforeJuly = makeFakeRepos(visits);
    const juneBefore = await createReportService(reposBeforeJuly).monthly(CLINIC, JUNE);

    // Now session 3 happens in July, run by a third therapist.
    const CHIT = 'th-chit';
    const reposAfterJuly = makeFakeRepos([
      ...visits,
      visit({
        id: 'v3',
        therapistId: CHIT,
        visitDate: '2026-07-02',
        actualBillPaise: 0,
        postTaxPaise: 0,
        packageGroupId: groupId,
        packageTotal: 3,
        sessionIndex: 3,
      }),
    ]);
    const juneAfter = await createReportService(reposAfterJuly).monthly(CLINIC, JUNE);

    expect(juneAfter).toEqual(juneBefore);
  });

  it("settles the user's three-month worked example: same biller returns next month vs. a third therapist takes over", async () => {
    const groupId = 'pkg-worked-example';
    const CHIT = 'th-chit';
    const baseVisits = (thirdSessionTherapist: string) => [
      // June: Prem bills the ₹1500/3-session package (session 1), Aish
      // runs session 2 the same month — settles fully within June.
      visit({
        id: 'v1', therapistId: PREM, visitDate: '2026-06-01',
        actualBillPaise: rs(1500), postTaxPaise: rs(1500),
        packageGroupId: groupId, packageTotal: 3, sessionIndex: 1,
      }),
      visit({
        id: 'v2', therapistId: AISH, visitDate: '2026-06-15',
        actualBillPaise: 0, postTaxPaise: 0,
        packageGroupId: groupId, packageTotal: 3, sessionIndex: 2,
      }),
      // July: session 3, run by whoever the test variant specifies.
      visit({
        id: 'v3', therapistId: thirdSessionTherapist, visitDate: '2026-07-10',
        actualBillPaise: 0, postTaxPaise: 0,
        packageGroupId: groupId, packageTotal: 3, sessionIndex: 3,
      }),
    ];

    // Variant A: Prem (the biller) runs session 3 himself next month — he
    // already holds the full remaining share, so no package delta moves in
    // July (he still has a row, from his own ₹0 continuation visit, but
    // its Net is just that visit's own ₹0 Post-Tax, untouched by attribution).
    const repos1 = makeFakeRepos(baseVisits(PREM));
    const june1 = await createReportService(repos1).monthly(CLINIC, JUNE);
    const july1 = await createReportService(repos1).monthly(CLINIC, JULY);
    expect(june1.rows.find((r) => r.therapistId === PREM)!.netPostTaxPaise).toBe(rs(1000));
    expect(june1.rows.find((r) => r.therapistId === AISH)!.netPostTaxPaise).toBe(rs(500));
    expect(july1.rows.find((r) => r.therapistId === PREM)!.netPostTaxPaise).toBe(0);

    // Variant B: a third therapist (Chit) runs session 3 next month instead
    // — July debits Prem ₹500 and credits Chit ₹500. June is untouched
    // (still Prem=1000, Aish=500); across both months Prem=500, Aish=500,
    // Chit=500 — the ₹1500 fully accounted for, split three ways.
    const repos2 = makeFakeRepos(baseVisits(CHIT));
    const june2 = await createReportService(repos2).monthly(CLINIC, JUNE);
    const july2 = await createReportService(repos2).monthly(CLINIC, JULY);
    expect(june2.rows.find((r) => r.therapistId === PREM)!.netPostTaxPaise).toBe(rs(1000));
    expect(june2.rows.find((r) => r.therapistId === AISH)!.netPostTaxPaise).toBe(rs(500));
    const premJuly = july2.rows.find((r) => r.therapistId === PREM)!;
    const chitJuly = july2.rows.find((r) => r.therapistId === CHIT)!;
    expect(premJuly.visitCount).toBe(0);
    expect(premJuly.netPostTaxPaise).toBe(-rs(500));
    expect(chitJuly.netPostTaxPaise).toBe(rs(500));
    // Each period's own invariant holds independently.
    for (const report of [june2, july2]) {
      const sumRows = report.rows.reduce((s, r) => s + r.netPostTaxPaise, 0);
      expect(sumRows).toBe(report.total.netPostTaxPaise);
    }
  });

  it('leaves a single-session (non-package) visit unaffected by attribution', async () => {
    const repos = makeFakeRepos([
      visit({
        therapistId: PREM,
        actualBillPaise: rs(2200),
        postTaxPaise: rs(1980),
        packageGroupId: null,
        packageTotal: null,
      }),
    ]);
    const report = await createReportService(repos).monthly(CLINIC, JULY);
    const prem = report.rows.find((r) => r.therapistId === PREM)!;
    expect(prem.netPostTaxPaise).toBe(rs(1980));
    expect(report.total.netPostTaxPaise).toBe(rs(1980));
  });
});

describe('reportService.monthly — netClinicSharePaise (payroll base)', () => {
  it('moves clinic share by the split pct and the package per-session ratio, leaving the total untouched', async () => {
    const pkg = { packageGroupId: 'pkg-c', packageTotal: 3 };
    const repos = makeFakeRepos([
      // Shared 30% with Aishwarya.
      visit({ therapistId: PREM, clinicSharePaise: rs(4049), sharedTherapistId: AISH, sharedPct: 30 }),
      // A 3-session package billed by Prem; Aishwarya runs session 2.
      visit({ ...pkg, id: 'p1', therapistId: PREM, visitDate: '2026-07-01', actualBillPaise: rs(3000), clinicSharePaise: rs(2250), postTaxPaise: rs(2025), sessionIndex: 1 }),
      visit({ ...pkg, id: 'p2', therapistId: AISH, visitDate: '2026-07-08', actualBillPaise: 0, clinicSharePaise: 0, postTaxPaise: 0, sessionIndex: 2 }),
    ]);
    const report = await createReportService(repos).monthly(CLINIC, JULY);
    const prem = report.rows.find((r) => r.therapistId === PREM)!;
    const aish = report.rows.find((r) => r.therapistId === AISH)!;
    const moved = roundToRupeeHalfUp((rs(4049) * 30) / 100) + Math.floor(rs(2250) / 100 / 3) * 100;
    expect(aish.netClinicSharePaise).toBe(moved);
    expect(prem.netClinicSharePaise).toBe(rs(4049) + rs(2250) - moved);
    expect(report.total.netClinicSharePaise).toBe(report.total.clinicSharePaise);
    // The billed clinic-share column itself never moves.
    expect(prem.clinicSharePaise).toBe(rs(4049) + rs(2250));
  });
});

describe('reportService.monthly — service lines and revenue shares', () => {
  const lineItem = (visitId: string, over: Partial<VisitItem>): VisitItem => ({
    id: `${visitId}-${over.position ?? 0}`,
    clinicId: CLINIC,
    visitId,
    position: 0,
    serviceCatalogId: 'svc-1',
    serviceName: 'Service',
    catalogPricePaise: over.pricePaise ?? 0,
    pricePaise: 0,
    assistingTherapistId: null,
    durationMinutes: null,
    isPackageLine: false,
    deleted: false,
    updatedAt: '',
    ...over,
  });
  const share = (visitId: string, therapistId: string, amountPaise: number): VisitCredit => ({
    id: `${visitId}-${therapistId}`,
    clinicId: CLINIC,
    visitId,
    therapistId,
    amountPaise,
    deleted: false,
    updatedAt: '',
  });

  it('patients treated counts assisted visits once; the total is the number of visits', async () => {
    const v1 = visit({ id: 'v1', therapistId: PREM, actualBillPaise: rs(1000) });
    const v2 = visit({ id: 'v2', therapistId: PREM });
    const v3 = visit({ id: 'v3', therapistId: AISH });
    const items = [
      lineItem('v1', { position: 0, pricePaise: rs(500) }),
      lineItem('v1', { position: 1, pricePaise: rs(500), assistingTherapistId: AISH }),
      lineItem('v1', { position: 2, pricePaise: rs(500), assistingTherapistId: AISH }),
      lineItem('v3', { position: 0, pricePaise: rs(500), assistingTherapistId: PREM }),
      lineItem('v3', { position: 1, pricePaise: rs(500), assistingTherapistId: PREM, deleted: true }),
    ];
    const report = await createReportService(makeFakeRepos([v1, v2, v3], { items })).monthly(CLINIC, JULY);
    const prem = report.rows.find((r) => r.therapistId === PREM)!;
    const aish = report.rows.find((r) => r.therapistId === AISH)!;
    // v3's only live line was delivered by Prem, so the primary (Aish) delivered nothing there.
    expect(prem).toMatchObject({ visitCount: 2, patientsTreated: 3, assistedVisitCount: 1 });
    expect(aish).toMatchObject({ visitCount: 1, patientsTreated: 1, assistedVisitCount: 1 }); // v1 assisted, v3 delivered nothing
    expect(report.total).toMatchObject({ visitCount: 3, patientsTreated: 3, assistedVisitCount: 0 });
  });

  it("moves an assistant's revenue share into Shared and Net, loading lines and shares once per table", async () => {
    const v = visit({ id: 'lv1', therapistId: PREM, actualBillPaise: rs(1300), clinicSharePaise: rs(975), postTaxPaise: rs(878) });
    const items = [
      lineItem('lv1', { position: 0, pricePaise: rs(1000) }),
      lineItem('lv1', { position: 1, pricePaise: rs(500), assistingTherapistId: AISH }),
    ];
    const credits = [share('lv1', PREM, rs(867)), share('lv1', AISH, rs(433))];
    const repos = makeFakeRepos([v, visit({ therapistId: AISH })], { items, credits });
    const report = await createReportService(repos).monthly(CLINIC, JULY);
    const prem = report.rows.find((r) => r.therapistId === PREM)!;
    const aish = report.rows.find((r) => r.therapistId === AISH)!;
    expect(prem.billPaise).toBe(rs(1300)); // billed under the primary, as before
    expect(prem.sharedPaise).toBe(-rs(433));
    expect(aish.sharedPaise).toBe(rs(433));
    expect(prem.netPostTaxPaise).toBe(rs(586));
    expect(aish.netPostTaxPaise).toBe(rs(3645) + rs(292));
    expect(prem.netClinicSharePaise).toBe(rs(650));
    expect(report.total.sharedPaise).toBe(0);
    const calls = (repos as unknown as { visitItems: { calls: number }; visitCredits: { calls: number } });
    expect(calls.visitItems.calls).toBe(1);
    expect(calls.visitCredits.calls).toBe(1);
  });

  it('assistant on a zero-bill visit gets a row with an assisted count', async () => {
    const v = visit({ id: 'z1', therapistId: PREM, actualBillPaise: 0, clinicSharePaise: 0, postTaxPaise: 0 });
    const items = [lineItem('z1', { position: 0 }), lineItem('z1', { position: 1, assistingTherapistId: AISH })];
    const report = await createReportService(makeFakeRepos([v], { items })).monthly(CLINIC, JULY);
    const aish = report.rows.find((r) => r.therapistId === AISH)!;
    expect(aish).toMatchObject({ visitCount: 0, patientsTreated: 1, assistedVisitCount: 1, netPostTaxPaise: 0 });
  });

  it('split off: the assistant still gets a row with an assisted count and no money', async () => {
    const v = visit({ id: 's1', therapistId: PREM, actualBillPaise: rs(1000), clinicSharePaise: rs(750), postTaxPaise: rs(675) });
    const items = [lineItem('s1', { position: 0, pricePaise: rs(500) }), lineItem('s1', { position: 1, pricePaise: rs(500), assistingTherapistId: AISH })];
    const report = await createReportService(
      makeFakeRepos([v], { items, clinic: { enableTherapistSplit: false } })
    ).monthly(CLINIC, JULY);
    const aish = report.rows.find((r) => r.therapistId === AISH)!;
    expect(aish).toMatchObject({ patientsTreated: 1, assistedVisitCount: 1, sharedPaise: 0, netPostTaxPaise: 0 });
    expect(report.total.assistedVisitCount).toBe(0);
  });

  it("repairs shares that don't add up with the clinic's split setting", async () => {
    const v = visit({ id: 'lv2', therapistId: PREM, actualBillPaise: rs(1300), clinicSharePaise: rs(975), postTaxPaise: rs(878) });
    const items = [
      lineItem('lv2', { position: 0, pricePaise: rs(1000) }),
      lineItem('lv2', { position: 1, pricePaise: rs(500), assistingTherapistId: AISH }),
    ];
    const credits = [share('lv2', PREM, rs(1000)), share('lv2', AISH, rs(500))];
    const on = await createReportService(makeFakeRepos([v], { items, credits })).monthly(CLINIC, JULY);
    expect(on.rows.find((r) => r.therapistId === AISH)!.sharedPaise).toBe(rs(433));
    const off = await createReportService(
      makeFakeRepos([v], { items, credits, clinic: { enableTherapistSplit: false } })
    ).monthly(CLINIC, JULY);
    const aish = off.rows.find((r) => r.therapistId === AISH)!;
    expect(aish.sharedPaise).toBe(0);
    expect(aish.netPostTaxPaise).toBe(0);
    expect(aish).toMatchObject({ patientsTreated: 1, assistedVisitCount: 1 }); // split off: row, count, no money
  });

  it("bases a package's session shares on the package line, loading the whole group's lines", async () => {
    const pkg = { packageGroupId: 'gc', packageTotal: 3 };
    // Billed in June (outside the window): consultation ₹500 + package ₹3,000.
    const v1 = visit({ ...pkg, id: 'gc-1', sessionIndex: 1, therapistId: PREM, visitDate: '2026-06-30', actualBillPaise: rs(3500), clinicSharePaise: rs(2625), postTaxPaise: rs(2362) });
    const v2 = visit({ ...pkg, id: 'gc-2', sessionIndex: 2, therapistId: AISH, visitDate: '2026-07-08', actualBillPaise: 0, clinicSharePaise: 0, postTaxPaise: 0 });
    const items = [
      lineItem('gc-1', { position: 0, pricePaise: rs(500) }),
      lineItem('gc-1', { position: 1, pricePaise: rs(3000), isPackageLine: true }),
      lineItem('gc-2', { position: 0, pricePaise: 0, isPackageLine: true }),
    ];
    const credits = [share('gc-1', PREM, rs(3500)), share('gc-2', AISH, 0)];
    const report = await createReportService(makeFakeRepos([v1, v2], { items, credits })).monthly(CLINIC, JULY);
    expect(report.rows.find((r) => r.therapistId === AISH)!.netPostTaxPaise).toBe(rs(675));
    expect(report.rows.find((r) => r.therapistId === PREM)!.netPostTaxPaise).toBe(-rs(675));
  });
});

describe('reportService.toCsv — configurable share labels', () => {
  it('defaults the share columns to Clinic/Partner', async () => {
    const report = await createReportService(makeFakeRepos([visit({})])).monthly(CLINIC, JULY);
    const header = createReportService(makeFakeRepos([])).toCsv(report).split('\n')[0];
    expect(header).toContain('"Clinic Share"');
    expect(header).toContain('"Post Tax Clinic"');
    expect(header).toContain('"Partner Share"');
  });

  it('renders the clinic-configured labels when provided', async () => {
    const report = await createReportService(makeFakeRepos([visit({})])).monthly(CLINIC, JULY);
    const header = createReportService(makeFakeRepos([]))
      .toCsv(report, { labels: { own: 'ZM', partner: 'CityHosp' } })
      .split('\n')[0];
    expect(header).toContain('"ZM Share"');
    expect(header).toContain('"Post Tax ZM"');
    expect(header).toContain('"CityHosp Share"');
  });

  it('drops the split columns in simple (non-hospital) mode', async () => {
    const report = await createReportService(makeFakeRepos([visit({})])).monthly(CLINIC, JULY);
    const header = createReportService(makeFakeRepos([]))
      .toCsv(report, { partnerSplit: false, therapistSplit: false })
      .split('\n')[0];
    expect(header).toBe('"Therapist","Bill Amount","Net","Visits","Patients"');
  });

  it('drops just Post Tax when showPostTax is false, keeping the rest of the split', async () => {
    const report = await createReportService(makeFakeRepos([visit({})])).monthly(CLINIC, JULY);
    const csv = createReportService(makeFakeRepos([])).toCsv(report, {
      partnerSplit: true,
      showPostTax: false,
      therapistSplit: false,
    });
    const header = csv.split('\n')[0];
    expect(header).toBe(
      '"Therapist","Bill Amount","Clinic Share","TDS Deducted","Partner Share","Net","Visits","Patients"'
    );
    // Header and data rows must stay column-aligned once Post Tax is spliced out.
    expect(csv.split('\n')[1].split(',').length).toBe(header.split(',').length);
  });

  it('outputs per-department sections and a final "All departments" total line when departmentSections is passed', async () => {
    const repos = makeFakeRepos([
      visit({ therapistId: PREM, location: 'clinic', actualBillPaise: rs(1000), postTaxPaise: rs(1000) }),
      visit({ therapistId: AISH, location: 'ward', actualBillPaise: rs(2000), postTaxPaise: rs(2000) }),
    ]);
    const service = createReportService(repos);
    const opReport = await service.monthly(CLINIC, JULY, 'clinic');
    const wardReport = await service.monthly(CLINIC, JULY, 'ward');
    const combined = await service.monthly(CLINIC, JULY);

    const csv = service.toCsv(combined, {
      partnerSplit: false,
      therapistSplit: false,
      departmentSections: [
        { label: 'OP', report: opReport },
        { label: 'IP', report: wardReport },
      ],
      allDepartmentsTotal: combined.total,
    });

    const lines = csv.split('\n');
    // Header
    expect(lines[0]).toBe('"Therapist","Bill Amount","Net","Visits","Patients"');
    // OP Section label row
    expect(lines[1]).toBe('"OP","","","",""');
    // OP Prem row
    expect(lines[2]).toBe('"Prem","1000","1000","1","1"');
    // OP total row
    expect(lines[3]).toBe('"OP Total","1000","1000","1","1"');
    // IP Section label row
    expect(lines[4]).toBe('"IP","","","",""');
    // IP Aishwarya row
    expect(lines[5]).toBe('"Aishwarya","2000","2000","1","1"');
    // IP total row
    expect(lines[6]).toBe('"IP Total","2000","2000","1","1"');
    // All departments combined line at the bottom
    expect(lines[7]).toBe('"All departments","3000","3000","2","1"');
  });
});

describe('clinicShareLabels', () => {
  it('defaults to Clinic/Partner when unset or blank', () => {
    expect(clinicShareLabels({ ownShareLabel: null, partnerShareLabel: undefined })).toEqual({ own: 'Clinic', partner: 'Partner' });
    expect(clinicShareLabels({ ownShareLabel: '  ', partnerShareLabel: '' })).toEqual({ own: 'Clinic', partner: 'Partner' });
  });

  it('uses configured labels, trimmed', () => {
    expect(clinicShareLabels({ ownShareLabel: ' ZM ', partnerShareLabel: 'CH' })).toEqual({ own: 'ZM', partner: 'CH' });
  });
});

describe('reportService.monthlyMany — a whole period from one read', () => {
  // A package billed in June and attended into August, a split visit, shared lines and a month with nothing.
  const pkg = { packageGroupId: 'g1', packageTotal: 3, patientId: 'pat-2' };
  const visits = [
    visit({ ...pkg, id: 'p1', visitDate: '2026-06-28', sessionIndex: 1, actualBillPaise: rs(9000), postTaxPaise: rs(6075), clinicSharePaise: rs(6750) }),
    visit({ ...pkg, id: 'p2', visitDate: '2026-07-03', sessionIndex: 2, therapistId: AISH, actualBillPaise: 0, postTaxPaise: 0, clinicSharePaise: 0 }),
    visit({ ...pkg, id: 'p3', visitDate: '2026-08-05', sessionIndex: 3, therapistId: AISH, actualBillPaise: 0, postTaxPaise: 0, clinicSharePaise: 0 }),
    visit({ id: 's1', visitDate: '2026-07-10', sharedTherapistId: AISH, sharedPct: 33.33 }),
    visit({ id: 's2', visitDate: '2026-08-11', location: 'home' }),
  ];
  const months = [{ year: 2026, month: 5 }, JUNE, JULY, { year: 2026, month: 8 }];

  it('gives the same figures as working each month out on its own', async () => {
    const service = createReportService(makeFakeRepos(visits));
    for (const department of [undefined, 'clinic' as const]) {
      const oneByOne = await Promise.all(months.map((m) => service.monthly(CLINIC, m, department)));
      expect(await service.monthlyMany(CLINIC, months, department)).toEqual(oneByOne);
    }
  });

  it('reads each kind of record once, however many months', async () => {
    const repos = makeFakeRepos(visits);
    const reads = [
      vi.spyOn(repos.visits, 'list'),
      vi.spyOn(repos.visitItems, 'listByClinic'),
      vi.spyOn(repos.visitCredits, 'listByClinic'),
      vi.spyOn(repos.therapists, 'list'),
      vi.spyOn(repos.clinics, 'get'),
    ];
    const byGroup = vi.spyOn(repos.visits, 'listByPackageGroup');
    await createReportService(repos).monthlyMany(CLINIC, months);
    for (const read of reads) expect(read).toHaveBeenCalledTimes(1);
    expect(byGroup).not.toHaveBeenCalled();
  });

  it('gives nothing for no months', async () => {
    expect(await createReportService(makeFakeRepos(visits)).monthlyMany(CLINIC, [])).toEqual([]);
  });
});
