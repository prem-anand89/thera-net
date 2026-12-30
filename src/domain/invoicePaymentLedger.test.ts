import { describe, expect, it } from 'vitest';
import { buildInvoicePaymentLedger, condensePaymentRows, invoiceModeLabel, printedBillStatus } from './invoicePaymentLedger';
import type { Invoice, InvoicePayment, Payment } from './types';

const invoice = { totalPaise: 250000, issuedAt: '2026-11-06T10:00:00Z', paymentMode: 'UPI' } as unknown as Invoice;
const pay = (over: Partial<Payment>): Payment =>
  ({ id: 'p', clinicId: 'c', visitId: 'v', amountPaise: 100000, method: 'upi', receivedDate: '2026-11-06', notes: null, updatedAt: '', ...over }) as Payment;

describe('buildInvoicePaymentLedger', () => {
  it('lists payments by date with their reference, and totals them', () => {
    const l = buildInvoicePaymentLedger(invoice, [], [
      pay({ id: 'b', receivedDate: '2026-11-09', method: 'cash', amountPaise: 50000, notes: ' Receipt 118 ' }),
      pay({ id: 'a', receivedDate: '2026-11-06', method: 'upi', amountPaise: 150000, notes: 'UTR 4093 8821' }),
    ]);
    expect(l.rows.map((r) => [r.date, r.mode, r.reference, r.amountPaise])).toEqual([
      ['2026-11-06', 'UPI', 'UTR 4093 8821', 150000],
      ['2026-11-09', 'Cash', 'Receipt 118', 50000],
    ]);
    expect([l.paidPaise, l.balancePaise, l.excessPaise]).toEqual([200000, 50000, 0]);
  });

  it('a payment with no note has no reference', () => {
    expect(buildInvoicePaymentLedger(invoice, [], [pay({ notes: '   ' })]).rows[0].reference).toBeNull();
  });

  it('a payment drawn from an advance names the advance receipt, not the system note', () => {
    const l = buildInvoicePaymentLedger(
      invoice,
      [],
      [pay({ advanceId: 'adv-123456-xyz', notes: 'Applied from advance received 2026-11-01', method: 'cash' })],
      undefined,
      new Map([['adv-123456-xyz', { id: 'adv-123456-xyz', receivedDate: '2026-11-01' }]])
    );
    expect(l.rows[0].mode).toBe('Advance (Cash)');
    expect(l.rows[0].reference).toBe('ADV-20261101-ADV-12');
  });

  it('an advance whose record is not on this device still reads as an advance', () => {
    const l = buildInvoicePaymentLedger(invoice, [], [pay({ advanceId: 'gone', notes: 'Applied from advance' })]);
    expect(l.rows[0]).toMatchObject({ mode: 'Advance (UPI)', reference: null });
  });

  it('shows what was received beyond the bill, with the balance staying at zero', () => {
    const l = buildInvoicePaymentLedger(invoice, [], [pay({ amountPaise: 300000 })]);
    expect([l.balancePaise, l.excessPaise]).toEqual([0, 50000]);
  });

  it('an older paid invoice with no payment rows reads as one payment of the whole total', () => {
    const l = buildInvoicePaymentLedger(invoice, [], [], { status: 'paid' } as InvoicePayment);
    expect(l.rows).toEqual([{ date: '2026-11-06', mode: 'UPI', reference: null, amountPaise: 250000 }]);
    expect(l.balancePaise).toBe(0);
  });

  it('an unpaid invoice has no rows and owes the total', () => {
    const l = buildInvoicePaymentLedger(invoice, [], [], { status: 'outstanding' } as InvoicePayment);
    expect([l.rows.length, l.paidPaise, l.balancePaise]).toEqual([0, 0, 250000]);
  });
});

describe('how a payment reads', () => {
  it('names the partner that collected it', () => {
    const l = buildInvoicePaymentLedger(invoice, [], [pay({ method: 'partner' })], undefined, new Map(), { hasPartner: true, partnerHospitalName: 'City Hospital' });
    expect(l.rows[0].mode).toBe('Collected by City Hospital');
  });

  it('tells an insurance settlement from the patient\'s own bank transfer', () => {
    const l = buildInvoicePaymentLedger(invoice, [], [pay({ method: 'bank_transfer', notes: 'Insurance' }), pay({ method: 'bank_transfer', notes: 'NEFT 12' })]);
    expect(l.rows.map((r) => [r.mode, r.reference])).toEqual([['Insurance', null], ['Bank transfer', 'NEFT 12']]);
  });

  it('lists every way an invoice was paid, whatever mode was picked at issue', () => {
    const rows = [pay({ method: 'upi', receivedDate: '2026-11-09' }), pay({ method: 'cash' }), pay({ method: 'upi', advanceId: 'a' })];
    expect(invoiceModeLabel(rows, { paymentMode: 'Card' }, 'paid')).toBe('Cash + Advance (UPI) + UPI');
    expect(invoiceModeLabel([], { paymentMode: 'Card' }, 'paid')).toBe('Card');
    expect(invoiceModeLabel([], { paymentMode: 'Card' }, 'outstanding')).toBe('—');
  });
});

