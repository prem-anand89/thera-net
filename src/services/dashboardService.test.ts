import { beforeEach, describe, expect, it } from 'vitest';
import { createDashboardService, CONDITION_TOP_N } from './dashboardService';
import type { Repos, VisitFilter } from '@/repositories/types';
import type {
  CatalogItem,
  Clinic,
  ConsultationNote,
  Invoice,
  InvoicePayment,
  NoReturnReasonItem,
  Payment,
  Patient,
  ReferringSourceItem,
  Therapist,
  Visit,
} from '@/domain/types';
import { rupeesToPaise as rs } from '@/domain/money';
import { summariseTotals } from '@/features/visits/ledgerTotals';

function makeFakeRepos() {
  const clinic: Clinic = {
    id: 'clinic-1',
    name: 'Beyond Mechanics',
    slotDurationMinutes: 30,
    address: null,
    phone: null,
    email: null,
    gstNo: null,
    logoPath: null,
    partnerHospitalName: 'City Hospital',
    partnerHospitalLogoPath: null,
    invoicePrefix: 'BM',
    clinicSplitPct: 75,
    taxPct: 10,
    tdsBasis: 'gross_bill',
    fyStartMonth: 4,
    updatedAt: '',
  };
  const therapists: Therapist[] = [
    { id: 'th-prem', clinicId: 'clinic-1', name: 'Prem', active: true, updatedAt: '' },
  ];
  const catalog: CatalogItem[] = [
    {
      id: 'svc-1',
      clinicId: 'clinic-1',
      category: 'Manual Therapy',
      name: 'Manual Therapy',
      sessionCount: 1,
      basePricePaise: rs(1500),
      active: true,
      updatedAt: '',
    },
  ];
  const patients = new Map<string, Patient>([
    [
      'pat-1',
      {
        id: 'pat-1',
        clinicId: 'clinic-1',
        mrno: '1001',
        mrnoSource: 'hospital',
        name: 'Test Patient',
        age: 40,
        sex: 'F',
        phone: null,
        primaryCondition: null,
        updatedAt: '',
      },
    ],
  ]);
  const reasons = new Map<string, NoReturnReasonItem>();
  const visits = new Map<string, Visit>();
  const invoices = new Map<string, Invoice>();
  const invoicePayments = new Map<string, InvoicePayment>();
  const payments = new Map<string, Payment>();
  const consultationNotesStore = new Map<string, ConsultationNote>();

  const repos: Repos = {
    clinics: {
      get: async (id) => (id === clinic.id ? clinic : undefined),
      list: async () => [clinic],
      put: async () => {},
      putLocal: async () => {},
    },
    therapists: { list: async () => therapists, put: async () => {}, removeLocal: async () => {} },
    catalog: {
      list: async () => catalog,
      get: async (id) => catalog.find((c) => c.id === id),
      put: async () => {},
      bulkPut: async () => {},
      removeLocal: async () => {},
    },
    noReturnReasonCatalog: {
      list: async (_c, includeInactive = false) =>
        [...reasons.values()].filter((r) => includeInactive || r.active),
      get: async (id) => reasons.get(id),
      put: async (r) => void reasons.set(r.id, r),
    },
    referringSourceCatalog: {
      list: async () => [],
      get: async () => undefined,
      put: async () => {},
    },
    treatmentCatalog: {
      list: async () => [],
      get: async () => undefined,
      put: async () => {},
    },
    patients: {
      get: async (id) => patients.get(id),
      getByMrno: async (_c, mrno) => [...patients.values()].find((p) => p.mrno === mrno),
      search: async () => [],
      list: async () => [...patients.values()],
      put: async (p) => void patients.set(p.id, p),
      removeLocal: async (id) => void patients.delete(id),
      moveVisitLocal: async () => {},
      removeLocalWithVisits: async () => {},
    },
    visits: {
      get: async (id) => visits.get(id),
      list: async (f: VisitFilter) =>
        [...visits.values()].filter(
          (v) =>
            !v.deleted &&
            v.clinicId === f.clinicId &&
            (!f.from || v.visitDate >= f.from) &&
            (!f.to || v.visitDate <= f.to) &&
            (!f.therapistId || v.therapistId === f.therapistId)
        ),
      listByIds: async (ids) => ids.map((id) => visits.get(id)!).filter(Boolean),
      listByPackageGroup: async (gid) =>
        [...visits.values()].filter((v) => v.packageGroupId === gid && !v.deleted),
      listByInvoiceId: async (invId) =>
        [...visits.values()].filter((v) => v.invoiceId === invId && !v.deleted),
      countByService: async (serviceCatalogId) =>
        [...visits.values()].filter((v) => v.serviceCatalogId === serviceCatalogId).length,
      put: async (v) => void visits.set(v.id, v),
      putWithChildren: async (v) => void visits.set(v.id, v),
      softDelete: async (id) => {
        const v = visits.get(id);
        if (v) visits.set(id, { ...v, deleted: true });
      },
      markInvoiced: async () => {},
      markUninvoiced: async () => {},
    },
    admissions: { get: async () => undefined, listByClinic: async () => [], listByPatient: async () => [], listOpen: async () => [], put: async () => {} },
    visitItems: { listByVisitIds: async () => [], listByClinic: async () => [], listByClinicIncludingDeleted: async () => [], bulkPut: async () => {} },
    visitCredits: { listByVisitIds: async () => [], listByClinic: async () => [], listByClinicIncludingDeleted: async () => [], bulkPut: async () => {} },
    invoices: {
      get: async (id) => invoices.get(id),
      list: async (clinicId) => [...invoices.values()].filter((i) => i.clinicId === clinicId),
      putLocal: async (inv) => void invoices.set(inv.id, inv),
    },
    invoicePayments: {
      getByInvoiceId: async (invoiceId) =>
        [...invoicePayments.values()].find((p) => p.invoiceId === invoiceId),
      list: async (clinicId) =>
        [...invoicePayments.values()].filter((p) => p.clinicId === clinicId),
      put: async (p) => void invoicePayments.set(p.id, p),
      putLocal: async (p) => void invoicePayments.set(p.id, p),
    },
    payments: {
      get: async (id) => payments.get(id),
      list: async (clinicId) => [...payments.values()].filter((p) => p.clinicId === clinicId),
      listByDate: async (clinicId, date) =>
        [...payments.values()].filter((p) => p.clinicId === clinicId && p.receivedDate === date),
      listByVisit: async (visitId) => [...payments.values()].filter((p) => p.visitId === visitId),
      listByAdvanceId: async () => [],
      put: async (p) => void payments.set(p.id, p),
      delete: async (id) => void payments.delete(id),
    },
    settlements: {
      getByPeriod: async () => undefined,
      list: async () => [],
      put: async () => {},
    },
    therapistPayRules: { list: async () => [], put: async () => undefined },
    therapistPayPayments: { listByPeriod: async () => [], list: async () => [], put: async () => undefined },
    payMonths: { listAdjustments: async () => [], listLossOfPay: async () => [], putAdjustment: async () => undefined, getMonth: async () => null, lines: async () => [], lock: async () => undefined, unlock: async () => undefined, myPay: async () => [], myPayslips: async () => [], requestPayslip: async () => undefined, listPayslipRequests: async () => [], decidePayslipRequest: async () => undefined },
    settlementPayments: {
      listByPeriod: async () => [],
      list: async () => [],
      put: async () => {},
      delete: async () => {},
    },
    consultationNotes: {
      get: async (id) => consultationNotesStore.get(id),
      listByPatient: async () => [],
      listByClinic: async (clinicId) =>
        [...consultationNotesStore.values()].filter((n) => n.clinicId === clinicId),
      getOpenDraft: async () => undefined,
      listByEnrollment: async () => [],
      getByVisitId: async () => undefined,
      put: async (n) => void consultationNotesStore.set(n.id, n),
    },
    patientModuleEnrollments: {
      listAll: async () => [],
      get: async () => undefined,
      listByPatient: async () => [],
      getActive: async () => undefined,
      listByClinic: async () => [],
      put: async () => {},
    },
    patientAdvances: {
      listByClinic: async () => [],
      get: async () => undefined,
      listByPatient: async () => [],
      listByDate: async () => [],
      put: async () => {},
    },
    feedbackRequests: {
      getByVisitId: async () => undefined,
      listByClinic: async () => [],
      putLocal: async () => {},
    },
    feedbackResponses: {
      listByClinic: async () => [],
    },
    appointmentRequests: {
      listByClinic: async () => [],
    },
    appointments: {
      listByClinic: async () => [],
    },
    clinicClosedDates: {
      listByClinic: async () => [],
    },
    shiftTemplates: {
      list: async () => [],
    },
    therapistShiftAssignments: {
      listByClinic: async () => [],
      listByTherapist: async () => [],
    },
    therapistLeaveDays: { listByClinic: async () => [] },
    userSeenMarkers: {
      get: async () => undefined,
      markSeen: async () => undefined,
    },
    userPushPreferences: {
      listForUser: async () => [],
      setEnabled: async () => undefined,
    },
  };
  return {
    repos,
    visits,
    invoices,
    invoicePayments,
    payments,
    patients,
    reasons,
    consultationNotes: consultationNotesStore,
  };
}

