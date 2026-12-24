import { describe, beforeEach, expect, it } from 'vitest';
import { createBackupService } from './backupService';
import type { Repos } from '@/repositories/types';
import type {
  Admission,
  CatalogItem,
  Clinic,
  ConsultationNote,
  Invoice,
  InvoicePayment,
  Patient,
  Payment,
  Settlement,
  SettlementPayment,
  Therapist,
  Visit,
  VisitCredit,
  VisitItem,
} from '@/domain/types';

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
    partnerHospitalName: null,
    partnerHospitalLogoPath: null,
    invoicePrefix: 'BM',
    clinicSplitPct: 75,
    taxPct: 10,
    tdsBasis: 'gross_bill',
    fyStartMonth: 4,
    updatedAt: '',
  };
  const therapists: Therapist[] = [];
  const catalog: CatalogItem[] = [];
  const patients = new Map<string, Patient>();
  const visits = new Map<string, Visit>();
  const admissions = new Map<string, Admission>();
  const visitItems = new Map<string, VisitItem>();
  const visitCredits = new Map<string, VisitCredit>();
  const calls: string[] = [];
  const invoices = new Map<string, Invoice>();
  const invoicePayments = new Map<string, InvoicePayment>();
  const payments = new Map<string, Payment>();
  const settlements = new Map<string, Settlement>();
  const settlementPayments = new Map<string, SettlementPayment>();
  const consultationNotes = new Map<string, ConsultationNote>();

  const repos = {
    clinics: { get: async (id: string) => (id === clinic.id ? clinic : undefined) },
    therapists: { list: async () => therapists, put: async (t: Therapist) => void therapists.push(t) },
    catalog: { list: async () => catalog, put: async (c: CatalogItem) => void catalog.push(c) },
    patients: {
      list: async () => [...patients.values()],
      put: async (p: Patient) => void patients.set(p.id, p),
    },
    admissions: {
      listByClinic: async () => [...admissions.values()],
      put: async (a: Admission) => {
        calls.push('admissions');
        admissions.set(a.id, a);
      },
    },
    visits: {
      list: async () => [...visits.values()],
      put: async (v: Visit) => {
        calls.push('visits');
        visits.set(v.id, v);
      },
    },
    visitItems: {
      listByClinic: async () => [...visitItems.values()],
      bulkPut: async (rows: VisitItem[]) => {
        calls.push('visitItems');
        rows.forEach((r) => visitItems.set(r.id, r));
      },
    },
    visitCredits: {
      listByClinic: async () => [...visitCredits.values()],
      bulkPut: async (rows: VisitCredit[]) => {
        calls.push('visitCredits');
        rows.forEach((r) => visitCredits.set(r.id, r));
      },
    },
    invoices: {
      list: async () => [...invoices.values()],
      putLocal: async (inv: Invoice) => void invoices.set(inv.id, inv),
    },
    invoicePayments: {
      list: async () => [...invoicePayments.values()],
      put: async (p: InvoicePayment) => void invoicePayments.set(p.id, p),
    },
    payments: {
      list: async () => [...payments.values()],
      put: async (p: Payment) => void payments.set(p.id, p),
    },
    settlements: {
      list: async () => [...settlements.values()],
      put: async (s: Settlement) => void settlements.set(s.id, s),
    },
    settlementPayments: {
      list: async () => [...settlementPayments.values()],
      put: async (p: SettlementPayment) => void settlementPayments.set(p.id, p),
    },
    therapistPayRules: { list: async () => [], put: async () => undefined },
    therapistPayPayments: { list: async () => [], listByPeriod: async () => [], put: async () => undefined },
    payMonths: { listAdjustments: async () => [], listLossOfPay: async () => [], putAdjustment: async () => undefined, getMonth: async () => null, lines: async () => [], lock: async () => undefined, unlock: async () => undefined, myPay: async () => [] },
    consultationNotes: {
      listByClinic: async () => [...consultationNotes.values()],
      put: async (n: ConsultationNote) => void consultationNotes.set(n.id, n),
    },
  } as unknown as Repos;

  return {
    repos,
    clinic,
    patients,
    admissions,
    visits,
    visitItems,
    visitCredits,
    calls,
    invoices,
    invoicePayments,
    payments,
    settlements,
    settlementPayments,
    consultationNotes,
  };
}

