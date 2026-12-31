import { describe, expect, it } from 'vitest';
import { cashDifference, totalsByPlace } from './dayClose';

describe('cashDifference', () => {
  it('says short, over or matches', () => {
    expect(cashDifference(500000, 480000)).toEqual({ text: '₹200 short', tone: 'short' });
    expect(cashDifference(500000, 505000)).toEqual({ text: '₹50 over', tone: 'over' });
    expect(cashDifference(0, 0)).toEqual({ text: 'Matches', tone: 'ok' });
  });
});

describe('totalsByPlace', () => {
  it('adds each method per place, takes refunds off, and keeps the partner\'s money out of what was collected', () => {
    const rows = [
      { place: 'clinic' as const, method: 'cash', amount: 100000 },
      { place: 'clinic' as const, method: 'cash', amount: -20000 },
      { place: 'clinic' as const, method: 'cheque', amount: 5000 },
      { place: 'home' as const, method: 'upi', amount: 70000 },
      { place: 'ward' as const, method: 'partner', amount: 90000 },
    ];
    const [op, home, ip] = totalsByPlace(rows, ['clinic', 'home', 'ward']);
    expect([op.totals.cash, op.totals.other, op.collected]).toEqual([80000, 5000, 85000]);
    expect(home.collected).toBe(70000);
    expect([ip.totals.partner, ip.collected]).toEqual([90000, 0]);
  });
});