const baseVisit = (id: string, overrides: Partial<Visit>): Visit => ({
  id,
  clinicId: 'clinic-1',
  patientId: 'pat-1',
  therapistId: 'th-prem',
  visitDate: '2026-06-01',
  condition: null,
  treatmentNotes: null,
  serviceCatalogId: 'svc-1',
  catalogPricePaise: rs(1500),
  actualBillPaise: rs(1500),
  adjustmentPaise: 0,
  adjustmentReason: null,
  sessionIndex: null,
  packageTotal: null,
  packageGroupId: null,
  clinicSplitPct: 75,
  taxPct: 10,
  tdsBasis: 'gross_bill',
  clinicSharePaise: rs(1125),
  postTaxPaise: rs(1013),
  tdsPaise: rs(150),
  partnerSharePaise: rs(487),
  invoiceId: null,
  deleted: false,
  updatedAt: '',
  ...overrides,
});

const baseInvoice = (id: string, overrides: Partial<Invoice>): Invoice => ({
  id,
  clinicId: 'clinic-1',
  invoiceNo: `BM/26-27/000${id}`,
  fyLabel: '26-27',
  seq: 1,
  issuedAt: '2026-06-01T00:00:00Z',
  patientSnapshot: { mrno: '1001', name: 'Test Patient', age: 40, sex: 'F' },
  lineItems: [],
  totalPaise: rs(1500),
  paymentMode: 'Cash',
  therapistId: 'th-prem',
  supersedesInvoiceId: null,
  updatedAt: '',
  ...overrides,
});

describe('dashboardService.revenueTrend', () => {
  it('returns 6 months in chronological order ending at the reference month', async () => {
    const fake = makeFakeRepos();
    const svc = createDashboardService(fake.repos);
    const trend = await svc.revenueTrend('clinic-1', 6);
    expect(trend).toHaveLength(6);
    for (let i = 1; i < trend.length; i++) {
      const prev = trend[i - 1].month;
      const cur = trend[i].month;
      const prevIndex = prev.year * 12 + prev.month;
      const curIndex = cur.year * 12 + cur.month;
      expect(curIndex).toBe(prevIndex + 1);
    }
  });
});

describe('dashboardService.openPackages', () => {
  let fake: ReturnType<typeof makeFakeRepos>;
  beforeEach(() => {
    fake = makeFakeRepos();
  });

  it('attaches patient/service names and computes staleness', async () => {
    fake.visits.set(
      'v1',
      baseVisit('v1', { visitDate: '2026-06-01', packageGroupId: 'g1', packageTotal: 3 })
    );
    const svc = createDashboardService(fake.repos);
    const rows = await svc.openPackages('clinic-1');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      patientId: 'pat-1',
      patientName: 'Test Patient',
      mrno: '1001',
      serviceName: 'Manual Therapy',
      sessionsLogged: 1,
      packageTotal: 3,
      lastVisitId: 'v1',
    });
  });

  it('an expired package reads Expired, never stale as well; one with no validity stays as it was', async () => {
    fake.visits.set(
      'v1',
      baseVisit('v1', { visitDate: '2020-01-01', packageGroupId: 'g1', packageTotal: 3, packageValidityDays: 30 })
    );
    fake.visits.set('v2', baseVisit('v2', { visitDate: '2020-01-01', packageGroupId: 'g2', packageTotal: 3 }));
    const rows = await createDashboardService(fake.repos).openPackages('clinic-1');
    const held = rows.find((r) => r.packageGroupId === 'g1')!;
    expect(held).toMatchObject({ expiresOn: '2020-01-31', expiry: 'expired', stale: false });
    expect(rows.find((r) => r.packageGroupId === 'g2')).toMatchObject({ expiresOn: null, expiry: null, stale: true });
  });

  it('carries the patient\'s do-not-message flag, so the reminder button can stay away', async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: '2026-06-01', packageGroupId: 'g1', packageTotal: 3 }));
    const patient = await fake.repos.patients.get('pat-1');
    patient!.doNotMessage = true;
    const rows = await createDashboardService(fake.repos).openPackages('clinic-1');
    expect(rows[0].doNotMessage).toBe(true);
  });

  it('excludes a completed package', async () => {
    fake.visits.set(
      'v1',
      baseVisit('v1', { visitDate: '2026-06-01', packageGroupId: 'g1', packageTotal: 1 })
    );
    const svc = createDashboardService(fake.repos);
    expect(await svc.openPackages('clinic-1')).toEqual([]);
  });

  it('counts sessions across all history, not a recent window', async () => {
    // Regression: a package whose earlier sessions are older than any
    // "recent months" cutoff must still count them — 3 of 3 logged means
    // NOT open, even if two sessions are a year old.
    fake.visits.set(
      'v1',
      baseVisit('v1', { visitDate: '2025-01-05', packageGroupId: 'g1', packageTotal: 3 })
    );
    fake.visits.set(
      'v2',
      baseVisit('v2', { visitDate: '2025-01-12', packageGroupId: 'g1', packageTotal: 3 })
    );
    fake.visits.set(
      'v3',
      baseVisit('v3', { visitDate: '2026-06-20', packageGroupId: 'g1', packageTotal: 3 })
    );
    const svc = createDashboardService(fake.repos);
    expect(await svc.openPackages('clinic-1')).toEqual([]);
  });

  it('scopes open packages by department so OP packages do not leak into Home', async () => {
    fake.visits.set(
      'v-op',
      baseVisit('v-op', { visitDate: '2026-06-01', packageGroupId: 'g-op', packageTotal: 3, location: 'clinic' })
    );
    fake.visits.set(
      'v-home',
      baseVisit('v-home', { visitDate: '2026-06-02', packageGroupId: 'g-home', packageTotal: 5, location: 'home' })
    );
    const svc = createDashboardService(fake.repos);
    const opRows = await svc.openPackages('clinic-1', 'clinic');
    const homeRows = await svc.openPackages('clinic-1', 'home');

    expect(opRows.map((r) => r.packageGroupId)).toEqual(['g-op']);
    expect(homeRows.map((r) => r.packageGroupId)).toEqual(['g-home']);
  });
});

describe('dashboardService.receivedOnDate', () => {
  let fake: ReturnType<typeof makeFakeRepos>;
  beforeEach(() => {
    fake = makeFakeRepos();
  });
  const pay = (id: string, visitId: string, amount: number, date: string, extra: object = {}) =>
    fake.payments.set(id, { id, clinicId: 'clinic-1', visitId, amountPaise: amount, method: 'cash', receivedDate: date, notes: null, updatedAt: '', ...extra } as Payment);

  it('counts payments received that day — including one on an older visit — not bills of that day\'s visits', async () => {
    fake.visits.set('old', baseVisit('old', { visitDate: '2026-05-01', actualBillPaise: rs(800) }));
    fake.visits.set('today', baseVisit('today', { visitDate: '2026-06-10', actualBillPaise: rs(500) }));
    pay('p1', 'old', rs(800), '2026-06-10');
    const svc = createDashboardService(fake.repos);
    expect(await svc.receivedOnDate('clinic-1', '2026-06-10')).toBe(rs(800));
  });

  it('leaves out what the partner collected — it never reached the clinic\'s drawer', async () => {
    fake.visits.set('v1', baseVisit('v1', {}));
    fake.visits.set('v2', baseVisit('v2', {}));
    pay('p1', 'v1', rs(300), '2026-06-10');
    pay('p2', 'v2', rs(500), '2026-06-10', { method: 'partner' });
    const svc = createDashboardService(fake.repos);
    expect(await svc.receivedOnDate('clinic-1', '2026-06-10')).toBe(rs(300));
  });

  it('skips payments drawn from an advance, and only counts a therapist\'s own visits when scoped', async () => {
    fake.visits.set('v1', baseVisit('v1', { therapistId: 'th-prem' }));
    fake.visits.set('v2', baseVisit('v2', { therapistId: 'th-other' }));
    pay('p1', 'v1', rs(300), '2026-06-10');
    pay('p2', 'v2', rs(400), '2026-06-10');
    pay('p3', 'v1', rs(200), '2026-06-10', { advanceId: 'adv-1' });
    const svc = createDashboardService(fake.repos);
    expect(await svc.receivedOnDate('clinic-1', '2026-06-10')).toBe(rs(700));
    expect(await svc.receivedOnDate('clinic-1', '2026-06-10', 'th-prem')).toBe(rs(300));
  });

  it('scopes to department when department is passed', async () => {
    fake.visits.set('v1', baseVisit('v1', { location: 'clinic' }));
    fake.visits.set('v2', baseVisit('v2', { location: 'home' }));
    pay('p1', 'v1', rs(300), '2026-06-10');
    pay('p2', 'v2', rs(400), '2026-06-10');
    const svc = createDashboardService(fake.repos);
    expect(await svc.receivedOnDate('clinic-1', '2026-06-10', undefined, 'clinic')).toBe(rs(300));
    expect(await svc.receivedOnDate('clinic-1', '2026-06-10', undefined, 'home')).toBe(rs(400));
  });
});

