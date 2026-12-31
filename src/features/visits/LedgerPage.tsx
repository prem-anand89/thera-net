import { confirmAndDeleteVisit } from '@/features/visits/confirmDeleteVisit';
import { feedbackRowActions } from '@/features/visits/feedbackRowActions';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos, dashboardService } from '@/services';
import type { OutstandingInvoiceRow } from '@/services/dashboardService';
import { toLocalDateStr } from '@/domain/schedule';
import { db } from '@/lib/db';
import { syncStatus } from '@/sync/status';
import { useClinic } from '@/app/clinicContext';
import { useSession } from '@/app/useSession';
import { clinicDateOf, clinicToday } from '@/domain/clinicRegion';
import { useDepartment } from '@/app/DepartmentContext';
import { useVisitColumnPrefs } from '@/app/useVisitColumnPrefs';
import { inDepartment } from '@/domain/departments';
import { offersLocationChoice } from '@/domain/careLocations';
import { canBillInpatientStay, inpatientVisitBillingMode } from '@/domain/departmentMoney';
import { usePermissions } from '@/app/usePermissions';
import { useWorkspaceScope } from '@/app/useWorkspaceScope';
import { useGoogleReviewEligibleRequestIds } from '@/features/schedule/scheduleSignals';
import { formatAmount } from '@/domain/money';
import { formatDateDMY, formatDateDM, currentWeekRange, monthDateRange } from '@/domain/fiscalYear';
import { visitsToCsv, type VisitsCsvRow } from '@/domain/visitsCsv';
import { computeVisitPaymentState, hasDue } from '@/domain/paymentState';
import { summariseTotals } from './ledgerTotals';
import { noteForVisit } from '@/domain/noteLinks';
import { isFollowUpDate, noteTargetFor } from '@/domain/noteEntry';
import { useNoteReminders } from '@/lib/useNoteReminders';
import { canAskForFeedbackOnVisit } from '@/domain/patientComms';
import { syncFreshnessCaption } from '@/domain/syncCopy';
import {
  clinicBillingConfig,
  clinicShareLabels,
  type ConsultationNote,
  type FeedbackRequest,
  type FeedbackResponse,
  type Invoice,
  type Patient,
  type PaymentStatus,
  type UUID,
  type Visit,
} from '@/domain/types';
import { btnPrimary, pillPrimary, th, thNum, td, tdNum, SectionCard, StatTile, KebabMenu, menuItem, chipSelectChevron, pillSmPrimary, pillSmNeutral, pillSmDanger, TabStrip, tapBand5 } from '@/components/ui';
import { Pager, usePagination } from '@/components/Pager';
import { EmptyState } from '@/components/EmptyState';
import { loadLedgerPrefs, presetRange, saveLedgerPrefs } from './ledgerPrefs';
import { PatientOverview } from './PatientOverview';
import { useDueLandingScope } from './useDueLandingScope';
import { EditVisitModal } from './EditVisitModal';
import { ResponsiveVisitList, VisitColumnPicker, type VisitCardData } from '@/components/VisitCard';
import { RevenueShareEditorLoader } from '@/components/RevenueShareEditorLoader';
import { canRemoveMistakenLog, visitPermissions } from './visitPermissions';
import { splitDisplay, useVisitDetails, type VisitDetails } from './visitDetails';
import { useAssistedVisits } from './assistedVisits';
import type { AssistedVisitDisplay } from './AssistedVisitList';
import { therapistColor } from '@/components/schedule/scheduleColors';
import { TakePaymentDialog } from '@/components/TakePaymentDialog';
import { IssueInvoiceDialog, type IssueInvoiceTarget } from '@/components/IssueInvoiceDialog';
import { EditPatientModal } from '@/features/patients/EditPatientModal';
import { VoidInvoiceDialog } from '@/components/VoidInvoiceDialog';
import { CreditsTab } from './CreditsTab';
import { InvoicesPage } from '@/features/invoices/InvoicesPage';
import { PatientsList } from '@/features/patients/PatientsPage';
import { DaybookPage } from './DaybookPage';
import { DatePresetBar, DATE_PRESETS, type DatePreset } from '@/components/DatePresetBar';
import { ToolbarFilterToggle, ToolbarSearchInput } from '@/components/ToolbarControls';
import { partnerPaymentsByVisit } from '@/domain/paymentMethods';

const PATIENT_SEARCH_LIMIT = 6;

export type RecordsView = 'visits' | 'patients' | 'invoices' | 'daybook' | 'credits';

export const LEDGER_TAB_ITEMS = [
  { key: 'visits', label: 'Visits' },
  { key: 'patients', label: 'Patients' },
  { key: 'invoices', label: 'Invoices' },
  { key: 'daybook', label: 'Daybook' },
  { key: 'credits', label: 'Credits' },
] as const;

export function filterLedgerTabs({
  canBill,
  canViewPastInvoices = false,
  canCollectPayment = false,
  canViewCredits = false,
  entitlementsLoading,
  hideBillingTabs = false,
}: {
  canBill: boolean;
  /** A clinic whose plan no longer issues invoices still finds the ones it already issued (read-only). */
  canViewPastInvoices?: boolean;
  /** Daybook is a register of payments received, not of invoices: anyone who can collect sees it. */
  canCollectPayment?: boolean;
  canViewCredits?: boolean;
  entitlementsLoading: boolean;
  hideBillingTabs?: boolean;
}) {
  return LEDGER_TAB_ITEMS.filter((v) => {
    if (v.key === 'credits') return canViewCredits;
    if (hideBillingTabs && (v.key === 'invoices' || v.key === 'daybook')) return false;
    if (entitlementsLoading) return true;
    if (v.key === 'invoices') return canBill || canViewPastInvoices;
    if (v.key === 'daybook') return canBill || canCollectPayment;
    return true;
  });
}


/** Off the Invoices tab only once it's known they can't see it: `anyInvoices` undefined means the check hasn't finished. */
export function shouldLeaveInvoicesTab(input: { canBill: boolean; canViewPastInvoices: boolean; anyInvoices: boolean | null | undefined }): boolean {
  return !input.canBill && !input.canViewPastInvoices && input.anyInvoices !== undefined;
}

