import { describe, expect, it } from 'vitest';
import { lockBlockedReason, payTotals } from './payAdjustments';

describe('payTotals', () => {
  it('adds bonuses and reimbursements, takes deductions off', () => {
    expect(payTotals([{ amountPaise: 100000 }, { amountPaise: -4000 }], [
      { kind: 'bonus', amountPaise: 10000 },
      { kind: 'tds', amountPaise: 2000 },
      { kind: 'loss_of_pay', amountPaise: 3000 },
    ])).toEqual({ earningsPaise: 106000, deductionsPaise: 5000, netPaise: 101000 });
  });
});

describe('lockBlockedReason', () => {
  const now = 1_000_000_000;
  it('lets a synced, recently pulled device lock', () => {
    expect(lockBlockedReason({ online: true, pending: 0, lastSuccessAt: now - 60_000 }, now)).toBeNull();
  });
  it('refuses while offline, with unsynced changes, or after a long gap', () => {
    expect(lockBlockedReason({ online: false, pending: 0, lastSuccessAt: now }, now)).toMatch(/connection/);
    expect(lockBlockedReason({ online: true, pending: 2, lastSuccessAt: now }, now)).toMatch(/2 changes/);
    expect(lockBlockedReason({ online: true, pending: 0, lastSuccessAt: now - 3_600_000 }, now)).toMatch(/not synced/);
    expect(lockBlockedReason({ online: true, pending: 0 }, now)).toMatch(/not synced/);
  });
});