describe('dashboardService.duesSummary', () => {
  let fake: ReturnType<typeof makeFakeRepos>;
  beforeEach(() => {
    fake = makeFakeRepos();
  });

  it('counts a "take payment later" visit (no invoice, no payment) — outstandingInvoices does not', async () => {
    fake.visits.set('v1', baseVisit('v1', { actualBillPaise: rs(600) }));
    const svc = createDashboardService(fake.repos);
    expect(await svc.duesSummary('clinic-1')).toEqual({ totalPaise: rs(600), visitCount: 1, patientCount: 1 });
    expect((await svc.outstandingInvoices('clinic-1')).totalPaise).toBe(0);
  });

  it('counts only the unpaid rest of a partly paid visit, and an outstanding invoice in full', async () => {
    fake.visits.set('v1', baseVisit('v1', { actualBillPaise: rs(500) }));
    fake.payments.set('pay-1', { id: 'pay-1', clinicId: 'clinic-1', visitId: 'v1', amountPaise: rs(300), method: 'cash', receivedDate: '2026-06-01', notes: null, updatedAt: '' });
    fake.visits.set('v2', baseVisit('v2', { actualBillPaise: rs(1500), invoiceId: 'inv-2' }));
    fake.invoicePayments.set('p2', { id: 'p2', clinicId: 'clinic-1', invoiceId: 'inv-2', status: 'outstanding', paidAt: null, updatedAt: '' });
    const svc = createDashboardService(fake.repos);
    expect(await svc.duesSummary('clinic-1')).toMatchObject({ totalPaise: rs(200) + rs(1500), visitCount: 2 });
  });

  it('can be scoped to one therapist\'s own visits', async () => {
    fake.visits.set('v1', baseVisit('v1', { actualBillPaise: rs(600), therapistId: 'th-prem' }));
    fake.visits.set('v2', baseVisit('v2', { actualBillPaise: rs(900), therapistId: 'th-other' }));
    const svc = createDashboardService(fake.repos);
    expect(await svc.duesSummary('clinic-1')).toMatchObject({ totalPaise: rs(1500), visitCount: 2 });
    expect(await svc.duesSummary('clinic-1', 'th-prem')).toMatchObject({ totalPaise: rs(600), visitCount: 1 });
  });

  it('scopes to department when department is passed', async () => {
    fake.visits.set('v1', baseVisit('v1', { actualBillPaise: rs(600), location: 'clinic' }));
    fake.visits.set('v2', baseVisit('v2', { actualBillPaise: rs(900), location: 'home' }));
    const svc = createDashboardService(fake.repos);
    expect(await svc.duesSummary('clinic-1', undefined, 'clinic')).toMatchObject({ totalPaise: rs(600), visitCount: 1 });
    expect(await svc.duesSummary('clinic-1', undefined, 'home')).toMatchObject({ totalPaise: rs(900), visitCount: 1 });
  });

  it('ignores collected, ₹0 and deleted visits', async () => {
    fake.visits.set('v1', baseVisit('v1', { actualBillPaise: rs(500) }));
    fake.payments.set('pay-1', { id: 'pay-1', clinicId: 'clinic-1', visitId: 'v1', amountPaise: rs(500), method: 'upi', receivedDate: '2026-06-01', notes: null, updatedAt: '' });
    fake.visits.set('v2', baseVisit('v2', { actualBillPaise: 0 }));
    fake.visits.set('v3', baseVisit('v3', { actualBillPaise: rs(900), deleted: true }));
    const svc = createDashboardService(fake.repos);
    expect(await svc.duesSummary('clinic-1')).toEqual({ totalPaise: 0, visitCount: 0, patientCount: 0 });
  });
});

describe('dashboardService.patientIdsWithDues', () => {
  it('lists only patients with money still owed, by the same rule as the Dues tile', async () => {
    const fake = makeFakeRepos();
    fake.visits.set('v1', baseVisit('v1', { patientId: 'p-owes', actualBillPaise: rs(600) }));
    fake.visits.set('v2', baseVisit('v2', { patientId: 'p-paid', actualBillPaise: rs(500) }));
    fake.payments.set('pay-2', { id: 'pay-2', clinicId: 'clinic-1', visitId: 'v2', amountPaise: rs(500), method: 'upi', receivedDate: '2026-06-01', notes: null, updatedAt: '' });
    fake.visits.set('v3', baseVisit('v3', { patientId: 'p-deleted', actualBillPaise: rs(900), deleted: true }));
    const svc = createDashboardService(fake.repos);
    expect([...(await svc.patientIdsWithDues('clinic-1'))]).toEqual(['p-owes']);
    expect((await svc.duesSummary('clinic-1')).patientCount).toBe(1);
  });
});

describe('dashboardService money stays with the primary on an assisted visit', () => {
  it('a visit\'s bill is counted exactly once across the assistant and the primary', async () => {
    const fake = makeFakeRepos();
    // Billed under th-prem; th-ravi delivered one of its services.
    fake.visits.set('v1', baseVisit('v1', { actualBillPaise: rs(1300), therapistId: 'th-prem', visitDate: '2026-06-10' }));
    fake.payments.set('pay-1', { id: 'pay-1', clinicId: 'clinic-1', visitId: 'v1', amountPaise: rs(300), method: 'cash', receivedDate: '2026-06-10', notes: null, updatedAt: '' });
    // A real service line delivered by th-ravi, with his share row: he assisted on this visit.
    const items = [
      { id: 'l1', clinicId: 'clinic-1', visitId: 'v1', position: 0, serviceName: 'Assessment', assistingTherapistId: null, deleted: false },
      { id: 'l2', clinicId: 'clinic-1', visitId: 'v1', position: 1, serviceName: 'Dry needling', assistingTherapistId: 'th-ravi', deleted: false },
    ];
    (fake.repos as unknown as { visitItems: unknown }).visitItems = {
      listByVisitIds: async (ids: string[]) => items.filter((i) => ids.includes(i.visitId)),
      listByClinic: async () => [],
      bulkPut: async () => {},
    };
    (fake.repos as unknown as { visitCredits: unknown }).visitCredits = {
      listByVisitIds: async () => [{ id: 'c1', visitId: 'v1', therapistId: 'th-ravi', amountPaise: rs(433), deleted: false }],
      listByClinic: async () => [],
      bulkPut: async () => {},
    };
    const svc = createDashboardService(fake.repos);
    // The Ledger's totals line is summariseTotals over the therapist-filtered visit list.
    const ledgerRows = async (therapistId: string) =>
      (await fake.repos.visits.list({ clinicId: 'clinic-1', therapistId })).map((v) => ({
        billPaise: v.actualBillPaise,
        paymentState: 'uninvoiced' as const,
      }));
    expect(summariseTotals(await ledgerRows('th-ravi')).visitCount).toBe(0);
    expect(summariseTotals(await ledgerRows('th-ravi')).bill).toBe(0);
    expect(summariseTotals(await ledgerRows('th-prem'))).toMatchObject({ visitCount: 1, bill: rs(1300) });
    const clinicDues = await svc.duesSummary('clinic-1');
    const primary = await svc.duesSummary('clinic-1', 'th-prem');
    const assistant = await svc.duesSummary('clinic-1', 'th-ravi');
    expect(assistant).toEqual({ totalPaise: 0, visitCount: 0, patientCount: 0 });
    expect(primary.totalPaise + assistant.totalPaise).toBe(clinicDues.totalPaise);
    expect(primary.totalPaise).toBe(rs(1000));
    const received = await svc.receivedOnDate('clinic-1', '2026-06-10');
    expect((await svc.receivedOnDate('clinic-1', '2026-06-10', 'th-prem')) + (await svc.receivedOnDate('clinic-1', '2026-06-10', 'th-ravi'))).toBe(received);
    expect(await svc.receivedOnDate('clinic-1', '2026-06-10', 'th-ravi')).toBe(0);
    const today = new Date('2026-06-10T12:00:00Z');
    expect((await svc.todayWorklist('clinic-1', today, 'th-ravi')).visitCount).toBe(0);
    expect((await svc.todayWorklist('clinic-1', today, 'th-prem')).outstandingPaise).toBe(rs(1000));
  });
});

