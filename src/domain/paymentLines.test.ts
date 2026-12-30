import { describe, expect, it } from 'vitest';
import { paymentLines } from './paymentLines';
import type { Payment } from './types';

const pay = (id: string, visitId: string, amountPaise: number, over: Partial<Payment> = {}): Payment =>
  ({ id, clinicId: 'c1', visitId, amountPaise, method: 'cash', receivedDate: '2026-12-01', notes: null, updatedAt: '', ...over }) as Payment;

describe('paymentLines', () => {
  it('shows money taken across the visits of one bill as the one payment it was', () => {
    const lines = paymentLines([pay('a', 'v1', 1000), pay('b', 'v2', 500), pay('c', 'v1', 200, { method: 'upi' })]);
    expect(lines.map((l) => [l.ids.length, l.amountPaise, l.method])).toEqual([[2, 1500, 'cash'], [1, 200, 'upi']]);
  });

  it('keeps two equal payments on one visit apart', () => {
    expect(paymentLines([pay('a', 'v1', 1000), pay('b', 'v1', 1000)])).toHaveLength(2);
  });

  it('puts a refund under the payment it gives back, as one line', () => {
    const [line, ...rest] = paymentLines([
      pay('a', 'v1', 1000), pay('b', 'v2', 500),
      pay('ra', 'v1', -300, { refundOf: 'a', method: 'upi', receivedDate: '2026-12-05' }),
      pay('rb', 'v2', -500, { refundOf: 'b', method: 'upi', receivedDate: '2026-12-05' }),
    ]);
    expect(rest).toHaveLength(0);
    expect(line!.refundedPaise).toBe(800);
    expect(line!.refunds).toMatchObject([{ ids: ['ra', 'rb'], amountPaise: 800, method: 'upi' }]);
  });
});
