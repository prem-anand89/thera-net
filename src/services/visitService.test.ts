import { beforeEach, describe, expect, it } from 'vitest';
import { createVisitService } from './visitService';
import { createReportService } from './reportService';
import { createPatientService } from './patientService';
import type { Repos, VisitFilter } from '@/repositories/types';
import type { CatalogItem, Clinic, Patient, Therapist, Visit, VisitCredit, VisitItem } from '@/domain/types';
import { rupeesToPaise as rs } from '@/domain/money';
import { sharesAreOutdated } from '@/features/visits/shareEdit';

// In-memory Repos double — services never touch Dexie or Supabase directly,
// which is exactly what makes them testable (and the backend swappable).
function makeFakeRepos(clinicOverrides: Partial<Clinic> = {}) {
  const clinic: Clinic = {
    id: 'clinic-1',
    name: 'Beyond Mechanics',
    slotDurationMinutes: clinicOverrides.slotDurationMinutes ?? 30,
    address: null,
    phone: null,
    email: null,
    gstNo: null,
    logoPath: null,
    partnerHospitalName: 'City Hospital',
    partnerHospitalLogoPath: null,
    hasPartner: true,
    invoicePrefix: 'BM',
    clinicSplitPct: 75,
    taxPct: 10,
    tdsBasis: 'gross_bill',
    fyStartMonth: 4,
    updatedAt: '',
    ...clinicOverrides,
  };
  const therapists: Therapist[] = [
    { id: 'th-prem', clinicId: 'clinic-1', name: 'Prem', active: true, updatedAt: '' },
    { id: 'th-aish', clinicId: 'clinic-1', name: 'Aishwarya', active: true, updatedAt: '' },
    { id: 'th-ravi', clinicId: 'clinic-1', name: 'Ravi', active: true, updatedAt: '' },
    { id: 'th-away', clinicId: 'clinic-2', name: 'Elsewhere', active: true, updatedAt: '' },
  ];
  const catalog: CatalogItem[] = [
    {
      id: 'svc-physio3',
      clinicId: 'clinic-1',
      category: 'Physiotherapy',
      name: 'Physiotherapy 3 Days',
      sessionCount: 3,
      basePricePaise: rs(2200),
      active: true,
      updatedAt: '',
    },
    {
      id: 'svc-consult',
      clinicId: 'clinic-1',
      category: 'Consultation',
      name: 'Consultation',
      sessionCount: 1,
      basePricePaise: rs(800),
      active: true,
      updatedAt: '',
    },
    {
      id: 'svc-physio5',
      clinicId: 'clinic-1',
      category: 'Physiotherapy',
      name: 'Physiotherapy 5 Days',
      sessionCount: 5,
      basePricePaise: rs(3500),
      active: true,
      updatedAt: '',
    },
    {
      id: 'svc-taping',
      clinicId: 'clinic-1',
      category: 'Add-on',
      name: 'Taping',
      sessionCount: 1,
      basePricePaise: rs(500),
      durationMinutes: 20,
      active: true,
      updatedAt: '',
    },
  ];
  const patients = new Map<string, Patient>();
  const visits = new Map<string, Visit>();
  const items = new Map<string, VisitItem>();
  const credits = new Map<string, VisitCredit>();
  // Every row write, in the order it was queued: `${table}:${id}`.
  const writes: string[] = [];
  const liveOf = <T extends { visitId: string; deleted: boolean }>(m: Map<string, T>, ids: string[]) =>
    [...m.values()].filter((r) => ids.includes(r.visitId) && !r.deleted);

  const repos: Repos = {
    clinics: {
      get: async (id) => (id === clinic.id ? clinic : undefined),
      list: async () => [clinic],
      put: async (c) => void Object.assign(clinic, c),
      putLocal: async () => {},
    },
    therapists: {
      list: async (clinicId) => therapists.filter((t) => t.clinicId === clinicId),
      put: async () => {},
      removeLocal: async () => {},
    },
    catalog: {
      list: async () => catalog,
      get: async (id) => catalog.find((c) => c.id === id),
      put: async () => {},
      bulkPut: async () => {},
      removeLocal: async () => {},
    },
    noReturnReasonCatalog: {
      list: async () => [],
      get: async () => undefined,
      put: async () => {},
    },
    referringSourceCatalog: {
      list: async () => [],
      get: async () => undefined,
      put: async () => {},
    },
    treatmentCatalog: { list: async () => [], get: async () => undefined, put: async () => {} },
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
            (!f.therapistId || v.therapistId === f.therapistId) &&
            (!f.patientId || v.patientId === f.patientId)
        ),
      listByIds: async (ids) => ids.map((id) => visits.get(id)!).filter(Boolean),
      listByPackageGroup: async (gid) =>
        [...visits.values()].filter((v) => v.packageGroupId === gid && !v.deleted),
      listByInvoiceId: async (invId) =>
        [...visits.values()].filter((v) => v.invoiceId === invId && !v.deleted),
      countByService: async (serviceCatalogId) =>
        [...visits.values()].filter((v) => v.serviceCatalogId === serviceCatalogId).length,
      put: async (v) => {
        visits.set(v.id, v);
        writes.push(`visits:${v.id}`);
      },
      putWithChildren: async (v, its, crs, opts) => {
        const putItems = () =>
          its.forEach((i) => {
            items.set(i.id, i);
            writes.push(`visit_items:${i.id}`);
          });
        if (opts?.itemsFirst) putItems();
        visits.set(v.id, v);
        writes.push(`visits:${v.id}`);
        if (!opts?.itemsFirst) putItems();
        crs.forEach((c) => {
          credits.set(c.id, c);
          writes.push(`visit_credits:${c.id}`);
        });
      },
      softDelete: async (id) => {
        const v = visits.get(id);
        if (v) visits.set(id, { ...v, deleted: true });
      },
      markInvoiced: async () => {},
      markUninvoiced: async () => {},
    },
    admissions: { get: async () => undefined, listByClinic: async () => [], listByPatient: async () => [], listOpen: async () => [], put: async () => {} },
    visitItems: {
      listByVisitIds: async (ids) => liveOf(items, ids),
      listByClinic: async () => [],
      listByClinicIncludingDeleted: async () => [...items.values()],
      bulkPut: async (rows) => rows.forEach((r) => items.set(r.id, r)),
    },
    visitCredits: {
      listByVisitIds: async (ids) => liveOf(credits, ids),
      listByClinic: async () => [],
      listByClinicIncludingDeleted: async () => [...credits.values()],
      bulkPut: async (rows) => rows.forEach((r) => credits.set(r.id, r)),
    },
    invoices: {
      get: async () => undefined,
      list: async () => [],
      putLocal: async () => {},
    },
    invoicePayments: {
      getByInvoiceId: async () => undefined,
      list: async () => [],
      put: async () => {},
      putLocal: async () => {},
    },
    payments: {
      get: async () => undefined,
      list: async () => [],
      listByDate: async () => [],
      listByVisit: async () => [],
      listByAdvanceId: async () => [],
      put: async () => {},
      delete: async () => {},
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
      get: async () => undefined,
      listByPatient: async () => [],
      listByClinic: async () => [],
      getOpenDraft: async () => undefined,
      listByEnrollment: async () => [],
      getByVisitId: async () => undefined,
      put: async () => {},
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
  return { repos, visits, items, credits, writes, catalog };
}

