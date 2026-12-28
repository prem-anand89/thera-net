import type { SettlementVisit } from '@/domain/partnerSettlement';
import { toLocalDateStr } from '@/domain/schedule';
import {
  REFERRING_SOURCE_LABELS,
  referringSourceDetailLabel,
  type Patient,
  type UUID,
  type Visit,
  type VisitItem,
  type AppointmentStatus,
} from '@/domain/types';
import { normalizeReferrerName } from '@/domain/patientReferral';
import type { Paise } from '@/domain/money';
import { lineNets } from '@/domain/visitLines';
import { currentWeekRange, monthDateRange, type FyMonth } from '@/domain/fiscalYear';
import {
  daysSince,
  groupOpenPackages,
  isNearingCompletion,
  isStale,
  packageExpiryState,
  type PackageExpiryState,
  STALE_PACKAGE_DAYS,
} from '@/domain/packageTracking';
import {
  computeVisitPaymentState,
  hasDue,
  isCollected,
  visitDuePaise,
  type VisitPaymentState,
} from '@/domain/paymentState';
import type { Repos } from '@/repositories/types';
import { enquiryJourney, openEnquiries, type DateRange } from '@/domain/enquiryStats';
import { inDepartment, invoiceDepartment, type Department } from '@/domain/departments';
import { createReportService, type MonthlyReport } from './reportService';
import { isCashInHand, isFullyPartnerCollected, partnerPaymentsByVisit } from '@/domain/paymentMethods';
import { collectionsByMethod, type CollectionsByMethod } from '@/domain/collectionsByMethod';
import { paymentsForDepartment, advancesForDepartment, inDepartmentList } from '@/domain/departmentMoney';

export interface OpenPackageRow {
  packageGroupId: UUID;
  patientId: UUID;
  patientName: string;
  phone: string | null;
  /** Asked not to be messaged: no "Send reminder". */
  doNotMessage?: boolean;
  mrno: string;
  serviceName: string;
  sessionsLogged: number;
  packageTotal: number;
  startedOn: string;
  lastVisitOn: string;
  lastVisitId: UUID;
  daysSinceLastVisit: number;
  stale: boolean;
  /** 2 or fewer sessions left — see `isNearingCompletion`. Independent of
   *  `stale`: a package can be actively attended and still running out. */
  nearingCompletion: boolean;
  /** Last valid day, or null when the package doesn't expire. */
  expiresOn: string | null;
  expiry: PackageExpiryState;
  /** Therapist who logged the package's first session — for "my open packages" scoping. */
  startedByTherapistId: UUID;
  startedByTherapistName: string;
}

export interface OutstandingInvoiceRow {
  invoiceId: UUID;
  invoiceNo: string;
  patientName: string;
  mrno: string;
  /** The invoice's full total. */
  totalPaise: Paise;
  /** Recorded against the invoice's visits so far. */
  paidPaise: Paise;
  /** Total minus paid — what is actually still owed. */
  remainingPaise: Paise;
  issuedAt: string;
  daysOutstanding: number;
  /** A live visit the invoice covers, or null when none is left (the visit was removed). Payment needs one; without it the only way to clear the invoice is to void it. */
  visitId: UUID | null;
  patientId: UUID | null;
}

export interface OutstandingSummary {
  rows: OutstandingInvoiceRow[];
  /** Sum of what is still owed (remaining, not invoice totals). */
  totalPaise: Paise;
  count: number;
}

/** Money billed but not yet received, across every visit (see `duesSummary`). */
export interface DuesSummary {
  totalPaise: Paise;
  /** Visits that still owe something. */
  visitCount: number;
  patientCount: number;
}

export interface NeedsReceiptRow {
  visitId: UUID;
  visitDate: string;
  patientId: UUID;
  patientName: string;
  mrno: string;
  serviceName: string;
  /** What was actually collected — equals the visit's bill by definition
   *  of `collected_no_receipt` (fully collected, no invoice yet). */
  collectedPaise: Paise;
}

export interface MonthlyCollection {
  billedPaise: Paise;
  collectedPaise: Paise;
  /** null when nothing was billed that month — a rate of the empty set
   *  isn't 0%, it's undefined, and showing "0%" would read as a bad month
   *  rather than an inactive one. */
  collectionRatePct: number | null;
  /** Of the month's visits, what the partner collected at its own counter (`partner` payments) — not in the clinic's hands. */
  partnerCollectedPaise: Paise;
  partnerCollectedVisitCount: number;
  /** Each paid visit's money and shares, for working out who owes whom (`settlementBalance`). */
  settlementVisits: SettlementVisit[];
}

export interface RepeatVisitStats {
  /** Visits this month where the same patient's immediately preceding
   *  visit (any time before, not just within the month) was ≤30 days
   *  earlier. */
  repeatCount: number;
  totalVisits: number;
  ratePct: number | null;
}

export interface ServiceUsageRow {
  serviceId: UUID;
  serviceName: string;
  visitCount: number;
  totalBilledPaise: Paise;
}

export interface ModalityUsageRow {
  modality: string;
  count: number;
}

export interface TreatmentUsageRow {
  treatmentId: UUID;
  count: number;
}

import type { ServiceUsageCountRow } from '@/domain/serviceUsage';
export type { ServiceUsageCountRow } from '@/domain/serviceUsage';

export interface ConditionUsagePatientRow {
  patientId: UUID;
  patientName: string;
  mrno: string;
  visitCount: number;
  revenuePaise: Paise;
}

export interface ConditionUsageRow {
  condition: string;
  count: number;
  patients: ConditionUsagePatientRow[];
}

/** condition is free text (therapists type it in, no fixed list) — capping
 *  to the top N and folding the rest into "Other" keeps this chartable
 *  without inventing a taxonomy that doesn't exist. One slot short of
 *  SERIES_COLORS' 8 so "Other" itself gets its own stable color. */
export const CONDITION_TOP_N = 7;

