import { describe, expect, it } from 'vitest';
import { createPayoutsYearService } from './payoutsYearService';

const total = (partner: number, postTax: number) => ({ total: { partnerSharePaise: partner, postTaxPaise: postTax } });
const deps = {
  reportService: { monthly: async (_c: string, m: { month: number }) => (m.month === 11 ? total(95800, 0) : total(40000, 0)) },
  dashboardService: { monthlyCollection: async () => ({ settlementVisits: [] }) },
  settlementService: { totalReceived: async (_c: string, _y: number, m: number) => (m === 11 ? 60000 : 40000) },
  therapistPayService: {
    monthStatus: async (_c: string, _y: number, m: number) => {
      if (m === 12) throw new Error('offline');
      return m === 10 ? { status: 'locked' } : { status: 'open' };
    },
    earnings: async (_c: string, _y: number, m: number) =>
      m === 11
        ? [
            { therapistId: 't1', name: 'Rani', totalPaise: 3476000, paidPaise: 0 },
            { therapistId: 't2', name: 'Iyer', totalPaise: 0, paidPaise: 0 },
          ]
        : [{ therapistId: 't1', name: 'Rani', totalPaise: 3000000, paidPaise: 3000000 }],
  },
} as never;

describe('payoutsYearService', () => {
  const svc = createPayoutsYearService(deps);
  const months = [{ year: 2026, month: 10 }, { year: 2026, month: 11 }];

  it('works out what is open for each partner month', async () => {
    const rows = await svc.partnerYear('c1', months, false);
    expect(rows[0]).toMatchObject({ duePaise: 40000, receivedPaise: 40000, openPaise: 0, clinicPays: true });
    expect(rows[1]).toMatchObject({ duePaise: 95800, receivedPaise: 60000, openPaise: 35800 });
  });

  it('lines each therapist up by month and skips people with nothing', async () => {
    const people = await svc.therapistYear('c1', months);
    expect(people.map((p) => p.name)).toEqual(['Rani']);
    expect(people[0].cells[0]).toEqual({ earnedPaise: 3000000, paidPaise: 3000000, openPaise: 0 });
    expect(people[0].cells[1]).toEqual({ earnedPaise: 3476000, paidPaise: 0, openPaise: 3476000 });
    expect(people[0].earnedPaise).toBe(6476000);
  });

  it('marks the months whose pay is locked, and counts an unreadable month as open', async () => {
    const locked = await svc.lockedMonths('c1', [...months, { year: 2026, month: 12 }]);
    expect(locked).toEqual([true, false, false]);
  });
});