describe('dashboardService.outstandingInvoices', () => {
  let fake: ReturnType<typeof makeFakeRepos>;
  beforeEach(() => {
    fake = makeFakeRepos();
  });

  it('treats an invoice with no payment row as paid, not outstanding', async () => {
    fake.invoices.set('inv-1', baseInvoice('inv-1', {}));
    const svc = createDashboardService(fake.repos);
    const summary = await svc.outstandingInvoices('clinic-1');
    expect(summary.rows).toEqual([]);
    expect(summary.totalPaise).toBe(0);
  });

  it('includes only invoices with an explicit outstanding payment row', async () => {
    fake.invoices.set('inv-1', baseInvoice('inv-1', { totalPaise: rs(1500) }));
    fake.invoices.set('inv-2', baseInvoice('inv-2', { totalPaise: rs(2000) }));
    fake.invoicePayments.set('p1', {
      id: 'p1',
      clinicId: 'clinic-1',
      invoiceId: 'inv-1',
      status: 'outstanding',
      paidAt: null,
      updatedAt: '',
    });
    fake.invoicePayments.set('p2', {
      id: 'p2',
      clinicId: 'clinic-1',
      invoiceId: 'inv-2',
      status: 'paid',
      paidAt: '2026-06-02T00:00:00Z',
      updatedAt: '',
    });
    const svc = createDashboardService(fake.repos);
    const summary = await svc.outstandingInvoices('clinic-1');
    expect(summary.count).toBe(1);
    expect(summary.rows[0].invoiceId).toBe('inv-1');
    expect(summary.totalPaise).toBe(rs(1500));
  });

  it('gives each unpaid invoice its live visit, or null when the visit is gone', async () => {
    for (const id of ['inv-1', 'inv-2', 'inv-3']) {
      fake.invoices.set(id, baseInvoice(id, { totalPaise: rs(1000) }));
      fake.invoicePayments.set(`p-${id}`, { id: `p-${id}`, clinicId: 'clinic-1', invoiceId: id, status: 'outstanding', paidAt: null, updatedAt: '' });
    }
    fake.visits.set('v1', baseVisit('v1', { invoiceId: 'inv-1' }));
    fake.visits.set('v2', baseVisit('v2', { invoiceId: 'inv-2', deleted: true }));
    const rows = (await createDashboardService(fake.repos).outstandingInvoices('clinic-1')).rows;
    const byId = new Map(rows.map((r) => [r.invoiceId, r]));
    expect(byId.get('inv-1')?.visitId).toBe('v1');
    expect(byId.get('inv-2')?.visitId).toBeNull(); // only a deleted visit is left
    expect(byId.get('inv-3')?.visitId).toBeNull(); // never had one
  });

  it('excludes an invoice that has been superseded by an amendment', async () => {
    fake.invoices.set('inv-1', baseInvoice('inv-1', { totalPaise: rs(1000) }));
    fake.invoices.set(
      'inv-2',
      baseInvoice('inv-2', { totalPaise: rs(1500), supersedesInvoiceId: 'inv-1' })
    );
    fake.invoicePayments.set('p-inv-1', {
      id: 'p1',
      clinicId: 'clinic-1',
      invoiceId: 'inv-1',
      status: 'outstanding',
      paidAt: null,
      updatedAt: '',
    });
    fake.invoicePayments.set('p-inv-2', {
      id: 'p2',
      clinicId: 'clinic-1',
      invoiceId: 'inv-2',
      status: 'outstanding',
      paidAt: null,
      updatedAt: '',
    });
    const svc = createDashboardService(fake.repos);
    const summary = await svc.outstandingInvoices('clinic-1');
    expect(summary.count).toBe(1);
    expect(summary.rows[0].invoiceId).toBe('inv-2');
    expect(summary.totalPaise).toBe(rs(1500));
  });

  it('scopes outstanding invoices by department when provided', async () => {
    fake.invoices.set(
      'inv-op',
      baseInvoice('inv-op', {
        totalPaise: rs(1000),
        clinicalSnapshot: {
          diagnosis: null,
          referringPhysician: null,
          physicianRegistrationNo: null,
          placeOfService: 'clinic',
          treatmentPerformed: null,
        },
      })
    );
    fake.invoices.set(
      'inv-home',
      baseInvoice('inv-home', {
        totalPaise: rs(2000),
        clinicalSnapshot: {
          diagnosis: null,
          referringPhysician: null,
          physicianRegistrationNo: null,
          placeOfService: 'home',
          treatmentPerformed: null,
        },
      })
    );
    fake.invoices.set(
      'inv-ward',
      baseInvoice('inv-ward', {
        totalPaise: rs(3000),
        clinicalSnapshot: {
          diagnosis: null,
          referringPhysician: null,
          physicianRegistrationNo: null,
          placeOfService: 'ward',
          treatmentPerformed: null,
        },
      })
    );

    fake.invoicePayments.set('p-op', { id: 'p-op', clinicId: 'clinic-1', invoiceId: 'inv-op', status: 'outstanding', paidAt: null, updatedAt: '' });
    fake.invoicePayments.set('p-home', { id: 'p-home', clinicId: 'clinic-1', invoiceId: 'inv-home', status: 'outstanding', paidAt: null, updatedAt: '' });
    fake.invoicePayments.set('p-ward', { id: 'p-ward', clinicId: 'clinic-1', invoiceId: 'inv-ward', status: 'outstanding', paidAt: null, updatedAt: '' });

    const svc = createDashboardService(fake.repos);

    const clinicSummary = await svc.outstandingInvoices('clinic-1', 'clinic');
    expect(clinicSummary.count).toBe(1);
    expect(clinicSummary.rows[0].invoiceId).toBe('inv-op');
    expect(clinicSummary.totalPaise).toBe(rs(1000));

    const homeSummary = await svc.outstandingInvoices('clinic-1', 'home');
    expect(homeSummary.count).toBe(1);
    expect(homeSummary.rows[0].invoiceId).toBe('inv-home');
    expect(homeSummary.totalPaise).toBe(rs(2000));

    const wardSummary = await svc.outstandingInvoices('clinic-1', 'ward');
    expect(wardSummary.count).toBe(1);
    expect(wardSummary.rows[0].invoiceId).toBe('inv-ward');
    expect(wardSummary.totalPaise).toBe(rs(3000));

    // Without department filter: clinic-wide
    const allSummary = await svc.outstandingInvoices('clinic-1');
    expect(allSummary.count).toBe(3);
    expect(allSummary.totalPaise).toBe(rs(6000));
  });
});

describe('dashboardService.monthlyCollection', () => {
  let fake: ReturnType<typeof makeFakeRepos>;
  beforeEach(() => {
    fake = makeFakeRepos();
  });

  it('reports what the partner collected for the month\'s visits', async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: '2026-06-05', actualBillPaise: rs(1000) }));
    fake.visits.set('v2', baseVisit('v2', { visitDate: '2026-06-06', actualBillPaise: rs(500) }));
    const pay = (id: string, visitId: string, amount: number, method: 'cash' | 'partner') =>
      fake.payments.set(id, { id, clinicId: 'clinic-1', visitId, amountPaise: amount, method, receivedDate: '2026-06-10', notes: null, updatedAt: '' } as Payment);
    pay('p1', 'v1', rs(1000), 'partner');
    pay('p2', 'v2', rs(500), 'cash');
    const svc = createDashboardService(fake.repos);
    const summary = await svc.monthlyCollection('clinic-1', { year: 2026, month: 6 });
    expect(summary.partnerCollectedPaise).toBe(rs(1000));
    expect(summary.partnerCollectedVisitCount).toBe(1);
    expect(summary.collectedPaise).toBe(rs(1500));
    // Who holds each visit's money, for the partner settlement.
    expect(summary.settlementVisits.map((v) => [v.billPaise, v.partnerHeldPaise, v.clinicHeldPaise])).toEqual([
      [rs(1000), rs(1000), 0],
      [rs(500), 0, rs(500)],
    ]);
  });

  it('returns null collectionRatePct when nothing was billed that month', async () => {
    const svc = createDashboardService(fake.repos);
    const summary = await svc.monthlyCollection('clinic-1', { year: 2026, month: 6 });
    expect(summary.billedPaise).toBe(0);
    expect(summary.collectionRatePct).toBeNull();
  });

  it('counts a direct-payment visit (no invoice) as fully collected', async () => {
    fake.visits.set(
      'v1',
      baseVisit('v1', { visitDate: '2026-06-05', actualBillPaise: rs(1000), invoiceId: null })
    );
    fake.payments.set('pay1', {
      id: 'pay1',
      clinicId: 'clinic-1',
      visitId: 'v1',
      amountPaise: rs(1000),
      method: 'cash',
      receivedDate: '2026-06-05',
      notes: null,
      updatedAt: '',
    });
    const svc = createDashboardService(fake.repos);
    const summary = await svc.monthlyCollection('clinic-1', { year: 2026, month: 6 });
    expect(summary.billedPaise).toBe(rs(1000));
    expect(summary.collectedPaise).toBe(rs(1000));
    expect(summary.collectionRatePct).toBe(100);
  });

  it('excludes an outstanding invoice from collected but still counts it as billed', async () => {
    fake.invoices.set('inv-1', baseInvoice('inv-1', { totalPaise: rs(1500) }));
    fake.invoicePayments.set('p1', {
      id: 'p1',
      clinicId: 'clinic-1',
      invoiceId: 'inv-1',
      status: 'outstanding',
      paidAt: null,
      updatedAt: '',
    });
    fake.visits.set(
      'v1',
      baseVisit('v1', { visitDate: '2026-06-05', actualBillPaise: rs(1500), invoiceId: 'inv-1' })
    );
    const svc = createDashboardService(fake.repos);
    const summary = await svc.monthlyCollection('clinic-1', { year: 2026, month: 6 });
    expect(summary.billedPaise).toBe(rs(1500));
    expect(summary.collectedPaise).toBe(0);
    expect(summary.collectionRatePct).toBe(0);
  });

  it('scopes to one therapist when therapistId is passed', async () => {
    fake.visits.set(
      'v1',
      baseVisit('v1', {
        visitDate: '2026-06-05',
        therapistId: 'th-prem',
        actualBillPaise: rs(1000),
        invoiceId: null,
      })
    );
    fake.visits.set(
      'v2',
      baseVisit('v2', {
        visitDate: '2026-06-06',
        therapistId: 'th-other',
        actualBillPaise: rs(2000),
        invoiceId: null,
      })
    );
    const svc = createDashboardService(fake.repos);
    const summary = await svc.monthlyCollection('clinic-1', { year: 2026, month: 6 }, 'th-prem');
    expect(summary.billedPaise).toBe(rs(1000));
  });
});