describe('visitService.create', () => {
  let fake: ReturnType<typeof makeFakeRepos>;
  beforeEach(() => {
    fake = makeFakeRepos();
  });

  const base = {
    clinicId: 'clinic-1',
    patientId: 'pat-1',
    therapistId: 'th-prem',
    visitDate: '2026-05-04',
    serviceCatalogId: 'svc-physio3',
  };

  it('autofills the catalog price and snapshots rates + splits', async () => {
    const v = await createVisitService(fake.repos).create(base);
    expect(v.catalogPricePaise).toBe(rs(2200));
    expect(v.actualBillPaise).toBe(rs(2200));
    expect(v.adjustmentPaise).toBe(0);
    expect(v.clinicSplitPct).toBe(75);
    expect(v.tdsBasis).toBe('gross_bill');
    expect(v.postTaxPaise).toBe(rs(1485)); // matches charges sheet SELF SHARE
    expect(v.tdsPaise).toBe(rs(220)); // 10% of the ₹2200 gross
    expect(v.clinicSharePaise).toBe(rs(1705)); // postTaxPaise + tdsPaise (75% of the ₹1980 post-tax remainder, plus the TDS)
    // 3-day package auto-tracks sessions
    expect(v.sessionIndex).toBe(1);
    expect(v.packageTotal).toBe(3);
    expect(v.packageGroupId).toBeTruthy();
  });

  it('a session on a stay is an Inpatient visit; Inpatient without a stay, or on another patient\'s stay, is refused', async () => {
    const stay = { id: 'stay-1', clinicId: 'clinic-1', patientId: 'pat-1', deleted: false } as unknown as import('@/domain/types').Admission;
    (fake.repos.admissions as unknown as { get: (id: string) => Promise<unknown> }).get = async (id) => (id === 'stay-1' ? stay : undefined);
    const svc = createVisitService(fake.repos);

    const v = await svc.create({ ...base, admissionId: 'stay-1' });
    expect(v.location).toBe('ward');
    expect(v.admissionId).toBe('stay-1');

    await expect(svc.create({ ...base, location: 'ward' })).rejects.toThrow(/must belong to an admission/);
    await expect(svc.create({ ...base, patientId: 'pat-2', admissionId: 'stay-1' })).rejects.toThrow(/same patient/);
    await expect(svc.create({ ...base, admissionId: 'missing' })).rejects.toThrow(/same patient/);
    expect((await svc.create(base)).admissionId).toBeUndefined();

    // A closed stay takes no later sessions, and none before it began.
    Object.assign(stay, { admittedOn: '2026-05-02', dischargedOn: '2026-05-06' });
    await expect(svc.create({ ...base, admissionId: 'stay-1', visitDate: '2026-05-07' })).rejects.toThrow(/closed/);
    await expect(svc.create({ ...base, admissionId: 'stay-1', visitDate: '2026-05-01' })).rejects.toThrow(/before the stay began/);
    await expect(svc.create({ ...base, admissionId: 'stay-1', visitDate: '2026-05-04' })).resolves.toBeTruthy();
  });

  it('copies the validity days onto each session; a catalog edit leaves a held package alone', async () => {
    const svc = createVisitService(fake.repos);
    const cat = fake.catalog.find((c) => c.id === 'svc-physio3')!;
    cat.validityDays = 30;
    const first = await svc.create(base);
    expect(first.packageValidityDays).toBe(30);

    cat.validityDays = 90;
    const second = await svc.create({
      clinicId: base.clinicId,
      patientId: base.patientId,
      therapistId: base.therapistId,
      visitDate: '2026-05-06',
      lines: [
        {
          serviceCatalogId: 'svc-physio3',
          packageContinuation: { packageGroupId: first.packageGroupId!, sessionIndex: 2, packageTotal: 3 },
        },
      ],
    });
    expect(second.packageValidityDays).toBe(30);

    // A new purchase takes the catalog's current value; blank means none; a one-visit service has none.
    expect((await svc.create(base)).packageValidityDays).toBe(90);
    cat.validityDays = null;
    expect((await svc.create(base)).packageValidityDays).toBeNull();
    expect((await svc.create({ ...base, serviceCatalogId: 'svc-consult' })).packageValidityDays).toBeNull();
  });

  it('requires a reason for any price override, and records the variance', async () => {
    const svc = createVisitService(fake.repos);
    await expect(svc.create({ ...base, actualBillPaise: rs(2000) })).rejects.toThrow(/reason/);

    const v = await svc.create({
      ...base,
      actualBillPaise: rs(2000),
      adjustmentReason: 'loyalty discount',
    });
    expect(v.catalogPricePaise).toBe(rs(2200)); // catalog stays clean
    expect(v.adjustmentPaise).toBe(rs(-200));
    expect(v.adjustmentReason).toBe('loyalty discount');
  });

  it('treats ₹0 continuation sessions as normal data, not a discount', async () => {
    const svc = createVisitService(fake.repos);
    const first = await svc.create(base);
    const second = await svc.create({
      ...base,
      visitDate: '2026-05-06',
      therapistId: 'th-aish', // therapist may change mid-package
      isContinuation: true,
      sessionIndex: 2,
      packageTotal: 3,
      packageGroupId: first.packageGroupId,
    });
    expect(second.actualBillPaise).toBe(0);
    expect(second.adjustmentPaise).toBe(0);
    expect(second.clinicSharePaise).toBe(0);
    expect(second.packageGroupId).toBe(first.packageGroupId);
  });

  it('freezes billing once a visit is invoiced', async () => {
    const svc = createVisitService(fake.repos);
    const v = await svc.create(base);
    fake.visits.set(v.id, { ...v, invoiceId: 'inv-1' });
    await expect(svc.updateBilling(v.id, { actualBillPaise: rs(100) })).rejects.toThrow(/frozen/);
  });

  it('freezes therapist reassignment and the visit date once invoiced too', async () => {
    const svc = createVisitService(fake.repos);
    const v = await svc.create(base);
    fake.visits.set(v.id, { ...v, invoiceId: 'inv-1' });
    await expect(svc.updateBilling(v.id, { therapistId: 'th-aish' })).rejects.toThrow(/frozen/);
    await expect(svc.updateBilling(v.id, { visitDate: '2026-05-10' })).rejects.toThrow(/frozen/);
  });

  it('still allows condition/treatmentNotes edits on an invoiced visit -- only billing is frozen', async () => {
    const svc = createVisitService(fake.repos);
    const v = await svc.create(base);
    fake.visits.set(v.id, { ...v, invoiceId: 'inv-1' });
    const updated = await svc.updateBilling(v.id, {
      condition: 'Cervical radiculopathy',
      treatmentNotes: 'Manual therapy, cervical traction',
    });
    expect(updated.condition).toBe('Cervical radiculopathy');
    expect(updated.treatmentNotes).toBe('Manual therapy, cervical traction');
    expect(updated.actualBillPaise).toBe(v.actualBillPaise); // billing itself untouched
  });

  it('recomputes splits with the ORIGINAL rate snapshot on edit', async () => {
    const svc = createVisitService(fake.repos);
    const v = await svc.create(base);
    // Simulate a later renegotiation by editing the visit after clinic rates
    // would have changed — the visit's own snapshot (75/10) must be used.
    const updated = await svc.updateBilling(v.id, {
      actualBillPaise: rs(2000),
      adjustmentReason: 'hardship case',
    });
    expect(updated.postTaxPaise).toBe(rs(1350)); // 2000 × 0.675
  });

  it('degenerates the split for a clinic with no billing partner', async () => {
    const simpleFake = makeFakeRepos({ hasPartner: false });
    const v = await createVisitService(simpleFake.repos).create(base);
    // Whole bill is the clinic's; no tax withheld; snapshots stored as 100/0.
    expect(v.clinicSplitPct).toBe(100);
    expect(v.taxPct).toBe(0);
    expect(v.clinicSharePaise).toBe(v.actualBillPaise);
    expect(v.postTaxPaise).toBe(v.actualBillPaise);
    expect(v.tdsPaise).toBe(0);
    expect(v.partnerSharePaise).toBe(0);
  });

  it('leaves clinicalStatus unset when the clinic has not opted into clinical docs', async () => {
    const v = await createVisitService(fake.repos).create(base);
    expect(v.clinicalStatus).toBeUndefined();
  });

  it('flags a fresh visit as pending documentation when the clinic has opted in', async () => {
    const docsFake = makeFakeRepos({ clinicalDocsEnabled: true });
    const v = await createVisitService(docsFake.repos).create(base);
    expect(v.clinicalStatus).toBe('pending');
  });
});