// Local Y/M/D components, not toISOString() — that converts to UTC first,
// which puts "today" a day behind for roughly the first ~5.5 hours of the
// local day for an India-based clinic (UTC+5:30).
const toIsoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function visitToCardData(
  v: Visit,
  patientById: Map<UUID, Patient>,
  therapistName: Map<UUID, string>,
  therapistNameByUserId: Map<string, string>,
  serviceName: Map<UUID, string>,
  treatmentName: Map<UUID, string>,
  syncErrorByVisitId: Map<UUID, string>,
  openPackageGroupIds: Set<UUID>,
  therapistSplit: boolean,
  statusByInvoiceId: Map<UUID, PaymentStatus>,
  directPaymentByVisitId: Map<UUID, number>,
  issuedAtByInvoiceId: Map<UUID, string>,
  isAdmin: boolean,
  isFrontDesk: boolean,
  myTherapistId: UUID | undefined,
  canViewClinicalNotes: boolean,
  invoicedSiblingGroupIds: Set<UUID>,
  consultationNotes: ConsultationNote[] | undefined,
  enablePatientComms: boolean,
  feedbackRequestByVisitId: Map<UUID, FeedbackRequest>,
  responseByRequestId: Map<UUID, FeedbackResponse>,
  googleReviewEligibleIds: Set<UUID>,
  googleReviewUrl: string | null,
  details?: VisitDetails,
  partnerPaymentByVisitId?: Map<UUID, number>,
  inpatientBilling?: 'stay_bill' | 'partner_billed' | null,
  _offersChoice = false,
  isManager = false,
  mistake?: { userId: string | null; today: string },
  firstVisitOn?: ReadonlyMap<UUID, string>,
  noteDue?: ReadonlySet<UUID>
): VisitCardData {
  const p = patientById.get(v.patientId);
  const editedBy =
    v.createdBy && v.updatedBy && v.createdBy !== v.updatedBy
      ? (therapistNameByUserId.get(v.updatedBy) ?? 'another user')
      : null;
  const paymentState = computeVisitPaymentState(
    v.actualBillPaise,
    v.invoiceId ?? null,
    directPaymentByVisitId.get(v.id) ?? 0,
    v.invoiceId ? statusByInvoiceId.get(v.invoiceId) : undefined
  );
  // Pre-flight mirror of the visit policies: admin and front desk may correct any visit, a therapist
  // only their own (as its primary); delete stays admin / own, before invoicing. An assisting therapist
  // sees no edit controls on a colleague's visit.
  const { canModify, canDelete } = visitPermissions({
    isAdmin,
    isFrontDesk,
    isManager,
    myTherapistId,
    visitTherapistId: v.therapistId,
    invoiced: Boolean(v.invoiceId),
  });
  // A logger who cannot update the visit at all (a therapist who logged a colleague's visit) is refused by RLS.
  const collectedHere = directPaymentByVisitId.get(v.id) ?? 0;
  const canRemoveOwnLog =
    !canDelete &&
    canModify &&
    Boolean(mistake) &&
    canRemoveMistakenLog({
      userId: mistake?.userId,
      createdBy: v.createdBy,
      visitDate: v.visitDate,
      today: mistake?.today ?? '',
      invoiced: Boolean(v.invoiceId),
      collectedPaise: collectedHere,
      // Front desk never receives notes; the visit's own link covers them.
      hasCompletedNote:
        Boolean(v.consultationNoteId) ||
        (consultationNotes ?? []).some((n) => n.visitId === v.id && n.status === 'completed'),
    });
  const split = splitDisplay(details, v);
  const needsNote = v.clinicalStatus === 'pending';
  const linkedNote = noteForVisit(
    consultationNotes ?? [],
    v.id,
    v.patientId,
    needsNote && !isFollowUpDate(v.visitDate, firstVisitOn?.get(v.patientId))
  );
  const feedbackRequest = feedbackRequestByVisitId.get(v.id);

  return {
    visitId: v.id,
    therapistId: v.therapistId,
    visitDate: v.visitDate,
    patientId: v.patientId,
    patientName: p?.name ?? '-',
    patientPhone: p?.phone ?? null,
    mrno: p?.mrno ?? '-',
    age: p?.age ?? null,
    sex: p?.sex ?? null,
    condition: v.condition ?? null,
    // Ledger is already filtered by active department (visible in subheader pill / department switcher)
    placeLabel: null,
    serviceName: serviceName.get(v.serviceCatalogId) ?? '-',
    sessionIndex: v.sessionIndex ?? null,
    packageTotal: v.packageTotal ?? null,
    therapistName: therapistName.get(v.therapistId) ?? '-',
    treatmentNotes: v.treatmentNotes ?? null,
    treatmentNames: (v.treatmentIds ?? [])
      .map((id) => treatmentName.get(id))
      .filter((n): n is string => !!n),
    billPaise: v.actualBillPaise,
    paymentState,
    invoiceId: v.invoiceId ?? null,
    collectedPaise: directPaymentByVisitId.get(v.id) ?? 0,
    paymentNote: v.pendingPaymentNote ?? null,
    partnerCollectedPaise: partnerPaymentByVisitId?.get(v.id) ?? 0,
    issuedAt: v.invoiceId ? (issuedAtByInvoiceId.get(v.invoiceId) ?? null) : null,
    editedBy,
    syncError: syncErrorByVisitId.get(v.id) ?? null,
    canRepeat: v.packageGroupId ? openPackageGroupIds.has(v.packageGroupId) : false,
    // Unlike canSplit/canDelete, not gated on !v.invoiceId -- an invoiced
    // visit's clinical fields (condition, treatmentNotes) stay editable,
    // only its billing is frozen (visitService.updateBilling enforces
    // that server-side too).
    canEdit: canModify,
    canSplit: therapistSplit && v.actualBillPaise > 0 && canModify,
    hasSplit: split.hasSplit,
    creditsManual: v.creditsMode === 'manual',
    details,
    // The old one-assistant line only for a visit with no share rows; share rows are shown as details.
    sharedPct: split.legacySplit ? (v.sharedPct ?? null) : null,
    sharedTherapistName:
      split.legacySplit && v.sharedTherapistId ? (therapistName.get(v.sharedTherapistId) ?? null) : null,
    canDelete: canDelete || canRemoveOwnLog,
    removeAsMistakenLog: canRemoveOwnLog,
    needsNote,
    noteDue: needsNote && (!noteDue || noteDue.has(v.id)),
    canViewNotes: canViewClinicalNotes,
    consultationNoteId: linkedNote?.id ?? null,
    noteStatus: linkedNote?.status ?? null,
    noteTarget: noteTargetFor(
      (consultationNotes ?? []).filter((n) => n.patientId === v.patientId),
      isFollowUpDate(v.visitDate, firstVisitOn?.get(v.patientId))
    ),
    // The same rule as the server and Workspace: admin, front desk, or the visit's own therapist.
    canAskForFeedback: canAskForFeedbackOnVisit({
      enablePatientComms,
      isAdmin,
      isFrontDesk,
      isManager,
      myTherapistId,
      visitTherapistId: v.therapistId,
    }),
    feedbackRequest: feedbackRequest
      ? {
        id: feedbackRequest.id,
        status: feedbackRequest.status,
        token: feedbackRequest.token,
        updatedAt: feedbackRequest.updatedAt,
        // Admin gets it for free off the synced rating; front_desk (no
        // rating available at all, see feedbackRequest field's own doc
        // comment) falls back to the role-blind eligibility RPC result.
        googleReviewEligible: isAdmin
          ? (responseByRequestId.get(feedbackRequest.id)?.rating ?? 0) === 5
          : googleReviewEligibleIds.has(feedbackRequest.id),
      }
      : null,
    googleReviewUrl,
    inpatientBilling,
    canCollect: (v.location === 'ward' || Boolean(v.admissionId)) ? false : undefined,
    packageInvoicePending:
      v.actualBillPaise === 0 &&
      !!v.sessionIndex &&
      !!v.packageTotal &&
      !v.invoiceId &&
      !!v.packageGroupId &&
      invoicedSiblingGroupIds.has(v.packageGroupId),
  };
}

type InvoicingTarget = IssueInvoiceTarget;

/** The Due figure in the totals strip: a two-way toggle for the Not-collected filter. */
function DueToggle({
  active,
  outstanding,
  unpaidCount,
  onToggle,
  long = false,
}: {
  active: boolean;
  outstanding: number;
  unpaidCount: number;
  onToggle: () => void;
  /** sm+: spell the count out ("2 unpaid visits") instead of "(2)". */
  long?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={`Due ${formatAmount(outstanding)} across ${unpaidCount} unpaid visit${unpaidCount === 1 ? '' : 's'}`}
      title={active ? 'Showing unpaid visits only. Tap to show all.' : 'Show only unpaid visits'}
      className={`min-h-8 rounded-md px-2.5 py-1 font-num font-bold transition-colors ${active
        ? 'bg-[var(--rust)] text-white hover:bg-[var(--rust)]/90'
        : 'bg-[var(--rust-light)] text-[var(--rust-text)] hover:bg-[var(--rust-light)]/80'
        }`}
      onClick={onToggle}
    >
      {long
        ? `Due ${formatAmount(outstanding)} · ${unpaidCount} unpaid visit${unpaidCount === 1 ? '' : 's'}`
        : `Due ${formatAmount(outstanding)} (${unpaidCount})`}
    </button>
  );
}

