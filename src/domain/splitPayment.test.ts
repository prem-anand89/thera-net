import { describe, expect, it } from 'vitest';
import { splitParts, splitTotals, type SplitRow } from './splitPayment';

const row = (method: SplitRow['method'], amountRupees: string, reference = ''): SplitRow => ({ method, amountRupees, reference });

describe('splitParts', () => {
  it('returns each part, ignoring empty rows', () => {
    expect(splitParts([row('cash', '500'), row('upi', '700', ' UTR 1 '), row('card', '')], 120000, 0)).toEqual({
      parts: [
        { method: 'cash', amountPaise: 50000, reference: '' },
        { method: 'upi', amountPaise: 70000, reference: 'UTR 1' },
      ],
    });
  });
  it('allows a part payment and says what stays due', () => {
    expect(splitParts([row('cash', '500')], 120000, 0)).toHaveProperty('parts');
    expect(splitTotals([row('cash', '500')], 120000)).toEqual({ totalPaise: 50000, duePaise: 70000 });
  });
  it.each([
    ['nothing entered', [row('cash', '')], /Enter how much/],
    ['zero', [row('cash', '0')], /more than zero/],
    ['negative', [row('cash', '-5')], /more than zero/],
    ['over the bill', [row('cash', '1000'), row('upi', '300')], /more than the ₹1,200 bill/],
    ['over the advance', [row('advance', '600')], /Only ₹500 advance/],
  ])('refuses %s', (_n, rows, msg) => {
    const r = splitParts(rows as SplitRow[], 120000, 50000);
    expect('error' in r && r.error).toMatch(msg as RegExp);
  });
});

describe('splitParts for "Paid in full"', () => {
  it('refuses a shortfall and accepts the exact bill', () => {
    expect(splitParts([row('cash', '500')], 120000, 0, true)).toEqual({
      error: 'The payments add up to ₹500 of the ₹1,200 bill. Choose "Part paid" to leave ₹700 due.',
    });
    expect(splitParts([row('cash', '500'), row('upi', '700')], 120000, 0, true)).toHaveProperty('parts');
  });
});