describe('dashboardService.repeatVisits', () => {
  let fake: ReturnType<typeof makeFakeRepos>;
  beforeEach(() => {
    fake = makeFakeRepos();
  });

  it('counts a visit as repeat when the same patient was seen ≤30 days earlier', async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: '2026-05-20', patientId: 'pat-1' }));
    fake.visits.set('v2', baseVisit('v2', { visitDate: '2026-06-10', patientId: 'pat-1' }));
    const svc = createDashboardService(fake.repos);
    const stats = await svc.repeatVisits('clinic-1', { year: 2026, month: 6 });
    expect(stats.repeatCount).toBe(1);
    expect(stats.totalVisits).toBe(1);
    expect(stats.ratePct).toBe(100);
  });

  it('does not count a visit whose only prior visit was more than 30 days earlier', async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: '2026-04-01', patientId: 'pat-1' }));
    fake.visits.set('v2', baseVisit('v2', { visitDate: '2026-06-10', patientId: 'pat-1' }));
    const svc = createDashboardService(fake.repos);
    const stats = await svc.repeatVisits('clinic-1', { year: 2026, month: 6 });
    expect(stats.repeatCount).toBe(0);
    expect(stats.totalVisits).toBe(1);
    expect(stats.ratePct).toBe(0);
  });

  it("does not count a patient's first-ever visit as a repeat", async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: '2026-06-10', patientId: 'pat-1' }));
    const svc = createDashboardService(fake.repos);
    const stats = await svc.repeatVisits('clinic-1', { year: 2026, month: 6 });
    expect(stats.repeatCount).toBe(0);
    expect(stats.ratePct).toBe(0);
  });

  it('returns null ratePct when there were no visits that month', async () => {
    const svc = createDashboardService(fake.repos);
    const stats = await svc.repeatVisits('clinic-1', { year: 2026, month: 6 });
    expect(stats.ratePct).toBeNull();
  });
});

describe('dashboardService.serviceUsage', () => {
  let fake: ReturnType<typeof makeFakeRepos>;
  beforeEach(() => {
    fake = makeFakeRepos();
  });

  it('ranks services by visit count, most-used first', async () => {
    fake.visits.set(
      'v1',
      baseVisit('v1', {
        visitDate: '2026-06-05',
        serviceCatalogId: 'svc-1',
        actualBillPaise: rs(1000),
      })
    );
    fake.visits.set(
      'v2',
      baseVisit('v2', {
        visitDate: '2026-06-06',
        serviceCatalogId: 'svc-1',
        actualBillPaise: rs(1000),
      })
    );
    fake.visits.set(
      'v3',
      baseVisit('v3', {
        visitDate: '2026-06-07',
        serviceCatalogId: 'svc-2',
        actualBillPaise: rs(500),
      })
    );
    const svc = createDashboardService(fake.repos);
    const rows = await svc.serviceUsage('clinic-1', { year: 2026, month: 6 });
    expect(rows[0].serviceId).toBe('svc-1');
    expect(rows[0].visitCount).toBe(2);
    expect(rows[0].totalBilledPaise).toBe(rs(2000));
  });
});

describe('dashboardService.serviceUsage with service lines', () => {
  it('service mix lists both services of one visit, split by line net', async () => {
    const fake = makeFakeRepos();
    fake.visits.set('v1', baseVisit('v1', { visitDate: '2026-06-05', serviceCatalogId: 'svc-1', actualBillPaise: rs(1300) }));
    fake.visits.set('v2', baseVisit('v2', { visitDate: '2026-06-06', serviceCatalogId: 'svc-1', actualBillPaise: rs(500) }));
    const line = (id: string, visitId: string, position: number, svc: string, price: number, name: string) =>
      ({
        id, clinicId: 'clinic-1', visitId, position, serviceCatalogId: svc, serviceName: name,
        catalogPricePaise: rs(price), pricePaise: rs(price), assistingTherapistId: null, durationMinutes: null,
        isPackageLine: false, deleted: false, updatedAt: '',
      }) as import('@/domain/types').VisitItem;
    const items = [
      line('l1', 'v1', 0, 'svc-1', 1000, 'Physio'),
      line('l2', 'v1', 1, 'svc-9', 500, 'Dry needling'),
      { ...line('l3', 'v1', 2, 'svc-9', 500, 'Dry needling'), deleted: true },
    ];
    (fake.repos as unknown as { visitItems: unknown }).visitItems = {
      listByVisitIds: async (ids: string[]) => items.filter((i) => ids.includes(i.visitId)),
      listByClinic: async () => [],
      bulkPut: async () => {},
    };
    const rows = await createDashboardService(fake.repos).serviceUsage('clinic-1', { year: 2026, month: 6 });
    const s1 = rows.find((r) => r.serviceId === 'svc-1')!;
    const s9 = rows.find((r) => r.serviceId === 'svc-9')!;
    expect(s1).toMatchObject({ visitCount: 2, totalBilledPaise: rs(867) + rs(500) }); // line + the legacy visit
    expect(s9).toMatchObject({ visitCount: 1, totalBilledPaise: rs(433), serviceName: 'Dry needling' });
  });
});

describe('dashboardService.modalityUsage', () => {
  let fake: ReturnType<typeof makeFakeRepos>;
  beforeEach(() => {
    fake = makeFakeRepos();
  });

  const baseNote = (id: string, overrides: Partial<ConsultationNote>): ConsultationNote => ({
    id,
    clinicId: 'clinic-1',
    patientId: 'pat-1',
    therapistId: 'th-prem',
    visitId: null,
    enrollmentId: null,
    authorizedSessionCount: null,
    notesText: null,
    assessmentPayload: null,
    noteMode: null,
    nrsScore: null,
    psfsMean: null,
    redFlagCount: 0,
    status: 'completed',
    updatedAt: '',
    ...overrides,
  });

  it('tallies modalities across every note, most-used first', async () => {
    fake.consultationNotes.set(
      'n1',
      baseNote('n1', {
        assessmentPayload: { treatment: { session: { modalities: ['TENS', 'Ultrasound'] } } },
      })
    );
    fake.consultationNotes.set(
      'n2',
      baseNote('n2', { assessmentPayload: { treatment: { session: { modalities: ['TENS'] } } } })
    );
    const svc = createDashboardService(fake.repos);
    const rows = await svc.modalityUsage('clinic-1');
    expect(rows[0]).toEqual({ modality: 'TENS', count: 2 });
    expect(rows[1]).toEqual({ modality: 'Ultrasound', count: 1 });
  });

  it('skips a note with no modalities recorded rather than throwing', async () => {
    fake.consultationNotes.set('n1', baseNote('n1', {}));
    const svc = createDashboardService(fake.repos);
    const rows = await svc.modalityUsage('clinic-1');
    expect(rows).toEqual([]);
  });
});

describe('dashboardService.conditionUsage', () => {
  let fake: ReturnType<typeof makeFakeRepos>;
  beforeEach(() => {
    fake = makeFakeRepos();
  });

  it('groups by condition, most-visited first, with a patient drill-down', async () => {
    fake.visits.set(
      'v1',
      baseVisit('v1', { condition: 'Low back pain', actualBillPaise: rs(1000) })
    );
    fake.visits.set(
      'v2',
      baseVisit('v2', { condition: 'Low back pain', actualBillPaise: rs(1000) })
    );
    fake.visits.set(
      'v3',
      baseVisit('v3', { condition: 'Frozen shoulder', actualBillPaise: rs(1500) })
    );
    const svc = createDashboardService(fake.repos);
    const rows = await svc.conditionUsage('clinic-1');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ condition: 'Low back pain', count: 2 });
    expect(rows[0].patients[0]).toMatchObject({
      patientName: 'Test Patient',
      visitCount: 2,
      revenuePaise: rs(2000),
    });
    expect(rows[1]).toMatchObject({ condition: 'Frozen shoulder', count: 1 });
  });

  it('blank/missing condition becomes "Unspecified"', async () => {
    fake.visits.set('v1', baseVisit('v1', { condition: null }));
    fake.visits.set('v2', baseVisit('v2', { condition: '   ' }));
    const svc = createDashboardService(fake.repos);
    const rows = await svc.conditionUsage('clinic-1');
    expect(rows).toEqual([{ condition: 'Unspecified', count: 2, patients: expect.any(Array) }]);
  });

  it('folds conditions past the top N into "Other" instead of fragmenting', async () => {
    // 9 distinct single-visit conditions — one more than CONDITION_TOP_N (7).
    for (let i = 0; i < 9; i++) {
      fake.visits.set(
        `v${i}`,
        baseVisit(`v${i}`, { condition: `Condition ${i}`, actualBillPaise: rs(100) })
      );
    }
    const svc = createDashboardService(fake.repos);
    const rows = await svc.conditionUsage('clinic-1');
    expect(rows).toHaveLength(CONDITION_TOP_N + 1); // top 7 + one "Other" row
    const other = rows.find((r) => r.condition === 'Other');
    expect(other).toMatchObject({ count: 2 }); // the 2 conditions that didn't make the top 7
    expect(other?.patients[0].visitCount).toBe(2); // same patient contributed both folded visits
  });
});