export function LedgerPage() {
  const clinic = useClinic();
  const { session } = useSession();
  const { canBill, invoicingOnPlan, invoiceRoleOk, canCollectPayment, isAdmin, canViewClinicalNotes, canViewPayouts, entitlementsLoading } =
    usePermissions();
  // Past invoices of a plan that no longer issues them: findable, read-only. Only when there are some to find.
  // Asked only on such a plan. undefined = still loading, so a deep link to the tab isn't bounced before the answer.
  const anyInvoices = useLiveQuery(
    async () => (invoicingOnPlan ? null : (await repos.invoices.list(clinic.id)).length > 0),
    [clinic.id, invoicingOnPlan]
  );
  const canViewPastInvoices = !invoicingOnPlan && invoiceRoleOk && anyInvoices === true;
  const { myTherapistId, isClinicWideView, isFrontDesk, isManager } = useWorkspaceScope();
  const { partnerSplit, therapistSplit } = clinicBillingConfig(clinic);
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  // The share editor needs someone to share with: split on and more than one active therapist.
  const canShareRevenue = therapistSplit && (therapists ?? []).filter((t) => t.active).length > 1;
  // A therapist (or an admin who treats) sees their own; an admin without a therapist row sees the whole clinic.
  const canViewCredits = Boolean(canShareRevenue && (myTherapistId || isAdmin));
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { patientId?: string; tab?: RecordsView; filter?: 'not_collected' | 'not_documented'; year?: number; month?: number };
  // Workspace's Dues tile lands here: unpaid visits, every date.
  const dueLanding = search.filter === 'not_collected';
  // The pending-notes sheet's "+N older" lands here: visits that need a note, every date.
  const notDocumentedLanding = search.filter === 'not_documented';
  // The monthly statement's "due" link adds its month, so the list matches the figure that was tapped.
  const landingMonth = dueLanding && search.year && search.month ? monthDateRange({ year: search.year, month: search.month }) : null;
  // Either landing wins over remembered filters and never overwrites them.
  const filterLanding = dueLanding || notDocumentedLanding;
  // Switching tabs drops the link's filter from the address; what it set still isn't the person's own choice to remember.
  const [openedFromLink] = useState(filterLanding);

  // URL is the source of truth (not local state) so the /invoices redirect,
  // and any bookmark/shared link with ?tab=, land on the right sub-tab
  // instead of always Visits. replace: true so tab switches don't pile up
  // browser-back history entries.
  const recordsView: RecordsView = search.tab ?? 'visits';
  // Keep the open tab in view when the strip scrolls (five tabs do not fit a 360px phone): on first show and on every
  // change, centre it inside the strip. Only the strip scrolls, never the page.
  /** The unpaid bills list on a phone or iPad, closed until tapped. */
  const [unpaidOpen, setUnpaidOpen] = useState(false);
  const tabStripRef = useRef<HTMLDivElement>(null);
  const firstTabScroll = useRef(true);
  useEffect(() => {
    const strip = tabStripRef.current;
    const tab = strip?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!strip || !tab || strip.scrollWidth <= strip.clientWidth) return;
    const left = tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2;
    strip.scrollTo({ left, behavior: firstTabScroll.current ? 'auto' : 'smooth' });
    firstTabScroll.current = false;
  }, [recordsView]);
  const setRecordsView = useCallback(
    (next: RecordsView) => {
      void navigate({
        to: '/ledger',
        search: { patientId: next === 'visits' ? search.patientId : undefined, tab: next === 'visits' ? undefined : next },
        replace: true,
      });
    },
    [navigate, search.patientId]
  );
  const { department } = useDepartment();
  const hideBillingTabs = department === 'ward' && !canBillInpatientStay(clinic);
  // An admin flipping invoicingAccess mid-session (synced live from another
  // device) shouldn't leave someone stranded on a tab that just disappeared.
  // Wait for entitlementsLoading to clear first — canBill reads fail-closed
  // (false) on every fresh mount until the plan-tier fetch resolves, tier
  // notwithstanding, and this effect actively navigates away (not just
  // hiding UI), so acting on that transient false would kick a fully
  // entitled admin off the Invoices tab on every page load.
  useEffect(() => {
    if (entitlementsLoading) return;
    if (hideBillingTabs && (recordsView === 'invoices' || recordsView === 'daybook')) {
      setRecordsView('visits');
      return;
    }
    if (recordsView === 'invoices' && shouldLeaveInvoicesTab({ canBill, canViewPastInvoices, anyInvoices })) setRecordsView('visits');
    if (recordsView === 'daybook' && !canBill && !canCollectPayment) setRecordsView('visits');
    if (recordsView === 'credits' && therapists !== undefined && !canViewCredits) setRecordsView('visits');
  }, [recordsView, canBill, canViewPastInvoices, anyInvoices, canCollectPayment, therapists, canViewCredits, entitlementsLoading, setRecordsView, hideBillingTabs]);
  // The last tab and Visits filters are remembered per clinic on this device. A Dues landing
  // (or a patient deep link) always wins and never overwrites what was remembered.
  const [prefs] = useState(() => (filterLanding ? {} : loadLedgerPrefs(clinic.id)));
  const initialPreset: DatePreset = landingMonth ? 'custom' : filterLanding ? 'all' : (prefs.datePreset ?? 'month');
  const initialRange =
    landingMonth ??
    (initialPreset === 'custom'
      ? { from: prefs.from ?? '', to: prefs.to ?? '' }
      : (presetRange(initialPreset) ?? presetRange('month') ?? currentWeekRange()));
  const [from, setFrom] = useState(initialRange.from);
  const [to, setTo] = useState(initialRange.to);
  const [datePreset, setDatePreset] = useState<DatePreset>(initialPreset);
  // A therapist landing from their own Dues sees just their visits.
  const [therapistId, setTherapistId] = useState(prefs.therapistId ?? '');
  // A therapist landing from their own Dues sees just their visits.
  useDueLandingScope({
    dueLanding: filterLanding,
    // The pending-notes sheet counts the viewer's own visits, so an admin who treats patients lands on theirs too.
    isClinicWideView: isClinicWideView && !notDocumentedLanding,
    myTherapistId,
    setTherapistId,
  });
  const [onlyCollectedNoReceipt, setOnlyCollectedNoReceipt] = useState(prefs.onlyCollectedNoReceipt ?? false);
  const [onlyNotCollected, setOnlyNotCollected] = useState(dueLanding || (prefs.onlyNotCollected ?? false));
  const [onlyNotDocumented, setOnlyNotDocumented] = useState(notDocumentedLanding || (prefs.onlyNotDocumented ?? false));
  const [showAssisted, setShowAssisted] = useState(prefs.showAssisted ?? true);
  // Phones fold therapist + the three "only" checkboxes behind a Filters
  // button (with a count of what's on); from sm: they're always shown.
  const [filtersOpen, setFiltersOpen] = useState(
    filterLanding || Boolean(prefs.therapistId || prefs.onlyCollectedNoReceipt || prefs.onlyNotCollected || prefs.onlyNotDocumented)
  );
  const [patientQuery, setPatientQuery] = useState('');
  const [invoicing, setInvoicing] = useState<InvoicingTarget | null>(null);
  const [takingPayment, setTakingPayment] = useState<VisitCardData | null>(null);
  const [takingInvoicePayment, setTakingInvoicePayment] = useState<OutstandingInvoiceRow | null>(null);
  const [voidingInvoice, setVoidingInvoice] = useState<Invoice | null>(null);
  const [splitting, setSplitting] = useState<Visit | null>(null);
  const [editing, setEditing] = useState<UUID | null>(null);
  const [editPatientId, setEditPatientId] = useState<UUID | null>(null);
  const [, setError] = useState<string | null>(null);

  function applyDatePreset(preset: DatePreset) {
    setDatePreset(preset);
    // Custom just switches on the From/To inputs; every other preset means a range from today.
    const range = presetRange(preset);
    if (range) {
      setFrom(range.from);
      setTo(range.to);
    }
  }

  // Restore the last tab when arriving with no tab/patient/dues in the URL (the entitlement
  // guard above still bounces a tab the user can no longer see). Runs once.
  useEffect(() => {
    if (!search.tab && !search.patientId && !filterLanding && prefs.tab && prefs.tab !== 'visits') {
      setRecordsView(prefs.tab);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const patients = useLiveQuery(() => repos.patients.list(clinic.id), [clinic.id]);
  const visits = useLiveQuery(
    async () => {
      const list = await repos.visits.list({
        clinicId: clinic.id,
        from: from || undefined,
        to: to || undefined,
        therapistId: therapistId || undefined,
        patientId: search.patientId,
      });
      return list.filter((v) => inDepartment(department, v));
    },
    [clinic.id, from, to, therapistId, search.patientId, department]
  );

  const therapistName = useMemo(
    () => new Map((therapists ?? []).map((t) => [t.id, t.name])),
    [therapists]
  );
  const therapistColorById = useMemo(
    () => new Map((therapists ?? []).map((t) => [t.id, therapistColor(t.id, t.color)])),
    [therapists]
  );
  const visitIds = useMemo(() => (visits ?? []).map((v) => v.id), [visits]);
  const nameOfTherapist = useCallback((id: UUID) => therapistName.get(id) ?? 'Therapist', [therapistName]);
  const colorOfTherapist = useCallback((id: UUID) => therapistColorById.get(id) ?? therapistColor(id), [therapistColorById]);
  const visitDetails = useVisitDetails(visitIds, nameOfTherapist, therapistSplit, colorOfTherapist);
  // Visits the filtered (or signed-in) therapist assisted on: listed below the visits, but never in the
  // visit list's totals, Dues or Collected -- those belong to the primary's own visits only.
  // Only loaded when filtered to a therapist (the unfiltered list already shows every visit in full).
  const assistantId = therapistId || undefined;
  // Dedupe: a visit already listed in full above is never repeated as an assisted row.
  const listedVisitIds = useMemo(() => new Set(visitIds), [visitIds]);
  const assistedVisits = useAssistedVisits(
    clinic.id,
    assistantId,
    { from: from || undefined, to: to || undefined, patientId: search.patientId },
    nameOfTherapist,
    therapistSplit,
    listedVisitIds,
    department
  );
  const therapistNameByUserId = useMemo(
    () =>
      new Map((therapists ?? []).filter((t) => t.userId).map((t) => [t.userId as string, t.name])),
    [therapists]
  );
  const patientById = useMemo(() => new Map((patients ?? []).map((p) => [p.id, p])), [patients]);
  const assistedPatientName = useCallback((id: UUID) => patientById.get(id)?.name ?? 'Patient', [patientById]);
  const assistantRingColor = useMemo(() => {
    const t = (therapists ?? []).find((x) => x.id === assistantId);
    return therapistColor(assistantId ?? '', t?.color);
  }, [therapists, assistantId]);
  const displayedAssistedRows: AssistedVisitDisplay[] = useMemo(() => {
    if (!showAssisted || onlyCollectedNoReceipt || onlyNotCollected || onlyNotDocumented) return [];
    return assistedVisits.map((visit) => ({
      visit,
      patientName: assistedPatientName(visit.patientId),
      ringColor: assistantRingColor,
    }));
  }, [
    showAssisted,
    onlyCollectedNoReceipt,
    onlyNotCollected,
    onlyNotDocumented,
    assistedVisits,
    assistedPatientName,
    assistantRingColor,
  ]);
  const visitById = useMemo(() => new Map((visits ?? []).map((v) => [v.id, v])), [visits]);
  const { prefs: visitColumnPrefs, setPref: setVisitColumnPref } = useVisitColumnPrefs();
  const failedVisitSyncs = useLiveQuery(
    () => db.outbox.filter((e) => e.table === 'visits' && !!e.error).toArray(),
    []
  );
  const syncErrorByVisitId = useMemo(
    () => new Map((failedVisitSyncs ?? []).map((e) => [e.rowId, e.error ?? 'Unknown error'])),
    [failedVisitSyncs]
  );
  const catalog = useLiveQuery(() => repos.catalog.list(clinic.id, true), [clinic.id]);
  const serviceName = useMemo(() => new Map((catalog ?? []).map((c) => [c.id, c.name])), [catalog]);
  const treatments = useLiveQuery(() => repos.treatmentCatalog.list(clinic.id, true), [clinic.id]);
  const treatmentName = useMemo(
    () => new Map((treatments ?? []).map((t) => [t.id, t.name])),
    [treatments]
  );

  // Draft notes never get written back onto the visit row itself (only a
  // completed note does — see consultationNoteService.saveAssessment), so
  // showing draft-vs-completed status per visit needs a real join against
  // the notes table, not just the visit's own (completed-only) field.
  // Skipped entirely for a viewer who can't see notes anyway.
  const consultationNotes = useLiveQuery(
    () => (canViewClinicalNotes ? repos.consultationNotes.listByClinic(clinic.id) : undefined),
    [clinic.id, canViewClinicalNotes]
  );
  const { firstVisitOn, noteDue } = useNoteReminders(
    clinic,
    consultationNotes,
    canViewClinicalNotes || Boolean(clinic.clinicalDocsEnabled)
  );

  // Patient Communications, Slice 1 — same bulk-fetch-and-map shape as
  // consultationNotes above, skipped entirely when the module is off.
  const feedbackRequests = useLiveQuery(
    () => (clinic.enablePatientComms ? repos.feedbackRequests.listByClinic(clinic.id) : undefined),
    [clinic.id, clinic.enablePatientComms]
  );
  const feedbackRequestByVisitId = useMemo(() => {
    const map = new Map<UUID, FeedbackRequest>();
    for (const r of feedbackRequests ?? []) {
      // A visit can have more than one row over time (an old expired/
      // responded one plus a fresh pending one after re-asking) — keep
      // whichever was updated most recently, same tie-break as the repo's
      // own getByVisitId.
      const existing = map.get(r.visitId);
      if (!existing || r.updatedAt > existing.updatedAt) map.set(r.visitId, r);
    }
    return map;
  }, [feedbackRequests]);

  // Slice 3 — the visit row's Google-review nudge needs the rating,
  // which lives in feedback_responses, not feedback_requests. Same
  // module-off skip as the request fetch above; RLS filters this to
  // nothing for a non-admin viewer regardless (see FeedbackResponseRepo's
  // own doc comment), so no extra role check needed here.
  const feedbackResponses = useLiveQuery(
    () => (clinic.enablePatientComms ? repos.feedbackResponses.listByClinic(clinic.id) : undefined),
    [clinic.id, clinic.enablePatientComms]
  );
  const responseByRequestId = useMemo(
    () => new Map((feedbackResponses ?? []).map((r) => [r.requestId, r])),
    [feedbackResponses]
  );
  // Front-desk-only fallback for the Google review nudge (see
  // WorkspacePage's own comment on this hook for why admin skips it).
  const googleReviewEligibleIds = useGoogleReviewEligibleRequestIds(
    clinic.id,
    !isAdmin && (clinic.enablePatientComms ?? false)
  );

  // Payment state needs both facts a bare `invoiceId` check misses: whether
  // the invoice itself was ever marked paid (statusByInvoiceId), and
  // whether money was collected directly with no invoice at all
  // (directPaymentByVisitId) — same two lookups dashboardService.todayWorklist
  // already builds for Workspace's "Seen today" list.
  const invoicePayments = useLiveQuery(() => repos.invoicePayments.list(clinic.id), [clinic.id]);
  const statusByInvoiceId = useMemo(
    () => new Map((invoicePayments ?? []).map((p) => [p.invoiceId, p.status])),
    [invoicePayments]
  );
  const directPayments = useLiveQuery(() => repos.payments.list(clinic.id), [clinic.id]);
  const directPaymentByVisitId = useMemo(() => {
    const map = new Map<UUID, number>();
    for (const p of directPayments ?? []) {
      map.set(p.visitId, (map.get(p.visitId) ?? 0) + p.amountPaise);
    }
    return map;
  }, [directPayments]);
  const partnerPaymentByVisitId = useMemo(() => partnerPaymentsByVisit(directPayments ?? []), [directPayments]);
  // D2's Overdue anchor (max(visitDate, issuedAt)) needs an invoice's issue
  // date, which statusByInvoiceId (from invoice_payments) doesn't carry —
  // a separate map off the same invoices list this page's Invoices tab
  // already loads.
  const invoices = useLiveQuery(() => repos.invoices.list(clinic.id), [clinic.id]);
  const invoiceById = useMemo(
    () => new Map((invoices ?? []).map((inv) => [inv.id, inv])),
    [invoices]
  );
  const issuedAtByInvoiceId = useMemo(
    () => new Map((invoices ?? []).map((inv) => [inv.id, clinicDateOf(inv.issuedAt, clinic)])),
    [invoices, clinic]
  );

  const filteredPatient = search.patientId ? patientById.get(search.patientId) : undefined;
  const editPatient = useLiveQuery(
    () => (editPatientId ? repos.patients.get(editPatientId) : undefined),
    [editPatientId]
  );

  const patientMatches = useMemo(() => {
    const q = patientQuery.trim().toLowerCase();
    if (!q) return [];
    return (patients ?? [])
      .filter(
        (p) =>
          !p.deletedAt && (p.mrno.toLowerCase().startsWith(q) || p.name.toLowerCase().includes(q))
      )
      .slice(0, PATIENT_SEARCH_LIMIT);
  }, [patients, patientQuery]);

  const openPackages = useLiveQuery(() => dashboardService.openPackages(clinic.id), [clinic.id]);
  const openPackageGroupIds = useMemo(
    () => new Set((openPackages ?? []).map((p) => p.packageGroupId)),
    [openPackages]
  );
  const outstanding = useLiveQuery(
    () => dashboardService.outstandingInvoices(clinic.id, department),
    [clinic.id, department]
  );

  // Candidate ₹0 package rows whose OWN invoiceId is null — for each
  // distinct packageGroupId among them, check the full group (not just
  // whatever's in the current date-filtered `visits`, which would miss
  // a sibling invoiced outside this window) for any invoiced sibling.
  // Same dedupe-and-fetch-per-group shape as packageAttributionDeltas.
  const candidatePendingGroupIds = useMemo(
    () => [
      ...new Set(
        (visits ?? [])
          .filter(
            (v) =>
              v.actualBillPaise === 0 &&
              v.sessionIndex &&
              v.packageTotal &&
              !v.invoiceId &&
              v.packageGroupId
          )
          .map((v) => v.packageGroupId!)
      ),
    ],
    [visits]
  );
  const invoicedSiblingGroupIds = useLiveQuery(async () => {
    const result = new Set<UUID>();
    await Promise.all(
      candidatePendingGroupIds.map(async (groupId) => {
        const group = await repos.visits.listByPackageGroup(groupId);
        if (group.some((v) => v.invoiceId)) result.add(groupId);
      })
    );
    return result;
  }, [candidatePendingGroupIds]);

  const cardRows = useMemo(
    () =>
      (visits ?? []).map((v) =>
        visitToCardData(
          v,
          patientById,
          therapistName,
          therapistNameByUserId,
          serviceName,
          treatmentName,
          syncErrorByVisitId,
          openPackageGroupIds,
          canShareRevenue,
          statusByInvoiceId,
          directPaymentByVisitId,
          issuedAtByInvoiceId,
          isAdmin,
          isFrontDesk,
          myTherapistId,
          canViewClinicalNotes,
          invoicedSiblingGroupIds ?? new Set(),
          consultationNotes,
          clinic.enablePatientComms ?? false,
          feedbackRequestByVisitId,
          responseByRequestId,
          googleReviewEligibleIds,
          clinic.googleReviewUrl ?? null,
          visitDetails.get(v.id),
          partnerPaymentByVisitId,
          inpatientVisitBillingMode(v, clinic),
          offersLocationChoice(clinic),
          isManager,
          { userId: session?.user?.id ?? null, today: clinicToday(clinic) },
          firstVisitOn,
          noteDue
        )
      ),
    [
      visits,
      patientById,
      therapistName,
      therapistNameByUserId,
      serviceName,
      treatmentName,
      syncErrorByVisitId,
      openPackageGroupIds,
      canShareRevenue,
      statusByInvoiceId,
      directPaymentByVisitId,
      partnerPaymentByVisitId,
      issuedAtByInvoiceId,
      isAdmin,
      isFrontDesk,
      isManager,
      session?.user?.id,
      myTherapistId,
      canViewClinicalNotes,
      invoicedSiblingGroupIds,
      consultationNotes,
      firstVisitOn,
      noteDue,
      feedbackRequestByVisitId,
      responseByRequestId,
      googleReviewEligibleIds,
      visitDetails,
      clinic,
    ]
  );

  const visibleRows = useMemo(
    () =>
      cardRows
        .filter((r) => !onlyCollectedNoReceipt || r.paymentState === 'collected_no_receipt')
        // Includes part-paid visits: they still owe the rest.
        .filter((r) => !onlyNotCollected || hasDue(r.paymentState))
        .filter((r) => !onlyNotDocumented || r.noteDue),
    [cardRows, onlyCollectedNoReceipt, onlyNotCollected, onlyNotDocumented]
  );

  useEffect(() => {
    if (filterLanding || openedFromLink) return;
    saveLedgerPrefs(clinic.id, {
      tab: recordsView,
      datePreset,
      ...(datePreset === 'custom' ? { from, to } : {}),
      therapistId,
      onlyCollectedNoReceipt,
      onlyNotCollected,
      onlyNotDocumented,
      showAssisted,
    });
  }, [clinic.id, filterLanding, openedFromLink, recordsView, datePreset, from, to, therapistId, onlyCollectedNoReceipt, onlyNotCollected, onlyNotDocumented, showAssisted]);

  // A remembered therapist who has since been removed would silently hide every visit.
  useEffect(() => {
    if (therapistId && therapists && !therapists.some((t) => t.id === therapistId)) setTherapistId('');
  }, [therapistId, therapists]);

  const filtersAreDefault =
    datePreset === 'month' && !therapistId && !onlyCollectedNoReceipt && !onlyNotCollected && !onlyNotDocumented;
  function resetFilters() {
    applyDatePreset('month');
    setTherapistId('');
    setOnlyCollectedNoReceipt(false);
    setOnlyNotCollected(false);
    setOnlyNotDocumented(false);
    setPatientQuery('');
  }

  // Next steps for an empty Visits list: widen the range first, then drop filters.
  const emptyActions = [
    ...(datePreset !== 'all' && datePreset !== 'lastMonth' ? [{ label: 'Show last month', onClick: () => applyDatePreset('lastMonth') }] : []),
    ...(datePreset !== 'all' ? [{ label: 'Show all time', onClick: () => applyDatePreset('all') }] : []),
    ...(therapistId || onlyCollectedNoReceipt || onlyNotCollected || onlyNotDocumented
      ? [{ label: 'Clear filters', onClick: () => { setTherapistId(''); setOnlyCollectedNoReceipt(false); setOnlyNotCollected(false); setOnlyNotDocumented(false); } }]
      : []),
  ];

  const visitsPager = usePagination(
    visibleRows,
    `${from}|${to}|${therapistId}|${department}|${filteredPatient?.id ?? ''}|${onlyCollectedNoReceipt}|${onlyNotCollected}|${onlyNotDocumented}`,
    'ledger-visits'
  );

  const totals = useMemo(() => summariseTotals(visibleRows), [visibleRows]);
  const toggleUnpaid = () => {
    if (onlyNotCollected) {
      setOnlyNotCollected(false);
    } else {
      setOnlyNotCollected(true);
      setFiltersOpen(true);
    }
  };

  // Describes the currently-applied filter so a downloaded CSV is never
  // ambiguous about what it's a snapshot of.
  const filterDescription = useMemo(() => {
    const dateLabel = DATE_PRESETS.find((p) => p.key === datePreset)?.label ?? 'Custom';
    const rangeText =
      from && to
        ? `${formatDateDMY(from)}–${formatDateDMY(to)}`
        : from
          ? `from ${formatDateDMY(from)}`
          : to
            ? `through ${formatDateDMY(to)}`
            : 'all dates';
    const therapistText = therapistId ? (therapistName.get(therapistId) ?? 'Unknown') : 'All';
    const patientText = filteredPatient
      ? `${filteredPatient.name} (${filteredPatient.mrno})`
      : 'All';
    const only = [onlyCollectedNoReceipt && 'Collected, no invoice', onlyNotCollected && 'Not collected', onlyNotDocumented && 'Needs a note'].filter(Boolean);
    const onlyText = only.length > 0 ? ` · Only: ${only.join(', ')}` : '';
    return `Ledger export — ${dateLabel} (${rangeText}) · Therapist: ${therapistText} · Patient: ${patientText}${onlyText} · generated ${new Date().toLocaleString()}`;
  }, [datePreset, from, to, therapistId, therapistName, filteredPatient, onlyCollectedNoReceipt, onlyNotCollected, onlyNotDocumented]);

  function downloadCsv() {
    // The same visits as the list on screen, filters included.
    const shown = new Set(visibleRows.map((r) => r.visitId));
    const rows: VisitsCsvRow[] = (visits ?? []).filter((v) => shown.has(v.id)).map((v) => ({
      visitId: v.id,
      visitDate: v.visitDate,
      patientName: patientById.get(v.patientId)?.name ?? '—',
      mrno: patientById.get(v.patientId)?.mrno ?? '—',
      therapistName: therapistName.get(v.therapistId) ?? '—',
      serviceName: serviceName.get(v.serviceCatalogId) ?? '—',
      condition: v.condition,
      billPaise: v.actualBillPaise,
      clinicSharePaise: v.clinicSharePaise,
      postTaxPaise: v.postTaxPaise,
      invoiced: v.invoiceId != null,
    }));
    const csv = visitsToCsv(rows, {
      filterDescription,
      partnerSplit,
      showPostTax: partnerSplit && (clinic.taxPct ?? 0) > 0,
      ownShareLabel: clinicShareLabels(clinic).own,
    });
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${clinic.invoicePrefix}-ledger-${toIsoDate(new Date())}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Sync-basis caption: unsynced local changes take priority over a
  // last-sync timestamp, since "as of 14:02" would understate what's
  // actually showing if newer edits are still queued.
  const syncSnapshot = useSyncExternalStore(syncStatus.subscribe, () => syncStatus.get());
  const unsyncedVisitCount =
    useLiveQuery(() => db.outbox.filter((e) => e.table === 'visits').count(), []) ?? 0;
  const syncCaption = syncFreshnessCaption(unsyncedVisitCount, 'visits', syncSnapshot.lastSyncAt);
  const activeFilterCount =
    Number(therapistId !== '') + Number(onlyCollectedNoReceipt) + Number(onlyNotCollected) + Number(onlyNotDocumented);
  const activeFilterNames = [
    therapistId ? (therapists?.find((t) => t.id === therapistId)?.name ?? 'Selected therapist') : null,
    onlyCollectedNoReceipt ? 'Collected, no invoice' : null,
    onlyNotCollected ? 'Not collected' : null,
    onlyNotDocumented ? 'Needs a note' : null,
  ].filter(Boolean) as string[];

  // Compact toolbar controls (no field labels; aria-labels instead).
  const therapistSelect = (
    <select
      aria-label="Therapist"
      className="h-10 min-h-10 appearance-none rounded-lg border border-[var(--border)] bg-[var(--surface)] bg-[length:12px] bg-[right_10px_center] bg-no-repeat py-2 pl-3 pr-8 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--muted)] focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/20"
      style={chipSelectChevron}
      value={therapistId}
      onChange={(e) => setTherapistId(e.target.value)}
    >
      <option value="">All therapists</option>
      {(therapists ?? []).map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
        </option>
      ))}
    </select>
  );


  return (
    <div className="space-y-4">
      {/* The nav tab already names the page, so the title is for screen
          readers only. Row 1: the Visits / Invoices / Daybook switch, a
          patient filter chip when one is set, and Log visit (from sm:; the
          phone bar's + is Log visit). */}
      <h1 className="sr-only">Ledger</h1>
      <div className="flex flex-wrap items-center gap-2">
        <TabStrip look="rounded-full bg-[var(--surface)]" ref={tabStripRef} role="tablist" aria-label="Ledger sections">
          {filterLedgerTabs({ canBill, canViewPastInvoices, canCollectPayment, canViewCredits, entitlementsLoading, hideBillingTabs }).map((v) => (
            <button
              key={v.key}
              type="button"
              role="tab"
              aria-selected={recordsView === v.key}
              className={`${tapBand5} whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium transition-colors last:mr-1.5 sm:px-4 sm:py-1.5 sm:text-sm sm:last:mr-0 ${recordsView === v.key
                ? 'bg-[var(--teal)] text-white shadow-sm'
                : 'text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]'
                }`}
              onClick={() => setRecordsView(v.key)}
            >
              {v.label}
            </button>
          ))}
        </TabStrip>
        {filteredPatient && recordsView === 'visits' && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--teal-light)] py-1 pl-3 pr-1.5 text-xs text-[var(--teal-strong)]">
            <span>
              Visits for <strong className="font-semibold">{filteredPatient.name}</strong> ({filteredPatient.mrno})
            </span>
            <Link
              to="/ledger"
              aria-label="Clear patient filter"
              title="Show all patients"
              className="inline-flex h-5 w-5 items-center justify-center rounded-full font-medium hover:bg-white/70"
            >
              ✕
            </Link>
          </span>
        )}
        {recordsView === 'visits' && (
          <div className="ml-auto hidden items-center gap-2 sm:flex">
            <Link to="/visits/new" search={{ from: '/ledger' }} className={`${btnPrimary} inline-flex items-center`}>
              + Log visit
            </Link>
          </div>
        )}
      </div>

      {recordsView === 'visits' && (
        <>
          {/* Row 2, directly on the page: the date presets on the left, then
              search · therapist · Filters · ⋮ on the right. Phones: presets
              on their own scrolling row, then search, Filters and ⋮, with
              therapist inside Filters. */}
          <div className="flex flex-wrap items-center gap-2">
            <DatePresetBar value={datePreset} onChange={applyDatePreset} />
            {!filtersAreDefault && (
              <button type="button" className="text-xs font-medium text-[var(--teal)] hover:underline" onClick={resetFilters}>
                Reset filters
              </button>
            )}
            {datePreset === 'custom' && (
              <div className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
                <input
                  type="date"
                  aria-label="From date"
                  className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--ink)] transition-colors hover:border-[var(--muted)] focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/20"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
                <span className="font-medium text-[var(--muted)]">–</span>
                <input
                  type="date"
                  aria-label="To date"
                  className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--ink)] transition-colors hover:border-[var(--muted)] focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/20"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
              </div>
            )}
            <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
              <div className="relative min-w-0 flex-1 sm:w-60 sm:flex-none">
                <ToolbarSearchInput
                  value={patientQuery}
                  onChange={setPatientQuery}
                  placeholder="Search patient or ID"
                  ariaLabel="Find patient"
                  className="w-full"
                  onBlur={() => setTimeout(() => setPatientQuery(''), 150)}
                />
                {patientMatches.length > 0 && (
                  <div className="absolute left-0 sm:left-auto sm:right-0 z-10 mt-1 w-64 rounded-md border border-[var(--border)] bg-[var(--surface)] shadow-md">
                    {patientMatches.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="block w-full px-3 py-1.5 text-left text-sm hover:bg-[var(--paper)]"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setPatientQuery('');
                          void navigate({
                            to: '/patients/$patientId',
                            params: { patientId: p.id },
                            search: { from: '/ledger' },
                          });
                        }}
                      >
                        <span className="font-display">{p.name}</span>{' '}
                        <span className="text-xs text-[var(--muted)]">{p.mrno}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="hidden gap-2 sm:flex">{therapistSelect}</div>
              <ToolbarFilterToggle
                open={filtersOpen}
                activeCount={activeFilterCount}
                onToggle={() => setFiltersOpen((current) => !current)}
              />
              <div className="hidden tab:block">
                <VisitColumnPicker
                  columnPrefs={visitColumnPrefs}
                  onColumnPrefsChange={setVisitColumnPref}
                />
              </div>
              <div className="flex min-h-10 shrink-0 items-center">
                <KebabMenu ariaLabel="More ledger options">
                  {(close) => (
                    <>
                      <button type="button" className={menuItem} disabled={visibleRows.length === 0} onClick={() => { downloadCsv(); close(); }}>
                        Export CSV
                      </button>
                      {canViewPayouts && (
                        <Link to="/insights" search={{ tab: 'monthly' }} className={`${menuItem} block`} onClick={close}>
                          Generate report
                        </Link>
                      )}
                    </>
                  )}
                </KebabMenu>
              </div>
            </div>
          </div>

          {filtersOpen && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm text-[var(--ink)] shadow-sm">
              <div className="flex flex-col gap-2 sm:hidden">{therapistSelect}</div>
              {department !== 'ward' && (
                <>
                  <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 transition-colors hover:bg-[var(--paper)]">
                    <input
                      type="checkbox"
                      className="rounded text-[var(--teal)] focus:ring-[var(--teal)]"
                      checked={onlyCollectedNoReceipt}
                      onChange={(e) => setOnlyCollectedNoReceipt(e.target.checked)}
                    />
                    <span>Collected, no invoice</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 transition-colors hover:bg-[var(--paper)]">
                    <input
                      type="checkbox"
                      className="rounded text-[var(--teal)] focus:ring-[var(--teal)]"
                      checked={onlyNotCollected}
                      onChange={(e) => setOnlyNotCollected(e.target.checked)}
                    />
                    <span>Not collected</span>
                  </label>
                </>
              )}
              {clinic.clinicalDocsEnabled && (
                <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 transition-colors hover:bg-[var(--paper)]">
                  <input
                    type="checkbox"
                    className="rounded text-[var(--teal)] focus:ring-[var(--teal)]"
                    checked={onlyNotDocumented}
                    onChange={(e) => setOnlyNotDocumented(e.target.checked)}
                  />
                  <span>Needs a note</span>
                </label>
              )}
            </div>
          )}

          {/* The header's sync dot covers "all synced"; the caption only
              shows while visits are still waiting to sync. */}
          {syncCaption && unsyncedVisitCount > 0 && <p className="text-xs text-[var(--amber-strong)]">{syncCaption}</p>}

          {filteredPatient && <PatientOverview patient={filteredPatient} />}
        </>
      )}

      {recordsView === 'visits' &&
        department !== 'ward' &&
        outstanding &&
        outstanding.rows.length > 0 && (
          <>
          {/* Phone and iPad: one line, so twenty bills don't push today's visits off the screen. Desktop shows the card. */}
          <button
            type="button"
            aria-expanded={unpaidOpen}
            aria-controls="ledger-unpaid"
            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-left text-sm text-[var(--ink)] desktop:hidden"
            onClick={() => setUnpaidOpen((v) => !v)}
          >
            <span>
              <span className="font-semibold">{outstanding.count} unpaid {outstanding.count === 1 ? 'bill' : 'bills'}</span>{' '}
              <span className="text-xs text-[var(--muted)]">· all dates</span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <span className="font-num font-semibold">{formatAmount(outstanding.totalPaise)}</span>
              <span aria-hidden className={`text-[var(--muted)] transition-transform motion-reduce:transition-none ${unpaidOpen ? 'rotate-180' : ''}`}>▾</span>
            </span>
          </button>
          <div id="ledger-unpaid" className={unpaidOpen ? '' : 'hidden desktop:block'}>
          <SectionCard title="Unpaid invoices">
            <div className="mb-4 flex gap-4">
              <StatTile label="Invoiced, unpaid" value={formatAmount(outstanding.totalPaise)} />
              <StatTile label="Invoices" value={outstanding.count} />
            </div>
            {canBill && (
              <p className="mb-3 text-xs text-[var(--muted)]">
                Take payment on each row, or void an invoice whose visit was removed. All dates, not just this week.
              </p>
            )}
            {/* Below tab: — boxed cards instead of forcing this 5-column
              table to scroll sideways on a phone. */}
            <div className="tab:hidden space-y-2">
              {outstanding.rows.map((r) => (
                <div
                  key={r.invoiceId}
                  className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 shadow-sm"
                >
                  <Link
                    to="/invoices/$invoiceId/print"
                    params={{ invoiceId: r.invoiceId }}
                    search={{ from: '/ledger' }}
                    className="block"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-display text-sm font-medium text-[var(--ink)]">
                          {r.patientName}{' '}
                          <span className="text-xs font-normal text-[var(--muted)]">{r.mrno}</span>
                        </div>
                        <div className="text-xs text-[var(--teal)]">{r.invoiceNo}</div>
                      </div>
                      <span className="font-num shrink-0 text-right text-sm font-medium text-[var(--ink)]">
                        {formatAmount(r.remainingPaise)}
                        {r.paidPaise > 0 && (
                          <span className="block text-[11px] font-normal text-[var(--muted)]">of {formatAmount(r.totalPaise)}</span>
                        )}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--muted)]">
                      <span>Issued {formatDateDM(clinicDateOf(r.issuedAt, clinic))}</span>
                      <span className="font-num">{r.daysOutstanding} days outstanding</span>
                    </div>
                  </Link>
                  {canBill && (
                    <div className="mt-2 border-t border-[var(--border)] pt-2">
                      <OutstandingInvoiceActions
                        row={r}
                        onTakePayment={setTakingInvoicePayment}
                        onVoid={(row) => setVoidingInvoice(invoiceById.get(row.invoiceId) ?? null)}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="hidden tab:block overflow-x-auto">
              <table className="min-w-full divide-y divide-[var(--border)] text-sm">
                <thead>
                  <tr>
                    <th className={th}>Invoice №</th>
                    <th className={th}>Patient</th>
                    <th className={thNum}>Amount</th>
                    <th className={th}>Issued</th>
                    <th className={thNum}>Days outstanding</th>
                    {canBill && <th className={th}>Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {outstanding.rows.map((r) => (
                    <tr key={r.invoiceId} className="hover:bg-[var(--paper)]">
                      <td className={td}>
                        <Link
                          to="/invoices/$invoiceId/print"
                          params={{ invoiceId: r.invoiceId }}
                          search={{ from: '/ledger' }}
                          className="text-[var(--teal)] hover:underline"
                        >
                          {r.invoiceNo}
                        </Link>
                      </td>
                      <td className={td}>
                        <span className="font-display">{r.patientName}</span>{' '}
                        <span className="text-xs text-[var(--muted)]">{r.mrno}</span>
                      </td>
                      <td className={tdNum}>
                        {formatAmount(r.remainingPaise)}
                        {r.paidPaise > 0 && (
                          <span className="block text-[11px] font-normal text-[var(--muted)]">of {formatAmount(r.totalPaise)}</span>
                        )}
                      </td>
                      <td className={td}>{formatDateDM(clinicDateOf(r.issuedAt, clinic))}</td>
                      <td className={tdNum}>{r.daysOutstanding}</td>
                      {canBill && (
                        <td className={td}>
                          <OutstandingInvoiceActions
                            row={r}
                            onTakePayment={setTakingInvoicePayment}
                            onVoid={(row) => setVoidingInvoice(invoiceById.get(row.invoiceId) ?? null)}
                          />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
          </div>
          </>
        )}

      {recordsView === 'visits' && assistedVisits.length > 0 && (
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={showAssisted}
            onClick={() => setShowAssisted((v) => !v)}
            className="inline-flex min-h-9 items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-xs font-medium text-[var(--ink)] hover:border-[var(--teal)]"
          >
            <span>Show assisted</span>
            <span
              aria-hidden="true"
              className={`inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${showAssisted ? 'bg-[var(--teal)] justify-end' : 'bg-[var(--border)] justify-start'}`}
            >
              <span className="h-3 w-3 rounded-full bg-white shadow-xs" />
            </span>
          </button>
        </div>
      )}

      {recordsView === 'visits' && ((visits && visits.length > 0) || displayedAssistedRows.length > 0) && (
        <div className="space-y-4">
          {visibleRows.length > 0 || displayedAssistedRows.length > 0 ? (
            <>
              <ResponsiveVisitList
                rows={visitsPager.visible}
                assistedRows={displayedAssistedRows}
                showDate={true}
                showPatient={true}
                groupByDate={true}
                showColumnPicker={false}
                onInvoice={(row) => {
                  setError(null);
                  setInvoicing({
                    visitId: row.visitId,
                    patientId: row.patientId,
                    patientLabel: row.patientName,
                    serviceLabel: row.serviceName,
                    isPackage: row.packageTotal != null,
                    alreadyCollected: row.paymentState === 'collected_no_receipt',
                  });
                }}
                onTakePayment={(row) => setTakingPayment(row)}
                onEditPatient={(row) => setEditPatientId(row.patientId)}
                onEdit={(row) => {
                  setError(null);
                  setEditing(row.visitId);
                }}
                onSplit={
                  canShareRevenue
                    ? (row) => {
                      const v = visitById.get(row.visitId);
                      if (!v) return;
                      setError(null);
                      setSplitting(v);
                    }
                    : undefined
                }
                onDelete={(row) => void confirmAndDeleteVisit(row.visitId)}
                {...feedbackRowActions(clinic, feedbackRequestByVisitId)}
                canInvoice={canBill}
                canCollect={canCollectPayment}
                backTo="/ledger"
              />
              <Pager list={visitsPager} noun="visits" />
              {/* Totals for EVERY filtered visit (not just this page). On phones it sits above the
                  fixed bottom nav instead of underneath it. */}
              <div
                className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-[9] rounded-xl border border-[var(--teal)]/25 border-t-2 border-t-[var(--teal)] bg-[var(--surface)] px-3 py-2 text-xs shadow-[0_-6px_18px_rgba(38,38,36,0.14),0_1px_3px_rgba(38,38,36,0.08)] ring-1 ring-[var(--teal)]/15 sm:bottom-0 sm:px-4 sm:py-2.5 sm:text-sm"
                role="group"
                aria-label="Totals for all filtered visits"
                title={filterDescription}
              >
                {/* Phone (<sm): compact single row with left metrics and right due toggle */}
                <div className="flex items-center justify-between gap-2 sm:hidden">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
                    <span className="font-medium text-[var(--ink)]">
                      {totals.visitCount} visit{totals.visitCount === 1 ? '' : 's'}
                    </span>
                    {department === 'ward' ? null : (
                      <>
                        {totals.state === 'dues' && (
                          <>
                            <span className="text-[var(--muted)]">·</span>
                            <span>
                              Billed <strong className="font-num text-[var(--ink)]">{formatAmount(totals.bill)}</strong>
                            </span>
                          </>
                        )}
                        {totals.state === 'clear' && (
                          <>
                            <span className="text-[var(--muted)]">·</span>
                            <span>
                              <strong className="font-num font-medium text-[var(--moss-strong)]">{formatAmount(totals.collected)}</strong> collected
                            </span>
                            <span className="text-[var(--muted)]">·</span>
                            <span className="font-medium text-[var(--moss-strong)]">All clear ✓</span>
                          </>
                        )}
                        {totals.state === 'no_charge' && (
                          <>
                            <span className="text-[var(--muted)]">·</span>
                            <span className="text-[var(--muted)]">no charges</span>
                          </>
                        )}
                      </>
                    )}
                  </div>
                  {department === 'ward' ? (
                    canBillInpatientStay(clinic) ? (
                      <span className="whitespace-nowrap font-medium text-[var(--teal-strong)]">
                        IP Bill <span className="font-num">{formatAmount(totals.outstanding)}</span>
                      </span>
                    ) : (
                      <span className="whitespace-nowrap font-medium text-[var(--ink)]">
                        Logged <span className="font-num">{formatAmount(totals.bill)}</span>
                      </span>
                    )
                  ) : totals.state === 'dues' ? (
                    <DueToggle
                      active={onlyNotCollected}
                      outstanding={totals.outstanding}
                      unpaidCount={totals.unpaidCount}
                      onToggle={toggleUnpaid}
                    />
                  ) : null}
                </div>

                {/* iPad / Desktop (sm+): single row, left visits count, right aligned figures */}
                <div className="hidden items-center justify-between gap-4 sm:flex">
                  <span>
                    <span className="font-medium text-[var(--ink)]">
                      {totals.visitCount} visit{totals.visitCount === 1 ? '' : 's'}
                    </span>
                    {visitsPager.pageCount > 1 && ' across all pages'}
                  </span>
                  <div className="flex items-center gap-x-3 text-right">
                    {department === 'ward' ? (
                      canBillInpatientStay(clinic) ? (
                        <span className="font-medium text-[var(--teal-strong)]">
                          IP Bill <span className="font-num">{formatAmount(totals.outstanding)}</span>
                        </span>
                      ) : (
                        <span>
                          Logged <strong className="font-num text-[var(--ink)]">{formatAmount(totals.bill)}</strong>
                        </span>
                      )
                    ) : (
                      <>
                        {totals.state === 'dues' && (
                          <>
                            <span>
                              Billed <strong className="font-num text-[var(--ink)]">{formatAmount(totals.bill)}</strong>
                            </span>
                            <span className="text-[var(--muted)]">·</span>
                            <span>
                              Collected <strong className="font-num text-[var(--moss-strong)]">{formatAmount(totals.collected)}</strong>
                            </span>
                            <span className="text-[var(--muted)]">·</span>
                            <DueToggle
                              active={onlyNotCollected}
                              outstanding={totals.outstanding}
                              unpaidCount={totals.unpaidCount}
                              onToggle={toggleUnpaid}
                              long
                            />
                          </>
                        )}
                        {totals.state === 'clear' && (
                          <>
                            <span>
                              <strong className="font-num text-[var(--moss-strong)]">{formatAmount(totals.collected)}</strong> collected
                            </span>
                            <span className="text-[var(--muted)]">·</span>
                            <span className="font-medium text-[var(--moss-strong)]">All clear ✓</span>
                          </>
                        )}
                        {totals.state === 'no_charge' && (
                          <span className="text-[var(--muted)]">no charges</span>
                        )}
                      </>
                    )}
                  </div>
                </div>
                {displayedAssistedRows.length > 0 && (
                  <p className="mt-1 border-t border-[var(--border)]/60 pt-1 text-[11px] text-[var(--muted)]">
                    Totals: your own visits only · assisted rows not counted
                  </p>
                )}
              </div>
            </>
          ) : (
            <EmptyState
              title="No visits match these filters"
              hint={activeFilterNames.length > 0 ? `Active: ${activeFilterNames.join(', ')}.` : 'Try a wider date range.'}
              actions={emptyActions}
            />
          )}
        </div>
      )}

      {recordsView === 'visits' && visits?.length === 0 && displayedAssistedRows.length === 0 && (
        <EmptyState
          title={datePreset === 'all' ? 'No visits logged yet' : 'No visits in this date range'}
          hint={datePreset === 'all' ? 'Log the first one with Log visit.' : 'Widen the range, or log a visit.'}
          actions={emptyActions}
        >
          <Link to="/visits/new" search={{ from: '/ledger' }} className={pillPrimary}>
            + Log visit
          </Link>
        </EmptyState>
      )}

      {recordsView === 'patients' && <PatientsList />}
      {recordsView === 'invoices' && <InvoicesPage canIssue={canBill} />}
      {recordsView === 'daybook' && <DaybookPage />}
      {recordsView === 'credits' && canViewCredits && <CreditsTab myTherapistId={myTherapistId} isAdmin={isAdmin} />}

      {invoicing && (
        <IssueInvoiceDialog
          clinicId={clinic.id}
          target={invoicing}
          onClose={() => setInvoicing(null)}
          returnTo="/ledger"
        />
      )}

      {takingPayment && (
        <TakePaymentDialog
          clinicId={clinic.id}
          visitId={takingPayment.visitId}
          invoiceId={takingPayment.invoiceId}
          amountPaise={takingPayment.billPaise}
          visitDate={takingPayment.visitDate}
          patientLabel={takingPayment.patientName}
          mrno={takingPayment.mrno}
          patientId={takingPayment.patientId}
          onClose={() => setTakingPayment(null)}
        />
      )}

      {takingInvoicePayment?.visitId && (
        <TakePaymentDialog
          clinicId={clinic.id}
          visitId={takingInvoicePayment.visitId}
          invoiceId={takingInvoicePayment.invoiceId}
          amountPaise={takingInvoicePayment.totalPaise}
          visitDate={toLocalDateStr(new Date())}
          patientLabel={takingInvoicePayment.patientName}
          mrno={takingInvoicePayment.mrno}
          patientId={takingInvoicePayment.patientId ?? undefined}
          onClose={() => setTakingInvoicePayment(null)}
        />
      )}

      {voidingInvoice && (
        <VoidInvoiceDialog
          invoice={voidingInvoice}
          receivedPaise={0}
          onClose={() => setVoidingInvoice(null)}
        />
      )}

      {editPatientId && editPatient && (
        <EditPatientModal
          patient={editPatient}
          open={true}
          onClose={() => setEditPatientId(null)}
          onSave={() => setEditPatientId(null)}
        />
      )}

      {splitting && (
        <RevenueShareEditorLoader
          visit={splitting}
          therapists={therapists ?? []}
          onClose={() => setSplitting(null)}
        />
      )}

      {editing && (
        <EditVisitModal visitId={editing} onClose={() => setEditing(null)} setError={setError} />
      )}
    </div>
  );
}

/** Row actions for an unpaid invoice. With a live visit the money can be collected here; without one nothing can be recorded against the invoice, so the way out is to void it. */
function OutstandingInvoiceActions({
  row,
  onTakePayment,
  onVoid,
}: {
  row: OutstandingInvoiceRow;
  onTakePayment: (row: OutstandingInvoiceRow) => void;
  onVoid: (row: OutstandingInvoiceRow) => void;
}) {
  if (row.visitId) {
    return (
      <button
        type="button"
        className={pillSmPrimary}
        onClick={() => onTakePayment(row)}
      >
        Take payment
      </button>
    );
  }
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-[var(--muted)]">Its visit was removed, so no payment can be recorded.</p>
      <div className="flex items-center gap-2">
        <Link
          to="/invoices/$invoiceId/print"
          params={{ invoiceId: row.invoiceId }}
          search={{ from: '/ledger' }}
          className={pillSmNeutral}
        >
          Review
        </Link>
        <button type="button" className={pillSmDanger} onClick={() => onVoid(row)}>
          Void invoice
        </button>
      </div>
    </div>
  );
}
