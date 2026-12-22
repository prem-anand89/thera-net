import { Invoice, Payment, InvoicePayment, Visit, PaymentMethod, PatientAdvance } from './types';
import { advanceReceiptLabel } from './advanceReceipt';
import { formatDateDMY } from './fiscalYear';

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
}

const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  bank_transfer: 'Bank Transfer',
  cheque: 'Cheque',
  partner: 'Collected by partner',
};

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
  advancesById: Map<string, Pick<PatientAdvance, 'receivedDate' | 'id'>> = new Map()
): InvoiceLedger {
  const grossPaise = invoice.totalPaise;
  let paidPaise = 0;

  // Map any explicit payment rows linked to this invoice's visits
  let rows: LedgerRow[] = payments.map((p) => {
    paidPaise += p.amountPaise;
    const advance = p.advanceId ? advancesById.get(p.advanceId) : undefined;
    return {
      date: p.receivedDate,
      mode: p.advanceId ? 'Advance' : PAYMENT_METHOD_LABELS[p.method] || p.method,
      // An advance's own note ("Applied from advance received …") is the system's wording, not a reference.
      reference: p.advanceId ? (advance ? advanceReceiptLabel(advance) : null) : p.notes?.trim() || null,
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
        date: invoice.issuedAt.split('T')[0] ?? '',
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