describe('dashboardService.recentVisits', () => {
  let fake: ReturnType<typeof makeFakeRepos>;
  beforeEach(() => {
    fake = makeFakeRepos();
  });

  it('returns most recent visits first, with names attached', async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: '2026-06-01' }));
    fake.visits.set('v2', baseVisit('v2', { visitDate: '2026-06-10' }));
    const svc = createDashboardService(fake.repos);
    const rows = await svc.recentVisits('clinic-1');
    expect(rows.map((r) => r.visitId)).toEqual(['v2', 'v1']);
    expect(rows[0]).toMatchObject({
      patientName: 'Test Patient',
      mrno: '1001',
      therapistName: 'Prem',
      serviceName: 'Manual Therapy',
      hasInvoice: false,
    });
  });

  it('respects the limit', async () => {
    for (let i = 0; i < 5; i++) {
      fake.visits.set(`v${i}`, baseVisit(`v${i}`, { visitDate: `2026-06-0${i + 1}` }));
    }
    const svc = createDashboardService(fake.repos);
    expect(await svc.recentVisits('clinic-1', 3)).toHaveLength(3);
  });

  it('flags invoiced visits', async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: '2026-06-01', invoiceId: 'inv-1' }));
    const svc = createDashboardService(fake.repos);
    expect((await svc.recentVisits('clinic-1'))[0].hasInvoice).toBe(true);
  });

  it('carries treatment notes through', async () => {
    fake.visits.set(
      'v1',
      baseVisit('v1', { visitDate: '2026-06-01', treatmentNotes: 'Ultrasound + stretch' })
    );
    const svc = createDashboardService(fake.repos);
    expect((await svc.recentVisits('clinic-1'))[0].treatmentNotes).toBe('Ultrasound + stretch');
  });

  it('reports only the unpaid rest as outstanding for a part-paid visit', async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: '2026-06-01', actualBillPaise: rs(500) }));
    fake.payments.set('pay-1', { id: 'pay-1', clinicId: 'clinic-1', visitId: 'v1', amountPaise: rs(300), method: 'cash', receivedDate: '2026-06-01', notes: null, updatedAt: '' });
    const svc = createDashboardService(fake.repos);
    expect((await svc.recentVisits('clinic-1'))[0].outstandingPaise).toBe(rs(200));
  });

  it('reports the full bill as outstanding when there is no invoice yet', async () => {
    fake.visits.set(
      'v1',
      baseVisit('v1', { visitDate: '2026-06-01', actualBillPaise: rs(500), invoiceId: null })
    );
    const svc = createDashboardService(fake.repos);
    expect((await svc.recentVisits('clinic-1'))[0].outstandingPaise).toBe(rs(500));
  });

  it('reports the full bill as outstanding when the invoice is explicitly unpaid', async () => {
    fake.visits.set(
      'v1',
      baseVisit('v1', { visitDate: '2026-06-01', actualBillPaise: rs(500), invoiceId: 'inv-1' })
    );
    fake.invoicePayments.set('p1', {
      id: 'p1',
      clinicId: 'clinic-1',
      invoiceId: 'inv-1',
      status: 'outstanding',
      paidAt: null,
      updatedAt: '',
    });
    const svc = createDashboardService(fake.repos);
    expect((await svc.recentVisits('clinic-1'))[0].outstandingPaise).toBe(rs(500));
  });

  it('reports zero outstanding once the invoice is paid', async () => {
    fake.visits.set(
      'v1',
      baseVisit('v1', { visitDate: '2026-06-01', actualBillPaise: rs(500), invoiceId: 'inv-1' })
    );
    fake.invoicePayments.set('p1', {
      id: 'p1',
      clinicId: 'clinic-1',
      invoiceId: 'inv-1',
      status: 'paid',
      paidAt: '2026-06-02T00:00:00Z',
      updatedAt: '',
    });
    const svc = createDashboardService(fake.repos);
    expect((await svc.recentVisits('clinic-1'))[0].outstandingPaise).toBe(0);
  });

  it('reports zero outstanding when a direct payment was logged with no invoice', async () => {
    fake.visits.set(
      'v1',
      baseVisit('v1', { visitDate: '2026-06-01', actualBillPaise: rs(500), invoiceId: null })
    );
    fake.payments.set('pay-1', {
      id: 'pay-1',
      clinicId: 'clinic-1',
      visitId: 'v1',
      amountPaise: rs(500),
      method: 'cash',
      receivedDate: '2026-06-01',
      notes: null,
      updatedAt: '',
    });
    const svc = createDashboardService(fake.repos);
    expect((await svc.recentVisits('clinic-1'))[0].outstandingPaise).toBe(0);
  });
});

describe('dashboardService.recentVisitsWindow', () => {
  let fake: ReturnType<typeof makeFakeRepos>;
  beforeEach(() => {
    fake = makeFakeRepos();
  });
  const asOf = new Date('2026-06-15T00:00:00Z');

  it('includes visits inside the window and excludes visits outside it', async () => {
    fake.visits.set('in-window', baseVisit('in-window', { visitDate: '2026-06-10' }));
    fake.visits.set('too-old', baseVisit('too-old', { visitDate: '2026-05-01' }));
    const svc = createDashboardService(fake.repos);
    const rows = await svc.recentVisitsWindow('clinic-1', 7, asOf);
    expect(rows.map((r) => r.visitId)).toEqual(['in-window']);
  });

  it('returns every matching visit, not a capped preview', async () => {
    for (let i = 0; i < 10; i++) {
      fake.visits.set(
        `v${i}`,
        baseVisit(`v${i}`, { visitDate: `2026-06-${String(i + 1).padStart(2, '0')}` })
      );
    }
    const svc = createDashboardService(fake.repos);
    expect(await svc.recentVisitsWindow('clinic-1', 30, asOf)).toHaveLength(10);
  });

  it('widening the window from 7 to 30 days includes older visits', async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: '2026-05-20' }));
    const svc = createDashboardService(fake.repos);
    expect(await svc.recentVisitsWindow('clinic-1', 7, asOf)).toHaveLength(0);
    expect(await svc.recentVisitsWindow('clinic-1', 30, asOf)).toHaveLength(1);
  });

  it('excludes visits dated today, so Recent continues after the Today list without overlap', async () => {
    fake.visits.set('yesterday', baseVisit('yesterday', { visitDate: '2026-06-14' }));
    fake.visits.set('today', baseVisit('today', { visitDate: '2026-06-15' }));
    const svc = createDashboardService(fake.repos);
    const rows = await svc.recentVisitsWindow('clinic-1', 7, asOf);
    expect(rows.map((r) => r.visitId)).toEqual(['yesterday']);
  });
});

describe('dashboardService.referralSourceStats (R2)', () => {
  const src = (id: string, name: string, detailLabel: string | null, over: Partial<ReferringSourceItem> = {}): ReferringSourceItem =>
    ({ id, clinicId: 'clinic-1', name, detailLabel, active: true, updatedAt: '', ...over });
  const pat = (id: string, name: string, over: Partial<Patient> = {}): Patient =>
    ({ id, clinicId: 'clinic-1', mrno: id, mrnoSource: 'hospital', name, age: null, sex: null, phone: null, primaryCondition: null, deletedAt: null, updatedAt: '', ...over }) as Patient;
  let fake: ReturnType<typeof makeFakeRepos>;
  beforeEach(() => {
    fake = makeFakeRepos();
    fake.patients.clear();
    fake.repos.referringSourceCatalog.list = async () => [
      src('s-doc', 'Doctor referral', 'Referring doctor'),
      src('s-wom', 'Word of mouth', 'Referred by (patient name)', { isPatientReferral: true }),
      src('s-walk', 'Walk-in', null),
    ];
  });

  it('counts conversion over every registered patient: registered, visited (1+ visit), returned (2+), with deleted patients left out', async () => {
    for (const p of [
      pat('a', 'A', { referringSourceId: 's-doc' }),
      pat('b', 'B', { referringSourceId: 's-doc' }),
      pat('c', 'C', { referringSourceId: 's-doc' }),
      pat('d', 'D', { referringSourceId: 's-doc', deletedAt: '2026-01-01T00:00:00Z' }),
    ]) fake.patients.set(p.id, p);
    fake.visits.set('v1', baseVisit('v1', { patientId: 'a' }));
    fake.visits.set('v2', baseVisit('v2', { patientId: 'a', visitDate: '2026-06-08' }));
    fake.visits.set('v3', baseVisit('v3', { patientId: 'b' }));
    const [doc] = (await createDashboardService(fake.repos).referralSourceStats('clinic-1')).filter((r) => r.source === 'Doctor referral');
    expect(doc).toMatchObject({ registered: 3, visited: 2, returned: 1, count: 3 });
  });

  it('shows a source whose patients have not visited yet (clinic-wide) with 0 visits and no divide-by-zero', async () => {
    fake.patients.set('n', pat('n', 'New', { referringSourceId: 's-walk' }));
    const rows = await createDashboardService(fake.repos).referralSourceStats('clinic-1');
    const walk = rows.find((r) => r.source === 'Walk-in');
    expect(walk).toMatchObject({ registered: 1, visited: 0, returned: 0, count: 0, avgRevenuePaise: 0, groups: [] });
  });

  it('groups doctor spellings that normalise alike, showing the most common spelling', async () => {
    const detail = (id: string, d: string) => pat(id, id, { referringSourceId: 's-doc', referringSourceDetail: d });
    for (const p of [detail('a', 'Dr. Mehta'), detail('b', 'Dr Mehta'), detail('c', 'Dr Mehta'), detail('d', 'Dr. Rao'), detail('e', '')]) fake.patients.set(p.id, p);
    for (const id of ['a', 'b', 'c', 'd', 'e']) fake.visits.set(`v-${id}`, baseVisit(`v-${id}`, { patientId: id }));
    const [doc] = (await createDashboardService(fake.repos).referralSourceStats('clinic-1')).filter((r) => r.source === 'Doctor referral');
    const byName = Object.fromEntries(doc.groups.map((g) => [g.name, g.patients]));
    expect(byName).toEqual({ 'Dr Mehta': 3, 'Dr. Rao': 1, Unspecified: 1 });
  });

  it('names a linked referring patient (not the typed text) and groups their referrals together', async () => {
    for (const p of [
      pat('r', 'Anita Rao'),
      pat('x', 'X', { referringSourceId: 's-wom', referredByPatientId: 'r' }),
      pat('y', 'Y', { referringSourceId: 's-wom', referredByPatientId: 'r' }),
      pat('z', 'Z', { referringSourceId: 's-wom', referringSourceDetail: 'a friend' }),
    ]) fake.patients.set(p.id, p);
    for (const id of ['x', 'y', 'z']) fake.visits.set(`v-${id}`, baseVisit(`v-${id}`, { patientId: id }));
    const [wom] = (await createDashboardService(fake.repos).referralSourceStats('clinic-1')).filter((r) => r.source === 'Word of mouth');
    const byName = Object.fromEntries(wom.groups.map((g) => [g.name, g.patients]));
    expect(byName).toEqual({ 'Anita Rao': 2, 'a friend': 1 });
  });

  it('counts a patient who bought a package (even on visit 1) as returned (RF3)', async () => {
    fake.patients.set('pkg', pat('pkg', 'Pkg Patient', { referringSourceId: 's-doc' }));
    fake.visits.set('v-pkg', baseVisit('v-pkg', { patientId: 'pkg', packageGroupId: 'pg-1', packageTotal: 5 }));
    const [doc] = (await createDashboardService(fake.repos).referralSourceStats('clinic-1')).filter((r) => r.source === 'Doctor referral');
    expect(doc).toMatchObject({ registered: 1, visited: 1, returned: 1, count: 1 });
  });
});

