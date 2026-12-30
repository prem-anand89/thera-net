import { Invoice, Payment, InvoicePayment, Visit, PatientAdvance, PaymentStatus } from './types';
import { advanceReceiptLabel } from './advanceReceipt';
import { formatDateDMY } from './fiscalYear';
import { clinicDateOf } from './clinicRegion';
import { paymentMethodLabel, type PartnerNames } from './paymentMethods';

export interface LedgerRow {
  date: string;
  mode: string;
  /** What lets someone trace the payment: a UTR, a cheque number, a receipt number, an advance's receipt label. */
  reference: string | null;
  amountPaise: number;
}

/** A line of the printed payment table: one payment, or several of the same mode folded into one. */
export interface PaymentDisplayRow {
  /** Already formatted: one date, or "first – last" for a folded line. */
  dateLabel: string;
  mode: string;
  reference: string | null;
  amountPaise: number;
  /** How many payments the line stands for (1 = a single payment). */
  count: number;
}

/** A bill with up to this many payments lists every one; more than that folds. */
export const PAYMENT_ROWS_BEFORE_FOLDING = 5;

/**
 * Payments as printed.
 * 1. Slices of one lump-sum payment allocated across multiple visits on the same invoice share the exact same
 *    `(date, mode, reference)` — including UTRs, cheque numbers, and advance receipt labels — so they are coalesced
 *    first into a single line with the summed amount (never 10 duplicate ₹1,000 lines for one ₹10,000 transfer).
 * 2. Past {@link PAYMENT_ROWS_BEFORE_FOLDING} remaining rows, payments with no reference are folded per mode into one
 *    line ("UPI · 15 payments", first – last date, the sum). A payment with a reference always keeps its own line so
 *    it can still be traced. The folded line sits where the mode's first payment was, and totals are unchanged.
 */