/** Merges patients by the normalised referring name ("Dr. Mehta" = "Dr Mehta"), showing the most common spelling. */
export function groupReferralDetails(rows: readonly ReferralSourcePatientRow[]): ReferralDetailGroup[] {
  const groups = new Map<string, { spellings: Map<string, number>; patients: number; visits: number; revenue: number }>();
  for (const r of rows) {
    const raw = r.detail?.trim() ?? '';
    const key = normalizeReferrerName(raw) || '\u0000unspecified';
    const g = groups.get(key) ?? { spellings: new Map(), patients: 0, visits: 0, revenue: 0 };
    if (raw) g.spellings.set(raw, (g.spellings.get(raw) ?? 0) + 1);
    g.patients += 1;
    g.visits += r.visitCount;
    g.revenue += r.revenuePaise;
    groups.set(key, g);
  }
  return [...groups.values()]
    .map((g) => ({
      name: [...g.spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? 'Unspecified',
      patients: g.patients,
      visits: g.visits,
      revenuePaise: g.revenue as Paise,
    }))
    .sort((a, b) => b.revenuePaise - a.revenuePaise);
}

export interface ReferralSourcePatientRow {
  patientId: UUID;
  patientName: string;
  mrno: string;
  /** patient.referringSourceDetail — the doctor/hospital name for those two sources, free text otherwise. */
  detail: string | null;
  visitCount: number;
  revenuePaise: Paise;
}

/** One referring doctor / hospital / patient under a source, with spellings that normalise alike merged (R2). */
export interface ReferralDetailGroup {
  /** The most common spelling in the group ("Unspecified" when no name was recorded). */
  name: string;
  patients: number;
  visits: number;
  revenuePaise: Paise;
}

export interface ReferralSourceStat {
  source: string;
  count: number;
  /** Conversion (R2): non-deleted patients tagged with this source (including those with no visit yet). */
  registered: number;
  /** Of those, how many have at least one visit in the department scope. */
  visited: number;
  /** Of those, how many have two or more visits in scope. */
  returned: number;
  /** Per referring name (merged by `normalizeReferrerName`); empty for a source with no detail field. */
  groups: ReferralDetailGroup[];
  revenuePaise: Paise;
  avgRevenuePaise: Paise;
  /** Detail-field label for this source (e.g. "Referring doctor"), or null if it needs none. */
  detailLabel: string | null;
  patients: ReferralSourcePatientRow[];
}

export interface RecentVisitRow {
  visitId: UUID;
  visitDate: string;
  patientId: UUID;
  patientName: string;
  mrno: string;
  condition: string | null;
  phone: string | null;
  therapistName: string;
  serviceName: string;
  sessionIndex: number | null;
  packageTotal: number | null;
  treatmentNotes: string | null;
  billPaise: Paise;
  hasInvoice: boolean;
  invoiceId: UUID | null;
  /** Unpaid amount — no invoice yet, or invoiced but still outstanding. 0 once collected. */
  outstandingPaise: Paise;
}

export interface WeeklySummary {
  visitCount: number;
  /**
   * Take-home actually collected for this Mon–Sun week's visits — sums the
   * post-tax figure of visits that are invoiced AND paid. In simple mode
   * post-tax equals the bill, so this is just the collected bill amount.
   */
  collectedPaise: Paise;
}

export interface MonthlyNewCounts {
  newPackages: number;
  newPatients: number;
}

export type TodayPaymentState = VisitPaymentState;

export interface TodayVisitRow {
  visitId: UUID;
  patientId: UUID;
  patientName: string;
  mrno: string;
  age: number | null;
  sex: 'M' | 'F' | 'Other' | null;
  condition: string | null;
  phone: string | null;
  therapistId: UUID;
  therapistName: string;
  /** Where the visit was; absent or null reads as Clinic. */
  location?: string | null;
  /** Inpatient stay this visit belongs to, if any. */
  admissionId?: UUID | null;
  serviceName: string;
  treatmentNotes: string | null;
  treatmentIds: UUID[];
  sessionIndex: number | null;
  packageTotal: number | null;
  packageGroupId: UUID | null;
  billPaise: Paise;
  invoiceId: UUID | null;
  paymentState: TodayPaymentState;
  /** Set when this visit's revenue is already shared with another therapist. */
  sharedTherapistId: UUID | null;
  /** The assisting therapist's share (0-100) and resolved name, set
   *  together with `sharedTherapistId` — see `VisitCardData.sharedPct` in
   *  `VisitCard.tsx`. */
  sharedPct: number | null;
  sharedTherapistName: string | null;
  /** The shares were edited by hand (credits_mode = manual). */
  creditsManual?: boolean;
  /** True when this visit is flagged for a clinical note that hasn't been completed yet. */
  needsNote: boolean;
  /** Set once this visit's note is completed. */
  consultationNoteId: UUID | null;
  /** Who logged the visit (auth user), and its date, for the same-day "remove mistaken log" rule. */
  createdBy?: UUID | null;
  visitDate?: string;
  /** Sum of direct `payments` rows against this visit — see
   *  `VisitCardData.collectedPaise` in `VisitCard.tsx`. */
  collectedPaise: Paise;
  /** The part of `collectedPaise` the partner collected. */
  partnerCollectedPaise?: Paise;
  /** This visit's invoice's `issuedAt`, or null — see
   *  `VisitCardData.issuedAt` in `VisitCard.tsx`. */
  issuedAt: string | null;
}

/** Row shape for `todayAppointments` — see that function's own doc
 *  comment. `patientId`/`visitId` null means identity hasn't resolved /
 *  no visit has been logged from this appointment yet. */
export interface TodayAppointmentRow {
  id: UUID;
  patientId: UUID | null;
  patientName: string;
  patientPhone: string;
  therapistId: UUID | null;
  therapistName: string | null;
  scheduledAt: string;
  status: AppointmentStatus;
  visitId: UUID | null;
}

export interface TodayWorklist {
  visits: TodayVisitRow[];
  visitCount: number;
  /** Sum of visits whose invoice is paid (or invoiced with no explicit status row). */
  collectedPaise: Paise;
  /** Sum of visits still owed: issued-but-outstanding, or billable but not yet invoiced. */
  outstandingPaise: Paise;
}

export interface SingleVisitPatientRow {
  patientId: UUID;
  patientName: string;
  mrno: string;
  serviceName: string;
  visitDate: string;
  daysSince: number;
  phone: string | null;
  primaryCondition: string | null;
  noReturnReasonId: UUID | null;
  noReturnReasonName: string | null;
  noReturnReasonClosed: boolean;
  /** Asked not to be messaged: no "Send reminder". */
  doNotMessage?: boolean;
}

/** Groups a clinic-wide visit list by patient, skipping deleted rows. */
function groupByPatient(visits: Visit[]): Map<UUID, Visit[]> {
  const byPatient = new Map<UUID, Visit[]>();
  for (const v of visits) {
    if (!byPatient.has(v.patientId)) byPatient.set(v.patientId, []);
    byPatient.get(v.patientId)!.push(v);
  }
  return byPatient;
}

/** Rolling window ending at (and including) the current calendar month. */
function lastNMonths(n: number, from = new Date()): FyMonth[] {
  const months: FyMonth[] = [];
  let year = from.getFullYear();
  let month = from.getMonth() + 1; // 1-12
  for (let i = 0; i < n; i++) {
    months.unshift({ year, month });
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return months;
}

export function createDashboardService(repos: Repos) {
  const reportService = createReportService(repos);

  async function dueVisits(
    clinicId: UUID,
    therapistId?: UUID,
    department?: Department
  ): Promise<{ patientId: UUID; duePaise: Paise }[]> {
    const [visits, invoicePayments, payments] = await Promise.all([
      repos.visits.list({ clinicId, therapistId }),
      repos.invoicePayments.list(clinicId),
      repos.payments.list(clinicId),
    ]);
    const statusByInvoiceId = new Map(invoicePayments.map((p) => [p.invoiceId, p.status]));
    const paidByVisitId = new Map<UUID, Paise>();
    for (const p of payments) {
      paidByVisitId.set(p.visitId, (paidByVisitId.get(p.visitId) ?? 0) + p.amountPaise);
    }
    const out: { patientId: UUID; duePaise: Paise }[] = [];
    for (const v of department ? inDepartmentList(department, visits) : visits) {
      if (v.deleted) continue;
      const collected = paidByVisitId.get(v.id) ?? 0;
      const state = computeVisitPaymentState(
        v.actualBillPaise,
        v.invoiceId,
        collected,
        v.invoiceId ? statusByInvoiceId.get(v.invoiceId) : undefined
      );
      if (!hasDue(state)) continue;
      out.push({ patientId: v.patientId, duePaise: visitDuePaise(state, v.actualBillPaise, collected) });
    }
    return out;
  }

  return {
    /** Either a rolling window of `months` calendar months (default 6), or
     *  an explicit list of months (e.g. a fiscal year via monthsOfFiscalYear,
     *  trimmed to not run past the current month). */
    revenueTrend(
      clinicId: UUID,
      monthsOrList: number | FyMonth[] = 6,
      department?: Department
    ): Promise<MonthlyReport[]> {
      const list = Array.isArray(monthsOrList) ? monthsOrList : lastNMonths(monthsOrList);
      return Promise.all(list.map((m) => reportService.monthly(clinicId, m, department)));
    },

    async openPackages(clinicId: UUID, department?: Department): Promise<OpenPackageRow[]> {
      // Full history, deliberately unbounded: a date window would hide a
      // package's earlier sessions and miscount its progress (or resurrect
      // a completed package as open). Volume is small; visits.list scans
      // the clinic index either way.
      const [allVisits, catalog, patients, therapists] = await Promise.all([
        repos.visits.list({ clinicId }),
        repos.catalog.list(clinicId, true),
        repos.patients.list(clinicId),
        repos.therapists.list(clinicId, true),
      ]);
      let visits = allVisits;
      if (department) {
        visits = visits.filter((v) => inDepartment(department, v));
      }
      const serviceName = new Map(catalog.map((c) => [c.id, c.name]));
      const patientById = new Map(patients.map((p) => [p.id, p]));
      const therapistNameById = new Map(therapists.map((t) => [t.id, t.name]));

      return groupOpenPackages(visits)
        .map((g) => {
          const patient = patientById.get(g.patientId);
          return {
            packageGroupId: g.packageGroupId,
            patientId: g.patientId,
            patientName: patient?.name ?? 'Unknown',
            phone: patient?.phone ?? null,
            doNotMessage: patient?.doNotMessage,
            mrno: patient?.mrno ?? '—',
            serviceName: serviceName.get(g.serviceCatalogId) ?? 'Unknown',
            sessionsLogged: g.sessionsLogged,
            packageTotal: g.packageTotal,
            startedOn: g.startedOn,
            lastVisitOn: g.lastVisitOn,
            lastVisitId: g.lastVisitId,
            daysSinceLastVisit: daysSince(g.lastVisitOn),
            // Expired replaces the stale marker, so a row never says both (and gets no "come back" reminder).
            stale: packageExpiryState(g.expiresOn) !== 'expired' && isStale(g.lastVisitOn),
            expiresOn: g.expiresOn,
            expiry: packageExpiryState(g.expiresOn),
            nearingCompletion: isNearingCompletion(g.sessionsLogged, g.packageTotal),
            startedByTherapistId: g.startedByTherapistId,
            startedByTherapistName: therapistNameById.get(g.startedByTherapistId) ?? 'Unknown',
          };
        })
        .sort((a, b) => b.daysSinceLastVisit - a.daysSinceLastVisit);
    },

    /**
     * Money actually received on a date — the same figure the Daybook totals
     * for that day: payments received (not those drawn from an advance, which
     * were counted when the advance came in) plus advances deposited. Scoped
     * to a therapist, only payments against their own visits count (an
     * advance isn't theirs). The Workspace "Collected" tile uses this, so the
     * tile and the Daybook it opens can't disagree — unlike summing the bills
     * of today's visits, which misses a payment today on an older visit and
     * counts a bill whose cash came another day.
     */
    async receivedByMethodOnDate(clinicId: UUID, date: string, department?: Department): Promise<CollectionsByMethod> {
      let [payments, advances] = await Promise.all([
        repos.payments.listByDate(clinicId, date),
        repos.patientAdvances.listByDate(clinicId, date),
      ]);
      if (department) {
        const visits = await repos.visits.list({ clinicId });
        const visitsById = new Map(visits.map((v) => [v.id, v]));
        payments = paymentsForDepartment(department, payments, visitsById);
        advances = advancesForDepartment(department, advances);
      }
      return collectionsByMethod(payments, advances);
    },

    async receivedOnDate(clinicId: UUID, date: string, therapistId?: UUID, department?: Department): Promise<Paise> {
      let payments = (await repos.payments.listByDate(clinicId, date)).filter(
        (p) => !p.advanceId && isCashInHand(p.method)
      );
      if (department) {
        const visits = await repos.visits.list({ clinicId });
        const visitsById = new Map(visits.map((v) => [v.id, v]));
        payments = paymentsForDepartment(department, payments, visitsById);
      }
      let ownVisitIds: Set<UUID> | null = null;
      if (therapistId) {
        const visits = await repos.visits.list({ clinicId, therapistId });
        ownVisitIds = new Set(visits.filter((v) => !v.deleted).map((v) => v.id));
      }
      let total = payments
        .filter((p) => !ownVisitIds || ownVisitIds.has(p.visitId))
        .reduce((sum, p) => sum + p.amountPaise, 0);
      if (!therapistId) {
        let advances = await repos.patientAdvances.listByDate(clinicId, date);
        if (department) {
          advances = advancesForDepartment(department, advances);
        }
        total += advances.filter((a) => isCashInHand(a.method)).reduce((sum, a) => sum + a.amountPaise, 0);
      }
      return total;
    },

    /**
     * What the clinic is still owed, counted per visit so it matches the
     * Ledger's Not collected filter: a visit saved with "Take payment
     * later" (no invoice, no payment) counts the same as one on an invoice
     * marked outstanding, and a partly paid visit counts only the rest.
     * `outstandingInvoices` below only sees invoices explicitly marked
     * outstanding, which misses the uninvoiced ones. All dates; whole clinic,
     * or one therapist's own visits when `therapistId` is given.
     */
    async duesSummary(clinicId: UUID, therapistId?: UUID, department?: Department): Promise<DuesSummary> {
      const due = await dueVisits(clinicId, therapistId, department);
      return {
        totalPaise: due.reduce((sum, d) => sum + d.duePaise, 0),
        visitCount: due.length,
        patientCount: new Set(due.map((d) => d.patientId)).size,
      };
    },

    /**
     * Patients who still owe something, by the same per-visit rule as `duesSummary` (so it always agrees with the
     * Workspace Dues tile and the Ledger's Not collected filter) — what the calendar's "Balance due" dot uses.
     */
    async patientIdsWithDues(clinicId: UUID, department?: Department): Promise<Set<UUID>> {
      return new Set((await dueVisits(clinicId, undefined, department)).map((d) => d.patientId));
    },

    async outstandingInvoices(clinicId: UUID, department?: Department): Promise<OutstandingSummary> {
      const [invoices, payments, visits, visitPayments] = await Promise.all([
        repos.invoices.list(clinicId),
        repos.invoicePayments.list(clinicId),
        repos.visits.list({ clinicId }),
        repos.payments.list(clinicId),
      ]);
      // Same balance rule as paymentService.invoiceBalance: money recorded on
      // the invoice's live visits. A partly paid invoice owes only the rest.
      const paidByVisitId = new Map<UUID, Paise>();
      for (const p of visitPayments) {
        paidByVisitId.set(p.visitId, (paidByVisitId.get(p.visitId) ?? 0) + p.amountPaise);
      }
      const paidByInvoiceId = new Map<UUID, Paise>();
      for (const v of visits) {
        if (v.deleted || !v.invoiceId) continue;
        paidByInvoiceId.set(
          v.invoiceId,
          (paidByInvoiceId.get(v.invoiceId) ?? 0) + (paidByVisitId.get(v.id) ?? 0)
        );
      }
      const visitByInvoiceId = new Map<UUID, { id: UUID; patientId: UUID }>();
      for (const v of visits) {
        if (v.deleted || !v.invoiceId || visitByInvoiceId.has(v.invoiceId)) continue;
        visitByInvoiceId.set(v.invoiceId, { id: v.id, patientId: v.patientId });
      }
      // An invoice that has been superseded by an amendment is obsolete —
      // the new amendment invoice carries the active balance and visits.
      const supersededInvoiceIds = new Set(
        invoices
          .map((inv) => inv.supersedesInvoiceId)
          .filter((id): id is UUID => Boolean(id))
      );
      // Absence of a payment row means paid (see InvoicePayment doc comment) —
      // only an explicit 'outstanding' row counts here.
      const statusByInvoiceId = new Map(payments.map((p) => [p.invoiceId, p.status]));
      const rows: OutstandingInvoiceRow[] = invoices
        .filter(
          (inv) =>
            (!department || invoiceDepartment(inv) === department) &&
            !supersededInvoiceIds.has(inv.id) &&
            statusByInvoiceId.get(inv.id) === 'outstanding' &&
            // Fully covered by recorded payments but still flagged outstanding
            // (a stale flag): nothing is owed, so it is not a due.
            Math.max(0, inv.totalPaise - (paidByInvoiceId.get(inv.id) ?? 0)) > 0
        )
        .map((inv) => {
          const paidPaise = paidByInvoiceId.get(inv.id) ?? 0;
          return {
            invoiceId: inv.id,
            invoiceNo: inv.invoiceNo,
            patientName: inv.patientSnapshot.name,
            mrno: inv.patientSnapshot.mrno,
            totalPaise: inv.totalPaise,
            paidPaise,
            remainingPaise: Math.max(0, inv.totalPaise - paidPaise),
            issuedAt: inv.issuedAt,
            daysOutstanding: daysSince(inv.issuedAt.slice(0, 10)),
            visitId: visitByInvoiceId.get(inv.id)?.id ?? null,
            patientId: visitByInvoiceId.get(inv.id)?.patientId ?? null,
          };
        })
        .sort((a, b) => b.daysOutstanding - a.daysOutstanding);

      return {
        rows,
        totalPaise: rows.reduce((sum, r) => sum + r.remainingPaise, 0),
        count: rows.length,
      };
    },

    /**
     * Visits where money was collected but no invoice was ever issued
     * (`collected_no_receipt`) — the "needs receipt" work queue (Billing &
     * Notes Rebuild Phase 1, 1.7). One shared source of truth for both the
     * Invoices-tab section and its tab badge count, so the two can never
     * disagree. Deliberately clinic-wide and unbounded, matching
     * `outstandingInvoices()`'s own precedent — a backlog like this is by
     * definition old and shouldn't disappear behind a date filter.
     */
    async needsReceipt(clinicId: UUID, department?: Department): Promise<NeedsReceiptRow[]> {
      const [visits, invoicePayments, directPayments, patients, catalog] = await Promise.all([
        repos.visits.list({ clinicId }),
        repos.invoicePayments.list(clinicId),
        repos.payments.list(clinicId),
        repos.patients.list(clinicId),
        repos.catalog.list(clinicId, true),
      ]);
      const statusByInvoiceId = new Map(invoicePayments.map((p) => [p.invoiceId, p.status]));
      const directPaymentByVisitId = new Map<UUID, Paise>();
      for (const p of directPayments) {
        directPaymentByVisitId.set(
          p.visitId,
          (directPaymentByVisitId.get(p.visitId) ?? 0) + p.amountPaise
        );
      }
      const partnerByVisitId = partnerPaymentsByVisit(directPayments);
      const patientById = new Map(patients.map((p) => [p.id, p]));
      const serviceNameById = new Map(catalog.map((c) => [c.id, c.name]));

      const rows: NeedsReceiptRow[] = [];
      for (const v of visits) {
        if (v.deleted) continue;
        if (department && !inDepartment(department, v)) continue;
        const collectedPaise = directPaymentByVisitId.get(v.id) ?? 0;
        const state = computeVisitPaymentState(
          v.actualBillPaise,
          v.invoiceId,
          collectedPaise,
          v.invoiceId ? statusByInvoiceId.get(v.invoiceId) : undefined
        );
        if (state !== 'collected_no_receipt') continue;
        // The partner billed the patient: nothing for the clinic to give a receipt for.
        if (isFullyPartnerCollected(v.actualBillPaise, partnerByVisitId.get(v.id))) continue;
        const patient = patientById.get(v.patientId);
        rows.push({
          visitId: v.id,
          visitDate: v.visitDate,
          patientId: v.patientId,
          patientName: patient?.name ?? 'Unknown',
          mrno: patient?.mrno ?? '—',
          serviceName: serviceNameById.get(v.serviceCatalogId) ?? 'Unknown',
          collectedPaise,
        });
      }
      return rows.sort((a, b) => a.visitDate.localeCompare(b.visitDate));
    },

    /**
     * Billed vs. actually collected for one calendar month — the "how much
     * of what we billed did we actually get paid" number the reporting
     * pages never surfaced (revenueTrend/MonthlyReport track the clinic's
     * split/tax rollup, not collection status at all). Reuses
     * computeVisitPaymentState per visit — the same source of truth
     * VisitCard's payment chips and pendingWork's outstanding-payment
     * items already use — rather than a second, possibly-diverging
     * definition of "collected".
     */
    async monthlyCollection(
      clinicId: UUID,
      month: FyMonth,
      therapistId?: UUID,
      department?: Department
    ): Promise<MonthlyCollection> {
      const { from, to } = monthDateRange(month);
      const [allVisits, invoicePayments, directPayments] = await Promise.all([
        repos.visits.list({ clinicId, from, to, therapistId }),
        repos.invoicePayments.list(clinicId),
        repos.payments.list(clinicId),
      ]);
      const visits = department ? allVisits.filter((v) => inDepartment(department, v)) : allVisits;
      const statusByInvoiceId = new Map(invoicePayments.map((p) => [p.invoiceId, p.status]));
      const directByVisitId = new Map<UUID, Paise>();
      for (const p of directPayments) {
        directByVisitId.set(p.visitId, (directByVisitId.get(p.visitId) ?? 0) + p.amountPaise);
      }

      const partnerByVisitId = partnerPaymentsByVisit(directPayments);
      let billedPaise = 0;
      let collectedPaise = 0;
      let partnerCollectedPaise = 0;
      let partnerCollectedVisitCount = 0;
      const settlementVisits: SettlementVisit[] = [];
      for (const v of visits) {
        billedPaise += v.actualBillPaise;
        const byPartner = partnerByVisitId.get(v.id) ?? 0;
        const paid = directByVisitId.get(v.id) ?? 0;
        if (paid !== 0) {
          settlementVisits.push({
            billPaise: v.actualBillPaise,
            partnerHeldPaise: byPartner,
            clinicHeldPaise: paid - byPartner,
            partnerSharePaise: v.partnerSharePaise,
            postTaxPaise: v.postTaxPaise,
          });
        }
        if (byPartner > 0) {
          partnerCollectedPaise += byPartner;
          partnerCollectedVisitCount += 1;
        }
        const state = computeVisitPaymentState(
          v.actualBillPaise,
          v.invoiceId,
          directByVisitId.get(v.id) ?? 0,
          v.invoiceId ? statusByInvoiceId.get(v.invoiceId) : undefined
        );
        if (isCollected(state)) collectedPaise += v.actualBillPaise;
      }

      return {
        billedPaise,
        collectedPaise,
        collectionRatePct:
          billedPaise > 0 ? Math.round((collectedPaise / billedPaise) * 100) : null,
        partnerCollectedPaise,
        partnerCollectedVisitCount,
        settlementVisits,
      };
    },

    /**
     * Of the visits logged this month, how many were a prompt follow-up —
     * the same patient's immediately preceding visit (which may fall
     * before the month started) was 30 days ago or less. A retention
     * signal distinct from "New patients": this counts existing patients
     * coming back quickly, not new ones showing up at all. Needs a 30-day
     * lookback before the month starts so a visit on the 3rd can still see
     * a prior visit from the previous month.
     */
    async repeatVisits(
      clinicId: UUID,
      month: FyMonth,
      therapistId?: UUID,
      department?: Department
    ): Promise<RepeatVisitStats> {
      const { from, to } = monthDateRange(month);
      const lookbackDate = new Date(`${from}T00:00:00`);
      lookbackDate.setDate(lookbackDate.getDate() - 30);
      const lookbackFrom = toLocalDateStr(lookbackDate);

      const allVisits = await repos.visits.list({ clinicId, from: lookbackFrom, to, therapistId });
      const visits = department ? allVisits.filter((v) => inDepartment(department, v)) : allVisits;
      const inMonth = visits.filter((v) => v.visitDate >= from && v.visitDate <= to);
      const byPatient = groupByPatient(visits);

      let repeatCount = 0;
      for (const v of inMonth) {
        const priorDates = (byPatient.get(v.patientId) ?? [])
          .filter((pv) => pv.id !== v.id && pv.visitDate < v.visitDate)
          .map((pv) => pv.visitDate)
          .sort();
        const mostRecentPrior = priorDates.at(-1);
        if (mostRecentPrior && daysSince(mostRecentPrior, v.visitDate) <= 30) repeatCount++;
      }

      return {
        repeatCount,
        totalVisits: inMonth.length,
        ratePct: inMonth.length > 0 ? Math.round((repeatCount / inMonth.length) * 100) : null,
      };
    },

    /** Which billable services actually got used this month, most-visited
     *  first — "frequently used services." Scoped the same way every other
     *  monthly metric here is (clinic-wide for admin/front_desk, this
     *  therapist's own visits otherwise). */
    async serviceUsage(
      clinicId: UUID,
      month: FyMonth,
      therapistId?: UUID
    ): Promise<ServiceUsageRow[]> {
      const { from, to } = monthDateRange(month);
      const [visits, catalog] = await Promise.all([
        repos.visits.list({ clinicId, from, to, therapistId }),
        repos.catalog.list(clinicId, true),
      ]);
      const nameById = new Map(catalog.map((c) => [c.id, c.name]));
      const items = visits.length > 0 ? await repos.visitItems.listByVisitIds(visits.map((v) => v.id)) : [];
      const linesByVisit = new Map<UUID, VisitItem[]>();
      for (const i of items) {
        if (i.deleted) continue;
        const list = linesByVisit.get(i.visitId);
        if (list) list.push(i);
        else linesByVisit.set(i.visitId, [i]);
      }
      const byService = new Map<UUID, { visitCount: number; totalBilledPaise: Paise; snapshotName?: string }>();
      const add = (serviceId: UUID, paise: Paise, snapshotName?: string) => {
        const entry = byService.get(serviceId) ?? { visitCount: 0, totalBilledPaise: 0 };
        entry.visitCount += 1;
        entry.totalBilledPaise += paise;
        if (snapshotName && !entry.snapshotName) entry.snapshotName = snapshotName;
        byService.set(serviceId, entry);
      };
      // A visit with service lines counts once per line at that line's share of the bill; one without
      // keeps its single entry.
      for (const v of visits) {
        const lines = linesByVisit.get(v.id);
        if (!lines?.length) {
          add(v.serviceCatalogId, v.actualBillPaise);
          continue;
        }
        const nets = lineNets(lines, v.actualBillPaise);
        for (const l of lines) add(l.serviceCatalogId, nets.get(l.id) ?? 0, l.serviceName);
      }
      return [...byService.entries()]
        .map(([serviceId, { snapshotName, ...stats }]) => ({
          serviceId,
          serviceName: nameById.get(serviceId) ?? snapshotName ?? 'Unknown',
          ...stats,
        }))
        .sort((a, b) => b.visitCount - a.visitCount);
    },

    /**
     * How often each treatment modality (Ultrasound/TENS/IFC/Heat-ice/
     * Laser/Shockwave — the same preset list NoteEditorPage's Treatment
     * section already offers as a multi-select, see coreAssessment.ts) was
     * picked, across every consultation note on record — all-time, not
     * month-scoped, matching referralSourceStats' own convention rather
     * than adding a note→visit date join just for this. Only meaningful
     * for a clinic with clinicalDocsEnabled; callers should gate on that
     * rather than this returning an empty list either way.
     */
    async modalityUsage(clinicId: UUID): Promise<ModalityUsageRow[]> {
      const notes = await repos.consultationNotes.listByClinic(clinicId);
      const counts = new Map<string, number>();
      for (const n of notes) {
        const payload = n.assessmentPayload as {
          treatment?: { session?: { modalities?: unknown } };
        } | null;
        const modalities = payload?.treatment?.session?.modalities;
        if (!Array.isArray(modalities)) continue;
        for (const m of modalities) {
          if (typeof m !== 'string') continue;
          counts.set(m, (counts.get(m) ?? 0) + 1);
        }
      }
      return [...counts.entries()]
        .map(([modality, count]) => ({ modality, count }))
        .sort((a, b) => b.count - a.count);
    },

    /**
     * How often each catalog treatment (Visit.treatmentIds, the clinic's own
     * configurable list from Settings → Treatments — a different concept
     * from modalityUsage's hardcoded assessment-note list above) was tagged
     * on a visit, over the last `days` (default 90 — recent practice, not
     * all-time, so the ranking adapts as a clinic's usage shifts; also lets
     * this go through the indexed [clinicId+visitDate] range query instead
     * of a full-table scan). Feeds the "frequently used" grouping in the
     * visit-entry treatment picker.
     */
    async treatmentUsageCounts(clinicId: UUID, days = 90): Promise<TreatmentUsageRow[]> {
      const to = toLocalDateStr(new Date());
      const from = toLocalDateStr(new Date(Date.now() - days * 24 * 60 * 60 * 1000));
      const visits = await repos.visits.list({ clinicId, from, to });
      const counts = new Map<UUID, number>();
      for (const v of visits) {
        for (const id of v.treatmentIds ?? []) {
          counts.set(id, (counts.get(id) ?? 0) + 1);
        }
      }
      return [...counts.entries()]
        .map(([treatmentId, count]) => ({ treatmentId, count }))
        .sort((a, b) => b.count - a.count);
    },

    /**
     * How often each catalog service was entered over the last `days` (default 90).
     * Inspects visit_items (and visits.serviceCatalogId for legacy visits) for the clinic's visits.
     * Feeds the quick-pick service chips on the New Visit form.
     */
    async serviceUsageCounts(clinicId: UUID, days = 90): Promise<ServiceUsageCountRow[]> {
      const to = toLocalDateStr(new Date());
      const from = toLocalDateStr(new Date(Date.now() - days * 24 * 60 * 60 * 1000));
      const visits = await repos.visits.list({ clinicId, from, to });
      if (visits.length === 0) return [];
      const items = await repos.visitItems.listByVisitIds(visits.map((v) => v.id));
      const counts = new Map<UUID, number>();
      const visitsWithItems = new Set<UUID>();
      for (const it of items) {
        if (!it.deleted && it.serviceCatalogId) {
          counts.set(it.serviceCatalogId, (counts.get(it.serviceCatalogId) ?? 0) + 1);
          visitsWithItems.add(it.visitId);
        }
      }
      for (const v of visits) {
        if (!visitsWithItems.has(v.id) && v.serviceCatalogId) {
          counts.set(v.serviceCatalogId, (counts.get(v.serviceCatalogId) ?? 0) + 1);
        }
      }
      return [...counts.entries()]
        .map(([serviceId, count]) => ({ serviceId, count }))
        .sort((a, b) => b.count - a.count);
    },

    /**
     * What's actually being treated, all-time — grouped by Visit.condition
     * (free text, trimmed only, no other normalization since anything
     * fuzzier risks merging genuinely different conditions). Top
     * CONDITION_TOP_N by visit count keep their own slice; everything else
     * folds into "Other" rather than fragmenting into a long low-value
     * tail. Each row carries its contributing patients (name/mrno/visits/
     * revenue) for a drill-down list, "Other"'s patients spanning every
     * folded condition.
     */
    async conditionUsage(clinicId: UUID): Promise<ConditionUsageRow[]> {
      const [visits, patients] = await Promise.all([
        repos.visits.list({ clinicId }),
        repos.patients.list(clinicId),
      ]);
      const patientById = new Map(patients.map((p) => [p.id, p]));

      const byCondition = new Map<
        string,
        { count: number; patients: Map<UUID, ConditionUsagePatientRow> }
      >();
      for (const v of visits) {
        const condition = v.condition?.trim() || 'Unspecified';
        const entry = byCondition.get(condition) ?? { count: 0, patients: new Map() };
        entry.count += 1;
        const patient = patientById.get(v.patientId);
        const patientRow = entry.patients.get(v.patientId) ?? {
          patientId: v.patientId,
          patientName: patient?.name ?? 'Unknown',
          mrno: patient?.mrno ?? '—',
          visitCount: 0,
          revenuePaise: 0 as Paise,
        };
        patientRow.visitCount += 1;
        patientRow.revenuePaise = (patientRow.revenuePaise + v.actualBillPaise) as Paise;
        entry.patients.set(v.patientId, patientRow);
        byCondition.set(condition, entry);
      }

      const ranked = [...byCondition.entries()].sort((a, b) => b[1].count - a[1].count);
      const top = ranked.slice(0, CONDITION_TOP_N);
      const rest = ranked.slice(CONDITION_TOP_N);

      const rows: ConditionUsageRow[] = top.map(
        ([condition, { count, patients: patientRows }]) => ({
          condition,
          count,
          patients: [...patientRows.values()].sort((a, b) => b.revenuePaise - a.revenuePaise),
        })
      );

      if (rest.length > 0) {
        const otherPatients = new Map<UUID, ConditionUsagePatientRow>();
        let otherCount = 0;
        for (const [, { count, patients: patientRows }] of rest) {
          otherCount += count;
          for (const [patientId, row] of patientRows) {
            const existing = otherPatients.get(patientId);
            otherPatients.set(patientId, {
              ...row,
              visitCount: (existing?.visitCount ?? 0) + row.visitCount,
              revenuePaise: ((existing?.revenuePaise ?? 0) + row.revenuePaise) as Paise,
            });
          }
        }
        rows.push({
          condition: 'Other',
          count: otherCount,
          patients: [...otherPatients.values()].sort((a, b) => b.revenuePaise - a.revenuePaise),
        });
      }

      return rows;
    },

    /** Most recent visits first, for an at-a-glance strip — not filtered by date. */
    async recentVisits(clinicId: UUID, limit = 8): Promise<RecentVisitRow[]> {
      const [visits, patients, therapists, catalog, invoicePayments, directPayments] =
        await Promise.all([
          repos.visits.list({ clinicId }),
          repos.patients.list(clinicId),
          repos.therapists.list(clinicId, true),
          repos.catalog.list(clinicId, true),
          repos.invoicePayments.list(clinicId),
          repos.payments.list(clinicId),
        ]);
      const patientById = new Map(patients.map((p) => [p.id, p]));
      const therapistNameById = new Map(therapists.map((t) => [t.id, t.name]));
      const serviceNameById = new Map(catalog.map((c) => [c.id, c.name]));
      const statusByInvoiceId = new Map(invoicePayments.map((p) => [p.invoiceId, p.status]));
      const directPaymentByVisitId = new Map<UUID, Paise>();
      directPayments.forEach((p) => {
        directPaymentByVisitId.set(
          p.visitId,
          (directPaymentByVisitId.get(p.visitId) ?? 0) + p.amountPaise
        );
      });

      return [...visits]
        .sort((a, b) => b.visitDate.localeCompare(a.visitDate))
        .slice(0, limit)
        .map((v) => {
          const state = computeVisitPaymentState(
            v.actualBillPaise,
            v.invoiceId,
            directPaymentByVisitId.get(v.id) ?? 0,
            v.invoiceId ? statusByInvoiceId.get(v.invoiceId) : undefined
          );
          return {
            visitId: v.id,
            visitDate: v.visitDate,
            patientId: v.patientId,
            patientName: patientById.get(v.patientId)?.name ?? 'Unknown',
            mrno: patientById.get(v.patientId)?.mrno ?? '—',
            condition: v.condition,
            phone: patientById.get(v.patientId)?.phone ?? null,
            therapistName: therapistNameById.get(v.therapistId) ?? '—',
            serviceName: serviceNameById.get(v.serviceCatalogId) ?? '—',
            sessionIndex: v.sessionIndex,
            packageTotal: v.packageTotal,
            treatmentNotes: v.treatmentNotes,
            treatmentIds: v.treatmentIds ?? [],
            billPaise: v.actualBillPaise,
            hasInvoice: Boolean(v.invoiceId),
            invoiceId: v.invoiceId,
            outstandingPaise: visitDuePaise(state, v.actualBillPaise, directPaymentByVisitId.get(v.id) ?? 0),
          };
        });
    },

    /**
     * Visits within a rolling day window, most recent first — backs the
     * Workspace "Recent" list's 7/15/30-day toggle. Excludes today's own
     * visits (those live on the Today list right above) so the two lists
     * read as one continuous timeline instead of overlapping. Unlike
     * recentVisits (a fixed-length at-a-glance strip), this returns every
     * visit in the window since the whole point is a complete recent
     * history, not a capped preview.
     */
    async recentVisitsWindow(
      clinicId: UUID,
      days: number,
      asOf = new Date()
    ): Promise<RecentVisitRow[]> {
      // Local dates: visit dates are local calendar days, and the UTC date is
      // a day behind from midnight to 5:30 AM in India.
      const todayStr = toLocalDateStr(asOf);
      const cutoff = new Date(asOf);
      cutoff.setDate(cutoff.getDate() - days);
      const fromStr = toLocalDateStr(cutoff);
      const [visits, patients, therapists, catalog, invoicePayments, directPayments] =
        await Promise.all([
          repos.visits.list({ clinicId, from: fromStr }),
          repos.patients.list(clinicId),
          repos.therapists.list(clinicId, true),
          repos.catalog.list(clinicId, true),
          repos.invoicePayments.list(clinicId),
          repos.payments.list(clinicId),
        ]);
      const patientById = new Map(patients.map((p) => [p.id, p]));
      const therapistNameById = new Map(therapists.map((t) => [t.id, t.name]));
      const serviceNameById = new Map(catalog.map((c) => [c.id, c.name]));
      const statusByInvoiceId = new Map(invoicePayments.map((p) => [p.invoiceId, p.status]));
      const directPaymentByVisitId = new Map<UUID, Paise>();
      directPayments.forEach((p) => {
        directPaymentByVisitId.set(
          p.visitId,
          (directPaymentByVisitId.get(p.visitId) ?? 0) + p.amountPaise
        );
      });

      return visits
        .filter((v) => v.visitDate < todayStr)
        .sort((a, b) => b.visitDate.localeCompare(a.visitDate))
        .map((v) => {
          const state = computeVisitPaymentState(
            v.actualBillPaise,
            v.invoiceId,
            directPaymentByVisitId.get(v.id) ?? 0,
            v.invoiceId ? statusByInvoiceId.get(v.invoiceId) : undefined
          );
          return {
            visitId: v.id,
            visitDate: v.visitDate,
            patientId: v.patientId,
            patientName: patientById.get(v.patientId)?.name ?? 'Unknown',
            mrno: patientById.get(v.patientId)?.mrno ?? '—',
            condition: v.condition,
            phone: patientById.get(v.patientId)?.phone ?? null,
            therapistName: therapistNameById.get(v.therapistId) ?? '—',
            serviceName: serviceNameById.get(v.serviceCatalogId) ?? '—',
            sessionIndex: v.sessionIndex,
            packageTotal: v.packageTotal,
            treatmentNotes: v.treatmentNotes,
            treatmentIds: v.treatmentIds ?? [],
            billPaise: v.actualBillPaise,
            hasInvoice: Boolean(v.invoiceId),
            invoiceId: v.invoiceId,
            outstandingPaise: visitDuePaise(state, v.actualBillPaise, directPaymentByVisitId.get(v.id) ?? 0),
          };
        });
    },

    /**
     * Patients with exactly one visit in their entire history, past the same
     * staleness window used for packages — came once, never rebooked. A
     * retention flag: is this a one-off service, or someone who needs a nudge?
     */
    async singleVisitPatients(
      clinicId: UUID,
      thresholdDays = STALE_PACKAGE_DAYS,
      department?: Department
    ): Promise<SingleVisitPatientRow[]> {
      const [allVisits, patients, catalog, reasons] = await Promise.all([
        repos.visits.list({ clinicId }),
        repos.patients.list(clinicId),
        repos.catalog.list(clinicId, true),
        repos.noReturnReasonCatalog.list(clinicId, true),
      ]);
      const visits = department ? allVisits.filter((v) => inDepartment(department, v)) : allVisits;
      const patientById = new Map(patients.map((p) => [p.id, p]));
      const serviceNameById = new Map(catalog.map((c) => [c.id, c.name]));
      const reasonById = new Map(reasons.map((r) => [r.id, r]));

      const rows: SingleVisitPatientRow[] = [];
      for (const [patientId, patientVisits] of groupByPatient(visits)) {
        if (patientVisits.length !== 1) continue;
        const v = patientVisits[0];
        const since = daysSince(v.visitDate);
        if (since <= thresholdDays) continue;
        const patient = patientById.get(patientId);
        const reason = patient?.noReturnReasonId
          ? reasonById.get(patient.noReturnReasonId)
          : undefined;
        rows.push({
          patientId,
          patientName: patient?.name ?? 'Unknown',
          mrno: patient?.mrno ?? '—',
          serviceName: serviceNameById.get(v.serviceCatalogId) ?? '—',
          visitDate: v.visitDate,
          daysSince: since,
          phone: patient?.phone ?? null,
          primaryCondition: patient?.primaryCondition ?? null,
          noReturnReasonId: reason?.id ?? null,
          noReturnReasonName: reason?.name ?? null,
          noReturnReasonClosed: reason?.isClosed ?? false,
          doNotMessage: patient?.doNotMessage,
        });
      }
      return rows.sort((a, b) => b.daysSince - a.daysSince);
    },

    /**
     * The current Monday–Sunday week — clinic-wide, independent of table
     * filters. visitCount is all visits this week; collectedPaise is the
     * take-home for those that are invoiced AND paid (absence of a payment
     * row reads as paid, matching InvoicePayment's convention).
     */
    async weeklySummary(
      clinicId: UUID,
      asOf = new Date(),
      therapistId?: UUID
    ): Promise<WeeklySummary> {
      const [visits, payments] = await Promise.all([
        repos.visits.list({ clinicId, therapistId }),
        repos.invoicePayments.list(clinicId),
      ]);
      const { from, to } = currentWeekRange(asOf);
      const statusByInvoiceId = new Map(payments.map((p) => [p.invoiceId, p.status]));
      const isPaid = (invoiceId: UUID | null) =>
        invoiceId != null && statusByInvoiceId.get(invoiceId) !== 'outstanding';

      const weekVisits = visits.filter((v) => v.visitDate >= from && v.visitDate <= to);
      return {
        visitCount: weekVisits.length,
        collectedPaise: weekVisits
          .filter((v) => isPaid(v.invoiceId))
          .reduce((sum, v) => sum + v.postTaxPaise, 0),
      };
    },

    /**
     * Today's visits (by visitDate, not entry time) with everything a
     * physio or the front desk needs at a glance: condition, service,
     * package progress, and a single payment-state chip so "who still
     * needs to be collected from" doesn't require opening the ledger.
     */
    async todayWorklist(
      clinicId: UUID,
      asOf = new Date(),
      therapistId?: UUID,
      /** The clinic's own date (`clinicToday`); overrides the device date taken from `asOf`. */
      dateStr?: string
    ): Promise<TodayWorklist> {
      const todayStr = dateStr ?? toLocalDateStr(asOf);
      const [visits, patients, therapists, catalog, invoicePayments, directPayments, invoices] =
        await Promise.all([
          repos.visits.list({ clinicId, from: todayStr, to: todayStr, therapistId }),
          repos.patients.list(clinicId),
          repos.therapists.list(clinicId, true),
          repos.catalog.list(clinicId, true),
          repos.invoicePayments.list(clinicId),
          repos.payments.listByDate(clinicId, todayStr),
          repos.invoices.list(clinicId),
        ]);
      const patientById = new Map(patients.map((p) => [p.id, p]));
      const therapistNameById = new Map(therapists.map((t) => [t.id, t.name]));
      const serviceNameById = new Map(catalog.map((c) => [c.id, c.name]));
      const statusByInvoiceId = new Map(invoicePayments.map((p) => [p.invoiceId, p.status]));
      const issuedAtByInvoiceId = new Map(invoices.map((inv) => [inv.id, inv.issuedAt]));

      // Map visits to their direct payment amounts
      const directPaymentByVisitId = new Map<UUID, Paise>();
      directPayments.forEach((p) => {
        const existing = directPaymentByVisitId.get(p.visitId) ?? 0;
        directPaymentByVisitId.set(p.visitId, existing + p.amountPaise);
      });

      const partnerByVisitId = partnerPaymentsByVisit(directPayments);
      const rows: TodayVisitRow[] = visits
        .map((v): TodayVisitRow => {
          const patient = patientById.get(v.patientId);
          const directPaymentAmount = directPaymentByVisitId.get(v.id) ?? 0;

          const paymentState = computeVisitPaymentState(
            v.actualBillPaise,
            v.invoiceId,
            directPaymentAmount,
            v.invoiceId ? statusByInvoiceId.get(v.invoiceId) : undefined
          );

          return {
            visitId: v.id,
            patientId: v.patientId,
            patientName: patient?.name ?? 'Unknown',
            mrno: patient?.mrno ?? '—',
            age: patient?.age ?? null,
            sex: patient?.sex ?? null,
            condition: v.condition,
            phone: patient?.phone ?? null,
            therapistId: v.therapistId,
            createdBy: v.createdBy ?? null,
            visitDate: v.visitDate,
            therapistName: therapistNameById.get(v.therapistId) ?? '—',
            location: v.location ?? null,
            admissionId: v.admissionId ?? null,
            serviceName: serviceNameById.get(v.serviceCatalogId) ?? '—',
            treatmentNotes: v.treatmentNotes,
            treatmentIds: v.treatmentIds ?? [],
            sessionIndex: v.sessionIndex,
            packageTotal: v.packageTotal,
            packageGroupId: v.packageGroupId,
            billPaise: v.actualBillPaise,
            invoiceId: v.invoiceId,
            paymentState,
            sharedTherapistId: v.sharedTherapistId ?? null,
            sharedPct: v.sharedPct ?? null,
            creditsManual: v.creditsMode === 'manual',
            sharedTherapistName: v.sharedTherapistId
              ? (therapistNameById.get(v.sharedTherapistId) ?? null)
              : null,
            needsNote: v.clinicalStatus === 'pending',
            consultationNoteId: v.consultationNoteId ?? null,
            collectedPaise: directPaymentAmount,
            partnerCollectedPaise: partnerByVisitId.get(v.id) ?? 0,
            issuedAt: v.invoiceId ? (issuedAtByInvoiceId.get(v.invoiceId) ?? null) : null,
          };
        })
        .sort((a, b) => a.patientName.localeCompare(b.patientName));

      // Collected = invoice payments + direct payments
      const collectedPaise = rows
        .filter((r) => isCollected(r.paymentState))
        .reduce((sum, r) => sum + r.billPaise, 0);
      const outstandingPaise = rows.reduce(
        (sum, r) => sum + visitDuePaise(r.paymentState, r.billPaise, r.collectedPaise),
        0
      );

      return { visits: rows, visitCount: rows.length, collectedPaise, outstandingPaise };
    },

    /**
     * Patient Communications, Slice 5: today's `appointments` rows —
     * Workspace's "Expected today", the day list once the module is on.
     * Matched to `scheduledAt`'s calendar date via the same UTC-slice
     * convention `formatDateDMY`/`formatDateDM` already use everywhere
     * else in this app for a `timestamptz` field (see those functions'
     * own doc comments) — not a new IST-aware rule invented for this one
     * query. `therapistId` narrows the same way `todayWorklist`'s does:
     * omitted for admin/front_desk's clinic-wide view, passed for a
     * therapist's own scoped one.
     */
    async todayAppointments(
      clinicId: UUID,
      asOf = new Date(),
      therapistId?: UUID
    ): Promise<TodayAppointmentRow[]> {
      const todayStr = toLocalDateStr(asOf);
      const [appointments, therapists] = await Promise.all([
        repos.appointments.listByClinic(clinicId),
        repos.therapists.list(clinicId, true),
      ]);
      const therapistNameById = new Map(therapists.map((t) => [t.id, t.name]));

      return appointments
        .filter((a) => toLocalDateStr(new Date(a.scheduledAt)) === todayStr)
        .filter((a) => !therapistId || a.therapistId === therapistId)
        .map((a) => ({
          id: a.id,
          patientId: a.patientId,
          patientName: a.patientName,
          patientPhone: a.patientPhone,
          therapistId: a.therapistId,
          therapistName: a.therapistId ? (therapistNameById.get(a.therapistId) ?? '—') : null,
          scheduledAt: a.scheduledAt,
          status: a.status,
          visitId: a.visitId,
        }))
        .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
    },

    /** Pending-booking-requests count for Workspace's "Needs attention"
     *  banner (admin/front_desk only — see Shell.tsx's nav gate for the
     *  same role pair). */
    async pendingAppointmentRequestCount(clinicId: UUID): Promise<number> {
      const requests = await repos.appointmentRequests.listByClinic(clinicId);
      return requests.filter((r) => r.status === 'pending').length;
    },

    /**
     * Packages and patients whose FIRST-EVER visit falls in the given
     * calendar month — "new" this month, not just active this month.
     * `therapistId` narrows both counts to visits that therapist logged
     * (same convention as `weeklySummary`/`todayWorklist`) — Workspace
     * passes this for a therapist's own scoped tile, omits it for admin's
     * clinic-wide one.
     */
    async monthlyNewCounts(
      clinicId: UUID,
      asOf = new Date(),
      therapistId?: UUID,
      department?: Department
    ): Promise<MonthlyNewCounts> {
      const allVisits = await repos.visits.list({ clinicId, therapistId });
      const visits = department ? allVisits.filter((v) => inDepartment(department, v)) : allVisits;
      // Bounded both ends — an unbounded `>= monthStart` check (the old bug)
      // silently turns "new last month" into "new since last month started,"
      // double-counting anything new this month too.
      const { from: monthStart, to: monthEnd } = monthDateRange({
        year: asOf.getFullYear(),
        month: asOf.getMonth() + 1,
      });

      const packageGroups = new Map<UUID, Visit[]>();
      for (const v of visits) {
        if (!v.packageGroupId) continue;
        if (!packageGroups.has(v.packageGroupId)) packageGroups.set(v.packageGroupId, []);
        packageGroups.get(v.packageGroupId)!.push(v);
      }
      let newPackages = 0;
      for (const group of packageGroups.values()) {
        const earliest = group.map((v) => v.visitDate).sort()[0];
        if (earliest >= monthStart && earliest <= monthEnd) newPackages++;
      }

      let newPatients = 0;
      for (const patientVisits of groupByPatient(visits).values()) {
        const earliest = patientVisits.map((v) => v.visitDate).sort()[0];
        if (earliest >= monthStart && earliest <= monthEnd) newPatients++;
      }

      return { newPackages, newPatients };
    },

    /** Numbers → Enquiries card: counts from the requests and appointments already saved on the device. */
    /** What became of the enquiries in `range` (and in `previous`, to compare), plus what is open right now. */
    async enquiryJourney(
      clinicId: UUID,
      range: DateRange,
      previous: DateRange | null,
      ctx: { now: number; today: string; timeZone: string }
    ) {
      const [requests, appointments, visits] = await Promise.all([
        repos.appointmentRequests.listByClinic(clinicId),
        repos.appointments.listByClinic(clinicId),
        repos.visits.list({ clinicId }),
      ]);
      return {
        now: enquiryJourney(requests, appointments, visits, range, ctx),
        before: previous ? enquiryJourney(requests, appointments, visits, previous, ctx) : null,
        open: openEnquiries(requests, ctx.today),
      };
    },

    /**
     * Per-source visit/revenue totals, plus each source's contributing
     * patients (with their referringSourceDetail free text) so the
     * dashboard can drill down: Doctor/Hospital referral break down by
     * the referring doctor/hospital name, every other source lists its
     * patients directly. Referral source lives on Patient (one current
     * value, not per-visit), so "revenue from a source" sums every visit
     * by patients currently tagged with it.
     */
    async referralSourceStats(clinicId: UUID, department?: Department): Promise<ReferralSourceStat[]> {
      const allVisits = await repos.visits.list({ clinicId });
      const visits = department ? allVisits.filter((v) => inDepartment(department, v)) : allVisits;
      const patients = await repos.patients.list(clinicId);
      const patientById = new Map(patients.map((p) => [p.id, p]));
      const sources = await repos.referringSourceCatalog.list(clinicId, true);
      const sourceById = new Map(sources.map((s) => [s.id, s]));

      const bySource = new Map<
        string,
        {
          count: number;
          revenuePaise: number;
          detailLabel: string | null;
          patients: Map<UUID, ReferralSourcePatientRow>;
          registered: number;
          visited: number;
          returned: number;
        }
      >();
      // The name a patient was referred by: the linked registered patient's name (R1), else the typed detail.
      const detailOf = (p: Patient | undefined): string | null => {
        if (!p) return null;
        const referrer = p.referredByPatientId ? patientById.get(p.referredByPatientId) : undefined;
        return referrer ? referrer.name : (p.referringSourceDetail ?? null);
      };
      const sourceOf = (p: Patient | undefined) => {
        // referringSourceId is the source of truth for patients created after the
        // catalog existed; older patients fall back to the legacy fixed-enum label.
        const catalogSource = p?.referringSourceId ? sourceById.get(p.referringSourceId) : undefined;
        const label = catalogSource
          ? catalogSource.name
          : p?.referringSource
            ? REFERRING_SOURCE_LABELS[p.referringSource]
            : 'Unknown';
        const detailLabel = catalogSource
          ? catalogSource.detailLabel
          : p?.referringSource
            ? referringSourceDetailLabel(p.referringSource)
            : null;
        return { label, detailLabel };
      };
      const entryFor = (label: string, detailLabel: string | null) => {
        const entry = bySource.get(label) ?? {
          count: 0,
          revenuePaise: 0,
          detailLabel,
          patients: new Map(),
          registered: 0,
          visited: 0,
          returned: 0,
        };
        bySource.set(label, entry);
        return entry;
      };
      for (const v of visits) {
        const patient = patientById.get(v.patientId);
        const { label: sourceLabel, detailLabel } = sourceOf(patient);
        const entry = entryFor(sourceLabel, detailLabel);
        entry.count += 1;
        entry.revenuePaise += v.actualBillPaise;
        const patientRow = entry.patients.get(v.patientId) ?? {
          patientId: v.patientId,
          patientName: patient?.name ?? 'Unknown',
          mrno: patient?.mrno ?? '—',
          detail: detailOf(patient),
          visitCount: 0,
          revenuePaise: 0 as Paise,
        };
        patientRow.visitCount += 1;
        patientRow.revenuePaise = (patientRow.revenuePaise + v.actualBillPaise) as Paise;
        entry.patients.set(v.patientId, patientRow);
      }

      // Conversion (R2, Option A): every non-deleted patient tagged with the source counts as registered, visited needs
      // one visit in scope, and returned needs two visits or a package (RF3).
      const visitCountByPatient = new Map<UUID, number>();
      const hasPackageByPatient = new Set<UUID>();
      for (const v of visits) {
        visitCountByPatient.set(v.patientId, (visitCountByPatient.get(v.patientId) ?? 0) + 1);
        if (v.packageGroupId || (v.packageTotal ?? 0) > 1) {
          hasPackageByPatient.add(v.patientId);
        }
      }
      for (const patient of patients) {
        if (patient.deletedAt) continue;
        const { label, detailLabel } = sourceOf(patient);
        const n = visitCountByPatient.get(patient.id) ?? 0;
        // A source nobody has visited yet still shows (with 0 visits) in the clinic-wide view, so it is not hidden.
        if (!bySource.has(label) && (department || label === 'Unknown')) continue;
        const entry = entryFor(label, detailLabel);
        entry.registered += 1;
        if (n >= 1) entry.visited += 1;
        if (n >= 2 || hasPackageByPatient.has(patient.id)) entry.returned += 1;
      }

      return Array.from(bySource.entries())
        .map(([source, { count, revenuePaise, detailLabel, patients: patientRows, registered, visited, returned }]) => {
          const rows = [...patientRows.values()].sort((a, b) => b.revenuePaise - a.revenuePaise);
          return {
            source,
            count,
            registered,
            visited,
            returned,
            revenuePaise: revenuePaise as Paise,
            avgRevenuePaise: (count ? Math.round(revenuePaise / count) : 0) as Paise,
            detailLabel,
            groups: detailLabel != null ? groupReferralDetails(rows) : [],
            patients: rows,
          };
        })
        .sort((a, b) => b.count - a.count);
    },
  };
}