describe('backupService.exportBundle', () => {
  it('bundles clinic-scoped data with a version and export timestamp', async () => {
    const fake = makeFakeRepos();
    fake.patients.set('pat-1', {
      id: 'pat-1',
      clinicId: 'clinic-1',
      mrno: '1001',
      mrnoSource: 'hospital',
      name: 'Test Patient',
      age: 40,
      sex: 'F',
      phone: null,
      primaryCondition: null,
      deletedAt: null,
      updatedAt: '',
    });
    const svc = createBackupService(fake.repos);
    const bundle = await svc.exportBundle('clinic-1');
    expect(bundle.version).toBe(3);
    expect(bundle.clinicId).toBe('clinic-1');
    expect(bundle.patients).toHaveLength(1);
    expect(bundle.exportedAt).toBeTruthy();
  });

  it('throws when the clinic does not exist', async () => {
    const fake = makeFakeRepos();
    const svc = createBackupService(fake.repos);
    await expect(svc.exportBundle('missing-clinic')).rejects.toThrow('Clinic not found');
  });
});

describe('backupService.restoreBundle', () => {
  let fake: ReturnType<typeof makeFakeRepos>;
  beforeEach(() => {
    fake = makeFakeRepos();
  });

  it('rejects a bundle from a different clinic', async () => {
    const svc = createBackupService(fake.repos);
    const bundle = await svc.exportBundle('clinic-1');
    await expect(svc.restoreBundle(bundle, 'clinic-2')).rejects.toThrow(/different clinic/);
  });

  it('rejects an unsupported backup version', async () => {
    const svc = createBackupService(fake.repos);
    const bundle = await svc.exportBundle('clinic-1');
    await expect(svc.restoreBundle({ ...bundle, version: 99 }, 'clinic-1')).rejects.toThrow(/version/);
  });

  it('accepts a version-2 bundle (predates settlementPayments) with zero settlement payments restored', async () => {
    const svc = createBackupService(fake.repos);
    const bundle = await svc.exportBundle('clinic-1');
    const v2Bundle: Partial<typeof bundle> = { ...bundle };
    delete v2Bundle.settlementPayments;
    const summary = await svc.restoreBundle({ ...v2Bundle, version: 2 } as typeof bundle, 'clinic-1');
    expect(summary.settlementPayments).toBe(0);
  });

  it('restores every table and reports accurate counts', async () => {
    const svc = createBackupService(fake.repos);
    const bundle = await svc.exportBundle('clinic-1');
    bundle.patients.push({
      id: 'pat-2',
      clinicId: 'clinic-1',
      mrno: '1002',
      mrnoSource: 'auto',
      name: 'Restored Patient',
      age: null,
      sex: null,
      phone: null,
      primaryCondition: null,
      deletedAt: null,
      updatedAt: '',
    });
    const summary = await svc.restoreBundle(bundle, 'clinic-1');
    expect(summary.patients).toBe(1);
    expect(await fake.repos.patients.list('clinic-1')).toHaveLength(1);
  });
});

