import type { PatientAdvance, PaymentMethod, Payment, UUID, Visit } from '@/domain/types';
import type { Paise } from '@/domain/money';
import type { Repos } from '@/repositories/types';
import { departmentOf, type Department } from '@/domain/departments';
import { advancesForDepartment } from '@/domain/departmentMoney';
import { allocateAcrossVisits } from './allocate';
import { createPaymentService } from './paymentService';

export { allocateAcrossVisits };

/** What was given back from an advance (its refunds are rows of their own, with a negative amount). */
export function refundedPaise(advanceId: UUID, advances: readonly PatientAdvance[]): Paise {
  return advances.reduce((sum, a) => (a.refundOf === advanceId && !a.deleted ? sum - a.amountPaise : sum), 0);
}

/**
 * Money received ahead of treatment. An advance is not a `Payment` row
 * until drawn down against real visits (`applyAdvance`) — until then it's
 * invisible to `computeVisitPaymentState` and everything derived from it,
 * by design.
 */
export function createAdvanceService(repos: Repos) {
  return {
    /** D4: no numbered receipt series yet — identified by date + short id,
     *  same as any other record. A gap-free counter can be added later
     *  with no data migration if it turns out to matter. */
    async recordAdvance(
      clinicId: UUID,
      patientId: UUID,
      amountPaise: Paise,
      method: PaymentMethod,
      receivedDate: string,
      notes: string | null = null,
      department: Department = 'clinic'
    ): Promise<PatientAdvance> {
      const advance: PatientAdvance = {
        id: crypto.randomUUID(),
        clinicId,
        patientId,
        amountPaise,
        method,
        receivedDate,
        receiptNo: null,
        notes,
        department,
        status: 'open',
        deleted: false,
        updatedAt: new Date().toISOString(),
      };
      await repos.patientAdvances.put(advance);
      return advance;
    },

    /** Remaining balance = amount_paise − sum(payments where advance_id = a.id) − what was refunded. */
    async advanceBalance(_clinicId: UUID, advance: PatientAdvance): Promise<Paise> {
      const drawnDown = (await repos.payments.listByAdvanceId(advance.id)).reduce((sum, p) => sum + p.amountPaise, 0);
      const refunded = refundedPaise(advance.id, await repos.patientAdvances.listByPatient(advance.clinicId, advance.patientId));
      return Math.max(0, advance.amountPaise - drawnDown - refunded);
    },

    /** Every open advance for a patient, with its live remaining balance. */
    async openAdvancesWithBalance(
      clinicId: UUID,
      patientId: UUID,
      department?: Department
    ): Promise<{ advance: PatientAdvance; remainingPaise: Paise }[]> {
      const all = await repos.patientAdvances.listByPatient(clinicId, patientId);
      const advances = all.filter((a) => a.status === 'open' && !a.refundOf);
      const drawnDownByAdvance = new Map<UUID, Paise>();
      for (const advance of advances) {
        const drawn = (await repos.payments.listByAdvanceId(advance.id)).reduce((sum, p) => sum + p.amountPaise, 0);
        drawnDownByAdvance.set(advance.id, drawn);
      }
      const balances = advances
        .map((advance) => ({
          advance,
          remainingPaise: Math.max(
            0,
            advance.amountPaise - (drawnDownByAdvance.get(advance.id) ?? 0) - refundedPaise(advance.id, all)
          ),
        }))
        .filter((a) => a.remainingPaise > 0);
      return department ? advancesForDepartment(department, balances) : balances;
    },

    /**
     * Draws down an advance against one or more visits, allocating via the
     * same `allocateAcrossVisits` logic `recordInvoicePayment` uses. Flips
     * the advance to `'exhausted'` once its balance reaches zero. Stamps
     * `advanceId` on each `Payment` row so `advanceBalance` can find them
     * again; `visitId` stays required on `Payment` exactly as for any other
     * payment, so `computeVisitPaymentState` needs no changes at all.
     */
    async applyAdvance(
      clinicId: UUID,
      advance: PatientAdvance,
      visits: Visit[],
      amountPaise: Paise,
      receivedDate: string
    ): Promise<void> {
      const advDept: Department =
        advance.department === 'home' || advance.department === 'ward' ? advance.department : 'clinic';
      if (visits.some((v) => departmentOf(v) !== advDept)) {
        throw new Error('Advance belongs to a different department than this visit.');
      }
      const remaining = await this.advanceBalance(clinicId, advance);
      if (amountPaise > remaining) {
        throw new Error("Amount exceeds this advance's remaining balance.");
      }

      const paidByVisit = new Map<UUID, Paise>();
      let visitsOutstandingPaise = 0;
      for (const v of visits) {
        const existing = await repos.payments.listByVisit(v.id);
        const paid = existing.reduce((sum, p) => sum + p.amountPaise, 0);
        paidByVisit.set(v.id, paid);
        visitsOutstandingPaise += Math.max(0, v.actualBillPaise - paid);
      }
      // Without this, allocateAcrossVisits silently stops once every visit's
      // own bill is covered, leaving any excess unrecorded while the advance
      // below is still marked drawn down by the full amountPaise — money
      // that would otherwise vanish from the ledger with no Payment row to
      // show where it went.
      if (amountPaise > visitsOutstandingPaise) {
        throw new Error('Amount exceeds what these visits actually owe.');
      }

      const ordered = [...visits].sort((a, b) => a.visitDate.localeCompare(b.visitDate));
      await allocateAcrossVisits(ordered, paidByVisit, amountPaise, async (visitId, slicePaise) => {
        const payment: Payment = {
          id: crypto.randomUUID(),
          clinicId,
          visitId,
          amountPaise: slicePaise,
          method: advance.method,
          receivedDate,
          notes: `Applied from advance received ${advance.receivedDate}`,
          advanceId: advance.id,
          updatedAt: new Date().toISOString(),
        };
        await repos.payments.put(payment);
      });

      if (remaining - amountPaise <= 0) {
        await repos.patientAdvances.put({
          ...advance,
          status: 'exhausted',
          updatedAt: new Date().toISOString(),
        });
      }

      // An invoice fully covered by the advance must read as paid: its
      // paid/outstanding flag is only written by the invoice payment paths,
      // so without this it would keep showing (and chasing) a balance that
      // is already settled.
      const invoiceIds = [...new Set(visits.map((v) => v.invoiceId).filter((id): id is UUID => Boolean(id)))];
      // Best effort: the payments and the advance update above are already saved,
      // so a failure here must not make the caller think the draw-down failed.
      try {
        const paymentSvc = createPaymentService(repos);
        for (const invoiceId of invoiceIds) {
          const invoice = await repos.invoices.get(invoiceId);
          if (invoice) await paymentSvc.reconcileInvoiceStatus(clinicId, invoice);
        }
      } catch (e) {
        console.error('Could not update the invoice status after applying an advance', e);
      }
    },
  };
}