describe('reportService.monthly', () => {
  it('rolls up per therapist with unique patient counts', async () => {
    const fake = makeFakeRepos();
    const svc = createVisitService(fake.repos);
    const mk = (patientId: string, therapistId: string, bill: number, date = '2026-05-10') =>
      svc.create({
        clinicId: 'clinic-1',
        patientId,
        therapistId,
        visitDate: date,
        serviceCatalogId: 'svc-consult',
        actualBillPaise: rs(bill),
        adjustmentReason: bill !== 800 ? 'test variance' : undefined,
      });

    await mk('p1', 'th-prem', 800);
    await mk('p1', 'th-prem', 800, '2026-05-12'); // same patient, second visit
    await mk('p2', 'th-aish', 800);
    await mk('p3', 'th-prem', 800, '2026-06-01'); // next month — excluded

    const report = await createReportService(fake.repos).monthly('clinic-1', {
      year: 2026,
      month: 5,
    });
    expect(report.total.billPaise).toBe(rs(2400));
    expect(report.total.visitCount).toBe(3);
    expect(report.total.uniquePatients).toBe(2); // p1 counted once
    const prem = report.rows.find((r) => r.therapistName === 'Prem')!;
    expect(prem.billPaise).toBe(rs(1600));
    expect(prem.uniquePatients).toBe(1);
    expect(prem.postTaxPaise).toBe(rs(1080)); // 2 × 540
  });
});

describe('visitService.setSplit', () => {
  let fake: ReturnType<typeof makeFakeRepos>;
  beforeEach(() => {
    fake = makeFakeRepos();
  });

  const base = {
    clinicId: 'clinic-1',
    patientId: 'p1',
    therapistId: 'th-prem',
    visitDate: '2026-05-10',
    serviceCatalogId: 'svc-physio3',
  };

  it('stores an assisting therapist and share', async () => {
    const svc = createVisitService(fake.repos);
    const v = await svc.create(base);
    const updated = await svc.setSplit(v.id, { sharedTherapistId: 'th-aish', sharedPct: 33.33 });
    expect(updated.sharedTherapistId).toBe('th-aish');
    expect(updated.sharedPct).toBe(33.33);
  });

  it('rejects splitting with the same (primary) therapist', async () => {
    const svc = createVisitService(fake.repos);
    const v = await svc.create(base);
    await expect(
      svc.setSplit(v.id, { sharedTherapistId: 'th-prem', sharedPct: 50 })
    ).rejects.toThrow(/different therapist/);
  });

  it('rejects an out-of-range percentage', async () => {
    const svc = createVisitService(fake.repos);
    const v = await svc.create(base);
    await expect(
      svc.setSplit(v.id, { sharedTherapistId: 'th-aish', sharedPct: 150 })
    ).rejects.toThrow(/between 0 and 100/);
  });

  it('refuses to split a ₹0 continuation session', async () => {
    const svc = createVisitService(fake.repos);
    const first = await svc.create(base);
    const zero = await svc.create({
      ...base,
      visitDate: '2026-05-12',
      isContinuation: true,
      sessionIndex: 2,
      packageTotal: 3,
      packageGroupId: first.packageGroupId,
    });
    await expect(
      svc.setSplit(zero.id, { sharedTherapistId: 'th-aish', sharedPct: 50 })
    ).rejects.toThrow(/no billed amount/);
  });

  it('clears both fields when the assistant is null', async () => {
    const svc = createVisitService(fake.repos);
    const v = await svc.create(base);
    await svc.setSplit(v.id, { sharedTherapistId: 'th-aish', sharedPct: 40 });
    const cleared = await svc.setSplit(v.id, { sharedTherapistId: null });
    expect(cleared.sharedTherapistId).toBeNull();
    expect(cleared.sharedPct).toBeNull();
  });

  it('allows setting a split on an already-invoiced visit', async () => {
    const svc = createVisitService(fake.repos);
    const v = await svc.create(base);
    fake.visits.set(v.id, { ...v, invoiceId: 'inv-1' });
    const updated = await svc.setSplit(v.id, { sharedTherapistId: 'th-aish', sharedPct: 25 });
    expect(updated.sharedTherapistId).toBe('th-aish');
  });
});

describe('visitService.recomputeUninvoicedSplits', () => {
  const base = {
    clinicId: 'clinic-1',
    patientId: 'p1',
    therapistId: 'th-prem',
    visitDate: '2026-05-10',
    serviceCatalogId: 'svc-physio3',
  };

  it("re-snapshots not-yet-invoiced visits to the clinic's current split, leaving invoiced ones alone", async () => {
    const fake = makeFakeRepos(); // clinicSplitPct: 75, taxPct: 10, tdsBasis: 'gross_bill'
    const svc = createVisitService(fake.repos);
    const open = await svc.create(base);
    const invoiced = await svc.create({ ...base, visitDate: '2026-05-11' });
    fake.visits.set(invoiced.id, { ...invoiced, invoiceId: 'inv-1' });

    // Renegotiate: clinic's split changes after both visits were logged.
    const clinic = await fake.repos.clinics.get('clinic-1');
    await fake.repos.clinics.put({ ...clinic!, clinicSplitPct: 60, taxPct: 5 });

    const result = await svc.recomputeUninvoicedSplits('clinic-1');
    expect(result.updated).toBe(1);

    const reopened = await fake.repos.visits.get(open.id);
    expect(reopened!.clinicSplitPct).toBe(60);
    expect(reopened!.taxPct).toBe(5);
    // gross_bill: 5% TDS off the ₹2200 bill first (₹110), then 60% of the
    // ₹2090 remainder (₹1254) — clinicSharePaise is that plus the TDS.
    expect(reopened!.tdsPaise).toBe(rs(110));
    expect(reopened!.postTaxPaise).toBe(rs(1254));
    expect(reopened!.clinicSharePaise).toBe(rs(1364));

    // Invoiced visit's billing stays exactly as it was billed.
    const stillInvoiced = await fake.repos.visits.get(invoiced.id);
    expect(stillInvoiced!.clinicSplitPct).toBe(75);
  });

  it('is a no-op when nothing needs updating', async () => {
    const fake = makeFakeRepos();
    const svc = createVisitService(fake.repos);
    await svc.create(base);
    const result = await svc.recomputeUninvoicedSplits('clinic-1');
    expect(result.updated).toBe(0);
  });

  it('the count Settings shows before saving is the number the recompute then updates', async () => {
    const fake = makeFakeRepos(); // clinicSplitPct: 75, taxPct: 10, tdsBasis: 'gross_bill'
    const svc = createVisitService(fake.repos);
    await svc.create(base);
    await svc.create({ ...base, visitDate: '2026-05-11' });
    const invoiced = await svc.create({ ...base, visitDate: '2026-05-12' });
    fake.visits.set(invoiced.id, { ...invoiced, invoiceId: 'inv-1' });
    const clinic = (await fake.repos.clinics.get('clinic-1'))!;
    const pending = { hasPartner: clinic.hasPartner, clinicSplitPct: 60, taxPct: 10, tdsBasis: clinic.tdsBasis };

    expect(await svc.countUninvoicedSplitChanges('clinic-1', { ...pending, clinicSplitPct: 75 })).toBe(0);
    const shown = await svc.countUninvoicedSplitChanges('clinic-1', pending);
    expect(shown).toBe(2);

    await fake.repos.clinics.put({ ...clinic, clinicSplitPct: 60 });
    expect((await svc.recomputeUninvoicedSplits('clinic-1')).updated).toBe(shown);
  });
});

