import { describe, expect, it } from 'vitest';
import { createTherapistPayService } from './therapistPayService';
import type { Repos } from '@/repositories/types';
import type { TherapistPayRule } from '@/domain/therapistPay';
import type { TherapistPayPayment, Visit } from '@/domain/types';
import type { LockLineInput, PayAdjustment, PayMonthLine, PayMonthStatus } from '@/domain/payAdjustments';

function setup(visits: Partial<Visit>[] = []) {
  const rules: TherapistPayRule[] = [];
  const payments: TherapistPayPayment[] = [];
  const full = visits.map((v, i) => ({ id: `v${i}`, clinicId: 'c', therapistId: 't1', patientId: 'p', visitDate: '2026-05-10', location: 'clinic',
    actualBillPaise: 100000, clinicSharePaise: 80000, postTaxPaise: 72000, deleted: false, ...v }) as unknown as Visit);
  const adjustments: PayAdjustment[] = [];
  let status: PayMonthStatus | null = null;
  let saved: PayMonthLine[] = [];
  const repos = {
    payMonths: {
      listAdjustments: async () => adjustments.filter((a) => !a.deleted),
      listLossOfPay: async () => adjustments.filter((a) => !a.deleted && a.kind === 'loss_of_pay'),
      putAdjustment: async (a: PayAdjustment) => { const i = adjustments.findIndex((x) => x.id === a.id); if (i >= 0) adjustments[i] = a; else adjustments.push(a); },
      getMonth: async () => status,
      lines: async () => saved,
      // Stands in for the server: totals worked out here from the sent earnings and the stored adjustments.
      lock: async (_c: string, y: number, m: number, lines: LockLineInput[]) => {
        status = { year: y, month: m, status: 'locked', lockedAt: 'now', unlockedAt: null, unlockReason: null };
        saved = lines.map((l) => {
          const adj = adjustments.filter((a) => !a.deleted && a.therapistId === l.therapistId).map((a) => ({ id: a.id, kind: a.kind, amountPaise: a.amountPaise, note: a.note }));
          const earn = l.earnings.reduce((n, e) => n + e.amountPaise, 0) + adj.filter((a) => a.kind === 'bonus').reduce((n, a) => n + a.amountPaise, 0);
          const ded = adj.filter((a) => a.kind !== 'bonus').reduce((n, a) => n + a.amountPaise, 0);
          return { therapistId: l.therapistId, therapistName: l.name, planText: l.planText, visitCounts: l.visitCounts, earnings: l.earnings, adjustments: adj, totalEarningsPaise: earn, totalDeductionsPaise: ded, netPayPaise: earn - ded } as PayMonthLine;
        });
      },
      unlock: async () => { status = status && { ...status, status: 'open' }; },
    },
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
  return { svc: createTherapistPayService(repos), rules, full };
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

  it('bonuses add and deductions come off net pay; payments come off what is due', async () => {
    const { svc } = setup([{ id: 'a' }, { id: 'b' }]);
    await svc.saveRule({ clinicId: 'c', therapistId: 't1', effectiveFrom: '2026-01-01', monthlySalaryPaise: null, components: { ...comps } });
    await svc.addAdjustment('c', 't1', 2026, 5, { kind: 'bonus', amountPaise: 10000, note: null });
    await svc.addAdjustment('c', 't1', 2026, 5, { kind: 'advance_recovery', amountPaise: 5000, note: 'Advance' });
    const [row] = await svc.earnings('c', 2026, 5);
    expect(row).toMatchObject({ totalPaise: 72000 + 10000 - 5000, deductionsPaise: 5000, locked: false });
  });

  it('loss of pay keeps the days it stands for, and other adjustments send none', async () => {
    const { svc } = setup();
    const days = [{ date: '2026-05-12', part: 'full', why: 'unpaid' }] as const;
    await svc.addAdjustment('c', 't1', 2026, 5, { kind: 'loss_of_pay', amountPaise: 140000, note: '1 day unpaid leave, 12 May', days: [...days] });
    expect(await svc.listLossOfPay('c')).toEqual([expect.objectContaining({ therapistId: 't1', year: 2026, month: 5, days })]);
    expect(await svc.addAdjustment('c', 't1', 2026, 5, { kind: 'bonus', amountPaise: 100, note: null })).not.toHaveProperty('days');
  });

  it('a locked month reads its snapshot, not the live visits, and diffAgainstSnapshot says what moved', async () => {
    const { svc, full } = setup([{ id: 'a' }, { id: 'b' }]);
    await svc.saveRule({ clinicId: 'c', therapistId: 't1', effectiveFrom: '2026-01-01', monthlySalaryPaise: null, components: { ...comps } });
    await svc.lockMonth('c', 2026, 5);
    full.pop(); // a back-dated edit after the lock
    const [row] = await svc.earnings('c', 2026, 5);
    expect(row).toMatchObject({ totalPaise: 72000, locked: true });
    expect(await svc.diffAgainstSnapshot('c', 2026, 5)).toEqual([{ therapistId: 't1', name: 'Asha', deltaPaise: -36000 }]);
    await svc.addPayment('c', 't1', 2026, 5, { amountPaise: 72000, paidDate: null, notes: null });
    expect((await svc.earnings('c', 2026, 5))[0]).toMatchObject({ duePaise: 0, paidPaise: 72000 });
  });

  it('every row carries its pay plan summary, live and from the locked snapshot (the pay register Pay plan column)', async () => {
    const { svc } = setup([{ id: 'a' }, { id: 'b' }]);
    await svc.saveRule({ clinicId: 'c', therapistId: 't1', effectiveFrom: '2026-01-01', monthlySalaryPaise: null, components: { ...comps } });
    const [live] = await svc.earnings('c', 2026, 5);
    expect(live.planText).toEqual(expect.any(String));
    expect(live.planText).not.toBe('');
    await svc.lockMonth('c', 2026, 5);
    const [saved] = await svc.earnings('c', 2026, 5);
    expect(saved.planText).toBe(live.planText);
  });

  it('the next open month skips locked ones and crosses the year', async () => {
    const repos = { payMonths: { getMonth: async (_c: string, year: number, month: number) => (year === 2026 && month === 12 ? { year, month, status: 'locked' } : null) } } as unknown as Repos;
    const svc = createTherapistPayService(repos);
    expect(await svc.nextOpenMonth('c', { year: 2026, month: 10 })).toEqual({ year: 2026, month: 11 });
    expect(await svc.nextOpenMonth('c', { year: 2026, month: 11 })).toEqual({ year: 2027, month: 1 });
  });

  it('unlocking needs a reason', async () => {
    const { svc } = setup();
    await expect(svc.unlockMonth('c', 2026, 5, '  ')).rejects.toThrow(/reason/);
  });
});

describe('therapistPayService.myPay', () => {
  it('shapes the server rows like the admin rows: net pay less live payments is what is still due', async () => {
    const line = { therapistId: 't1', therapistName: 'Asha', planText: 'Salary', visitCounts: { visits: 7, netRevenuePaise: 90000, designation: 'Senior Physiotherapist' }, earnings: [{ kind: 'salary', amountPaise: 300000 }], adjustments: [], totalEarningsPaise: 300000, totalDeductionsPaise: 20000, netPayPaise: 280000 };
    const repos = { payMonths: { myPay: async () => [{ year: 2026, month: 6, line, payments: [{ id: 'p1', amountPaise: 100000, paidDate: '2026-07-01', method: 'bank', reference: null }] }] } } as unknown as Repos;
    const [m] = await createTherapistPayService(repos).myPay('c1');
    expect(m).toMatchObject({ year: 2026, month: 6, planText: 'Salary' });
    expect(m.row).toMatchObject({ name: 'Asha', designation: 'Senior Physiotherapist', visits: 7, netRevenuePaise: 90000, totalPaise: 280000, deductionsPaise: 20000, paidPaise: 100000, duePaise: 180000, locked: true });
  });
});
