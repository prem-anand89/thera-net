import type {
  Invoice,
  InvoicePayment,
  Payment,
  PaymentStatus,
  PaymentMethod,
  UUID,
} from '@/domain/types';
import type { Repos } from '@/repositories/types';
import type { Paise } from '@/domain/money';
import { formatAmount } from '@/domain/money';
import { allocateAcrossVisits } from './allocate';
import { isCashInHand } from '@/domain/paymentMethods';

/**
 * Pure repo CRUD, deliberately separate from invoiceService (which is
 * coupled to the issue_invoice Supabase RPC and has no existing tests).
 * Callers set the initial status right after issuing an invoice, and toggle
 * it later from the Invoices page.
 */
export function createPaymentService(repos: Repos) {
  async function setStatus(
    invoiceId: UUID,
    clinicId: UUID,
    // 'void' is never set from here — only the server's void_invoice() does it.
    status: Exclude<PaymentStatus, 'void'>
  ): Promise<InvoicePayment> {
    const existing = await repos.invoicePayments.getByInvoiceId(invoiceId);
    const payment: InvoicePayment = {
      id: existing?.id ?? crypto.randomUUID(),
      clinicId,
      invoiceId,
      status,
      paidAt: status === 'paid' ? new Date().toISOString() : null,
      updatedAt: new Date().toISOString(),
    };
    await repos.invoicePayments.put(payment);
    return payment;
  }

  /**
   * How much of an invoice has actually been collected so far. There's no
   * amount column on invoice_payments (invoices are immutable, and that
   * table is just a paid/outstanding flag per invoice) — instead this sums
   * the same visit-scoped `payments` rows the direct-payment (no-invoice)
   * path already uses, across every visit this invoice covers. Works for
   * the common one-visit invoice and for a package invoice spanning several
   * visits alike.
   */
  async function invoiceBalance(
    _clinicId: UUID,
    invoice: Invoice
  ): Promise<{ paidPaise: Paise; remainingPaise: Paise }> {
    const visits = await repos.visits.listByInvoiceId(invoice.id);
    let paidPaise = 0;
    for (const v of visits) {
      const payments = await repos.payments.listByVisit(v.id);
      paidPaise += payments.reduce((sum, p) => sum + p.amountPaise, 0);
    }
    return { paidPaise, remainingPaise: Math.max(0, invoice.totalPaise - paidPaise) };
  }

  /**
   * Records a payment (partial or full) against an invoice. Reuses the
   * `payments` table rather than adding an amount column to
   * invoice_payments — see invoiceBalance above. The entered amount is
   * allocated across the invoice's constituent visits in date order (each
   * visit's own bill as the ceiling for what lands on it), so a package
   * invoice covering several visits still leaves every individual visit's
   * own payment state (computeVisitPaymentState) correct. Once the running
   * total reaches the invoice total, the invoice is marked paid the same
   * way the "Mark paid" toggle already does.
   */
  async function recordInvoicePayment(
    clinicId: UUID,
    invoice: Invoice,
    amountPaise: Paise,
    method: PaymentMethod,
    receivedDate: string,
    notes: string | null
  ): Promise<void> {
    const visits = await repos.visits.listByInvoiceId(invoice.id); // live visits, oldest first
    if (visits.length === 0) {
      throw new Error('No visits found for this invoice — nothing to record the payment against.');
    }

    const paidByVisit = new Map<UUID, Paise>();
    let alreadyPaid = 0;
    for (const v of visits) {
      const payments = await repos.payments.listByVisit(v.id);
      const paid = payments.reduce((sum, p) => sum + p.amountPaise, 0);
      paidByVisit.set(v.id, paid);
      alreadyPaid += paid;
    }

    const remaining = invoice.totalPaise - alreadyPaid;
    if (amountPaise > remaining) {
      throw new Error(`Amount exceeds the outstanding balance of ${formatAmount(remaining)}.`);
    }

    await allocateAcrossVisits(visits, paidByVisit, amountPaise, async (visitId, slicePaise) => {
      const payment: Payment = {
        id: crypto.randomUUID(),
        clinicId,
        visitId,
        amountPaise: slicePaise,
        method,
        receivedDate,
        notes,
        updatedAt: new Date().toISOString(),
      };
      await repos.payments.put(payment);
    });

    if (alreadyPaid + amountPaise >= invoice.totalPaise) {
      await setStatus(invoice.id, clinicId, 'paid');
    }
  }

  /**
   * "Collected now" at invoice time: records whatever the invoice's visits
   * haven't already received as a real payment (method, date) and marks the
   * invoice paid. Flipping only the paid flag would leave the cash out of the
   * Daybook and the by-method totals, which are built from `payments` rows.
   * Nothing extra is written when the visits were already paid in full (a
   * visit saved as "paid" logged its payment up front).
   */
  async function collectInvoiceNow(
    clinicId: UUID,
    invoice: Invoice,
    method: PaymentMethod,
    receivedDate: string,
    notes: string | null = null
  ): Promise<void> {
    const { remainingPaise } = await invoiceBalance(clinicId, invoice);
    if (remainingPaise > 0) {
      await recordInvoicePayment(clinicId, invoice, remainingPaise, method, receivedDate, notes);
    }
    await setStatus(invoice.id, clinicId, 'paid');
  }

  /**
   * Re-derives an invoice's paid/outstanding flag from what has actually been
   * recorded against its visits. Any money write that doesn't go through
   * `recordInvoicePayment` (applying an advance, amending an invoice) calls
   * this so the stored flag can't drift: with no row an invoice reads as
   * paid, so a missed update silently hides what is owed. A void invoice is
   * left alone — only the server's void_invoice() sets or clears that.
   */
  async function reconcileInvoiceStatus(clinicId: UUID, invoice: Invoice): Promise<void> {
    const existing = await repos.invoicePayments.getByInvoiceId(invoice.id);
    if (existing?.status === 'void') return;
    // Payments hang off visits. With every visit deleted there is nothing to
    // derive a balance from, and "no payments" would wrongly read as unpaid.
    const liveVisits = await repos.visits.listByInvoiceId(invoice.id);
    if (liveVisits.length === 0) return;
    const { remainingPaise } = await invoiceBalance(clinicId, invoice);
    await setStatus(invoice.id, clinicId, remainingPaise === 0 ? 'paid' : 'outstanding');
  }

  return { setStatus, invoiceBalance, recordInvoicePayment, collectInvoiceNow, reconcileInvoiceStatus };
}