describe('visitService: split rates by place', () => {
  const base = {
    clinicId: 'clinic-1',
    patientId: 'p1',
    therapistId: 'th-prem',
    visitDate: '2026-05-10',
    serviceCatalogId: 'svc-physio3',
  };

  it('a home visit takes the Home rule; an OP visit keeps the clinic rates', async () => {
    const fake = makeFakeRepos(); // clinicSplitPct: 75, taxPct: 10, tdsBasis: 'gross_bill'
    const svc = createVisitService(fake.repos);
    const clinic = (await fake.repos.clinics.get('clinic-1'))!;
    await fake.repos.clinics.put({ ...clinic, placeSplits: { home: { mode: 'keep_all' } } });

    const home = await svc.create({ ...base, location: 'home' });
    expect(home.clinicSplitPct).toBe(100);
    expect(home.taxPct).toBe(0);
    expect(home.partnerSharePaise).toBe(0);
    expect(home.clinicSharePaise).toBe(home.actualBillPaise);

    const op = await svc.create({ ...base, visitDate: '2026-05-11' });
    expect(op.clinicSplitPct).toBe(75);
    expect(op.partnerSharePaise).toBeGreaterThan(0);
  });

  it('recompute and its count follow each visit\'s place', async () => {
    const fake = makeFakeRepos();
    const svc = createVisitService(fake.repos);
    await svc.create({ ...base, location: 'home' });
    await svc.create({ ...base, visitDate: '2026-05-11' });
    const clinic = (await fake.repos.clinics.get('clinic-1'))!;
    const pending = {
      hasPartner: clinic.hasPartner,
      clinicSplitPct: clinic.clinicSplitPct,
      taxPct: clinic.taxPct,
      tdsBasis: clinic.tdsBasis,
      placeSplits: { home: { mode: 'keep_all' as const } },
    };
    // Only the home visit changes; the OP one already matches the clinic rates.
    expect(await svc.countUninvoicedSplitChanges('clinic-1', pending)).toBe(1);
    await fake.repos.clinics.put({ ...clinic, placeSplits: pending.placeSplits });
    expect((await svc.recomputeUninvoicedSplits('clinic-1')).updated).toBe(1);
  });
});

describe('visitService: price by place', () => {
  const base = { clinicId: 'clinic-1', patientId: 'p1', therapistId: 'th-prem', visitDate: '2026-05-10' };

  it('a new line takes the place price (null = OP price, 0 = free); a package too, at the place it is bought', async () => {
    const fake = makeFakeRepos();
    const svc = createVisitService(fake.repos);
    const consult = fake.catalog.find((c) => c.id === 'svc-consult')!;
    consult.homePricePaise = rs(1200);
    consult.wardPricePaise = 0;
    fake.catalog.find((c) => c.id === 'svc-physio3')!.homePricePaise = rs(9999);

    const home = await svc.create({ ...base, location: 'home', lines: [{ serviceCatalogId: 'svc-consult' }] });
    expect(home.catalogPricePaise).toBe(rs(1200));
    const op = await svc.create({ ...base, visitDate: '2026-05-11', lines: [{ serviceCatalogId: 'svc-consult' }] });
    expect(op.catalogPricePaise).toBe(rs(800));
    const pkg = await svc.create({ ...base, visitDate: '2026-05-12', location: 'home', serviceCatalogId: 'svc-physio3' });
    expect(pkg.catalogPricePaise).toBe(rs(9999));
    const opPkg = await svc.create({ ...base, visitDate: '2026-05-14', serviceCatalogId: 'svc-physio3' });
    expect(opPkg.catalogPricePaise).toBe(rs(2200));

    consult.homePricePaise = null;
    const sameAsOp = await svc.create({ ...base, visitDate: '2026-05-13', location: 'home', lines: [{ serviceCatalogId: 'svc-consult' }] });
    expect(sameAsOp.catalogPricePaise).toBe(rs(800));
  });

  it('a line added while editing a home visit takes the home price; the saved line keeps its snapshot', async () => {
    const fake = makeFakeRepos();
    const svc = createVisitService(fake.repos);
    const consult = fake.catalog.find((c) => c.id === 'svc-consult')!;
    const v = await svc.create({ ...base, location: 'home', lines: [{ serviceCatalogId: 'svc-consult' }] });
    expect(v.catalogPricePaise).toBe(rs(800));
    consult.homePricePaise = rs(1200);
    const { visit } = await svc.updateLines(v.id, [{ serviceCatalogId: 'svc-consult' }, { serviceCatalogId: 'svc-consult' }]);
    expect(visit.catalogPricePaise).toBe(rs(800) + rs(1200));
  });

  it('a saved one-visit line keeps its price when the place price later becomes ₹0 (and back)', async () => {
    const fake = makeFakeRepos();
    const svc = createVisitService(fake.repos);
    const consult = fake.catalog.find((c) => c.id === 'svc-consult')!;
    const v = await svc.create({ ...base, location: 'home', lines: [{ serviceCatalogId: 'svc-consult' }] });
    consult.homePricePaise = 0;
    const { visit } = await svc.updateLines(v.id, [{ serviceCatalogId: 'svc-consult', assistingTherapistId: 'th-aish' }], { actualBillPaise: rs(800) });
    expect(visit.catalogPricePaise).toBe(rs(800));
    expect(visit.adjustmentPaise).toBe(0);

    const free = await svc.create({ ...base, visitDate: '2026-05-12', location: 'home', lines: [{ serviceCatalogId: 'svc-consult' }] });
    expect(free.catalogPricePaise).toBe(0);
    consult.homePricePaise = rs(500);
    const after = await svc.updateLines(free.id, [{ serviceCatalogId: 'svc-consult', assistingTherapistId: 'th-aish' }], { actualBillPaise: 0 });
    expect(after.visit.catalogPricePaise).toBe(0);
  });
});