describe('backupService.restoreBundle with voided invoices', () => {
  const status = (id: string, invoiceId: string, st: InvoicePayment['status']): InvoicePayment => ({
    id, clinicId: 'clinic-1', invoiceId, status: st, paidAt: null, updatedAt: '',
  });
  const visit = (id: string, invoiceId: string | null) => ({ id, clinicId: 'clinic-1', invoiceId }) as unknown as Visit;

  it('does not push a void status row, and releases visits an older backup still links to a void invoice', async () => {
    const fake = makeFakeRepos();
    const svc = createBackupService(fake.repos);
    const bundle = await svc.exportBundle('clinic-1');
    bundle.visits = [visit('v1', 'inv-void'), visit('v2', 'inv-ok')];
    bundle.invoicePayments = [status('s1', 'inv-void', 'void'), status('s2', 'inv-ok', 'paid')];

    const summary = await svc.restoreBundle(bundle, 'clinic-1');

    expect(fake.visits.get('v1')?.invoiceId).toBeNull();
    expect(fake.visits.get('v2')?.invoiceId).toBe('inv-ok');
    expect([...fake.invoicePayments.keys()]).toEqual(['s2']);
    expect(summary.invoicePayments).toBe(1);
  });

  it('does not overwrite an invoice that is void on this device, even if the backup says paid', async () => {
    const fake = makeFakeRepos();
    fake.invoicePayments.set('now', status('now', 'inv-1', 'void'));
    const svc = createBackupService(fake.repos);
    const bundle = await svc.exportBundle('clinic-1');
    bundle.visits = [visit('v1', 'inv-1')];
    bundle.invoicePayments = [status('old', 'inv-1', 'paid')];

    await svc.restoreBundle(bundle, 'clinic-1');

    expect(fake.visits.get('v1')?.invoiceId).toBeNull();
    expect(fake.invoicePayments.get('now')?.status).toBe('void');
    expect(fake.invoicePayments.has('old')).toBe(false);
  });
});

describe('backupService with inpatient stays', () => {
  const stay = { id: 'a1', clinicId: 'clinic-1', patientId: 'p1' } as unknown as Admission;

  it('round-trips stays and restores them before the visits that point at them', async () => {
    const fake = makeFakeRepos();
    fake.admissions.set('a1', stay);
    fake.visits.set('v1', { id: 'v1', clinicId: 'clinic-1', invoiceId: null, admissionId: 'a1' } as unknown as Visit);
    const bundle = await createBackupService(fake.repos).exportBundle('clinic-1');
    expect(bundle.admissions).toEqual([stay]);

    const target = makeFakeRepos();
    const summary = await createBackupService(target.repos).restoreBundle(bundle, 'clinic-1');
    expect(target.admissions.get('a1')).toEqual(stay);
    expect(summary.admissions).toBe(1);
    expect(target.calls.indexOf('admissions')).toBeLessThan(target.calls.indexOf('visits'));
  });

  it('restores an older backup without stays as none', async () => {
    const fake = makeFakeRepos();
    const svc = createBackupService(fake.repos);
    const bundle = await svc.exportBundle('clinic-1');
    delete bundle.admissions;
    expect((await svc.restoreBundle(bundle, 'clinic-1')).admissions).toBe(0);
  });
});

describe('backupService with visit service lines and revenue shares', () => {
  const item = { id: 'li1', clinicId: 'clinic-1', visitId: 'v1' } as unknown as VisitItem;
  const credit = { id: 'cr1', clinicId: 'clinic-1', visitId: 'v1' } as unknown as VisitCredit;

  it('round-trips lines and shares, restoring visits before them', async () => {
    const fake = makeFakeRepos();
    fake.visits.set('v1', { id: 'v1', clinicId: 'clinic-1', invoiceId: null } as unknown as Visit);
    fake.visitItems.set('li1', item);
    fake.visitCredits.set('cr1', credit);
    const svc = createBackupService(fake.repos);
    const bundle = await svc.exportBundle('clinic-1');
    expect(bundle.visitItems).toEqual([item]);
    expect(bundle.visitCredits).toEqual([credit]);

    const target = makeFakeRepos();
    const summary = await createBackupService(target.repos).restoreBundle(bundle, 'clinic-1');
    expect(target.visitItems.get('li1')).toEqual(item);
    expect(target.visitCredits.get('cr1')).toEqual(credit);
    expect(summary.visitItems).toBe(1);
    expect(summary.visitCredits).toBe(1);
    expect(target.calls).toEqual(['visits', 'visitItems', 'visitCredits']);
  });

  it('restores an older backup without these keys as empty', async () => {
    const fake = makeFakeRepos();
    const svc = createBackupService(fake.repos);
    const bundle = await svc.exportBundle('clinic-1');
    delete bundle.visitItems;
    delete bundle.visitCredits;
    const summary = await svc.restoreBundle(bundle, 'clinic-1');
    expect(summary.visitItems).toBe(0);
    expect(summary.visitCredits).toBe(0);
  });
});
