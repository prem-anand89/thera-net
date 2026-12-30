/**
 * One collection taken in more than one way, or only in part, on the New Visit form ("₹500 cash, ₹700 UPI", or "₹500
 * cash, rest later"). Pure: the form records the parts it returns, in order.
 */
import { formatAmount, rupeesToPaise, type Paise } from './money';
import type { PaymentMethod } from './types';

export type SplitMethod = PaymentMethod | 'advance';
export interface SplitRow {
  method: SplitMethod;
  amountRupees: string;
  reference: string;
}
export interface PaymentPart {
  method: SplitMethod;
  amountPaise: Paise;
  reference: string;
}

const paiseOf = (r: SplitRow): number => (r.amountRupees.trim() === '' ? 0 : rupeesToPaise(Number(r.amountRupees)));

export function splitTotals(rows: readonly SplitRow[], billPaise: Paise): { totalPaise: Paise; duePaise: Paise } {
  const totalPaise = rows.reduce((n, r) => n + (Number.isFinite(paiseOf(r)) ? paiseOf(r) : 0), 0);
  return { totalPaise, duePaise: Math.max(0, billPaise - totalPaise) };
}

/** The parts to record, or why they cannot be. Less than the bill is allowed (the rest stays due) unless `mustCover`. */
export function splitParts(
  rows: readonly SplitRow[],
  billPaise: Paise,
  advanceBalancePaise: Paise,
  /** "Paid in full": the parts must add up to the bill, so a shortfall is never saved unnoticed. */
  mustCover = false
): { parts: PaymentPart[] } | { error: string } {
  const filled = rows.filter((r) => r.amountRupees.trim() !== '');
  if (filled.length === 0) return { error: 'Enter how much was received, or choose "Pay later".' };
  const parts = filled.map((r) => ({ method: r.method, amountPaise: paiseOf(r), reference: r.reference.trim() }));
  if (parts.some((p) => !Number.isFinite(p.amountPaise) || p.amountPaise <= 0)) {
    return { error: 'Each payment amount must be more than zero.' };
  }
  const total = parts.reduce((n, p) => n + p.amountPaise, 0);
  if (total > billPaise) return { error: `The payments add up to ${formatAmount(total)}, more than the ${formatAmount(billPaise)} bill.` };
  if (mustCover && total < billPaise) {
    return {
      error: `The payments add up to ${formatAmount(total)} of the ${formatAmount(billPaise)} bill. Choose "Part paid" to leave ${formatAmount(billPaise - total)} due.`,
    };
  }
  const fromAdvance = parts.reduce((n, p) => n + (p.method === 'advance' ? p.amountPaise : 0), 0);
  if (fromAdvance > advanceBalancePaise) return { error: `Only ${formatAmount(advanceBalancePaise)} advance is on file.` };
  return { parts };
}