describe('visitService: a package stays in its place', () => {
  it('an OP package cannot be continued at home (and the error says so)', async () => {
    const fake = makeFakeRepos();
    const svc = createVisitService(fake.repos);
    const base = { clinicId: 'clinic-1', patientId: 'p1', therapistId: 'th-prem', visitDate: '2026-05-10' };
    const op = await svc.create({ ...base, serviceCatalogId: 'svc-physio3' });
    const next = {
      ...base,
      visitDate: '2026-05-11',
      lines: [{ serviceCatalogId: 'svc-physio3', packageContinuation: { packageGroupId: op.packageGroupId!, sessionIndex: 2, packageTotal: 3 } }],
    };
    await expect(svc.create({ ...next, location: 'home' })).rejects.toThrow(/bought for OP, so it can't be continued at Home/);
    const same = await svc.create(next);
    expect(same.packageGroupId).toBe(op.packageGroupId);
  });
});

describe('patientService MRNO fallback', () => {
  it('uses the typed hospital MRNO when given, generates W-prefixed sequential otherwise', async () => {
    const fake = makeFakeRepos();
    const svc = createPatientService(fake.repos);
    const hospital = await svc.create({ clinicId: 'clinic-1', mrno: 'HV12345', name: 'Asha' });
    expect(hospital.mrno).toBe('HV12345');
    expect(hospital.mrnoSource).toBe('hospital');

    const walkIn = await svc.create({ clinicId: 'clinic-1', name: 'Ravi' });
    const yy = String(new Date().getFullYear()).slice(2);
    expect(walkIn.mrno).toBe(`W${yy}-0001`);
    expect(walkIn.mrnoSource).toBe('auto');

    await expect(
      svc.create({ clinicId: 'clinic-1', mrno: 'HV12345', name: 'Dup' })
    ).rejects.toThrow(/already exists/);
  });
});

describe('visitService: lines and shares', () => {
  let fake: ReturnType<typeof makeFakeRepos>;
  let svc: ReturnType<typeof createVisitService>;
  beforeEach(() => {
    fake = makeFakeRepos();
    svc = createVisitService(fake.repos);
  });

  const base = {
    clinicId: 'clinic-1',
    patientId: 'pat-1',
    therapistId: 'th-prem',
    visitDate: '2026-05-04',
  };
  const liveItems = (visitId: string) =>
    [...fake.items.values()].filter((i) => i.visitId === visitId && !i.deleted);
  const liveCredits = (visitId: string) =>
    [...fake.credits.values()].filter((c) => c.visitId === visitId && !c.deleted);
  const shareOf = (visitId: string, therapistId: string) =>
    liveCredits(visitId).find((c) => c.therapistId === therapistId)?.amountPaise;

  it('creates one line per service and auto shares', async () => {
    const v = await svc.create({
      ...base,
      lines: [
        { serviceCatalogId: 'svc-consult' },
        { serviceCatalogId: 'svc-taping', assistingTherapistId: 'th-aish' },
      ],
    });
    expect(v.serviceCatalogId).toBe('svc-consult');
    expect(v.catalogPricePaise).toBe(rs(1300));
    expect(v.actualBillPaise).toBe(rs(1300));
    expect(v.creditsMode).toBe('auto');
    const items = liveItems(v.id).sort((a, b) => a.position - b.position);
    expect(items.map((i) => [i.serviceName, i.pricePaise, i.assistingTherapistId, i.durationMinutes])).toEqual([
      ['Consultation', rs(800), null, null],
      ['Taping', rs(500), 'th-aish', 20],
    ]);
    expect(shareOf(v.id, 'th-prem')).toBe(rs(800));
    expect(shareOf(v.id, 'th-aish')).toBe(rs(500));
    // visit first, then lines, then shares
    const tables = fake.writes.map((w) => w.split(':')[0]);
    expect(tables).toEqual(['visits', 'visit_items', 'visit_items', 'visit_credits', 'visit_credits']);
  });

  it('continuation plus add-on keeps the package line at ₹0 and bills the add-on', async () => {
    const v = await svc.create({
      ...base,
      lines: [
        {
          serviceCatalogId: 'svc-physio3',
          packageContinuation: { packageGroupId: 'grp-1', sessionIndex: 2, packageTotal: 3 },
        },
        { serviceCatalogId: 'svc-taping' },
      ],
    });
    expect(v.actualBillPaise).toBe(rs(500));
    expect(v.packageGroupId).toBe('grp-1');
    expect(v.sessionIndex).toBe(2);
    expect(v.packageTotal).toBe(3);
    const pkg = liveItems(v.id).find((i) => i.isPackageLine)!;
    expect(pkg.pricePaise).toBe(0);
    expect(pkg.catalogPricePaise).toBe(rs(2200));
    expect(shareOf(v.id, 'th-prem')).toBe(rs(500));
  });

  describe('editing a package session (Edit visit from the saved screen)', () => {
    const last = { packageGroupId: 'grp-1', sessionIndex: 3, packageTotal: 3 };

    it('adding a service to the final session keeps the same visit, package and session number', async () => {
      const v = await svc.create({ ...base, lines: [{ serviceCatalogId: 'svc-physio3', packageContinuation: last }] });
      expect(v.actualBillPaise).toBe(0);
      const out = await svc.updateLines(v.id, [
        { serviceCatalogId: 'svc-physio3', packageContinuation: last },
        { serviceCatalogId: 'svc-taping' },
      ]);
      // Same row id (the sync upserts it, it is not a new visit), still session 3 of 3 in the same package.
      expect(out.visit.id).toBe(v.id);
      expect([out.visit.packageGroupId, out.visit.sessionIndex, out.visit.packageTotal]).toEqual(['grp-1', 3, 3]);
      expect(out.visit.actualBillPaise).toBe(rs(500));
      const pkg = liveItems(v.id).find((i) => i.isPackageLine)!;
      expect(pkg.pricePaise).toBe(0);
      expect(liveItems(v.id)).toHaveLength(2);
      expect(shareOf(v.id, 'th-prem')).toBe(rs(500));
    });

    it('removing the added service again returns the session to ₹0 and keeps the package', async () => {
      const v = await svc.create({
        ...base,
        lines: [{ serviceCatalogId: 'svc-physio3', packageContinuation: last }, { serviceCatalogId: 'svc-taping' }],
      });
      const out = await svc.updateLines(v.id, [{ serviceCatalogId: 'svc-physio3', packageContinuation: last }]);
      expect(out.visit.actualBillPaise).toBe(0);
      expect([out.visit.packageGroupId, out.visit.sessionIndex]).toEqual(['grp-1', 3]);
      expect(liveItems(v.id)).toHaveLength(1);
    });

    it('adding a service to the purchase session keeps its package group', async () => {
      const v = await svc.create({ ...base, lines: [{ serviceCatalogId: 'svc-physio3' }] });
      const out = await svc.updateLines(v.id, [{ serviceCatalogId: 'svc-physio3' }, { serviceCatalogId: 'svc-taping' }]);
      expect(out.visit.packageGroupId).toBe(v.packageGroupId);
      expect(out.visit.sessionIndex).toBe(1);
      expect(out.visit.actualBillPaise).toBe(v.actualBillPaise + rs(500));
    });
  });

  describe('sharing a package session with a helper', () => {
    const cont = { packageGroupId: 'grp-1', sessionIndex: 2, packageTotal: 3 };

    it('stores the helper and the percentage on the package line only', async () => {
      const v = await svc.create({
        ...base,
        lines: [{ serviceCatalogId: 'svc-physio3', packageContinuation: cont, sessionShare: { therapistId: 'th-aish', pct: 40 } }],
      });
      const pkg = liveItems(v.id).find((i) => i.isPackageLine)!;
      expect(pkg.sessionShareTherapistId).toBe('th-aish');
      expect(pkg.sessionSharePct).toBe(40);
    });

    it('a line with no helper carries neither column', async () => {
      const v = await svc.create({ ...base, lines: [{ serviceCatalogId: 'svc-physio3', packageContinuation: cont }] });
      const pkg = liveItems(v.id).find((i) => i.isPackageLine)!;
      expect('sessionShareTherapistId' in pkg).toBe(false);
    });

    it('refuses the one who did it as the helper, a bad percentage and a stranger', async () => {
      const make = (over: object, serviceCatalogId = 'svc-physio3') =>
        svc.create({
          ...base,
          lines: [{ serviceCatalogId, ...(serviceCatalogId === 'svc-physio3' ? { packageContinuation: cont } : {}), ...over }],
        });
      await expect(make({ sessionShare: { therapistId: 'th-prem', pct: 40 } })).rejects.toThrow(/did it/);
      await expect(make({ assistingTherapistId: 'th-aish', sessionShare: { therapistId: 'th-aish', pct: 40 } })).rejects.toThrow(/did it/);
      await expect(make({ sessionShare: { therapistId: 'th-aish', pct: 100 } })).rejects.toThrow(/1 to 99/);
      await expect(make({ sessionShare: { therapistId: 'th-away', pct: 40 } })).rejects.toThrow(/isn't part of this clinic/);
      await expect(make({ sessionShare: { therapistId: 'th-aish', pct: 2.5 } })).rejects.toThrow(/1 to 99/);
    });

    it('editing the lines can clear or change the helper', async () => {
      const v = await svc.create({
        ...base,
        lines: [{ serviceCatalogId: 'svc-physio3', packageContinuation: cont, sessionShare: { therapistId: 'th-aish', pct: 40 } }],
      });
      await svc.updateLines(v.id, [{ serviceCatalogId: 'svc-physio3', packageContinuation: cont, sessionShare: { therapistId: 'th-ravi', pct: 25 } }]);
      let pkg = liveItems(v.id).find((i) => i.isPackageLine)!;
      expect([pkg.sessionShareTherapistId, pkg.sessionSharePct]).toEqual(['th-ravi', 25]);
      await svc.updateLines(v.id, [{ serviceCatalogId: 'svc-physio3', packageContinuation: cont }]);
      pkg = liveItems(v.id).find((i) => i.isPackageLine)!;
      expect([pkg.sessionShareTherapistId, pkg.sessionSharePct]).toEqual([null, null]);
    });
  });

  describe('sharing a paid service', () => {
    it('stores the share on the line and splits the service between the two', async () => {
      const v = await svc.create({
        ...base,
        lines: [{ serviceCatalogId: 'svc-consult', sessionShare: { therapistId: 'th-aish', pct: 30 } }],
      });
      const line = liveItems(v.id)[0]!;
      expect([line.sessionShareTherapistId, line.sessionSharePct]).toEqual(['th-aish', 30]);
      const bill = v.actualBillPaise;
      expect(shareOf(v.id, 'th-aish')).toBe(Math.round((bill * 0.3) / 100) * 100);
      expect((shareOf(v.id, 'th-prem') ?? 0) + (shareOf(v.id, 'th-aish') ?? 0)).toBe(bill);
    });

    it('refuses sharing with the one who did it', async () => {
      await expect(
        svc.create({ ...base, lines: [{ serviceCatalogId: 'svc-consult', sessionShare: { therapistId: 'th-prem', pct: 30 } }] })
      ).rejects.toThrow(/did it/);
    });
  });

  it('refuses a package group that belongs to another patient', async () => {
    const first = await svc.create({ ...base, patientId: 'pat-other', lines: [{ serviceCatalogId: 'svc-physio3' }] });
    await expect(
      svc.create({
        ...base,
        lines: [
          {
            serviceCatalogId: 'svc-physio3',
            packageContinuation: { packageGroupId: first.packageGroupId!, sessionIndex: 2, packageTotal: 3 },
          },
        ],
      })
    ).rejects.toThrow('That package belongs to another patient.');
  });

  it('rejects a second package line', async () => {
    await expect(
      svc.create({
        ...base,
        lines: [{ serviceCatalogId: 'svc-physio3' }, { serviceCatalogId: 'svc-physio5' }],
      })
    ).rejects.toThrow('Only one package per visit.');
    expect(fake.writes).toEqual([]);
  });

  it('rejects an assistant equal to the primary, or from another clinic', async () => {
    await expect(
      svc.create({
        ...base,
        lines: [{ serviceCatalogId: 'svc-taping', assistingTherapistId: 'th-prem' }],
      })
    ).rejects.toThrow("The assisting therapist must be someone other than the visit's therapist.");
    await expect(
      svc.create({
        ...base,
        lines: [{ serviceCatalogId: 'svc-taping', assistingTherapistId: 'th-away' }],
      })
    ).rejects.toThrow(/isn't part of this clinic/);
  });

  it('old single-service input still creates one line', async () => {
    const v = await svc.create({ ...base, serviceCatalogId: 'svc-physio3' });
    const items = liveItems(v.id);
    expect(items).toHaveLength(1);
    expect(items[0].isPackageLine).toBe(true);
    expect(items[0].pricePaise).toBe(rs(2200));
    expect(v.packageTotal).toBe(3);
    expect(shareOf(v.id, 'th-prem')).toBe(rs(2200));
  });

  it('a clinic with the therapist split off gets one primary share equal to the bill', async () => {
    const off = makeFakeRepos({ enableTherapistSplit: false });
    const v = await createVisitService(off.repos).create({
      ...base,
      lines: [{ serviceCatalogId: 'svc-consult' }, { serviceCatalogId: 'svc-taping', assistingTherapistId: 'th-aish' }],
    });
    const rows = [...off.credits.values()];
    expect(rows).toHaveLength(1);
    expect([rows[0].therapistId, rows[0].amountPaise]).toEqual(['th-prem', v.actualBillPaise]);
  });

  it('changing the primary to the tagged assistant clears that tag, queued before the visit row', async () => {
    const v = await svc.create({
      ...base,
      lines: [{ serviceCatalogId: 'svc-consult' }, { serviceCatalogId: 'svc-taping', assistingTherapistId: 'th-aish' }],
    });
    fake.writes.length = 0;
    const out = await svc.updateBilling(v.id, { therapistId: 'th-aish' });
    expect(out.sharesOutdated).toBe(false);
    const taping = liveItems(v.id).find((i) => i.serviceCatalogId === 'svc-taping')!;
    expect(taping.assistingTherapistId).toBeNull();
    expect(fake.writes[0]).toBe(`visit_items:${taping.id}`);
    expect(fake.writes[1]).toBe(`visits:${v.id}`);
    // everything now delivered by the new primary
    expect(liveCredits(v.id).map((c) => [c.therapistId, c.amountPaise])).toEqual([['th-aish', rs(1300)]]);
  });

  it('a bill change rewrites auto shares to the new bill', async () => {
    const v = await svc.create({
      ...base,
      lines: [{ serviceCatalogId: 'svc-consult' }, { serviceCatalogId: 'svc-taping', assistingTherapistId: 'th-aish' }],
    });
    await svc.updateBilling(v.id, { actualBillPaise: rs(1000), adjustmentReason: 'discount' });
    const total = liveCredits(v.id).reduce((s, c) => s + c.amountPaise, 0);
    expect(total).toBe(rs(1000));
  });

  it('invoiced visit refuses line changes but accepts shares', async () => {
    const v = await svc.create({
      ...base,
      lines: [{ serviceCatalogId: 'svc-consult' }, { serviceCatalogId: 'svc-taping' }],
    });
    fake.visits.set(v.id, { ...v, invoiceId: 'inv-1' });
    await expect(svc.updateLines(v.id, [{ serviceCatalogId: 'svc-consult' }])).rejects.toThrow(
      'This visit is on an invoice; its services are frozen.'
    );
    const out = await svc.setShares(v.id, [
      { therapistId: 'th-prem', amountPaise: rs(1000) },
      { therapistId: 'th-aish', amountPaise: rs(300) },
    ]);
    expect(out.creditsMode).toBe('manual');
    expect(shareOf(v.id, 'th-aish')).toBe(rs(300));
  });

  it('saving unchanged shares after a line edit confirms them and clears the services-changed prompt', async () => {
    const v = await svc.create({
      ...base,
      lines: [{ serviceCatalogId: 'svc-consult' }, { serviceCatalogId: 'svc-taping', assistingTherapistId: 'th-aish' }],
    });
    await svc.setShares(v.id, [
      { therapistId: 'th-prem', amountPaise: rs(1000) },
      { therapistId: 'th-aish', amountPaise: rs(300) },
    ]);
    // a line is edited afterwards (manual shares stay), landing in the same millisecond as anything else
    const line = liveItems(v.id)[0];
    const stamp = new Date(Date.now() + 5000).toISOString();
    fake.items.set(line.id, { ...line, updatedAt: stamp });
    const outdated = () =>
      sharesAreOutdated(fake.visits.get(v.id)!, liveItems(v.id), liveCredits(v.id));
    expect(outdated()).toBe(true);
    fake.writes.length = 0;
    await svc.setShares(v.id, [
      { therapistId: 'th-prem', amountPaise: rs(1000) },
      { therapistId: 'th-aish', amountPaise: rs(300) },
    ]);
    expect(fake.writes.filter((w) => w.startsWith('visit_credits:'))).toHaveLength(2);
    expect(outdated()).toBe(false);
  });

  it('setShares validates total, floors, membership and the primary row', async () => {
    const v = await svc.create({
      ...base,
      lines: [{ serviceCatalogId: 'svc-physio3' }, { serviceCatalogId: 'svc-taping', assistingTherapistId: 'th-aish' }],
    });
    // bill 2700; package line (2200) held by the primary
    const ok = [
      { therapistId: 'th-prem', amountPaise: rs(2300) },
      { therapistId: 'th-aish', amountPaise: rs(400) },
    ];
    await expect(svc.setShares(v.id, [ok[0]])).rejects.toThrow('The shares must add up to the bill.');
    await expect(
      svc.setShares(v.id, [
        { therapistId: 'th-prem', amountPaise: rs(2000) },
        { therapistId: 'th-aish', amountPaise: rs(700) },
      ])
    ).rejects.toThrow("A share can't be less than the package money it holds.");
    await expect(
      svc.setShares(v.id, [
        { therapistId: 'th-prem', amountPaise: rs(2800) },
        { therapistId: 'th-aish', amountPaise: rs(-100) },
      ])
    ).rejects.toThrow("A share can't be less than ₹0.");
    await expect(
      svc.setShares(v.id, [
        { therapistId: 'th-prem', amountPaise: rs(2300) },
        { therapistId: 'th-aish', amountPaise: rs(500) },
      ])
    ).rejects.toThrow("A share can't be more than the bill (less package money).");
    await expect(
      svc.setShares(v.id, [
        { therapistId: 'th-aish', amountPaise: rs(2700) },
      ])
    ).rejects.toThrow(/needs a share/);
    await expect(
      svc.setShares(v.id, [
        { therapistId: 'th-prem', amountPaise: rs(2300) },
        { therapistId: 'th-away', amountPaise: rs(400) },
      ])
    ).rejects.toThrow(/isn't part of this clinic/);
    await svc.setShares(v.id, ok);
    expect(shareOf(v.id, 'th-prem')).toBe(rs(2300));
  });

  it('manual shares survive a line change and report sharesOutdated', async () => {
    const v = await svc.create({
      ...base,
      lines: [{ serviceCatalogId: 'svc-consult' }, { serviceCatalogId: 'svc-taping' }],
    });
    await svc.setShares(v.id, [
      { therapistId: 'th-prem', amountPaise: rs(1000) },
      { therapistId: 'th-aish', amountPaise: rs(300) },
    ]);
    const out = await svc.updateLines(v.id, [
      { serviceCatalogId: 'svc-consult' },
      { serviceCatalogId: 'svc-taping', assistingTherapistId: 'th-ravi' },
    ]);
    expect(out.sharesOutdated).toBe(true);
    expect(shareOf(v.id, 'th-prem')).toBe(rs(1000));
    expect(shareOf(v.id, 'th-aish')).toBe(rs(300));
    expect(shareOf(v.id, 'th-ravi')).toBeUndefined();
  });

  it('updateLines in auto mode rewrites shares and writes only the rows that changed', async () => {
    const v = await svc.create({
      ...base,
      lines: [{ serviceCatalogId: 'svc-consult' }, { serviceCatalogId: 'svc-taping' }],
    });
    const [consult] = liveItems(v.id).sort((a, b) => a.position - b.position);
    fake.writes.length = 0;
    const out = await svc.updateLines(v.id, [
      { serviceCatalogId: 'svc-consult' },
      { serviceCatalogId: 'svc-taping', assistingTherapistId: 'th-aish' },
    ]);
    expect(out.sharesOutdated).toBe(false);
    expect(fake.writes.some((w) => w === `visit_items:${consult.id}`)).toBe(false);
    expect(shareOf(v.id, 'th-aish')).toBe(rs(500));
    expect(shareOf(v.id, 'th-prem')).toBe(rs(800));
  });

  it('replacing the package line queues the old one out before the new one in', async () => {
    const v = await svc.create({ ...base, lines: [{ serviceCatalogId: 'svc-physio3' }] });
    const oldPkg = liveItems(v.id)[0];
    fake.writes.length = 0;
    await svc.updateLines(v.id, [{ serviceCatalogId: 'svc-physio5' }]);
    const newPkg = liveItems(v.id)[0];
    expect(newPkg.id).not.toBe(oldPkg.id);
    expect(fake.items.get(oldPkg.id)!.deleted).toBe(true);
    expect(fake.writes.indexOf(`visit_items:${oldPkg.id}`)).toBeLessThan(
      fake.writes.indexOf(`visit_items:${newPkg.id}`)
    );
  });

  it('editing a line and a share on different rows never overwrite each other', async () => {
    const v = await svc.create({
      ...base,
      lines: [{ serviceCatalogId: 'svc-consult' }, { serviceCatalogId: 'svc-taping' }],
    });
    fake.writes.length = 0;
    await svc.setShares(v.id, [
      { therapistId: 'th-prem', amountPaise: rs(1000) },
      { therapistId: 'th-aish', amountPaise: rs(300) },
    ]);
    expect(fake.writes.some((w) => w.startsWith('visit_items:'))).toBe(false);

    const [first, second] = liveItems(v.id).sort((a, b) => a.position - b.position);
    fake.writes.length = 0;
    const out = await svc.updateLines(v.id, [
      { serviceCatalogId: 'svc-consult' },
      { serviceCatalogId: 'svc-taping', assistingTherapistId: 'th-ravi' },
    ]);
    expect(out.sharesOutdated).toBe(true);
    expect(fake.writes.some((w) => w.startsWith('visit_credits:'))).toBe(false);
    expect(fake.writes).not.toContain(`visit_items:${first.id}`);
    expect(fake.writes).toContain(`visit_items:${second.id}`);

    expect(liveItems(v.id).find((i) => i.id === second.id)!.assistingTherapistId).toBe('th-ravi');
    expect(shareOf(v.id, 'th-prem')).toBe(rs(1000));
    expect(shareOf(v.id, 'th-aish')).toBe(rs(300));
  });

  it('changing a service keeps the discount', async () => {
    const v = await svc.create({
      ...base,
      lines: [{ serviceCatalogId: 'svc-consult' }],
      actualBillPaise: rs(700),
      adjustmentReason: 'loyalty',
    });
    const out = await svc.updateLines(v.id, [{ serviceCatalogId: 'svc-consult' }, { serviceCatalogId: 'svc-taping' }]);
    expect(out.visit.actualBillPaise).toBe(rs(1200));
    expect(out.visit.adjustmentPaise).toBe(rs(-100));
    expect(out.visit.adjustmentReason).toBe('loyalty');
    // a bill that would go below zero clears it; an explicit bill wins
    const small = await svc.updateLines(v.id, [{ serviceCatalogId: 'svc-taping' }]);
    expect(small.visit.actualBillPaise).toBe(rs(400));
    const gone = await svc.create({ ...base, lines: [{ serviceCatalogId: 'svc-consult' }], actualBillPaise: rs(100), adjustmentReason: 'x' });
    const cleared = await svc.updateLines(gone.id, [{ serviceCatalogId: 'svc-taping' }]);
    expect(cleared.visit.actualBillPaise).toBe(rs(500));
    expect(cleared.visit.adjustmentPaise).toBe(0);
    expect(cleared.visit.adjustmentReason).toBeNull();
  });

  it('manual primary change moves the old primary share to a new primary with no row', async () => {
    const v = await svc.create({ ...base, lines: [{ serviceCatalogId: 'svc-consult' }] });
    await svc.setShares(v.id, [
      { therapistId: 'th-prem', amountPaise: rs(800) },
    ]);
    const out = await svc.updateBilling(v.id, { therapistId: 'th-ravi' });
    expect(out.sharesOutdated).toBe(true);
    expect(shareOf(v.id, 'th-ravi')).toBe(rs(800));
    expect(shareOf(v.id, 'th-prem')).toBeUndefined();
  });

  it('refuses to remove a package purchase while later sessions exist', async () => {
    const first = await svc.create({ ...base, lines: [{ serviceCatalogId: 'svc-physio3' }] });
    await svc.create({
      ...base,
      lines: [
        {
          serviceCatalogId: 'svc-physio3',
          packageContinuation: { packageGroupId: first.packageGroupId!, sessionIndex: 2, packageTotal: 3 },
        },
      ],
    });
    await expect(svc.updateLines(first.id, [{ serviceCatalogId: 'svc-consult' }])).rejects.toThrow(
      'This package already has later sessions. Remove those first.'
    );
  });

  it('refuses edits on a deleted visit and non-whole-paise shares', async () => {
    const v = await svc.create({ ...base, lines: [{ serviceCatalogId: 'svc-consult' }] });
    await expect(
      svc.setShares(v.id, [{ therapistId: 'th-prem', amountPaise: rs(800) + 0.5 }])
    ).rejects.toThrow(/whole paise/);
    fake.visits.set(v.id, { ...fake.visits.get(v.id)!, deleted: true });
    await expect(svc.updateLines(v.id, [{ serviceCatalogId: 'svc-consult' }])).rejects.toThrow('This visit was deleted.');
    await expect(svc.setShares(v.id, [{ therapistId: 'th-prem', amountPaise: rs(800) }])).rejects.toThrow(
      'This visit was deleted.'
    );
  });

  it('rejects lines together with legacy package fields', async () => {
    await expect(
      svc.create({ ...base, lines: [{ serviceCatalogId: 'svc-consult' }], isContinuation: true })
    ).rejects.toThrow(/packageContinuation/);
  });

  it('an existing line keeps its package flag when the catalog session count changes', async () => {
    const v = await svc.create({ ...base, lines: [{ serviceCatalogId: 'svc-physio3' }] });
    fake.catalog.find((c) => c.id === 'svc-physio3')!.sessionCount = 1;
    const out = await svc.updateLines(v.id, [{ serviceCatalogId: 'svc-physio3' }, { serviceCatalogId: 'svc-taping' }]);
    expect(liveItems(v.id).find((i) => i.serviceCatalogId === 'svc-physio3')!.isPackageLine).toBe(true);
    expect(out.visit.packageGroupId).toBe(v.packageGroupId);
  });

  it('recalculateShares puts manual shares back to the automatic ones', async () => {
    const v = await svc.create({
      ...base,
      lines: [{ serviceCatalogId: 'svc-consult' }, { serviceCatalogId: 'svc-taping', assistingTherapistId: 'th-aish' }],
    });
    await svc.setShares(v.id, [
      { therapistId: 'th-prem', amountPaise: rs(1300) },
      { therapistId: 'th-aish', amountPaise: 0 },
    ]);
    const back = await svc.recalculateShares(v.id);
    expect(back.creditsMode).toBe('auto');
    expect(shareOf(v.id, 'th-aish')).toBe(rs(500));
    expect(shareOf(v.id, 'th-prem')).toBe(rs(800));
  });

  it('legacy setSplit writes two manual share rows and keeps the old columns', async () => {
    const v = await svc.create({ ...base, serviceCatalogId: 'svc-physio3' });
    const out = await svc.setSplit(v.id, { sharedTherapistId: 'th-aish', sharedPct: 33.33 });
    expect(out.sharedPct).toBe(33.33);
    expect(out.creditsMode).toBe('manual');
    expect(shareOf(v.id, 'th-aish')).toBe(rs(733)); // 2200 x 33.33% = 733.26 -> whole rupees
    expect(shareOf(v.id, 'th-prem')).toBe(rs(2200) - rs(733));
    await svc.setSplit(v.id, { sharedTherapistId: null });
    expect(liveCredits(v.id).map((c) => [c.therapistId, c.amountPaise])).toEqual([['th-prem', rs(2200)]]);
  });
});

describe('visitService: final review fixes', () => {
  let fake: ReturnType<typeof makeFakeRepos>;
  let svc: ReturnType<typeof createVisitService>;
  beforeEach(() => {
    fake = makeFakeRepos();
    svc = createVisitService(fake.repos);
  });
  const base = { clinicId: 'clinic-1', patientId: 'pat-1', therapistId: 'th-prem', visitDate: '2026-05-04' };

  it('records how many live lines a visit was saved with, on create and on a line edit', async () => {
    const v = await svc.create({
      ...base,
      lines: [{ serviceCatalogId: 'svc-consult' }, { serviceCatalogId: 'svc-taping', assistingTherapistId: 'th-aish' }],
    });
    expect(v.serviceLinesCount).toBe(2);
    expect(fake.visits.get(v.id)!.serviceLinesCount).toBe(2);
    const legacyShape = await svc.create({ ...base, serviceCatalogId: 'svc-consult' });
    expect(legacyShape.serviceLinesCount).toBe(1);
    const { visit } = await svc.updateLines(v.id, [{ serviceCatalogId: 'svc-consult' }]);
    expect(visit.serviceLinesCount).toBe(1);
    expect(fake.visits.get(v.id)!.serviceLinesCount).toBe(1);
    const grown = await svc.updateLines(v.id, [
      { serviceCatalogId: 'svc-consult' },
      { serviceCatalogId: 'svc-taping' },
      { serviceCatalogId: 'svc-physio3' },
    ]);
    expect(grown.visit.serviceLinesCount).toBe(3);
  });

  it("refuses another patient's package through the old single-service input too", async () => {
    const first = await svc.create({ ...base, patientId: 'pat-other', serviceCatalogId: 'svc-physio3' });
    await expect(
      svc.create({
        ...base,
        serviceCatalogId: 'svc-physio3',
        isContinuation: true,
        packageGroupId: first.packageGroupId!,
        sessionIndex: 2,
        packageTotal: 3,
      })
    ).rejects.toThrow('That package belongs to another patient.');
    // the patient's own package still continues
    const own = await svc.create({
      ...base,
      patientId: 'pat-other',
      serviceCatalogId: 'svc-physio3',
      isContinuation: true,
      packageGroupId: first.packageGroupId!,
      sessionIndex: 2,
      packageTotal: 3,
    });
    expect(own.packageGroupId).toBe(first.packageGroupId);
  });

  it('recalculateShares refuses a deleted visit', async () => {
    const v = await svc.create({ ...base, lines: [{ serviceCatalogId: 'svc-consult' }] });
    fake.visits.set(v.id, { ...fake.visits.get(v.id)!, deleted: true });
    const before = fake.writes.length;
    await expect(svc.recalculateShares(v.id)).rejects.toThrow('This visit was deleted.');
    expect(fake.writes.length).toBe(before);
  });
});