/**
 * Direct payment service: log cash/UPI/etc payments independent of invoices.
 * These represent actual money received, whether or not an invoice was
 * generated. Routed through repos.payments (not raw Dexie) so writes go
 * through the same outbox/sync path as every other table.
 */
export function createDirectPaymentService(repos: Repos) {
  return {
    /**
     * Log a payment received for a visit. Capped at the visit's own
     * remaining due, same ceiling `recordInvoicePayment` already enforces
     * for the invoiced path — without it, a fat-fingered amount (typed
     * freehand in TakePaymentDialog, unlike the invoice path's
     * pre-filled/validated total) would silently overpay and the excess
     * would never be recorded, refunded, or flagged anywhere; the visit
     * just reads as "paid" with no trace of the extra money.
     */
    async logPayment(
      clinicId: UUID,
      visitId: UUID,
      amountPaise: Paise,
      method: PaymentMethod,
      receivedDate: string,
      notes: string | null = null
    ): Promise<Payment> {
      const visit = await repos.visits.get(visitId);
      if (!visit) throw new Error('Visit not found.');
      const existing = await repos.payments.listByVisit(visitId);
      const alreadyPaid = existing.reduce((sum, p) => sum + p.amountPaise, 0);
      const remaining = visit.actualBillPaise - alreadyPaid;
      if (amountPaise > remaining) {
        throw new Error(`Amount exceeds the outstanding balance of ${formatAmount(Math.max(0, remaining))}.`);
      }
      const payment: Payment = {
        id: crypto.randomUUID(),
        clinicId,
        visitId,
        amountPaise,
        method,
        receivedDate,
        notes,
        updatedAt: new Date().toISOString(),
      };
      await repos.payments.put(payment);
      // A payment on an invoiced visit changes that invoice's balance, so keep its
      // paid/outstanding flag in step (best effort: the money is already recorded).
      if (visit.invoiceId) {
        try {
          const invoice = await repos.invoices.get(visit.invoiceId);
          if (invoice) await createPaymentService(repos).reconcileInvoiceStatus(clinicId, invoice);
        } catch (e) {
          console.error('Could not update the invoice status', e);
        }
      }
      return payment;
    },

    /** All payments for a clinic on a specific date. */
    paymentsOnDate(clinicId: UUID, date: string): Promise<Payment[]> {
      return repos.payments.listByDate(clinicId, date);
    },

    /** Total received by the clinic on a specific date (what the partner collected is not the clinic's cash). */
    async collectedOnDate(clinicId: UUID, date: string): Promise<Paise> {
      const payments = await repos.payments.listByDate(clinicId, date);
      return payments.filter((p) => isCashInHand(p.method)).reduce((sum, p) => sum + p.amountPaise, 0);
    },

    /** Total collected for a date range. */
    async collectedInRange(clinicId: UUID, fromDate: string, toDate: string): Promise<Paise> {
      const payments = await repos.payments.list(clinicId);
      return payments
        .filter((p) => p.receivedDate >= fromDate && p.receivedDate <= toDate && isCashInHand(p.method))
        .reduce((sum, p) => sum + p.amountPaise, 0);
    },

    /** Payments by method for a date. */
    async paymentsBreakdown(clinicId: UUID, date: string): Promise<Record<PaymentMethod, Paise>> {
      const payments = await repos.payments.listByDate(clinicId, date);
      const breakdown: Record<PaymentMethod, Paise> = {
        cash: 0,
        upi: 0,
        card: 0,
        bank_transfer: 0,
        cheque: 0,
        partner: 0,
      };
      payments.forEach((p) => {
        breakdown[p.method] += p.amountPaise;
      });
      return breakdown;
    },

    /** Delete a payment (e.g., if logged by mistake). */
    deletePayment(paymentId: UUID): Promise<void> {
      return repos.payments.delete(paymentId);
    },

    /** All payments for a visit. */
    paymentsForVisit(visitId: UUID): Promise<Payment[]> {
      return repos.payments.listByVisit(visitId);
    },

    /** Total paid for a visit across all payments. */
    async totalPaidForVisit(visitId: UUID): Promise<Paise> {
      const payments = await repos.payments.listByVisit(visitId);
      return payments.reduce((sum, p) => sum + p.amountPaise, 0);
    },
  };
}
