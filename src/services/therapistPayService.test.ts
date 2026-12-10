import { describe, expect, it } from 'vitest';
import { createTherapistPayService } from './therapistPayService';
import type { Repos } from '@/repositories/types';
import type { TherapistPayRule } from '@/domain/therapistPay';
import type { TherapistPayPayment, Visit } from '@/domain/types';

function setup(visits: Partial<Visit>[] = []) {
  const rules: TherapistPayRule[] = [];
  const payments: TherapistPayPayment[] = [];
  const full = visits.map((v, i) => ({ id: `v${i}`, clinicId: 'c', therapistId: 't1', patientId: 'p', visitDate: '2026-05-10', location: 'clinic',
    actualBillPaise: 100000, clinicSharePaise: 80000, postTaxPaise: 72000, deleted: false, ...v }) as unknown as Visit);
  const repos = {
    visits: { list: async () => full, listByPackageGroup: async () => [] },
    visitItems: { listByVisitIds: async () => [] },
    visitCredits: { listByVisitIds: async () => [] },
    clinics: { get: async () => ({ id: 'c', enableTherapistSplit: true }) },
    therapists: { list: async () => [{ id: 't1', name: 'Asha' }] },
    therapistPayRules: {
      list: async () => rules.filter((r) => !r.deleted),
      put: async (r: TherapistPayRule) => { const i = rules.findIndex((x) => x.id === r.id); if (i >= 0) rules[i] = r; else rules.push(r); },
    },
    therapistPayPayments: {
      listByPeriod: async () => payments.filter((p) => !p.deleted),
      list: async () => payments,
      put: async (p: TherapistPayPayment) => { payments.push(p); },
    },
  } as unknown as Repos;
  return { svc: createTherapistPayService(repos), rules };
}
const comps = { clinic: { kind: 'percent', basis: 'post_tax', pct: 50 }, home: { kind: 'covered' }, ward: { kind: 'covered' } } as const;

describe('therapistPayService', () => {
  it('refuses a rule that does not start on the 1st, or a bad %', async () => {
    const { svc } = setup();
    const base = { clinicId: 'c', therapistId: 't1', monthlySalaryPaise: null, components: { ...comps } };
    await expect(svc.saveRule({ ...base, effectiveFrom: '2026-05-15' })).rejects.toThrow(/1st of a month/);
    await expect(svc.saveRule({ ...base, effectiveFrom: '2026-05-01', components: { ...comps, clinic: { kind: 'percent', basis: 'post_tax', pct: 0 } } })).rejects.toThrow(/percentage/);
  });

  it('saving the same start month again replaces the rule', async () => {
    const { svc, rules } = setup();
    const base = { clinicId: 'c', therapistId: 't1', effectiveFrom: '2026-05-01', components: { ...comps } };
    await svc.saveRule({ ...base, monthlySalaryPaise: 100 });
    await svc.saveRule({ ...base, monthlySalaryPaise: 200 });
    expect(rules).toHaveLength(1);
    expect(rules[0].monthlySalaryPaise).toBe(200);
  });

  it('earnings: % of post-tax for OP less what was paid', async () => {
    const { svc } = setup([{ id: 'a' }, { id: 'b' }]);
    await svc.saveRule({ clinicId: 'c', therapistId: 't1', effectiveFrom: '2026-01-01', monthlySalaryPaise: null, components: { ...comps } });
    await svc.addPayment('c', 't1', 2026, 5, { amountPaise: 20000, paidDate: '2026-06-01', notes: null });
    const [row] = await svc.earnings('c', 2026, 5);
    expect(row).toMatchObject({ name: 'Asha', totalPaise: 72000, paidPaise: 20000, duePaise: 52000 });
  });
});