describe('dashboardService.singleVisitPatients', () => {
  let fake: ReturnType<typeof makeFakeRepos>;
  beforeEach(() => {
    fake = makeFakeRepos();
  });

  it('flags a patient with exactly one old visit', async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: '2020-01-01' }));
    const svc = createDashboardService(fake.repos);
    const rows = await svc.singleVisitPatients('clinic-1');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      patientName: 'Test Patient',
      mrno: '1001',
      serviceName: 'Manual Therapy',
    });
  });

  it('excludes a single visit still inside the grace window', async () => {
    const today = new Date().toISOString().slice(0, 10);
    fake.visits.set('v1', baseVisit('v1', { visitDate: today }));
    const svc = createDashboardService(fake.repos);
    expect(await svc.singleVisitPatients('clinic-1')).toEqual([]);
  });

  it('excludes a patient with more than one visit', async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: '2020-01-01' }));
    fake.visits.set('v2', baseVisit('v2', { visitDate: '2020-02-01' }));
    const svc = createDashboardService(fake.repos);
    expect(await svc.singleVisitPatients('clinic-1')).toEqual([]);
  });

  it("joins the patient's no-return reason when set", async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: '2020-01-01' }));
    fake.reasons.set('r1', {
      id: 'r1',
      clinicId: 'clinic-1',
      name: 'Relocated',
      isClosed: true,
      active: true,
      updatedAt: '',
    });
    const patient = await fake.repos.patients.get('pat-1');
    await fake.repos.patients.put({ ...patient!, noReturnReasonId: 'r1' });
    const svc = createDashboardService(fake.repos);
    const rows = await svc.singleVisitPatients('clinic-1');
    expect(rows[0]).toMatchObject({
      noReturnReasonId: 'r1',
      noReturnReasonName: 'Relocated',
      noReturnReasonClosed: true,
    });
  });

  it('leaves the reason fields null when nothing is set', async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: '2020-01-01' }));
    const svc = createDashboardService(fake.repos);
    const rows = await svc.singleVisitPatients('clinic-1');
    expect(rows[0]).toMatchObject({
      noReturnReasonId: null,
      noReturnReasonName: null,
      noReturnReasonClosed: false,
    });
  });
});

describe('dashboardService.weeklySummary', () => {
  let fake: ReturnType<typeof makeFakeRepos>;
  beforeEach(() => {
    fake = makeFakeRepos();
  });

  it('counts this Mon–Sun week and collects only paid visits by visit date', async () => {
    const asOf = new Date('2026-06-10T12:00:00Z'); // Wed 10 Jun 2026
    const inWeek = '2026-06-10';
    // Invoiced with no explicit payment row → reads as paid → counts as collected.
    fake.visits.set(
      'v1',
      baseVisit('v1', { visitDate: inWeek, postTaxPaise: rs(3645), invoiceId: 'inv-1' })
    );
    // Invoiced but outstanding → a visit this week, but NOT collected.
    fake.visits.set(
      'v2',
      baseVisit('v2', { visitDate: inWeek, postTaxPaise: rs(1000), invoiceId: 'inv-2' })
    );
    fake.invoicePayments.set('p2', {
      id: 'p2',
      clinicId: 'clinic-1',
      invoiceId: 'inv-2',
      status: 'outstanding',
      paidAt: null,
      updatedAt: '',
    });
    // Not invoiced yet → not collected.
    fake.visits.set('v3', baseVisit('v3', { visitDate: inWeek, postTaxPaise: rs(500) }));
    // A different (earlier) week → excluded entirely.
    fake.visits.set(
      'v4',
      baseVisit('v4', { visitDate: '2026-05-20', postTaxPaise: rs(999), invoiceId: 'inv-4' })
    );
    const summary = await createDashboardService(fake.repos).weeklySummary('clinic-1', asOf);
    expect(summary.visitCount).toBe(3);
    expect(summary.collectedPaise).toBe(rs(3645));
  });
});

describe('dashboardService.todayWorklist', () => {
  let fake: ReturnType<typeof makeFakeRepos>;
  const today = new Date('2026-06-10T12:00:00Z'); // Wed 10 Jun 2026
  const todayStr = '2026-06-10';
  beforeEach(() => {
    fake = makeFakeRepos();
  });

  it('only includes visits on the given date', async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: todayStr }));
    fake.visits.set('v2', baseVisit('v2', { visitDate: '2026-06-09' }));
    const svc = createDashboardService(fake.repos);
    const result = await svc.todayWorklist('clinic-1', today);
    expect(result.visitCount).toBe(1);
    expect(result.visits[0].visitId).toBe('v1');
  });

  it('marks a zero-bill continuation session as zero_session regardless of invoice', async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: todayStr, actualBillPaise: 0 }));
    const svc = createDashboardService(fake.repos);
    const result = await svc.todayWorklist('clinic-1', today);
    expect(result.visits[0].paymentState).toBe('zero_session');
  });

  it('uses the local calendar day at 3:30 AM, when the UTC date is still yesterday in India', async () => {
    // Built from local components, so it holds in any timezone; in IST the old
    // UTC-based date would have been 10 Jun here and missed this visit.
    const earlyMorning = new Date(2026, 5, 11, 3, 30);
    fake.visits.set('v1', baseVisit('v1', { visitDate: '2026-06-11', actualBillPaise: rs(500) }));
    const svc = createDashboardService(fake.repos);
    const result = await svc.todayWorklist('clinic-1', earlyMorning);
    expect(result.visitCount).toBe(1);
  });

  it('marks a billable visit with no invoice as uninvoiced and counts it outstanding', async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: todayStr, actualBillPaise: rs(1500) }));
    const svc = createDashboardService(fake.repos);
    const result = await svc.todayWorklist('clinic-1', today);
    expect(result.visits[0].paymentState).toBe('uninvoiced');
    expect(result.outstandingPaise).toBe(rs(1500));
    expect(result.collectedPaise).toBe(0);
  });

  it('marks an invoiced visit with no payment row as paid (default-paid convention)', async () => {
    fake.visits.set(
      'v1',
      baseVisit('v1', { visitDate: todayStr, actualBillPaise: rs(1500), invoiceId: 'inv-1' })
    );
    const svc = createDashboardService(fake.repos);
    const result = await svc.todayWorklist('clinic-1', today);
    expect(result.visits[0].paymentState).toBe('paid');
    expect(result.collectedPaise).toBe(rs(1500));
  });

  it('marks a billed visit with a direct payment but no invoice as collected_no_receipt', async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: todayStr, actualBillPaise: rs(1500) }));
    fake.payments.set('pay-1', {
      id: 'pay-1',
      clinicId: 'clinic-1',
      visitId: 'v1',
      amountPaise: rs(1500),
      method: 'cash',
      receivedDate: todayStr,
      notes: null,
      updatedAt: '',
    });
    const svc = createDashboardService(fake.repos);
    const result = await svc.todayWorklist('clinic-1', today);
    expect(result.visits[0].paymentState).toBe('collected_no_receipt');
    expect(result.collectedPaise).toBe(rs(1500));
    expect(result.outstandingPaise).toBe(0);
  });

  it('marks an invoiced visit with an explicit outstanding row as outstanding', async () => {
    fake.visits.set(
      'v1',
      baseVisit('v1', { visitDate: todayStr, actualBillPaise: rs(2000), invoiceId: 'inv-1' })
    );
    fake.invoicePayments.set('p1', {
      id: 'p1',
      clinicId: 'clinic-1',
      invoiceId: 'inv-1',
      status: 'outstanding',
      paidAt: null,
      updatedAt: '',
    });
    const svc = createDashboardService(fake.repos);
    const result = await svc.todayWorklist('clinic-1', today);
    expect(result.visits[0].paymentState).toBe('outstanding');
    expect(result.outstandingPaise).toBe(rs(2000));
  });

  it('attaches patient/therapist/service names and sorts by patient name', async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: todayStr, condition: 'Shoulder pain' }));
    const svc = createDashboardService(fake.repos);
    const result = await svc.todayWorklist('clinic-1', today);
    expect(result.visits[0]).toMatchObject({
      patientName: 'Test Patient',
      mrno: '1001',
      condition: 'Shoulder pain',
      therapistName: 'Prem',
      serviceName: 'Manual Therapy',
    });
  });

  it('is unfiltered by therapist when therapistId is omitted', async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: todayStr, therapistId: 'th-prem' }));
    fake.visits.set('v2', baseVisit('v2', { visitDate: todayStr, therapistId: 'th-other' }));
    const svc = createDashboardService(fake.repos);
    const result = await svc.todayWorklist('clinic-1', today);
    expect(result.visitCount).toBe(2);
  });

  it('scopes to only the given therapist when therapistId is passed', async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: todayStr, therapistId: 'th-prem' }));
    fake.visits.set('v2', baseVisit('v2', { visitDate: todayStr, therapistId: 'th-other' }));
    const svc = createDashboardService(fake.repos);
    const result = await svc.todayWorklist('clinic-1', today, 'th-prem');
    expect(result.visitCount).toBe(1);
    expect(result.visits[0].visitId).toBe('v1');
  });
});