export function condensePaymentRows(rows: LedgerRow[]): PaymentDisplayRow[] {
  const coalesced: LedgerRow[] = [];
  const byKey = new Map<string, LedgerRow>();
  for (const r of rows) {
    const key = `${r.date}\0${r.mode}\0${r.reference ?? ''}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.amountPaise += r.amountPaise;
    } else {
      const copy: LedgerRow = { ...r };
      byKey.set(key, copy);
      coalesced.push(copy);
    }
  }

  const single = (r: LedgerRow): PaymentDisplayRow => ({ dateLabel: formatDateDMY(r.date), mode: r.mode, reference: r.reference, amountPaise: r.amountPaise, count: 1 });
  if (coalesced.length <= PAYMENT_ROWS_BEFORE_FOLDING) return coalesced.map(single);
  const groups = new Map<string, LedgerRow[]>();
  for (const r of coalesced) if (!r.reference) groups.set(r.mode, [...(groups.get(r.mode) ?? []), r]);
  const out: PaymentDisplayRow[] = [];
  const done = new Set<string>();
  for (const r of coalesced) {
    const g = !r.reference ? groups.get(r.mode) : undefined;
    if (!g || g.length < 2) { out.push(single(r)); continue; }
    if (done.has(r.mode)) continue;
    done.add(r.mode);
    const dates = g.map((x) => x.date).sort();
    const first = formatDateDMY(dates[0]);
    const last = formatDateDMY(dates[dates.length - 1]);
    out.push({ dateLabel: first === last ? first : `${first} – ${last}`, mode: `${r.mode} · ${g.length} payments`, reference: null, amountPaise: g.reduce((n, x) => n + x.amountPaise, 0), count: g.length });
  }
  return out;
}

export interface InvoiceLedger {
  rows: LedgerRow[];
  grossPaise: number;
  paidPaise: number;
  balancePaise: number;
  /** Received beyond the bill (never negative). The balance is capped at 0, so this is the only place it shows. */
  excessPaise: number;
  /** Only on a bill that used an advance: what the patient still has on file in that department, and on which day. */
  advanceLeft?: { amountPaise: number; asOf: string };
}

/** Saved as the note of the transfer that settles an Insurance bill, so it can be told from a patient's own transfer. */
export const INSURANCE_PAYMENT_NOTE = 'Insurance';

const isInsurancePayment = (p: Pick<Payment, 'method' | 'notes' | 'advanceId'>) =>
  !p.advanceId && p.method === 'bank_transfer' && p.notes?.trim() === INSURANCE_PAYMENT_NOTE;

/** How one payment was made, as staff and patients read it: "Cash", "Advance (UPI)", "Collected by City Hospital". */
export function paymentModeLabel(p: Pick<Payment, 'method' | 'notes' | 'advanceId' | 'refundOf'>, clinic: PartnerNames = {}): string {
  if (p.refundOf) return `Refund (${paymentMethodLabel(p.method, clinic)})`;
  if (p.advanceId) return `Advance (${paymentMethodLabel(p.method, clinic)})`;
  return isInsurancePayment(p) ? 'Insurance' : paymentMethodLabel(p.method, clinic);
}

/** The status a bill prints, by the money on it and never the stored flag, so it cannot say PAID above a balance due. */
export function printedBillStatus(
  ledger: Pick<InvoiceLedger, 'balancePaise' | 'paidPaise'> | undefined,
  isVoid: boolean
): 'void' | 'paid' | 'partial' | 'due' {
  if (isVoid) return 'void';
  if (ledger?.balancePaise === 0) return 'paid';
  return ledger && ledger.paidPaise > 0 ? 'partial' : 'due';
}

/**
 * How an invoice was paid, for lists: every way money came in, in date order. With no payment recorded, a paid bill
 * falls back to the mode picked when it was issued (as the print does); an unpaid one has none.
 */
export function invoiceModeLabel(
  allPayments: readonly Pick<Payment, 'method' | 'notes' | 'advanceId' | 'refundOf' | 'receivedDate'>[],
  invoice: Pick<Invoice, 'paymentMode'>,
  status: PaymentStatus,
  clinic: PartnerNames = {}
): string {
  const payments = allPayments.filter((p) => !p.refundOf);
  if (payments.length === 0) return status === 'paid' ? invoice.paymentMode : '—';
  const ordered = [...payments].sort((a, b) => a.receivedDate.localeCompare(b.receivedDate));
  return [...new Set(ordered.map((p) => paymentModeLabel(p, clinic)))].join(' + ');
}

/**
 * Builds the formal payment ledger and computes the balance for an invoice printout.
 * Aggregates visit-level payments, gracefully falling back to legacy single-line
 * payment mode if no payments exist but the invoice is marked paid.
 */
export function buildInvoicePaymentLedger(
  invoice: Invoice,
  _visits: Visit[], // Provided if needed in future, currently payments are enough
  payments: Payment[],
  invoicePayment?: InvoicePayment,
  /** The advances any payment was drawn from, so its row can name the receipt. */
  advancesById: Map<string, Pick<PatientAdvance, 'receivedDate' | 'id'>> = new Map(),
  /** Names the partner on a payment it collected; its time zone dates the bill. */
  clinic: PartnerNames & { timezone?: string | null } = {}
): InvoiceLedger {
  const grossPaise = invoice.totalPaise;
  let paidPaise = 0;

  // Map any explicit payment rows linked to this invoice's visits
  let rows: LedgerRow[] = payments.map((p) => {
    paidPaise += p.amountPaise;
    const advance = p.advanceId ? advancesById.get(p.advanceId) : undefined;
    return {
      date: p.receivedDate,
      mode: paymentModeLabel(p, clinic),
      // An advance's own note ("Applied from advance received …") is the system's wording, not a reference.
      reference: p.advanceId ? (advance ? advanceReceiptLabel(advance) : null) : isInsurancePayment(p) ? null : p.notes?.trim() || null,
      amountPaise: p.amountPaise,
    };
  });

  // Fallback: If no explicit payment rows exist but the invoice was paid at issue
  // (or partially paid via legacy flows), we show a single line using the invoice's
  // legacy paymentMode field.
  if (rows.length === 0 && invoicePayment?.status && invoicePayment.status !== 'outstanding') {
    // For legacy paid invoices, the total is treated as paid.
    paidPaise = grossPaise;
    rows = [
      {
        date: clinicDateOf(invoice.issuedAt, clinic),
        mode: invoice.paymentMode,
        reference: null,
        amountPaise: grossPaise,
      },
    ];
  }

  // Sort chronological
  rows.sort((a, b) => a.date.localeCompare(b.date));

  // Cap balance at 0 so overpayments don't show as negative balance due on the print
  const balancePaise = Math.max(0, grossPaise - paidPaise);

  return {
    rows,
    grossPaise,
    paidPaise,
    balancePaise,
    excessPaise: Math.max(0, paidPaise - grossPaise),
  };
}