describe('printedBillStatus', () => {
  it('never says paid while a balance is due', () => {
    expect(printedBillStatus({ balancePaise: 0, paidPaise: 100 }, false)).toBe('paid');
    expect(printedBillStatus({ balancePaise: 50, paidPaise: 50 }, false)).toBe('partial');
    expect(printedBillStatus({ balancePaise: 100, paidPaise: 0 }, false)).toBe('due');
    expect(printedBillStatus({ balancePaise: 0, paidPaise: 100 }, true)).toBe('void');
    expect(printedBillStatus(undefined, false)).toBe('due');
  });
});

describe('condensePaymentRows', () => {
  const row = (date: string, mode = 'UPI', reference: string | null = null, amountPaise = 100000) => ({ date, mode, reference, amountPaise });
  it('lists every payment while there are few', () => {
    const rows = [row('2026-11-17'), row('2026-11-19'), row('2026-11-20')];
    expect(condensePaymentRows(rows)).toHaveLength(3);
  });
  it('folds many payments of one mode into one line with the range and the sum', () => {
    const rows = Array.from({ length: 15 }, (_, i) => row(`2026-11-${String(i + 1).padStart(2, '0')}`));
    const out = condensePaymentRows(rows);
    expect(out).toEqual([{ dateLabel: '01/11/26 – 15/11/26', mode: 'UPI · 15 payments', reference: null, amountPaise: 1500000, count: 15 }]);
  });
  it('keeps a payment with a reference on its own line and folds the rest per mode', () => {
    const rows = [row('2026-11-01', 'Cash'), row('2026-11-02', 'UPI', 'UTR1'), row('2026-11-03', 'Cash'), row('2026-11-04', 'UPI'), row('2026-11-05', 'UPI'), row('2026-11-06', 'Cash')];
    const out = condensePaymentRows(rows);
    expect(out.map((r) => [r.mode, r.count])).toEqual([['Cash · 3 payments', 3], ['UPI', 1], ['UPI · 2 payments', 2]]);
    expect(out.reduce((n, r) => n + r.amountPaise, 0)).toBe(600000);
  });
  it('coalesces slices of one lump-sum payment allocated across multiple visits (even with a UTR or <= 5 rows)', () => {
    const tenUpiSlices = Array.from({ length: 10 }, () => row('2026-12-12', 'UPI', 'UTR12345', 100000));
    expect(condensePaymentRows(tenUpiSlices)).toEqual([
      { dateLabel: '12/12/26', mode: 'UPI', reference: 'UTR12345', amountPaise: 1000000, count: 1 },
    ]);

    const threeCashSlices = [row('2026-12-12', 'Cash', null, 80000), row('2026-12-12', 'Cash', null, 80000), row('2026-12-12', 'Cash', null, 80000)];
    expect(condensePaymentRows(threeCashSlices)).toEqual([
      { dateLabel: '12/12/26', mode: 'Cash', reference: null, amountPaise: 240000, count: 1 },
    ]);
  });
  it('keeps distinct references on the same date as separate lines', () => {
    const rows = [row('2026-12-12', 'UPI', 'UTR-1', 100000), row('2026-12-12', 'UPI', 'UTR-2', 150000)];
    expect(condensePaymentRows(rows).map((r) => [r.reference, r.amountPaise])).toEqual([
      ['UTR-1', 100000],
      ['UTR-2', 150000],
    ]);
  });
});

describe('refunds on a bill', () => {
  it('shows a refund as its own line below zero, and what is due again', () => {
    const p = (id: string, amountPaise: number, over = {}) => ({ id, amountPaise, method: 'cash', receivedDate: '2026-12-01', notes: null, ...over }) as Payment;
    const paid = [p('a', 100000, { method: 'upi' }), p('r', -40000, { refundOf: 'a', receivedDate: '2026-12-05' })];
    const l = buildInvoicePaymentLedger({ totalPaise: 100000 } as Invoice, [], paid);
    expect(l.rows.map((r) => [r.mode, r.amountPaise])).toEqual([['UPI', 100000], ['Refund (Cash)', -40000]]);
    expect([l.paidPaise, l.balancePaise]).toEqual([60000, 40000]);
    expect(invoiceModeLabel(paid, { paymentMode: 'UPI' }, 'outstanding')).toBe('UPI');
  });
});
