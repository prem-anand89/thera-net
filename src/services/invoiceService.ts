import type {
  Invoice,
  InvoiceClinicalSnapshot,
  PaymentMode,
  UUID,
  Visit,
  VisitItem,
} from '@/domain/types';
import { db } from '@/lib/db';
import { fiscalYearOf } from '@/domain/fiscalYear';
import { departmentOf } from '@/domain/departments';
import {
  billingUnits,
  buildLineItems as buildLineItemsPure,
  groupVisitsForInvoicing,
} from '@/domain/invoiceLine';
import type { Repos } from '@/repositories/types';
import { getSupabase } from '@/lib/supabase';
import { rowToDomain } from '@/repositories/rowMapping';
import { createPaymentService } from './paymentService';

export const REFUSED_CHANGE =
  'A change to one of these visits was refused by the server. Fix or discard it from the unsynced changes notice, then give the bill.';

export const STILL_SYNCING =
  'Some of these services are still syncing. Try again in a moment.';

export const LINES_NOT_ARRIVED =
  "This visit's services haven't all arrived on this device yet. Try again in a moment.";

/**
 * True while any of these visits, their service lines or their revenue shares still has an entry in
 * the outbox. The server freezes a visit's lines the moment it has an invoice, so a line pushed after
 * issuing would be rejected and reverted — issue only once everything has reached the server. Reads
 * the tables directly (not the repos) so a soft-deleted line still waiting to push counts too.
 */
export async function pendingVisitSync(visitIds: UUID[]): Promise<'none' | 'syncing' | 'refused'> {
  if (visitIds.length === 0) return 'none';
  const [items, credits] = await Promise.all([
    db.visit_items.where('visitId').anyOf(visitIds).toArray(),
    db.visit_credits.where('visitId').anyOf(visitIds).toArray(),
  ]);
  const wanted = new Set<string>([
    ...visitIds.map((id) => `visits:${id}`),
    ...items.map((i) => `visit_items:${i.id}`),
    ...credits.map((c) => `visit_credits:${c.id}`),
  ]);
  const pending = await db.outbox.where('table').anyOf('visits', 'visit_items', 'visit_credits').toArray();
  // A settled entry is only a notice: this device already has the server's version of that row.
  const mine = pending.filter((e) => !e.settled && wanted.has(`${e.table}:${e.rowId}`));
  if (mine.length === 0) return 'none';
  // An entry with `error` set was rejected by the server and stays until fixed or discarded.
  return mine.some((e) => e.error) ? 'refused' : 'syncing';
}

async function assertNothingPending(visitIds: UUID[]): Promise<void> {
  const state = await pendingVisitSync(visitIds);
  if (state === 'refused') throw new Error(REFUSED_CHANGE);
  if (state === 'syncing') throw new Error(STILL_SYNCING);
}

/**
 * Invoice issuance is ONLINE-ONLY by design: gap-free sequential numbers per
 * clinic per fiscal year come from a row-locked counter inside the
 * issue_invoice() Postgres function. Minting numbers offline would risk
 * duplicates — the one thing an invoice book must never have.
 */
function ensureSnapshotDepartment(
  snapshot: InvoiceClinicalSnapshot | null | undefined,
  dept: 'clinic' | 'home' | 'ward'
): InvoiceClinicalSnapshot | null {
  if (dept === 'clinic' || snapshot?.placeOfService) return snapshot ?? null;
  if (snapshot) return { ...snapshot, placeOfService: dept };
  return {
    diagnosis: null,
    referringPhysician: null,
    physicianRegistrationNo: null,
    placeOfService: dept,
    treatmentPerformed: null,
  };
}