describe('dashboardService.monthlyNewCounts', () => {
  let fake: ReturnType<typeof makeFakeRepos>;
  beforeEach(() => {
    fake = makeFakeRepos();
  });

  it('counts a package as new when its first session is this month', async () => {
    fake.visits.set(
      'v1',
      baseVisit('v1', { visitDate: '2026-06-05', packageGroupId: 'g1', packageTotal: 3 })
    );
    const svc = createDashboardService(fake.repos);
    const counts = await svc.monthlyNewCounts('clinic-1', new Date('2026-06-15'));
    expect(counts.newPackages).toBe(1);
  });

  it('does not count a package whose first session was an earlier month', async () => {
    fake.visits.set(
      'v1',
      baseVisit('v1', { visitDate: '2026-05-05', packageGroupId: 'g1', packageTotal: 3 })
    );
    fake.visits.set(
      'v2',
      baseVisit('v2', { visitDate: '2026-06-05', packageGroupId: 'g1', packageTotal: 3 })
    );
    const svc = createDashboardService(fake.repos);
    const counts = await svc.monthlyNewCounts('clinic-1', new Date('2026-06-15'));
    expect(counts.newPackages).toBe(0);
  });

  it('counts a patient as new when their first-ever visit is this month', async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: '2026-06-05' }));
    const svc = createDashboardService(fake.repos);
    const counts = await svc.monthlyNewCounts('clinic-1', new Date('2026-06-15'));
    expect(counts.newPatients).toBe(1);
  });

  it('does not count a returning patient whose first visit was an earlier month', async () => {
    fake.visits.set('v1', baseVisit('v1', { visitDate: '2026-05-20' }));
    fake.visits.set('v2', baseVisit('v2', { visitDate: '2026-06-05' }));
    const svc = createDashboardService(fake.repos);
    const counts = await svc.monthlyNewCounts('clinic-1', new Date('2026-06-15'));
    expect(counts.newPatients).toBe(0);
  });

  it('does not count a patient whose first visit was a LATER month as new for an earlier one', async () => {
    // Regression: monthStart used to have no upper bound, so querying an
    // earlier month (e.g. "last month") counted anyone new since then —
    // including patients who only actually showed up later.
    fake.visits.set('v1', baseVisit('v1', { visitDate: '2026-07-05' }));
    const svc = createDashboardService(fake.repos);
    const counts = await svc.monthlyNewCounts('clinic-1', new Date('2026-06-15'));
    expect(counts.newPatients).toBe(0);
  });

  it('does not count a package whose first session was a LATER month as new for an earlier one', async () => {
    fake.visits.set(
      'v1',
      baseVisit('v1', { visitDate: '2026-07-05', packageGroupId: 'g1', packageTotal: 3 })
    );
    const svc = createDashboardService(fake.repos);
    const counts = await svc.monthlyNewCounts('clinic-1', new Date('2026-06-15'));
    expect(counts.newPackages).toBe(0);
  });

  it('scopes both counts to just one therapist when therapistId is passed', async () => {
    fake.visits.set(
      'v1',
      baseVisit('v1', { visitDate: '2026-06-05', therapistId: 'th-prem', patientId: 'p1' })
    );
    fake.visits.set(
      'v2',
      baseVisit('v2', {
        visitDate: '2026-06-06',
        therapistId: 'th-other',
        patientId: 'p2',
        packageGroupId: 'g1',
        packageTotal: 3,
      })
    );
    const svc = createDashboardService(fake.repos);
    const counts = await svc.monthlyNewCounts('clinic-1', new Date('2026-06-15'), 'th-prem');
    expect(counts.newPatients).toBe(1);
    expect(counts.newPackages).toBe(0);
  });

  it('owes only what is left after partial payments, and totals the remaining', async () => {
    fake.invoices.set('inv-1', baseInvoice('inv-1', { totalPaise: rs(1500) }));
    fake.invoicePayments.set('p1', { id: 'p1', clinicId: 'clinic-1', invoiceId: 'inv-1', status: 'outstanding', paidAt: null, updatedAt: '' });
    fake.visits.set('v1', baseVisit('v1', { invoiceId: 'inv-1', actualBillPaise: rs(1500) }));
    fake.payments.set('pay-1', { id: 'pay-1', clinicId: 'clinic-1', visitId: 'v1', amountPaise: rs(600), method: 'cash', receivedDate: '2026-06-01', notes: null, updatedAt: '' });
    const summary = await createDashboardService(fake.repos).outstandingInvoices('clinic-1');
    expect(summary.rows[0]).toMatchObject({ totalPaise: rs(1500), paidPaise: rs(600), remainingPaise: rs(900) });
    expect(summary.totalPaise).toBe(rs(900));
  });

  it('does not list an invoice that payments already cover in full, even if still flagged outstanding', async () => {
    fake.invoices.set('inv-1', baseInvoice('inv-1', { totalPaise: rs(1000) }));
    fake.invoicePayments.set('p1', { id: 'p1', clinicId: 'clinic-1', invoiceId: 'inv-1', status: 'outstanding', paidAt: null, updatedAt: '' });
    fake.visits.set('v1', baseVisit('v1', { invoiceId: 'inv-1', actualBillPaise: rs(1000) }));
    fake.payments.set('pay-1', { id: 'pay-1', clinicId: 'clinic-1', visitId: 'v1', amountPaise: rs(1000), method: 'cash', receivedDate: '2026-06-01', notes: null, updatedAt: '' });
    const summary = await createDashboardService(fake.repos).outstandingInvoices('clinic-1');
    expect(summary.rows).toEqual([]);
    expect(summary.totalPaise).toBe(0);
  });
});

describe('dashboardService.serviceUsageCounts', () => {
  it('counts service lines, falls back to the visit service for legacy visits, ignores deleted lines', async () => {
    const fake = makeFakeRepos();
    const today = new Date();
    const d = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    fake.visits.set('v1', baseVisit('v1', { visitDate: d }));
    fake.visits.set('v2', baseVisit('v2', { visitDate: d }));
    fake.visits.set('v3', baseVisit('v3', { visitDate: d, serviceCatalogId: 'svc-legacy' }));
    const items = [
      { id: 'l1', visitId: 'v1', serviceCatalogId: 'svc-a', deleted: false },
      { id: 'l2', visitId: 'v1', serviceCatalogId: 'svc-b', deleted: false },
      { id: 'l3', visitId: 'v2', serviceCatalogId: 'svc-a', deleted: false },
      { id: 'l4', visitId: 'v2', serviceCatalogId: 'svc-b', deleted: true },
    ];
    (fake.repos as unknown as { visitItems: unknown }).visitItems = {
      listByVisitIds: async (ids: string[]) => items.filter((i) => ids.includes(i.visitId)),
      listByClinic: async () => [],
      bulkPut: async () => {},
    };
    const rows = await createDashboardService(fake.repos).serviceUsageCounts('clinic-1');
    expect(rows).toEqual([
      { serviceId: 'svc-a', count: 2 },
      { serviceId: 'svc-b', count: 1 },
      { serviceId: 'svc-legacy', count: 1 },
    ]);
  });
});