export function createInvoiceService(repos: Repos) {
  const isAvailable = (v: Visit, allowInvoiceId?: UUID) =>
    !v.invoiceId || v.invoiceId === allowInvoiceId;

  async function collectVisits(visit: Visit, allowInvoiceId?: UUID): Promise<Visit[]> {
    if (!visit.packageGroupId) return [visit];
    const dept = departmentOf(visit);
    const group = await repos.visits.listByPackageGroup(visit.packageGroupId);
    return group.filter((v) => isAvailable(v, allowInvoiceId) && departmentOf(v) === dept);
  }

  /**
   * Fetches and expands the requested visits into a flat list — every
   * uninvoiced sibling of a package visit gets pulled in too — but does no
   * grouping itself; that's `invoiceLine.ts`'s pure `groupVisitsForInvoicing`,
   * called separately by `buildLineItems` below. This half needs `repos`
   * (fetching by id and by package group), so it can't move into the pure
   * module; the grouping-key logic that follows it can and does.
   */
  async function resolveVisits(visitIds: UUID[], allowInvoiceId?: UUID): Promise<Visit[]> {
    const visits = await Promise.all(visitIds.map((id) => repos.visits.get(id)));
    const valid = visits.filter((v): v is Visit => v !== undefined);

    const allVisits: Visit[] = [];
    for (const visit of valid) {
      if (!isAvailable(visit, allowInvoiceId)) {
        throw new Error(`Visit ${visit.id} is already invoiced`);
      }
      allVisits.push(...(await collectVisits(visit, allowInvoiceId)));
    }
    // De-duplicated by invoiceLine.ts's groupVisitsForInvoicing, but this
    // flat list is also what's returned to the caller for markInvoiced/
    // p_visit_ids, so dedupe it here too rather than relying on the pure
    // function's side effect for a value used outside it.
    const seen = new Set<UUID>();
    const uniqueVisits = allVisits.filter((v) => (seen.has(v.id) ? false : (seen.add(v.id), true)));
    const depts = new Set(uniqueVisits.map((v) => departmentOf(v)));
    if (depts.size > 1) {
      throw new Error('Cannot combine visits from different departments on one invoice');
    }
    return uniqueVisits;
  }

  /**
   * Shared by issueForVisits and amendInvoice: resolves visits, groups and
   * builds line items via invoiceLine.ts's pure functions, and totals them
   * — but doesn't call the server. The two callers differ only in which
   * RPC they call and whether previously-invoiced visits are allowed in.
   */
  async function buildLineItems(
    visitIds: UUID[],
    allowInvoiceId?: UUID
  ): Promise<{
    allVisits: Visit[];
    lineItems: ReturnType<typeof buildLineItemsPure>['lineItems'];
    totalPaise: number;
    therapistId: UUID;
  }> {
    const allVisits = await resolveVisits(visitIds, allowInvoiceId);
    // One invoice line per service line (a visit without live lines stays one unit, as before).
    const items = await repos.visitItems.listByVisitIds(allVisits.map((v) => v.id));
    const itemsByVisit = new Map<UUID, VisitItem[]>();
    for (const i of items) itemsByVisit.set(i.visitId, [...(itemsByVisit.get(i.visitId) ?? []), i]);
    // A visit can reach the server before its lines (its device went offline mid-push). Billing it here
    // with only the lines that have arrived would invoice the wrong services — and the invoice then
    // freezes the late lines out. Older visits (no count) are not checked.
    for (const v of allVisits) {
      const expected = v.serviceLinesCount ?? null;
      if (expected !== null && (itemsByVisit.get(v.id)?.length ?? 0) < expected) {
        throw new Error(LINES_NOT_ARRIVED);
      }
    }
    const groups = groupVisitsForInvoicing(billingUnits(allVisits, itemsByVisit));

    const serviceIds = new Set([
      ...allVisits.map((v) => v.serviceCatalogId),
      ...items.map((i) => i.serviceCatalogId),
    ]);
    const catalogItems = await Promise.all(
      Array.from(serviceIds).map((id) => repos.catalog.get(id))
    );
    const serviceNameById = new Map(
      catalogItems
        .filter((c): c is NonNullable<typeof c> => c !== undefined)
        .map((c) => [c.id, c.name])
    );

    const { lineItems, totalPaise, therapistId } = buildLineItemsPure(groups, serviceNameById);
    return { allVisits, lineItems, totalPaise, therapistId };
  }

  return {
    /**
     * The referral block (diagnosis, referring physician, registration no.) for a bill's "Clinical
     * details", read on the server for people who can't read clinical notes themselves (front desk).
     * Null when offline, unavailable, or nothing is on file: the fields simply start empty.
     */
    async referralForVisit(
      visitId: UUID
    ): Promise<{ diagnosis?: string; referringPhysician?: string; physicianRegistrationNo?: string } | null> {
      const supabase = getSupabase();
      if (!supabase || !navigator.onLine) return null;
      const { data, error } = await supabase.rpc('get_invoice_referral', { p_visit_id: visitId });
      if (error || !data) return null;
      return data as { diagnosis?: string; referringPhysician?: string; physicianRegistrationNo?: string };
    },

    /**
     * The same referral block for ALL the visits on an invoice, with the ICD code, picked to fit the visits (the note written
     * for them, else the latest completed one up to the last visit). Falls back to the one-visit function when the newer one
     * is not on the server yet.
     */
    async referralForVisits(
      visitIds: UUID[]
    ): Promise<{ diagnosis?: string; diagnosisIcdCode?: string; referringPhysician?: string; physicianRegistrationNo?: string } | null> {
      const supabase = getSupabase();
      if (!supabase || !navigator.onLine || visitIds.length === 0) return null;
      const { data, error } = await supabase.rpc('get_invoice_referral_for_visits', { p_visit_ids: visitIds });
      if (error) {
        // Function not on this server yet (older deployment): read the first visit's referral instead.
        if (error.code === 'PGRST202' || error.code === '42883') return this.referralForVisit(visitIds[0]);
        return null;
      }
      return (data as { diagnosis?: string; diagnosisIcdCode?: string; referringPhysician?: string; physicianRegistrationNo?: string } | null) ?? null;
    },

    /**
     * Issues an invoice for a visit — for package visits, every uninvoiced
     * session in the package group goes on it, so the receipt lists all
     * session dates even though usually only session 1 carried the charge.
     */
    async issueForVisit(
      visitId: UUID,
      paymentMode: PaymentMode,
      clinicalSnapshot?: InvoiceClinicalSnapshot | null
    ): Promise<Invoice> {
      return this.issueForVisits([visitId], paymentMode, clinicalSnapshot);
    },

    /**
     * Issues a single invoice for multiple visits/packages. Groups visits by
     * service (packages by packageGroupId, everything else by service+price
     * — see invoiceLine.ts) into one line item per group, combining them
     * into a single invoice. All visits must belong to the same patient.
     *
     * `clinicalSnapshot` is optional and defaults to none; `IssueInvoiceDialog`
     * collects one, for a single visit or a Patient Profile bulk selection.
     */
    async issueForVisits(
      visitIds: UUID[],
      paymentMode: PaymentMode,
      clinicalSnapshot?: InvoiceClinicalSnapshot | null
    ): Promise<Invoice> {
      const supabase = getSupabase();
      if (!supabase) throw new Error('Supabase is not configured');
      if (!navigator.onLine) {
        throw new Error(
          'Invoice numbers are issued by the server to stay gap-free — reconnect and try again.'
        );
      }

      if (visitIds.length === 0) throw new Error('No visits selected');

      // Fetch first visit to get clinic/patient
      const firstVisit = await repos.visits.get(visitIds[0]);
      if (!firstVisit) throw new Error('Visit not found');

      const [clinic, patient] = await Promise.all([
        repos.clinics.get(firstVisit.clinicId),
        repos.patients.get(firstVisit.patientId),
      ]);
      if (!clinic || !patient) throw new Error('Missing clinic/patient data');

      const { allVisits, lineItems, totalPaise, therapistId } = await buildLineItems(visitIds);
      await assertNothingPending(allVisits.map((v) => v.id));

      const effectiveSnapshot = ensureSnapshotDepartment(clinicalSnapshot, departmentOf(allVisits[0]));

      const fy = fiscalYearOf(new Date(), clinic.fyStartMonth);
      const { data, error } = await supabase.rpc('issue_invoice', {
        p_clinic_id: clinic.id,
        p_fy_label: fy.label,
        p_patient_snapshot: {
          patientId: patient.id,
          mrno: patient.mrno,
          name: patient.name,
          age: patient.age,
          sex: patient.sex,
          phone: patient.phone,
        },
        p_line_items: lineItems,
        p_total_paise: totalPaise,
        p_payment_mode: paymentMode,
        p_therapist_id: therapistId,
        p_visit_ids: allVisits.map((v) => v.id),
        p_clinical_snapshot: effectiveSnapshot,
      });
      if (error) throw new Error(`Could not issue invoice: ${error.message}`);

      const invoice = rowToDomain<Invoice>(data as Record<string, unknown>);
      await repos.invoices.putLocal(invoice);
      await repos.visits.markInvoiced(
        allVisits.map((v) => v.id),
        invoice.id
      );
      return invoice;
    },

    /**
     * Amends an already-issued invoice — for a TPA/insurance correction
     * (e.g. added visit dates) — by issuing a NEW invoice that supersedes
     * it, rather than editing the original (invoices are immutable).
     * `visitIds` may include visits already on `originalInvoiceId` (they
     * get re-pointed to the new invoice) plus any newly-added, previously
     * uninvoiced visits. The original invoice row itself is never touched.
     *
     * `clinicalSnapshot` defaults to carrying the original invoice's own
     * snapshot forward unchanged — editing it during an amendment is a
     * deliberate future follow-up, not this phase (Phase 1 plan, 1.4).
     */
    async amendInvoice(
      originalInvoiceId: UUID,
      visitIds: UUID[],
      paymentMode: PaymentMode,
      clinicalSnapshot?: InvoiceClinicalSnapshot | null
    ): Promise<Invoice> {
      const supabase = getSupabase();
      if (!supabase) throw new Error('Supabase is not configured');
      if (!navigator.onLine) {
        throw new Error(
          'Invoice numbers are issued by the server to stay gap-free — reconnect and try again.'
        );
      }

      if (visitIds.length === 0) throw new Error('No visits selected');

      const original = await repos.invoices.get(originalInvoiceId);
      if (!original) throw new Error('Original invoice not found');

      const [clinic, firstVisit] = await Promise.all([
        repos.clinics.get(original.clinicId),
        repos.visits.get(visitIds[0]),
      ]);
      if (!clinic || !firstVisit) throw new Error('Missing clinic/visit data');

      const { allVisits, lineItems, totalPaise, therapistId } = await buildLineItems(
        visitIds,
        originalInvoiceId
      );
      await assertNothingPending(allVisits.map((v) => v.id));

      const origVisits = await repos.visits.listByInvoiceId(originalInvoiceId);
      if (origVisits.length > 0 && allVisits.length > 0 && departmentOf(origVisits[0]) !== departmentOf(allVisits[0])) {
        throw new Error('Cannot combine visits from different departments on one invoice');
      }

      const baseSnapshot =
        clinicalSnapshot !== undefined ? clinicalSnapshot : (original.clinicalSnapshot ?? null);
      const effectiveSnapshot = ensureSnapshotDepartment(baseSnapshot, departmentOf(allVisits[0]));

      const { data, error } = await supabase.rpc('amend_invoice', {
        p_original_invoice_id: originalInvoiceId,
        p_clinic_id: clinic.id,
        p_fy_label: original.fyLabel,
        p_patient_snapshot: original.patientSnapshot,
        p_line_items: lineItems,
        p_total_paise: totalPaise,
        p_payment_mode: paymentMode,
        p_therapist_id: therapistId,
        p_visit_ids: allVisits.map((v) => v.id),
        p_clinical_snapshot: effectiveSnapshot,
      });
      if (error) throw new Error(`Could not amend invoice: ${error.message}`);

      const invoice = rowToDomain<Invoice>(data as Record<string, unknown>);
      await repos.invoices.putLocal(invoice);
      await repos.visits.markInvoiced(
        allVisits.map((v) => v.id),
        invoice.id
      );
      // The amendment is a brand-new invoice with no status row, which reads
      // as PAID. Payments already recorded stay on the re-pointed visits, so
      // derive its real state from them: unpaid stays outstanding, a raised
      // total leaves a balance, an unchanged fully paid one stays paid.
      await createPaymentService(repos).reconcileInvoiceStatus(clinic.id, invoice);
      return invoice;
    },

    /**
     * Voids an issued invoice: it keeps its number (the series stays gap-free)
     * but is marked void, and its visits are released so a wrong price,
     * patient or date can be corrected and billed again with a new invoice.
     * Payments already recorded stay with the visits. Online-only, like
     * issuing — the server does the work (`void_invoice()`), this just
     * mirrors the result locally so the screen updates at once.
     */
    async voidInvoice(invoiceId: UUID, reason: string): Promise<void> {
      const supabase = getSupabase();
      if (!supabase) throw new Error('Supabase is not configured');
      if (!navigator.onLine) throw new Error('Voiding an invoice needs a connection — reconnect and try again.');
      if (!reason.trim()) throw new Error('Enter a reason for voiding this invoice');
      const invoice = await repos.invoices.get(invoiceId);
      if (!invoice) throw new Error('Invoice not found');

      const { data, error } = await supabase.rpc('void_invoice', {
        p_invoice_id: invoiceId,
        p_reason: reason.trim(),
      });
      if (error) throw new Error(`Could not void invoice: ${error.message}`);

      const visits = (await repos.visits.list({ clinicId: invoice.clinicId })).filter(
        (v) => v.invoiceId === invoiceId
      );
      await repos.visits.markUninvoiced(visits.map((v) => v.id));
      const now = new Date().toISOString();
      const existing = await repos.invoicePayments.getByInvoiceId(invoiceId);
      await repos.invoicePayments.putLocal({
        id: (data as string | null) ?? existing?.id ?? crypto.randomUUID(),
        clinicId: invoice.clinicId,
        invoiceId,
        status: 'void',
        paidAt: null,
        voidReason: reason.trim(),
        voidedAt: now,
        updatedAt: now,
      });
    },

    /**
     * Computes what issuing an invoice for these visits WOULD produce —
     * same line-item build `issueForVisits` itself calls, just without the
     * `issue_invoice` RPC — so `IssueInvoiceDialog`'s preview step is
     * guaranteed to match the real thing rather than an approximation of
     * it. Read-only: touches no visit/invoice state.
     */
    /** Every visit an invoice for these would cover, including the package sessions issuing pulls in. */
    visitsOnInvoice(visitIds: UUID[]): Promise<Visit[]> {
      return resolveVisits(visitIds);
    },

    async previewLineItems(visitIds: UUID[]): Promise<{
      lineItems: ReturnType<typeof buildLineItemsPure>['lineItems'];
      totalPaise: number;
    }> {
      const { lineItems, totalPaise } = await buildLineItems(visitIds);
      return { lineItems, totalPaise };
    },

    /**
     * Edits an already-issued invoice's clinical-context snapshot in place
     * — the one thing on an invoice that isn't the financial record itself
     * (diagnosis/referring physician/place of service/treatment performed).
     * Everything else stays immutable; a correction to the amount or line
     * items still goes through amendInvoice above. See migration
     * 20260827000004 for the server-side enforcement of that split.
     */
    async updateClinicalDetails(
      invoiceId: UUID,
      clinicId: UUID,
      clinicalSnapshot: InvoiceClinicalSnapshot | null
    ): Promise<Invoice> {
      const supabase = getSupabase();
      if (!supabase) throw new Error('Supabase is not configured');
      if (!navigator.onLine) {
        throw new Error('Editing an invoice needs a connection — reconnect and try again.');
      }

      const { data, error } = await supabase.rpc('update_invoice_clinical_details', {
        p_invoice_id: invoiceId,
        p_clinic_id: clinicId,
        p_clinical_snapshot: clinicalSnapshot,
      });
      if (error) throw new Error(`Could not update invoice details: ${error.message}`);

      const invoice = rowToDomain<Invoice>(data as Record<string, unknown>);
      await repos.invoices.putLocal(invoice);
      return invoice;
    },
  };
}
