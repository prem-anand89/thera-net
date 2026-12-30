import { IconChevronLeft, IconPen } from '@/components/StatIcons';
import { StartVisitSheet } from '@/components/StartVisitSheet';
import { patientsBackLink, type NewVisitBackTarget } from '@/app/router';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useBlocker, useNavigate, useSearch } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  repos,
  visitService,
  directPaymentService,
  dashboardService,
  feedbackService,
  bookingService,
  consultationNoteService,
  advanceService,
  patientService,
} from '@/services';
import { useClinic } from '@/app/clinicContext';
import { useSession } from '@/app/useSession';
import { usePermissions } from '@/app/usePermissions';
import { useEntitlements } from '@/app/useEntitlements';
import { useDepartment } from '@/app/DepartmentContext';
import { DepartmentPill } from '@/components/DepartmentSwitch';
import {
  type Department,
  DEPARTMENT_LABELS,
  departmentOf,
  servicesInDepartment,
  therapistsInDepartment,
} from '@/domain/departments';
import { firstVisitDates, isFollowUpDate, savedVisitNoteTarget } from '@/domain/noteEntry';
import { noteDueVisitIds, reminderModeOf } from '@/domain/noteReminders';
import { inpatientVisitBillingMode } from '@/domain/departmentMoney';
import { VisitCapNotice, VisitsUsedUp, nextMonthStart, useVisitsUsedUp } from '@/components/VisitCapNotice';
import { packageSessionShares } from '@/domain/payBase';
import { packageMoveNote as buildPackageMoveNote } from './packageMoveNote';
import { homeCareOn, locationOf } from '@/domain/careLocations';
import { appointmentSetsTherapist, visitPrefillFromAppointment } from '@/domain/schedule';
import { receivedDateAtVisit } from '@/domain/paymentDates';
import { syncEngine } from '@/sync/engine';
import { formatDateDMY } from '@/domain/fiscalYear';
import { AddPatientSheet } from '@/features/patients/AddPatientSheet';
import { ServiceFormSheet } from '@/features/settings/ServiceFormSheet';
import { packageExpiresOn } from '@/domain/packageTracking';
import { rankTreatmentsByUsage } from '@/domain/treatmentUsage';
import { rankServicesByUsage } from '@/domain/serviceUsage';
import {
  type Patient,
  type Visit,
  type TreatmentItem,
  type CatalogItem,
  type UUID,
} from '@/domain/types';
import type { VisitLineInput } from '@/services/visitService';
import type { ServiceUsageCountRow, TreatmentUsageRow } from '@/services/dashboardService';
import { toFriendlyMessage } from '@/lib/errors';
import { useToday } from '@/lib/useToday';
import { inputCls, btnPrimary, btnSecondary, ErrorNote, SectionCard, Pill, ConfirmDialog, linkChip, pillSmAccent } from '@/components/ui';
import { EditPatientModal } from '@/features/patients/EditPatientModal';
import { IssueInvoiceDialog, type IssueInvoiceTarget } from '@/components/IssueInvoiceDialog';
import { TakePaymentDialog } from '@/components/TakePaymentDialog';
import { PAYMENT_CHIP } from '@/components/VisitCard';
import {
  computeVisitPaymentState,
  isPackageContinuation,
  paymentBadge,
} from '@/domain/paymentState';
import {
  computeAdjustedBillPaise,
  inferBillAdjustment,
  type BillAdjustmentMode,
  type BillAdjustmentValueType,
} from '@/domain/billAdjustment';
import { BillAdjustmentFields, billAdjustmentFromFields } from '@/components/BillAdjustmentFields';
import { ShowUpiQrButton } from '@/components/UpiQrModal';
import {
  ServiceRows,
  continuationLine,
  draftLinesToItems,
  draftSubtotalPaise,
  emptyDraftLine,
  newDraftKey,
  hasService,
  isPackageRow,
  rowQuantity,
  rowName,
  rowProblems,
  type DraftLine,
  type OpenPackage,
} from './ServiceRows';
import { adjustmentSurvives, canChangePatient, CHOOSE_A_SERVICE, lastFinishedPackage, repeatWouldOverwrite, visibleTreatmentOptions, draftLinesToVisitLines, lastPackageShare, rowsForNewPatient } from './draftVisit';
import { RevenueShareSummary } from './RevenueShareSummary';
import { PickerMenu } from './PickerMenu';
import { PlanLock } from '@/components/PlanLock';
import { PLAN_TIER_LABELS, VISIT_CAP_GRACE, minimumTierFor } from '@/domain/plans';
import { FollowUpQuickRow } from '@/features/followUp/FollowUpQuickRow';
import { therapistColor } from '@/components/schedule/scheduleColors';
import { patientDue } from '@/domain/patientDue';
import { paiseToRupees, formatAmount, currencySymbol } from '@/domain/money';
import { treatmentsDisplayText } from '@/components/visit/formatters';
import { Button } from '@/components/Button';
import { SplitPaymentFields } from './SplitPaymentFields';
import { splitParts, splitTotals, type PaymentPart, type SplitMethod, type SplitRow } from '@/domain/splitPayment';
import { PaymentMethodChips, type PaymentChipValue } from './PaymentMethodChips';
import { VisitLoggedCard, type SavedVisitInfo } from './VisitLoggedCard';
import { RepeatOnDates, type RepeatEntry } from './RepeatOnDates';
import { visitPermissions } from './visitPermissions';
import { EditVisitModal } from './EditVisitModal';
import { AlreadyLoggedBanner } from './AlreadyLoggedBanner';
import { clinicDateOf, clinicTimezone, clinicToday } from '@/domain/clinicRegion';
import { visitDateHint } from './visitDateHint';
import { defaultPaymentMethod, paymentMethodOptions, paymentReferenceField, readLastPaymentMethod, rememberPaymentMethod } from '@/domain/paymentMethods';
import { patientAge } from '@/domain/athleteProfile';
import { priceAt } from '@/domain/servicePrice';

// UPI first — the most common collection method at an Indian clinic front
// desk, so it's both the default (see paymentMethod's useState below) and
// the top option here instead of making staff scroll past Cash every time.
// Stable references for useLiveQuery's loading-state fallback — a fresh
// `?? []` literal on every render would change identity each time and
// defeat the useMemo that ranks treatments by usage.
const EMPTY_TREATMENTS: TreatmentItem[] = [];
const EMPTY_CATALOG: CatalogItem[] = [];
const EMPTY_USAGE = new Map<string, number>();
const EMPTY_PACKAGES: OpenPackage[] = [];
const EMPTY_TREATMENT_USAGE: TreatmentUsageRow[] = [];
const EMPTY_SERVICE_USAGE: ServiceUsageCountRow[] = [];


/** Two/three-way pill toggle — replaces a radio-button row where the choice
 *  is really "pick one of these modes", not a form field in the accessible-
 *  radio-group sense. */
function SegmentedToggle<T extends string>({
  options,
  value,
  onChange,
  className = '',
}: {
  options: { value: T; label: ReactNode; disabled?: boolean }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div
      className={`flex rounded-md border border-[var(--border)] p-0.5 text-xs ${className || 'w-full sm:w-auto sm:inline-flex'
        }`}
    >
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          disabled={opt.disabled}
          aria-pressed={value === opt.value}
          onClick={() => onChange(opt.value)}
          className={`h-8 flex-1 whitespace-nowrap rounded px-3 text-center font-medium transition-colors ${value === opt.value
            ? 'bg-[var(--teal-light)] text-[var(--teal)]'
            : 'text-[var(--muted)] hover:bg-[var(--paper)]'
            } ${opt.disabled ? 'cursor-not-allowed opacity-50' : ''}`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Formats a subtle subtitle for patient search results (e.g. "••••4821 · 34y").
 * Omits any missing parts with no stray separators.
 */
export function formatPatientSearchResultSubtitle(patient: Pick<Patient, 'phone' | 'age'>): string {
  const parts: string[] = [];
  const digits = patient.phone ? patient.phone.replace(/\D/g, '') : '';
  if (digits.length >= 4) {
    parts.push(`••••${digits.slice(-4)}`);
  } else if (digits.length > 0) {
    parts.push(digits);
  }
  if (patientAge(patient) != null) {
    parts.push(`${patientAge(patient)}y`);
  }
  return parts.join(' · ');
}

/** What is still owed on a just-saved visit. Nothing when it was collected on the form, whatever the payments query has read so far. */
export function paymentStillDue(i: {
  canCollect: boolean;
  alreadyCollected: boolean;
  billPaise: number;
  receivedPaise: number;
}): number {
  if (!i.canCollect || i.alreadyCollected) return 0;
  return Math.max(0, i.billPaise - i.receivedPaise);
}

export interface NewVisitSignatureInput {
  rows: DraftLine[];
  patientId: string | null;
  condition: string;
  notes: string;
  pendingNote: string;
  treatmentIds: string[];
  adjustmentMode: BillAdjustmentMode;
  location?: 'clinic' | 'home';
  /** The extra days chosen under "Log on other dates": adding them is work worth warning about. */
  repeatDates?: string[];
}

/** Everything the person can change on the form, as one string, so "changed" means "different from where it started". */
export function newVisitSignature(input: NewVisitSignatureInput): string {
  return JSON.stringify({
    rows: input.rows.map((r) => [
      r.continuation?.packageGroupId ?? r.serviceCatalogId ?? '',
      r.assistingTherapistId ?? '',
      r.sessionShare ? `${r.sessionShare.therapistId}:${r.sessionShare.pct}` : '',
      r.quantity ?? 1,
    ]),
    patientId: input.patientId ?? '',
    condition: input.condition.trim(),
    notes: input.notes.trim(),
    pendingNote: input.pendingNote.trim(),
    treatmentIds: [...input.treatmentIds].sort(),
    adjustmentMode: input.adjustmentMode,
    location: input.location ?? 'clinic',
    repeatDates: [...(input.repeatDates ?? [])].sort(),
  });
}

/**
 * Whether leaving would lose something the person did. The form starts out filled in by the page itself
 * (a patient from the link, an open package's session, a repeated visit's services, an appointment's name):
 * that is never "unsaved work". The baseline follows those changes until the person first touches the form
 * (`touched`), then freezes; dirty means touched AND different from that baseline. Saved is never dirty.
 */
export function isNewVisitDirty(input: {
  justSaved: boolean;
  touched: boolean;
  signature: string;
  baseline: string;
}): boolean {
  return !input.justSaved && input.touched && input.signature !== input.baseline;
}

/** Where a new visit starts: Home care for home department, otherwise clinic. */
function startingLocation(department: Department): 'clinic' | 'home' {
  return department === 'home' ? 'home' : 'clinic';
}

export function NewVisitPage() {
  const clinic = useClinic();
  const { canBill, canCollectPayment, role, isAdmin, canViewClinicalNotes: canWriteNotes } = usePermissions();
  const navigate = useNavigate();
  const { session } = useSession();
  const entitlements = useEntitlements(clinic.id);
  const visitsUsedUp = useVisitsUsedUp();
  const search = useSearch({ strict: false }) as {
    repeatVisitId?: string;
    patientId?: string;
    prefillName?: string;
    prefillPhone?: string;
    appointmentId?: string;
    admissionId?: string;
    from?: NewVisitBackTarget;
    fromSetup?: boolean;
  };

  // "Done"/"Cancel" return to where the visit was started (`from`: Workspace,
  // Schedule, Ledger, Patients). Without one, a visit opened from a patient's
  // own profile (its "Log visit" button, which passes patientId) returns to
  // that patient, and anything else to Workspace.
  function goBack() {
    if (search.from) {
      const target = patientsBackLink(search.from);
      if (target.to === '/ledger' && target.search) {
        void navigate({ to: '/ledger', search: target.search });
      } else {
        void navigate({ to: target.to });
      }
    } else if (search.patientId) {
      void navigate({ to: '/patients/$patientId', params: { patientId: search.patientId } });
    } else {
      void navigate({ to: '/workspace' });
    }
  }
  const backLabel =
    search.from === '/schedule'
      ? 'Schedule'
      : search.from === '/ledger'
        ? 'Ledger'
        : search.from === '/patients'
          ? 'Patients'
          : 'Workspace';

  function requestExit() {
    if (isDirtyRef.current) {
      setDiscardOpen(true);
    } else {
      goBack();
    }
  }

  // Patient selection — a small state machine: searching (default) → either
  // creating (no existing patient matched) or confirmed (patient is set).
  // Only one of these three views renders at a time, so the create-patient
  // fields are never visible alongside a confirmed patient's summary.
  const [query, setQuery] = useState('');
  const [patient, setPatient] = useState<Patient | null>(null);
  // The Add patient sheet; opens from "+ New patient" or when an appointment brings a name that isn't on file.
  const [addingPatient, setAddingPatient] = useState(Boolean(search.prefillName && !search.patientId));
  const [editingPatient, setEditingPatient] = useState(false);
  const [startNoteOpen, setStartNoteOpen] = useState(false);

  // Visit fields
  // The local calendar day — the UTC date is yesterday from midnight to 5:30 AM in
  // India, which dated an early-morning visit (and its payment) a day back.
  const today = useToday();
  const [visitDate, setVisitDate] = useState(today);
  const [therapistId, setTherapistId] = useState('');
  const { department } = useDepartment();
  const [location, setLocation] = useState<'clinic' | 'home'>(() => startingLocation(department));
  // True once something other than the starting default has set the place: the appointment, a repeated visit or a
  // tap. After that, picking a service never changes it.
  const locationDecidedRef = useRef(false);
  const [customConditionOpen, setCustomConditionOpen] = useState(false);
  const [conditionUpdateBusy, setConditionUpdateBusy] = useState(false);
  const [conditionUpdatedTo, setConditionUpdatedTo] = useState<string | null>(null);
  useEffect(() => {
    setConditionUpdatedTo(null);
  }, [patient?.id]);

  async function handleUpdatePatientCondition() {
    if (!patient?.id || !condition.trim() || conditionUpdateBusy) return;
    const next = condition.trim();
    setConditionUpdateBusy(true);
    try {
      await patientService.update(patient.id, { primaryCondition: next });
      setPatient((prev) => (prev && prev.id === patient.id ? { ...prev, primaryCondition: next } : prev));
      setConditionUpdatedTo(next);
    } finally {
      setConditionUpdateBusy(false);
    }
  }
  // The services performed, in order; the first is the visit's main service. One empty row to start.
  const [rows, setRows] = useState<DraftLine[]>(() => [emptyDraftLine()]);
  // Messages from the last Save attempt, by row index (the package rule is checked live by ServiceRows).
  const [rowErrors, setRowErrors] = useState<Map<number, string>>(() => new Map());
  // Set by a Save attempt so ServiceRows shows every row problem (a share added but left without a %).
  const [revealRowProblems, setRevealRowProblems] = useState(false);
  const [adjustmentMode, setAdjustmentMode] = useState<BillAdjustmentMode>('none');
  const [adjustmentValueType, setAdjustmentValueType] = useState<BillAdjustmentValueType>('amount');
  const [adjustmentValue, setAdjustmentValue] = useState('');
  const [adjustmentReason, setAdjustmentReason] = useState('');
  const [condition, setCondition] = useState('');
  const trimmedCondition = condition.trim();
  const patientCurrentCondition = (patient?.primaryCondition ?? '').trim();
  const conditionDiffers = Boolean(
    patient?.id &&
      trimmedCondition &&
      trimmedCondition.toLowerCase() !== patientCurrentCondition.toLowerCase()
  );
  const conditionJustUpdated = Boolean(
    conditionUpdatedTo &&
      trimmedCondition &&
      trimmedCondition.toLowerCase() === conditionUpdatedTo.toLowerCase()
  );
  const patientFirstName = (patient?.name ?? '').trim().split(/\s+/)[0] || 'Patient';
  const [notes, setNotes] = useState('');
  const [treatmentIds, setTreatmentIds] = useState<string[]>([]);
  // Front desk usually doesn't know condition/treatments at log time —
  // that's the therapist's own read of the patient, not something
  // reception can fill in from a booking or a walk-in. Collapsed by
  // default for that role only (still there, one click away — never
  // hidden from admin/therapist, who typically do know this) so their
  // path is Patient → Therapist → Service → Payment, the four things
  // front desk always has, without a clinical field sitting between.
  const [clinicalDetailsExpanded, setClinicalDetailsExpanded] = useState(false);
  // A condition filled in for front desk (from the patient's file, or Repeat last visit) is shown
  // below, so a value about to be saved is never hidden. Treatments stay behind the button:
  // reception does not see or fill them.
  const [showAllTreatments, setShowAllTreatments] = useState(false);
  const [paymentChoice, setPaymentChoice] = useState<'paid' | 'part' | 'pending'>('paid');
  // Optional: a UTR, cheque number or receipt number for the payment, saved as its note and printed on the bill.
  const [paymentRef, setPaymentRef] = useState('');
  const paymentMethods = paymentMethodOptions(clinic);
  const [paymentMethod, setPaymentMethod] = useState<PaymentChipValue>(() =>
    defaultPaymentMethod(clinic, readLastPaymentMethod(clinic.id))
  );
  const paymentMethodTouchedRef = useRef(false);
  const [pendingNote, setPendingNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  // On a phone the Save button is in the fixed bar, far from this message — bring it into view.
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  }, [error]);
  const [busy, setBusy] = useState(false);
  // Set only when the clinic has clinical docs on — swaps the form for a
  // one-time "add a note now?" offer at the highest-intent moment, right
  // after saving while the therapist is still on the page. Clinics that
  // haven't opted in see no change: save still navigates straight to
  // Workspace.
  const [justSaved, setJustSaved] = useState<SavedVisitInfo | null>(null);
  // "Also log on other dates…": the extra days this visit is copied onto, and how saving them went.
  const [repeatEntries, setRepeatEntries] = useState<RepeatEntry[]>([]);
  const [repeatResult, setRepeatResult] = useState<{ saved: number; failed: Array<{ date: string; message: string }>; unpaid: Array<{ date: string; duePaise: number }> } | null>(null);
  // Synchronous double-tap guard: `busy` is React state and lags one render.
  const savingRef = useRef(false);

  // See isNewVisitDirty: the baseline tracks the page's own prefill until the first touch, then freezes.
  const signature = newVisitSignature({
    rows,
    patientId: patient?.id ?? null,
    condition,
    notes,
    pendingNote,
    treatmentIds,
    adjustmentMode,
    location,
    repeatDates: repeatEntries.filter((e) => e.included).map((e) => e.date),
  });
  const touchedRef = useRef(false);
  // Left open past midnight: a form nobody has touched moves to the new day. One already being filled in keeps its date
  // (its "Yesterday" hint shows), and so does a date taken from an appointment.
  const lastTodayRef = useRef(today);
  useEffect(() => {
    const previous = lastTodayRef.current;
    lastTodayRef.current = today;
    if (previous !== today && !touchedRef.current && !search.appointmentId) setVisitDate((d) => (d === previous ? today : d));
  }, [today, search.appointmentId]);
  const baselineRef = useRef(signature);
  if (!touchedRef.current) baselineRef.current = signature;
  const isDirty = isNewVisitDirty({
    justSaved: Boolean(justSaved),
    touched: touchedRef.current,
    signature,
    baseline: baselineRef.current,
  });

  const isDirtyRef = useRef(false);
  isDirtyRef.current = isDirty;
  const blocker = useBlocker({
    shouldBlockFn: () => isDirtyRef.current,
    withResolver: true,
    enableBeforeUnload: () => isDirtyRef.current,
  });
  const [discardOpen, setDiscardOpen] = useState(false);
  const [repeatConfirmOpen, setRepeatConfirmOpen] = useState(false);
  const [changePatientOpen, setChangePatientOpen] = useState(false);
  const [invoicing, setInvoicing] = useState(false);
  const [takingPayment, setTakingPayment] = useState(false);
  const [editingVisit, setEditingVisit] = useState(false);
  // What's been received for the just-saved visit, so Take payment disappears
  // once it's settled (the dialog can be used for part payments too).
  const savedPayments = useLiveQuery(
    () => (justSaved ? repos.payments.listByVisit(justSaved.visitId) : undefined),
    [justSaved?.visitId]
  );
  // Patient Communications, Slice 1 — tracks whether the post-save "Ask
  // for feedback" button has already been clicked for this visit, so it
  // can't be double-fired (the RLS unique-pending-request-per-visit index
  // would just reject the second insert, but disabling reads clearer).
  const [feedbackRequested, setFeedbackRequested] = useState(false);

  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id), [clinic.id]);
  const myTherapistId = useMemo(
    () => (therapists ?? []).find((t) => t.userId === session?.user?.id)?.id,
    [therapists, session?.user?.id]
  );

  // "Complete visit" from an appointment: the visit is that appointment's — its therapist and its day —
  // not whoever saw the patient last. Applied once per appointment, so a manual change afterwards sticks.
  const fromAppointment = useLiveQuery(
    async () =>
      search.appointmentId
        ? // null = not on this device, so the usual therapist default applies instead of waiting forever.
        ((await repos.appointments.listByClinic(clinic.id)).find((a) => a.id === search.appointmentId) ?? null)
        : undefined,
    [clinic.id, search.appointmentId]
  );
  const appliedAppointmentRef = useRef<string | null>(null);
  useEffect(() => {
    if (!fromAppointment || appliedAppointmentRef.current === fromAppointment.id) return;
    appliedAppointmentRef.current = fromAppointment.id;
    const prefill = visitPrefillFromAppointment(fromAppointment);
    if (prefill.therapistId) setTherapistId(prefill.therapistId);
    setVisitDate(prefill.visitDate);
    const apptPlace = locationOf(fromAppointment);
    if (apptPlace === 'home' || apptPlace === 'clinic') {
      setLocation(apptPlace);
      locationDecidedRef.current = true;
    }
  }, [fromAppointment]);

  // "Repeat last visit": pre-fill patient/therapist/condition from the
  // visit being repeated, then — once that patient's open packages have
  // loaded — select the matching package so this becomes its next session.
  const repeatVisit = useLiveQuery(
    () => (search.repeatVisitId ? repos.visits.get(search.repeatVisitId) : undefined),
    [search.repeatVisitId]
  );

  // Patient Profile's "Log visit" button and an Expected-today card linked
  // to a registered patient both arrive with ?patientId=… — skip search and
  // pre-select that patient directly, same as repeatVisit does below.
  // "Log session" on the ward-rounds card passes ?admissionId=…; opening "+ Log visit" while in the IP
  // department also auto-attaches the selected patient's open admission so an IP session is never saved
  // without its stay link.
  const admission = useLiveQuery(
    async () => {
      if (search.admissionId) {
        return (await repos.admissions.get(search.admissionId)) ?? null;
      }
      if (department === 'ward' && patient?.id) {
        const open = await repos.admissions.listOpen(clinic.id);
        return open.find((a) => !a.deleted && !a.dischargedOn && a.patientId === patient.id) ?? null;
      }
      return undefined;
    },
    [search.admissionId, department, clinic.id, patient?.id]
  );
  const activeAdmission = admission && !admission.deleted && !admission.dischargedOn && patient?.id === admission.patientId ? admission : null;
  const visitDept: Department = activeAdmission
    ? 'ward'
    : location === 'home'
      ? 'home'
      : !locationDecidedRef.current && department === 'ward'
        ? 'ward'
        : 'clinic';
  const therapistList = useMemo(
    () => therapistsInDepartment(visitDept, therapists ?? []),
    [visitDept, therapists]
  );
  const openAdvances = useLiveQuery(
    () =>
      patient?.id ? advanceService.openAdvancesWithBalance(clinic.id, patient.id, visitDept) : undefined,
    [clinic.id, patient?.id, visitDept]
  );
  const advanceBalancePaise = (openAdvances ?? []).reduce((sum, a) => sum + a.remainingPaise, 0);
  const showAdvancePayment = canCollectPayment && advanceBalancePaise > 0;
  /** Set while the payment is entered as several amounts or a part payment; null = one method for the whole bill. */
  const [splitRows, setSplitRows] = useState<SplitRow[] | null>(null);
  const splitOptions: { value: SplitMethod; label: string }[] = [
    ...(showAdvancePayment ? [{ value: 'advance' as const, label: 'Advance' }] : []),
    ...paymentMethods,
  ];
  // An advance belongs to one patient and place: a split drawn up for another must not carry over.
  useEffect(() => {
    setSplitRows(null);
    setPaymentChoice((c) => (c === 'part' ? 'paid' : c));
  }, [patient?.id, visitDept]);
  /** A part payment starts as one empty box: only what was typed is recorded, the rest stays due. */
  function choosePayment(choice: 'paid' | 'part' | 'pending') {
    if (choice === paymentChoice) return;
    setPaymentChoice(choice);
    setSplitRows(choice === 'part' ? [{ method: paymentMethod, amountRupees: '', reference: paymentRef }] : null);
  }
  useEffect(() => {
    paymentMethodTouchedRef.current = false;
  }, [patient?.id, visitDept]);
  useEffect(() => {
    if (justSaved || paymentChoice !== 'paid' || !showAdvancePayment || paymentMethodTouchedRef.current) return;
    setPaymentMethod('advance');
  }, [justSaved, patient?.id, visitDept, paymentChoice, showAdvancePayment, advanceBalancePaise]);
  useEffect(() => {
    if (paymentMethod !== 'advance') return;
    if (!showAdvancePayment) {
      setPaymentMethod(defaultPaymentMethod(clinic, readLastPaymentMethod(clinic.id)));
    }
  }, [paymentMethod, showAdvancePayment, clinic]);

  const rawCatalog = useLiveQuery(() => repos.catalog.list(clinic.id), [clinic.id]);
  const catalog = useMemo(() => {
    if (!rawCatalog) return undefined;
    const inDept = new Set(servicesInDepartment(visitDept, rawCatalog).map((c) => c.id));
    return rawCatalog.filter(
      (c) => inDept.has(c.id) || rows.some((r) => r.serviceCatalogId === c.id)
    );
  }, [rawCatalog, visitDept, rows]);
  // Admin only: a service the search didn't find, added from here and selected on the row that asked for it.
  const [addService, setAddService] = useState<{ name: string; rowKey: string } | null>(null);
  const allCatalog = useLiveQuery(() => repos.catalog.list(clinic.id, true), [clinic.id]) ?? EMPTY_CATALOG;
  const treatments =
    useLiveQuery(() => repos.treatmentCatalog.list(clinic.id), [clinic.id]) ?? EMPTY_TREATMENTS;
  const treatmentUsage =
    useLiveQuery(() => dashboardService.treatmentUsageCounts(clinic.id), [clinic.id]) ??
    EMPTY_TREATMENT_USAGE;
  const serviceUsage =
    useLiveQuery(() => dashboardService.serviceUsageCounts(clinic.id), [clinic.id]) ??
    EMPTY_SERVICE_USAGE;
  const rankedTreatments = useMemo(
    () => rankTreatmentsByUsage(treatments, treatmentUsage),
    [treatments, treatmentUsage]
  );
  const quickServices = useMemo(
    () => rankServicesByUsage(catalog ?? [], serviceUsage, 3),
    [catalog, serviceUsage]
  );
  const matches = useLiveQuery(
    () => (patient ? Promise.resolve([]) : repos.patients.search(clinic.id, query)),
    [clinic.id, query, patient]
  );

  // Most recently seen patients, for a quick-pick when the search box is
  // empty — the common case of "who's next" rather than "find someone
  // specific". Deduped to one entry per patient, most recent visit first.
  const recentVisitRows = useLiveQuery(
    () =>
      query.trim() || patient
        ? undefined
        : dashboardService.recentVisits(clinic.id, 20),
    [clinic.id, query, patient]
  );
  const recentPatients = useMemo(() => {
    const seen = new Set<UUID>();
    const out: { patientId: UUID; patientName: string; mrno: string }[] = [];
    for (const row of recentVisitRows ?? []) {
      if (seen.has(row.patientId)) continue;
      seen.add(row.patientId);
      out.push({ patientId: row.patientId, patientName: row.patientName, mrno: row.mrno });
      if (out.length >= 5) break;
    }
    return out;
  }, [recentVisitRows]);

  // Tagged with the patient it was read for: after a patient change the live query can still hold the
  // previous patient's list for a moment, and that must never be mistaken for the new patient's.
  const openPackagesResult = useLiveQuery(async (): Promise<{ patientId: UUID | null; list: OpenPackage[] }> => {
    if (!patient) return { patientId: null, list: [] };
    const visits = await repos.visits.list({ clinicId: clinic.id, patientId: patient.id });
    const groups = new Map<string, typeof visits>();
    for (const v of visits) {
      if (!v.packageGroupId) continue;
      if (!groups.has(v.packageGroupId)) groups.set(v.packageGroupId, []);
      groups.get(v.packageGroupId)!.push(v);
    }
    const items = await repos.catalog.list(clinic.id, true);
    const nameOf = new Map(items.map((i) => [i.id, i.name]));
    const activeIds = new Set((await repos.therapists.list(clinic.id)).filter((t) => t.active).map((t) => t.id));
    const sessionLines = await repos.visitItems.listByVisitIds(visits.filter((v) => v.packageGroupId).map((v) => v.id));
    const open: OpenPackage[] = [];
    for (const [gid, group] of groups) {
      // Any session's row may lack the size, so take it from whichever carries it (as draftVisit does).
      const total = Math.max(...group.map((v) => v.packageTotal ?? 0));
      if (group.length >= total) continue;
      const sorted = [...group].sort((a, b) => a.visitDate.localeCompare(b.visitDate));
      if (departmentOf(sorted[0]) !== visitDept) continue;
      open.push({
        packageGroupId: gid,
        serviceCatalogId: sorted[0].serviceCatalogId,
        serviceName: nameOf.get(sorted[0].serviceCatalogId) ?? 'Package',
        logged: group.length,
        packageTotal: total,
        startedOn: sorted[0].visitDate,
        purchaseVisitId: sorted[0].id,
        lastShare: lastPackageShare(group, sessionLines, (id) => activeIds.has(id)),
        expiresOn: packageExpiresOn(group),
      });
    }
    return { patientId: patient.id, list: open.sort((a, b) => b.startedOn.localeCompare(a.startedOn)) };
  }, [clinic.id, patient?.id, visitDept]);
  const openPackages = useMemo((): OpenPackage[] | undefined => {
    if (!patient) return EMPTY_PACKAGES;
    return openPackagesResult?.patientId === patient.id ? openPackagesResult.list : undefined;
  }, [patient, openPackagesResult]);

  const prefillPatient = useLiveQuery(
    () => (search.patientId ? repos.patients.get(search.patientId) : undefined),
    [search.patientId]
  );
  const activeAdmissionId = activeAdmission?.id;
  useEffect(() => {
    if (activeAdmissionId) setPaymentChoice('pending');
  }, [activeAdmissionId]);
  useEffect(() => {
    if (!prefillPatient || patient) return;
    setPatient(prefillPatient);
    if (prefillPatient.primaryCondition) setCondition(prefillPatient.primaryCondition);
  }, [prefillPatient, patient]);

  // An appointment with no linked patient yet ("Create visit" from Requests → Bookings or Workspace's "Expected
  // today") arrives with ?prefillName=&prefillPhone=… : open the Add patient sheet with both filled in. It also
  // reopens when another such link lands on this already-open page. Staff pick or create explicitly, never
  // auto-selected (HANDOFF-patient-comms.md's "no silent find-or-create" rule).
  useEffect(() => {
    if (search.prefillName && !search.patientId) setAddingPatient(true);
  }, [search.prefillName, search.prefillPhone, search.patientId]);

  useEffect(() => {
    if (!repeatVisit || patient) return;
    (async () => {
      const p = await repos.patients.get(repeatVisit.patientId);
      if (p) {
        setPatient(p);
        setCondition(repeatVisit.condition ?? p.primaryCondition ?? '');
      }
      if (repeatVisit.location === 'home' || repeatVisit.location === 'clinic') {
        setLocation(repeatVisit.location);
        locationDecidedRef.current = true;
      }
      setTherapistId(repeatVisit.therapistId);
      // Same service and bill as the visit being repeated either way — for
      // a package continuation this just seeds the plain service before the
      // effect below (once openPackages has loaded) swaps in the matching
      // package session; for an ordinary one-off repeat (no package
      // involved) this IS the whole pre-fill. (Only the main service is
      // repeated, not the visit's other lines.)
      setRows([{ ...emptyDraftLine(), serviceCatalogId: repeatVisit.serviceCatalogId }]);
      // The discount is pre-filled only when the original had one service: against several lines
      // the old amount no longer means the same thing.
      const lineCount = (await repos.visitItems.listByVisitIds([repeatVisit.id])).filter((i) => !i.deleted).length;
      if (lineCount > 1) {
        resetBillAdjustment();
        return;
      }
      const inferred = inferBillAdjustment(
        repeatVisit.catalogPricePaise,
        repeatVisit.actualBillPaise
      );
      setAdjustmentMode(inferred.mode);
      setAdjustmentValueType(inferred.valueType);
      setAdjustmentValue(inferred.value > 0 ? String(inferred.value) : '');
      setAdjustmentReason(repeatVisit.adjustmentReason ?? '');
    })();
  }, [repeatVisit, patient]);

  // The confirmed patient's own visit history — feeds both the therapist
  // default below and the "last session" detail on the confirmed chip, so
  // it's one query instead of two.
  const patientVisits = useLiveQuery(
    () => (patient ? repos.visits.list({ clinicId: clinic.id, patientId: patient.id }) : undefined),
    [clinic.id, patient?.id]
  );
  // Only for the note button on the saved card: a draft assessment already linked to this visit is continued.
  const savedPatientNotes = useLiveQuery(
    () =>
      justSaved && clinic.clinicalDocsEnabled
        ? repos.consultationNotes.listByPatient(clinic.id, justSaved.patientId)
        : undefined,
    [clinic.id, clinic.clinicalDocsEnabled, justSaved?.patientId, justSaved?.visitId]
  );
  const savedPatientEpisodes = useLiveQuery(
    () =>
      justSaved && clinic.clinicalDocsEnabled && canWriteNotes
        ? repos.patientModuleEnrollments.listByPatient(clinic.id, justSaved.patientId, 'consultation_notes')
        : undefined,
    [clinic.id, clinic.clinicalDocsEnabled, canWriteNotes, justSaved?.patientId]
  );
  // This patient's own review schedule, where the therapist changed it.
  const savedCadence = savedPatientEpisodes?.find((e) => e.status === 'active')?.progressEvery;
  const savedVisitNoteDue = useMemo(
    () =>
      Boolean(justSaved) &&
      noteDueVisitIds({
        mode: reminderModeOf(clinic),
        visits: patientVisits ?? [],
        // Front desk holds no notes, which would read as "never reviewed".
        notes: canWriteNotes ? savedPatientNotes : undefined,
        today: clinicToday(clinic),
        timeZone: clinicTimezone(clinic),
        cadenceOf: savedCadence ? new Map([[justSaved!.patientId, savedCadence]]) : undefined,
      }).has(justSaved!.visitId),
    [justSaved, clinic, patientVisits, canWriteNotes, savedPatientNotes, savedCadence]
  );
  const lastVisit = useMemo(() => {
    const rows = (patientVisits ?? []).filter((v) => !v.deleted);
    if (!rows.length) return null;
    return [...rows].sort((a, b) => b.visitDate.localeCompare(a.visitDate))[0];
  }, [patientVisits]);
  // Visits already logged for this patient on the date being entered (only offered for the clinic's today).
  const billingStaffOnly = clinic.invoicingAccess === 'billing_staff';
  const [secondVisitOk, setSecondVisitOk] = useState<string | null>(null);
  const [openingLoggedVisitId, setOpeningLoggedVisitId] = useState<string | null>(null);
  const loggedToday = useMemo(
    () =>
      patient && visitDate === clinicToday(clinic)
        ? (patientVisits ?? []).filter((v) => !v.deleted && v.visitDate === visitDate)
        : [],
    [patient, patientVisits, visitDate, clinic]
  );
  const showLoggedBanner = loggedToday.length > 0 && secondVisitOk !== patient?.id;
  const lastActiveTherapistId = useMemo(
    () => (lastVisit && therapistList.some((t) => t.id === lastVisit.therapistId) ? lastVisit.therapistId : undefined),
    [lastVisit, therapistList]
  );
  const invoicePayments = useLiveQuery(() => repos.invoicePayments.list(clinic.id), [clinic.id]);
  const statusByInvoiceId = useMemo(
    () => new Map((invoicePayments ?? []).map((p) => [p.invoiceId, p.status])),
    [invoicePayments]
  );
  const lastVisitDirectPayments = useLiveQuery(
    () => (lastVisit ? repos.payments.listByVisit(lastVisit.id) : undefined),
    [lastVisit?.id]
  );
  const lastVisitDirectPaymentPaise = (lastVisitDirectPayments ?? []).reduce(
    (sum, p) => sum + p.amountPaise,
    0
  );
  // D2's Overdue anchor (max(visitDate, issuedAt)) — this page only ever
  // needs one visit's invoice, so a direct get() rather than a clinic-wide
  // map (statusByInvoiceId above answers a different question — status,
  // not issue date).
  const lastVisitInvoice = useLiveQuery(
    () => (lastVisit?.invoiceId ? repos.invoices.get(lastVisit.invoiceId) : undefined),
    [lastVisit?.invoiceId]
  );
  // The open package's own paid status, from the visit it was bought on (sessions after it are ₹0, so the
  // last visit alone never says whether the package itself was paid for).
  const packagePurchase = useMemo(
    () => (patientVisits ?? []).find((v) => v.id === openPackages?.[0]?.purchaseVisitId),
    [patientVisits, openPackages]
  );
  const packagePayments = useLiveQuery(
    () => (packagePurchase ? repos.payments.listByVisit(packagePurchase.id) : undefined),
    [packagePurchase?.id]
  );
  const packageInvoice = useLiveQuery(
    () => (packagePurchase?.invoiceId ? repos.invoices.get(packagePurchase.invoiceId) : undefined),
    [packagePurchase?.invoiceId]
  );
  const packageBadge = useMemo(() => {
    if (!packagePurchase || packagePurchase.actualBillPaise <= 0 || packagePayments === undefined) return null;
    const collected = packagePayments.reduce((sum, p) => sum + p.amountPaise, 0);
    const state = computeVisitPaymentState(
      packagePurchase.actualBillPaise,
      packagePurchase.invoiceId,
      collected,
      packagePurchase.invoiceId ? statusByInvoiceId.get(packagePurchase.invoiceId) : undefined
    );
    return paymentBadge({
      state,
      billPaise: packagePurchase.actualBillPaise,
      collectedPaise: collected,
      visitDate: packagePurchase.visitDate,
      issuedAt: packageInvoice && clinicDateOf(packageInvoice.issuedAt, clinic),
    });
  }, [packagePurchase, packagePayments, packageInvoice, statusByInvoiceId, clinic]);
  // What was done at the last visit: the treatments ticked (including ones since retired) and any free-text notes.
  // What this patient still owes, from their own visits — shown as one quiet line in the patient card.
  const patientPaid = useLiveQuery(async () => {
    if (!patient) return new Map<string, number>();
    const ids = new Set((patientVisits ?? []).map((v) => v.id));
    const paid = new Map<string, number>();
    for (const pay of await repos.payments.list(clinic.id)) {
      if (ids.has(pay.visitId)) paid.set(pay.visitId, (paid.get(pay.visitId) ?? 0) + pay.amountPaise);
    }
    return paid;
  }, [clinic.id, patient?.id, patientVisits]);
  const patientBalance = useMemo(
    () =>
      patientVisits && patientPaid
        ? patientDue(patientVisits, patientPaid, statusByInvoiceId, {
          department: visitDept,
        })
        : null,
    [patientVisits, patientPaid, statusByInvoiceId, visitDept]
  );
  // Everyone, retired therapists included: the last visit names who did it, even if they have since left.
  const allTherapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const finishedPackage = useMemo(
    () => lastFinishedPackage((patientVisits ?? []).filter((v) => departmentOf(v) === visitDept)),
    [patientVisits, visitDept]
  );
  const allTreatments = useLiveQuery(() => repos.treatmentCatalog.list(clinic.id, true), [clinic.id]);
  // A different patient starts a fresh form: collapse "+ N more" expansion.
  useEffect(() => {
    setShowAllTreatments(false);
  }, [patient?.id]);
  const lastVisitTreatments = useMemo(() => {
    if (!lastVisit) return '';
    const nameById = new Map((allTreatments ?? []).map((t) => [t.id, t.name]));
    const names = (lastVisit.treatmentIds ?? []).map((id) => nameById.get(id)).filter((n): n is string => Boolean(n));
    const text = treatmentsDisplayText(names, lastVisit.treatmentNotes);
    return text === '—' ? '' : text;
  }, [lastVisit, allTreatments]);
  const catalogNameById = useMemo(
    () => new Map(allCatalog.map((c) => [c.id, c.name])),
    [allCatalog]
  );

  // Default therapist when patient is selected: whoever saw them last, or
  // left blank (manual pick) if this is their first visit. Skipped for a
  // "repeat last visit" — that flow already set the therapist from the
  // specific visit being repeated, which may not be this patient's most
  // recent one, and shouldn't be silently overwritten once it resolves.
  useEffect(() => {
    if (!patient || patientVisits === undefined || search.repeatVisitId) return;
    // An appointment's own therapist wins (see fromAppointment above).
    if (appointmentSetsTherapist(search.appointmentId, fromAppointment)) return;
    // Returning patients default to whoever saw them last. First visits
    // leave the current pick alone — blanking it raced with the user's
    // (or myTherapistId's) selection once Dexie resolved an empty history.
    // Only someone still active: a therapist who has left isn't in the list, so the field would look empty
    // while the visit was credited to them.
    if (lastActiveTherapistId) setTherapistId(lastActiveTherapistId);
  }, [patient, patientVisits, lastActiveTherapistId, search.repeatVisitId, search.appointmentId, fromAppointment]);

  // Once per repeated visit: a later openPackages update must not re-insert a package row the user removed.
  const repeatPackageAppliedRef = useRef<string | null>(null);
  useEffect(() => {
    // Wait for the visit's own patient: before one is chosen the list is empty, which would read as "package closed"
    // and leave a new package on the form.
    if (!repeatVisit?.packageGroupId || patient?.id !== repeatVisit.patientId || openPackages === undefined) return;
    if (repeatPackageAppliedRef.current === repeatVisit.id) return;
    const match = openPackages.find((op) => op.packageGroupId === repeatVisit.packageGroupId);
    // If the package this visit belonged to has since closed (every session
    // logged), the plain repeat of the same service from the effect above
    // stays as it is. Otherwise its next session replaces that row.
    if (!match) return;
    repeatPackageAppliedRef.current = repeatVisit.id;
    setRows((prev) => [continuationLine(match, prev[0]?.assistingTherapistId ?? null), ...prev.slice(1)]);
  }, [repeatVisit, patient?.id, openPackages]);

  // The rows belong to one patient, and this effect keeps them in step:
  // - Choosing a different patient (or clearing it) resets the rows and the
  //   discount, so one patient's package session never rides onto the next.
  // - The FIRST patient pick merges: services chosen before any patient stay
  //   (with the discount), and the patient's single open package, if any,
  //   is added as a continuation row (two or more open packages are not
  //   guessed at; the front desk picks in the service picker).
  // - No continuation is added beside a package row that was kept.
  // - It runs once per patient (tracked by id, not by re-deriving "untouched"
  //   state), so removing the package row isn't silently reverted if
  //   openPackages re-emits.
  // - The repeat-visit shortcut fills its own rows and is skipped here.
  const catalogItems = useMemo(() => catalog ?? [], [catalog]);
  const rowsPatientRef = useRef<UUID | null>(null);
  useEffect(() => {
    if (!patient) {
      if (rowsPatientRef.current) {
        rowsPatientRef.current = null;
        setRows([emptyDraftLine()]);
        setRowErrors(new Map());
        resetBillAdjustment();
      }
      return;
    }
    if (repeatVisit && patient.id === repeatVisit.patientId) {
      // The repeat flow fills the rows itself.
      rowsPatientRef.current = patient.id;
      return;
    }
    if (openPackages === undefined || rowsPatientRef.current === patient.id) return;
    // Services picked before any patient stay (and so does the discount); rows that belonged to another
    // patient start over.
    const previousPatientId = rowsPatientRef.current;
    rowsPatientRef.current = patient.id;
    setRows((prev) => rowsForNewPatient(prev, openPackages, previousPatientId, (r) => isPackageRow(r, catalogItems)));
    setRowErrors(new Map());
    if (previousPatientId !== null) resetBillAdjustment();
  }, [patient, repeatVisit, openPackages, catalogItems]);

  // An assistant can't also be the visit's therapist: changing the therapist untags that person.
  useEffect(() => {
    if (!therapistId) return;
    setRows((prev) =>
      prev.some((r) => r.assistingTherapistId === therapistId)
        ? prev.map((r) => (r.assistingTherapistId === therapistId ? { ...r, assistingTherapistId: null } : r))
        : prev
    );
  }, [therapistId]);

  // Default therapist to current user's therapist when creating a new patient
  // or selecting a patient for 'new' mode (unless therapist is already selected)
  useEffect(() => {
    if (!patient || therapistId || !myTherapistId) return;
    setTherapistId(myTherapistId);
  }, [patient, therapistId, myTherapistId]);

  // A clinic with one active therapist has nobody else to credit: chosen from the start, whoever is logging (front desk,
  // or an owner who does not treat). With two or more it still asks. A repeat or an appointment sets its own over this.
  const activeInClinic = (therapists ?? []).filter((t) => t.active);
  const onlyTherapistId =
    activeInClinic.length === 1 && therapistList.some((t) => t.id === activeInClinic[0].id) ? activeInClinic[0].id : undefined;
  useEffect(() => {
    if (!therapistId && onlyTherapistId) setTherapistId(onlyTherapistId);
  }, [therapistId, onlyTherapistId]);

  const activeTherapists = useMemo(() => therapistList.filter((t) => t.active), [therapistList]);
  // A clinic with one active therapist has nobody to assist.
  const showAssistant = activeTherapists.length > 1;
  const splitEnabled = clinic.enableTherapistSplit !== false;
  const therapistsById = useMemo(
    () => new Map((therapists ?? []).map((t) => [t.id, t])),
    [therapists]
  );

  // A package session run by someone other than the biller moves that session's share to the runner
  // (package attribution). Say so while logging, so the therapist sees the consequence.
  const continuationRow = rows.find((r) => r.continuation);
  const continuationGroupId = continuationRow?.continuation?.packageGroupId ?? null;
  const packageMove = useLiveQuery(async () => {
    if (!continuationGroupId || !splitEnabled) return null;
    const group = await repos.visits.listByPackageGroup(continuationGroupId);
    if (group.length === 0) return null;
    const ids = group.map((g) => g.id);
    const [lines, credits] = await Promise.all([
      repos.visitItems.listByVisitIds(ids),
      repos.visitCredits.listByVisitIds(ids),
    ]);
    const byVisit = <T extends { visitId: string }>(list: T[]) => {
      const m = new Map<string, T[]>();
      for (const x of list) m.set(x.visitId, [...(m.get(x.visitId) ?? []), x]);
      return m;
    };
    const r = packageSessionShares(group, { items: byVisit(lines), credits: byVisit(credits), splitEnabled });
    return r.billerId ? { billerId: r.billerId, amountPaise: r.postTaxPaise } : null;
  }, [continuationGroupId, splitEnabled]);
  const runnerId = continuationRow ? (continuationRow.assistingTherapistId ?? therapistId) : '';
  const helperShare = continuationRow?.sessionShare ?? null;
  const packageMoveNote =
    packageMove && runnerId
      ? buildPackageMoveNote({
        amountPaise: packageMove.amountPaise,
        biller: { id: packageMove.billerId, name: therapistsById.get(packageMove.billerId)?.name ?? 'the biller' },
        runner: { id: runnerId, name: therapistsById.get(runnerId)?.name ?? 'the therapist' },
        helper: helperShare
          ? {
            id: helperShare.therapistId,
            name: therapistsById.get(helperShare.therapistId)?.name ?? 'a colleague',
            pct: helperShare.pct,
          }
          : null,
      })
      : null;

  // The bill: the discount / top-up applies to the rows' catalog total (₹0 for a package session).
  const catalogPricePaise = draftSubtotalPaise(rows, catalogItems, visitDept);
  const billPaise = computeAdjustedBillPaise(
    catalogPricePaise,
    billAdjustmentFromFields(adjustmentMode, adjustmentValueType, adjustmentValue)
  );
  const adjustmentPaise = billPaise - catalogPricePaise;
  const serviceLabel = rows.filter(hasService).map((r) => `${rowName(r, catalogItems)}${rowQuantity(r) > 1 ? ` ×${rowQuantity(r)}` : ''}`).join(' + ') || 'Visit';

  const dateHint = visitDateHint(visitDate, today);
  const servicesChosen = rows.filter(hasService).length;

  const visitDateLabel = useMemo(() => {
    const [y, m, d] = visitDate.split('-').map(Number);
    if (!y || !m || !d) return visitDate;
    const shortDate = new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    if (visitDate === today) return `Today, ${shortDate}`;
    if (dateHint?.text === 'Yesterday') return `Yesterday, ${shortDate}`;
    return `${shortDate} '${String(y).slice(-2)}`;
  }, [visitDate, today, dateHint]);

  const knownConditions = useMemo(() => {
    const map = new Map<string, string>();
    const add = (raw: string | undefined | null) => {
      const trimmed = raw?.trim();
      if (!trimmed) return;
      const key = trimmed.toLowerCase();
      if (!map.has(key)) {
        map.set(key, trimmed);
      } else {
        const existing = map.get(key)!;
        // Prefer Title Case over ALL-CAPS or weird "ANkle" caps
        if (/[A-Z]{2,}/.test(existing) && !/[A-Z]{2,}/.test(trimmed)) {
          map.set(key, trimmed);
        }
      }
    };
    add(patient?.primaryCondition);
    (patientVisits ?? []).forEach((v) => add(v.condition));
    return Array.from(map.values());
  }, [patient?.primaryCondition, patientVisits]);

  const treatmentNameById = useMemo(
    () => new Map((allTreatments ?? treatments).map((t) => [t.id, t.name])),
    [allTreatments, treatments]
  );

  const hasPackageInCart = useMemo(() => {
    return rows.some((r) => {
      const cat = catalogItems.find((c) => c.id === r.serviceCatalogId);
      return Boolean(cat && cat.sessionCount > 1);
    });
  }, [rows, catalogItems]);

  // The days belong to one patient: choosing another (or clearing) empties them, as it does the service rows.
  useEffect(() => {
    setRepeatEntries([]);
  }, [patient?.id]);

  // Repeating copies a one-session visit onto earlier days; a package (bought or continued) is one thing across
  // sessions, and an inpatient stay has its own admission dates, so neither is offered.
  const repeatBlockedReason = useMemo(() => {
    if (rows.some((r) => r.continuation) || hasPackageInCart) {
      return 'Repeating on other dates is for single-session services. A package is logged one session at a time.';
    }
    if (visitDept === 'ward' || activeAdmission) {
      return 'Repeating on other dates is not available for inpatient stays.';
    }
    return null;
  }, [rows, hasPackageInCart, visitDept, activeAdmission]);
  const repeatTherapists = useMemo(() => {
    const shared = new Set<string>();
    for (const r of rows) {
      if (r.assistingTherapistId) shared.add(r.assistingTherapistId);
      if (r.sessionShare) shared.add(r.sessionShare.therapistId);
    }
    return (therapists ?? []).filter((t) => t.id === therapistId || !shared.has(t.id));
  }, [rows, therapists, therapistId]);
  // How many visits Save will make: the form's own plus each ticked extra day.
  const visitsToSave =
    1 + (repeatBlockedReason ? 0 : repeatEntries.filter((e) => e.included && e.date !== visitDate).length);
  const existingVisitsByDate = useMemo(() => {
    const m = new Map<string, number>();
    for (const v of patientVisits ?? []) if (!v.deleted) m.set(v.visitDate, (m.get(v.visitDate) ?? 0) + 1);
    return m;
  }, [patientVisits]);

  const footerSummaryLine = useMemo(() => {
    if (servicesChosen === 0) return null;
    const activeRows = rows.filter((r) => Boolean(r.serviceCatalogId || r.continuation));
    const hasMultiple = activeRows.length > 1;
    const hasContinuation = activeRows.some((r) => r.continuation);
    const serviceNames = activeRows.map((r) => {
      const cat = catalogItems.find((c) => c.id === r.serviceCatalogId);
      const rawName = r.continuation?.serviceName ?? cat?.name ?? 'Service';
      const cleanName = rawName.replace(/\s+Therapy/i, '').trim() || rawName;
      if (r.continuation) {
        return `${cleanName} Pkg ${currencySymbol()}0`;
      }
      if (hasMultiple && hasContinuation && cat) {
        return `${cleanName} ${formatAmount(priceAt(cat, visitDept))}`;
      }
      return rowQuantity(r) > 1 ? `${cleanName} ×${rowQuantity(r)}` : cleanName;
    });
    const servicesTitle = serviceNames.join(' + ') || 'Service';

    const selectedTreatmentNames = treatmentIds
      .map((id) => treatmentNameById.get(id))
      .filter((n): n is string => Boolean(n));
    let treatmentsLabel = '';
    if (selectedTreatmentNames.length === 1) {
      treatmentsLabel = ` · ${selectedTreatmentNames[0]}`;
    } else if (selectedTreatmentNames.length > 1) {
      treatmentsLabel = ` · ${selectedTreatmentNames.length} treatments`;
    }

    const hasAdjustment = adjustmentMode !== 'none' && billPaise !== catalogPricePaise;

    if (!hasAdjustment) {
      const countLabel = `${servicesChosen} ${servicesChosen === 1 ? 'service' : 'services'}`;
      return {
        hasAdjustment: false,
        text: `${countLabel} · ${servicesTitle}${treatmentsLabel}`,
      };
    }

    const subtotalFormatted = formatAmount(catalogPricePaise);
    const diffFormatted = formatAmount(Math.abs(catalogPricePaise - billPaise));
    const isDiscount = adjustmentMode === 'discount';
    const sign = isDiscount ? '−' : '+';
    const modeLabel = isDiscount ? 'discount' : 'extra';

    let reasonPart = '';
    if (adjustmentValueType === 'percent' && adjustmentValue && adjustmentReason) {
      reasonPart = ` (${adjustmentValue}% · ${adjustmentReason})`;
    } else if (adjustmentValueType === 'percent' && adjustmentValue) {
      reasonPart = ` (${adjustmentValue}%)`;
    } else if (adjustmentReason) {
      reasonPart = ` (${adjustmentReason})`;
    }

    return {
      hasAdjustment: true,
      subtotalFormatted,
      servicesTitle,
      sign,
      diffFormatted,
      modeLabel,
      reasonPart,
    };
  }, [
    servicesChosen,
    rows,
    catalogItems,
    visitDept,
    treatmentIds,
    treatmentNameById,
    adjustmentMode,
    billPaise,
    catalogPricePaise,
    adjustmentValueType,
    adjustmentValue,
    adjustmentReason,
  ]);

  const partsNow = paymentParts();
  const partPaise = (method: SplitMethod) => partsNow.reduce((n, p) => n + (p.method === method ? p.amountPaise : 0), 0);
  const upiPaise = partPaise('upi');
  // Every repeated day draws on the same advance.
  const advanceWantedPaise = partPaise('advance') * visitsToSave;
  const advanceUsedPaise = Math.min(advanceWantedPaise, advanceBalancePaise);
  // What this save will record as received, and what it leaves due, over every visit being saved.
  const enteredPaise = paymentChoice === 'pending' ? 0 : splitRows ? splitTotals(splitRows, billPaise).totalPaise : billPaise;
  const receivingPaise = Math.max(0, enteredPaise * visitsToSave - (advanceWantedPaise - advanceUsedPaise));
  const leavingDuePaise = Math.max(0, billPaise * visitsToSave - receivingPaise);
  /** The "will pay Monday" note: kept only when this save leaves something due. */
  const noteForDues =
    billPaise > 0 && canCollectPayment && paymentChoice !== 'paid' && leavingDuePaise > 0 ? pendingNote.trim() || null : null;

  /**
   * Back to a blank visit after "Visit logged". Date and therapist stay (back-to-back entry);
   * everything the last visit filled in goes, and payment method re-evaluates patient advance / clinic default.
   * `touchedRef` is cleared so the unsaved-changes guard measures from this blank form, not from
   * the one the page opened with (which made a fresh form look edited).
   */
  function startFreshVisitForm() {
    setRows([emptyDraftLine()]);
    setRowErrors(new Map());
    setCondition('');
    setNotes('');
    setPendingNote('');
    setTreatmentIds([]);
    setRepeatEntries([]);
    setRepeatResult(null);
    setPaymentChoice(activeAdmission ? 'pending' : 'paid');
    paymentMethodTouchedRef.current = false;
    setPaymentMethod(
      showAdvancePayment && !activeAdmission
        ? 'advance'
        : defaultPaymentMethod(clinic, readLastPaymentMethod(clinic.id))
    );
    setPaymentRef('');
    setSplitRows(null);
    setLocation(startingLocation(department));
    locationDecidedRef.current = false;
    setCustomConditionOpen(false);
    setError(null);
    setFeedbackRequested(false);
    resetBillAdjustment();
    touchedRef.current = false;
    setJustSaved(null);
  }

  /**
   * "Change" patient: what was entered for the first patient must never reach the next one's record, so their
   * condition, notes, treatments, discount, payment notes and repeat days go. Date, therapist and service stay.
   */
  function clearPatient() {
    setPatient(null);
    setQuery('');
    setCondition('');
    setCustomConditionOpen(false);
    setNotes('');
    setTreatmentIds([]);
    setPaymentChoice('paid');
    setPendingNote('');
    setPaymentRef('');
    setSplitRows(null);
    setRepeatEntries([]);
    setError(null);
    resetBillAdjustment();
    touchedRef.current = false;
  }

  /** Asks first when something was typed or picked for this patient; a prefilled condition alone doesn't count. */
  function requestChangePatient() {
    const typed =
      pendingNote.trim() !== '' ||
      paymentRef.trim() !== '' ||
      (splitRows ?? []).some((r) => r.amountRupees.trim() !== '') ||
      adjustmentMode !== 'none' ||
      repeatWouldOverwrite({
        servicesChosen: 0,
        treatmentCount: treatmentIds.length,
        notes,
        condition,
        defaultCondition: patient?.primaryCondition,
      });
    if (typed) setChangePatientOpen(true);
    else clearPatient();
  }

  function resetBillAdjustment() {
    setAdjustmentMode('none');
    setAdjustmentValueType('amount');
    setAdjustmentValue('');
    setAdjustmentReason('');
  }

  // Switching OP / Home / ward re-prices the rows (`priceAt`): the same rule as a row edit, so a ₹ discount that no
  // longer fits the new subtotal is dropped rather than silently making the bill ₹0.
  const pricedDeptRef = useRef(visitDept);
  useEffect(() => {
    if (pricedDeptRef.current === visitDept) return;
    pricedDeptRef.current = visitDept;
    const subtotal = draftSubtotalPaise(rows, catalogItems, visitDept);
    if (!adjustmentSurvives(subtotal, adjustmentMode, adjustmentValueType, adjustmentValue)) resetBillAdjustment();
    // Only a change of place should run this; rows and the adjustment have their own checks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visitDept]);

  /** Row edits keep the discount; it is dropped only when a ₹ discount no longer fits the new subtotal. */
  function changeRows(rowsIn: DraftLine[]) {
    // A package row is never "done twice": drop a quantity left from before the service was changed to a package.
    const next = rowsIn.map((r) => (r.quantity !== undefined && isPackageRow(r, catalogItems) ? { ...r, quantity: undefined } : r));
    setRows(next);
    setRowErrors(new Map());
    const subtotal = draftSubtotalPaise(next, catalogItems, visitDept);
    if (!adjustmentSurvives(subtotal, adjustmentMode, adjustmentValueType, adjustmentValue)) resetBillAdjustment();
  }

  function selectPatientFromSearch(p: Patient) {
    setPatient(p);
    setQuery('');
    if (p.primaryCondition) setCondition(p.primaryCondition);
  }


  /** The Add patient sheet saved a patient: choose them here, exactly as if they had been picked from the search. */
  function patientAdded(created: Patient) {
    setAddingPatient(false);
    selectPatientFromSearch(created);
  }

  /** What was collected at the visit, one entry per method. */
  function paymentParts(): PaymentPart[] {
    if (!splitRows) return [{ method: paymentMethod, amountPaise: billPaise, reference: paymentRef.trim() }];
    const split = splitParts(splitRows, billPaise, advanceBalancePaise);
    return 'parts' in split ? split.parts : [];
  }

  /**
   * Billed and marked paid on the spot — log the cash/UPI/etc payment immediately so it counts toward "collected"
   * without needing an invoice. A ₹0 continuation session or an explicit "collect later" choice skips this; the
   * latter shows up on Workspace's pending list. Skipped entirely without billing access — the visit saves as
   * genuinely unbilled. The visit is already saved, so a failure is returned, never thrown (a second Save would
   * log the same visit again). `missedPaise` is what the form asked to collect but was not recorded: a part that failed,
   * or an advance that ran out.
   */
  async function collectPayment(
    visit: Visit,
    onDate: string,
    withReference = true
  ): Promise<{ paymentError?: string; paidFromAdvancePaise: number; missedPaise: number }> {
    let paymentError: string | undefined;
    let paidFromAdvancePaise = 0;
    let missedPaise = 0;
    if (!(billPaise > 0 && canCollectPayment && paymentChoice !== 'pending')) return { paymentError, paidFromAdvancePaise, missedPaise };
    // Cash taken at the visit; a future-dated visit can't have been paid yet.
    const received = receivedDateAtVisit(onDate, today);
    // One failing part must not lose the others: each is recorded on its own and the first problem is reported.
    for (const part of paymentParts()) {
      let recorded = 0;
      try {
        if (part.method === 'advance') {
          const open = await advanceService.openAdvancesWithBalance(clinic.id, patient!.id, visitDept);
          if (open.length === 0) throw new Error('No advance balance on file.');
          const ordered = [...open].sort((a, b) => a.advance.receivedDate.localeCompare(b.advance.receivedDate));
          let toApply = part.amountPaise;
          for (const { advance, remainingPaise } of ordered) {
            if (toApply <= 0) break;
            const slice = Math.min(remainingPaise, toApply);
            await advanceService.applyAdvance(clinic.id, advance, [visit], slice, received);
            recorded += slice;
            paidFromAdvancePaise += slice;
            toApply -= slice;
          }
          if (recorded <= 0) throw new Error('Could not apply advance.');
        } else {
          await directPaymentService.logPayment(
            clinic.id,
            visit.id,
            part.amountPaise,
            part.method,
            received,
            withReference && paymentReferenceField(part.method) ? part.reference || null : null
          );
          recorded = part.amountPaise;
          if (!splitRows) rememberPaymentMethod(clinic.id, part.method);
        }
      } catch (paymentFailure) {
        paymentError ??= toFriendlyMessage(paymentFailure);
      }
      missedPaise += part.amountPaise - recorded;
    }
    return { paymentError, paidFromAdvancePaise, missedPaise };
  }

  /**
   * The same visit again on each extra date, oldest first, each with its own payment as chosen on the form.
   * Stops at the first failure: the dates after it are not tried, and the result names what was and was not saved.
   */
  async function saveRepeats(entries: RepeatEntry[], lines: VisitLineInput[]) {
    const failed: Array<{ date: string; message: string }> = [];
    let saved = 0;
    const unpaid: Array<{ date: string; duePaise: number }> = [];
    for (const [i, e] of entries.entries()) {
      try {
        const copy = await visitService.create({
          clinicId: clinic.id,
          patientId: patient!.id,
          therapistId: e.therapistId ?? therapistId,
          visitDate: e.date,
          location,
          lines,
          condition,
          treatmentNotes: e.notes ?? notes,
          treatmentIds: e.treatmentIds ?? treatmentIds,
          actualBillPaise: adjustmentPaise !== 0 ? billPaise : undefined,
          adjustmentReason: adjustmentPaise !== 0 ? adjustmentReason : undefined,
          ...(noteForDues ? { pendingPaymentNote: noteForDues } : {}),
        });
        saved += 1;
        const { missedPaise } = await collectPayment(copy, e.date, false);
        if (missedPaise > 0) unpaid.push({ date: e.date, duePaise: missedPaise });
      } catch (failure) {
        failed.push({ date: e.date, message: toFriendlyMessage(failure) });
        // The dates after this one were not tried either.
        for (const rest of entries.slice(i + 1)) failed.push({ date: rest.date, message: 'Not tried.' });
        break;
      }
    }
    return { saved, failed, unpaid };
  }

  async function save() {
    setError(null);
    if (!patient) return setError('Choose a patient first, or add a new one.');
    if (!therapistId || !therapists?.some((t) => t.id === therapistId)) return setError('Choose who treated the patient.');
    const built = draftLinesToVisitLines(rows, openPackages ?? []);
    if ('errors' in built) {
      setRowErrors(built.errors);
      const onlyEmpty = [...built.errors.values()].every((m) => m === CHOOSE_A_SERVICE);
      return setError(
        !onlyEmpty
          ? 'Check the service marked in red.'
          : rows.length === 1
            ? 'Choose a service.'
            : 'Choose a service for each row, or remove the empty one.'
      );
    }
    if (rowProblems(rows, catalogItems).size > 0) {
      setRevealRowProblems(true);
      return setError('Check the service marked in red.');
    }
    if (adjustmentPaise !== 0 && !adjustmentReason.trim()) {
      return setError('Add a reason for the discount or extra.');
    }
    const collecting = billPaise > 0 && canCollectPayment && paymentChoice !== 'pending';
    if (collecting && splitRows) {
      const split = splitParts(splitRows, billPaise, advanceBalancePaise, paymentChoice === 'paid');
      if ('error' in split) return setError(split.error);
    }
    if (visitDept === 'ward' && !activeAdmission) {
      return setError('Inpatient visits require an active admission. Admit this patient first or switch to OP / Home.');
    }
    const extraEntries = repeatBlockedReason ? [] : repeatEntries.filter((e) => e.included && e.date !== visitDate);
    const thisMonth = today.slice(0, 7);
    // Only the visits dated this month count toward this month's cap (the form's own visit counts as one regardless).
    const newThisMonth =
      extraEntries.length === 0
        ? 1
        : [visitDate, ...extraEntries.map((e) => e.date)].filter((d) => d.slice(0, 7) === thisMonth).length;
    if (
      entitlements.enforcementEnabled &&
      entitlements.visitCapPerMonth != null &&
      entitlements.visitsThisMonth + newThisMonth > entitlements.visitCapPerMonth + VISIT_CAP_GRACE
    ) {
      const left = Math.max(0, entitlements.visitCapPerMonth + VISIT_CAP_GRACE - entitlements.visitsThisMonth);
      return setError(
        `${left === 0 ? 'No more visits' : left === 1 ? 'Only 1 more visit' : `Only ${left} more visits`} can be saved this month on your plan. Nothing you entered is lost. Visits can be saved again from ${nextMonthStart(today)}, or after an upgrade.`
      );
    }
    if (savingRef.current) return;
    savingRef.current = true;
    setBusy(true);
    try {
      const visit = await visitService.create({
        clinicId: clinic.id,
        patientId: patient.id,
        therapistId,
        visitDate,
        location: activeAdmission ? 'ward' : location,
        ...(activeAdmission ? { admissionId: activeAdmission.id } : {}),
        lines: built.lines,
        condition,
        treatmentNotes: notes,
        treatmentIds,
        actualBillPaise: adjustmentPaise !== 0 ? billPaise : undefined,
        adjustmentReason: adjustmentPaise !== 0 ? adjustmentReason : undefined,
        ...(noteForDues ? { pendingPaymentNote: noteForDues } : {}),
      });

      // Billed and marked paid on the spot — log the cash/UPI/etc payment
      // immediately so it counts toward "collected" without needing an
      // invoice. A ₹0 continuation session or an explicit "collect later"
      // choice skips this; the latter shows up on Workspace's pending list.
      // Skipped entirely without billing access — the visit saves as
      // genuinely unbilled, for whoever does handle billing to collect
      // from later (same Workspace pending-list path).
      const parts = paymentParts();
      const { paymentError, paidFromAdvancePaise } = await collectPayment(visit, visitDate);
      const repeatOutcome = await saveRepeats(extraEntries, built.lines);

      // Slice 5: this visit is arrival for the appointment it was started
      // from ("Create visit" on Requests → Bookings / Workspace's
      // "Expected today") — resolve patient_id/visit_id and flip the
      // appointment to arrived. Doesn't block the save-succeeded screen
      // below on this secondary link; the visit itself already saved.
      if (search.appointmentId) {
        // Queued (and sent after the visit syncs), so this can't fail the save.
        void bookingService
          .linkAppointmentVisit(search.appointmentId, visit.id, patient.id)
          .catch((e) => console.error('Could not queue the appointment link', e));
        // Notes written before the service was chosen join this visit.
        void consultationNoteService
          .linkAppointmentNotesToVisit(clinic.id, patient.id, search.appointmentId, visit.id)
          .catch((e) => console.error('Could not attach earlier notes to this visit', e));
      }

      // Check if this visit was continuing an open package or purchasing a multi-session package
      const continuationRow = rows.find((r) => r.continuation);
      let packageSessionNumber: number | undefined;
      let packageTotalSessions: number | undefined;
      if (continuationRow?.continuation) {
        packageSessionNumber = continuationRow.continuation.logged + 1;
        packageTotalSessions = continuationRow.continuation.packageTotal;
      } else {
        const pkgRow = rows.find((r) => {
          const cat = catalogItems.find((c) => c.id === r.serviceCatalogId);
          return Boolean(cat && cat.sessionCount > 1);
        });
        if (pkgRow) {
          const cat = catalogItems.find((c) => c.id === pkgRow.serviceCatalogId);
          if (cat) {
            packageSessionNumber = 1;
            packageTotalSessions = cat.sessionCount;
          }
        }
      }

      setJustSaved({
        visitId: visit.id,
        patientId: patient.id,
        patientName: patient.name,
        patientPhone: patient.phone,
        serviceLabel,
        isPackage: Boolean(packageSessionNumber) || rows.some((r) => r.continuation),
        packageSessionNumber,
        packageTotalSessions,
        alreadyCollected:
          collecting &&
          !paymentError &&
          parts.reduce((n, p) => n + p.amountPaise, 0) >= billPaise &&
          paidFromAdvancePaise >= parts.reduce((n, p) => n + (p.method === 'advance' ? p.amountPaise : 0), 0),
        byPartner:
          collecting &&
          !paymentError &&
          parts.reduce((n, p) => n + (p.method === 'partner' ? p.amountPaise : 0), 0) >= billPaise,
        paymentError,
        collectedLabel: [
          ...new Set(
            parts.map((p) =>
              p.method === 'advance' ? 'Patient advance' : (paymentMethods.find((m) => m.value === p.method)?.label ?? '')
            )
          ),
        ].join(' + '),
        therapistId,
        billPaise,
        visitDate,
        mrno: patient.mrno,
        inpatientBilling: inpatientVisitBillingMode(
          { location: activeAdmission ? 'ward' : location, admissionId: activeAdmission?.id ?? null },
          clinic
        ),
      });
      setRepeatResult(extraEntries.length > 0 ? repeatOutcome : null);
      setFeedbackRequested(false);
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  }

  // Global keyboard shortcut: Cmd+Enter or Ctrl+Enter saves the visit
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        // Not on the "Visit logged" screen (the form is still in state, so it would save the visit a second time),
        // and not while a dialog (Edit visit, Edit patient, Take payment…) is open on top of the form.
        if (justSaved || document.querySelector('[role="dialog"], dialog[open]')) return;
        if (!busy && !savingRef.current && servicesChosen > 0) {
          e.preventDefault();
          void saveRef.current();
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [busy, servicesChosen, justSaved]);

  if (justSaved) {
    // Still owed on this visit (0 without billing access or when settled).
    // Inpatient visits are never collected or billed per individual session (paymentDue = 0, showBill = false).
    // Collected on the form: nothing is owed, even in the moment before the payments query answers
    // (it reads empty first, which used to flash "Take payment" for a visit that was already paid).
    const paymentDue = justSaved.inpatientBilling
      ? 0
      : paymentStillDue({
        canCollect: canCollectPayment,
        alreadyCollected: justSaved.alreadyCollected,
        billPaise: justSaved.billPaise,
        receivedPaise: (savedPayments ?? []).reduce((sum, p) => sum + p.amountPaise, 0),
      });
    const invoiceTarget: IssueInvoiceTarget = {
      visitId: justSaved.visitId,
      patientId: justSaved.patientId,
      patientLabel: justSaved.patientName,
      serviceLabel: justSaved.serviceLabel,
      isPackage: justSaved.isPackage,
      // Settled up front, or since (Take payment above).
      alreadyCollected: justSaved.alreadyCollected || (canBill && justSaved.billPaise > 0 && paymentDue === 0),
    };
    const showBill = !justSaved.inpatientBilling && canBill && !justSaved.byPartner;
    const therapistName = therapistsById.get(justSaved.therapistId)?.name;
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        {repeatResult && (
          <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm" role="status" data-testid="repeat-result">
            <p className="font-semibold text-[var(--ink)]">
              {repeatResult.failed.length > 0
                ? `${repeatResult.saved + 1} of ${repeatResult.saved + 1 + repeatResult.failed.length} visits saved`
                : `${repeatResult.saved + 1} visits saved`}
            </p>
            <p className="text-xs text-[var(--muted)]">This visit and {repeatResult.saved} earlier {repeatResult.saved === 1 ? 'day' : 'days'}.</p>
            {repeatResult.unpaid.length > 0 && (
              <div className="rounded-lg bg-[var(--amber-light)] p-2.5 text-[var(--amber-strong)]">
                <p className="font-semibold">
                  {repeatResult.unpaid.length} {repeatResult.unpaid.length === 1 ? 'visit was' : 'visits were'} not paid as entered
                </p>
                <p className="text-xs">
                  Not collected: {repeatResult.unpaid.map((u) => `${formatAmount(u.duePaise)} for ${formatDateDMY(u.date)}`).join(', ')}. It is on the dues list.
                </p>
              </div>
            )}
            {repeatResult.failed.length > 0 && (
              <div className="rounded-lg bg-[var(--rust-light)] p-2.5 text-[var(--rust-text)]">
                <p className="font-semibold">
                  {repeatResult.failed.length === 1 ? `${formatDateDMY(repeatResult.failed[0].date)} was not saved` : `${repeatResult.failed.length} days were not saved`}
                </p>
                <p className="text-xs">
                  {repeatResult.failed[0].message} The visits above are saved. Log {repeatResult.failed.map((f) => formatDateDMY(f.date)).join(', ')} again from Log visit.
                </p>
              </div>
            )}
          </div>
        )}
        <VisitLoggedCard
          justSaved={justSaved}
          therapistName={therapistName}
          paymentDue={paymentDue}
          canBill={showBill}
          billLock={
            !justSaved.inpatientBilling && !justSaved.byPartner && justSaved.billPaise > 0 ? (
              <PlanLock ask={{ feature: 'invoicing' }}>Send a bill with {PLAN_TIER_LABELS[minimumTierFor('invoicing')]}</PlanLock>
            ) : undefined
          }
          followUpSlot={<FollowUpQuickRow patientId={justSaved.patientId} therapistId={justSaved.therapistId} />}
          clinicalDocsEnabled={Boolean(clinic.clinicalDocsEnabled) && canWriteNotes}
          noteDue={savedVisitNoteDue}
          noteTarget={savedVisitNoteTarget(
            isFollowUpDate(justSaved.visitDate, firstVisitDates(patientVisits ?? []).get(justSaved.patientId)),
            savedPatientNotes ?? [],
            justSaved.visitId
          )}
          enablePatientComms={Boolean(clinic.enablePatientComms)}
          feedbackRequested={feedbackRequested}
          onRequestFeedback={() => {
            setFeedbackRequested(true);
            void feedbackService
              .askForFeedback(
                justSaved.visitId,
                justSaved.patientName,
                justSaved.patientPhone,
                clinic.name
              )
              .catch((e) => {
                setFeedbackRequested(false);
                setError(toFriendlyMessage(e));
              });
          }}
          onTakePayment={() => setTakingPayment(true)}
          onGiveBill={() => setInvoicing(true)}
          onEdit={
            // Only someone the database would let save the edit is offered it (a therapist logging a colleague's visit is not).
            visitPermissions({
              isAdmin,
              isFrontDesk: role === 'front_desk',
              isManager: role === 'manager',
              myTherapistId,
              visitTherapistId: justSaved.therapistId,
              invoiced: false,
            }).canModify
              ? () => setEditingVisit(true)
              : undefined
          }
          receivedPaise={(savedPayments ?? []).reduce((sum, p) => sum + p.amountPaise, 0)}
          onNewVisitSamePatient={() => {
            // Re-run the "rows for this patient" step, so an open package's next session is offered again.
            rowsPatientRef.current = null;
            startFreshVisitForm();
            void navigate({
              to: '/visits/new',
              search: {
                patientId: justSaved.patientId,
                ...(search.admissionId ? { admissionId: search.admissionId } : {}),
                ...(search.from ? { from: search.from } : {}),
              },
            });
          }}
          onNewVisitNextPatient={() => {
            setPatient(null);
            startFreshVisitForm();
            void navigate({
              to: '/visits/new',
              search: { ...(search.from ? { from: search.from } : {}) },
            });
          }}
          onDone={goBack}
        />
        {editingVisit && (
          <EditVisitModal
            visitId={justSaved.visitId}
            onClose={async () => {
              setEditingVisit(false);
              syncEngine.schedule(0);
              const updated = await repos.visits.get(justSaved.visitId);
              if (updated && !updated.deleted) {
                const [items, payments] = await Promise.all([
                  repos.visitItems.listByVisitIds([justSaved.visitId]),
                  repos.payments.listByVisit(justSaved.visitId),
                ]);
                const label = items.map((i) => i.serviceName).filter(Boolean).join(' + ') || justSaved.serviceLabel;
                const paidPaise = payments.reduce((sum, p) => sum + p.amountPaise, 0);
                setJustSaved((prev) =>
                  prev
                    ? {
                      ...prev,
                      serviceLabel: label,
                      billPaise: updated.actualBillPaise,
                      visitDate: updated.visitDate,
                      therapistId: updated.therapistId,
                      isPackage: Boolean(updated.packageGroupId && updated.sessionIndex),
                      packageSessionNumber: updated.sessionIndex ?? undefined,
                      packageTotalSessions: updated.packageTotal ?? undefined,
                      alreadyCollected: paidPaise >= updated.actualBillPaise && updated.actualBillPaise > 0,
                    }
                    : null
                );
              } else if (!updated || updated.deleted) {
                setJustSaved(null);
                goBack();
              }
            }}
            setError={setError}
          />
        )}
        {takingPayment && (
          <TakePaymentDialog
            clinicId={clinic.id}
            visitId={justSaved.visitId}
            invoiceId={null}
            amountPaise={justSaved.billPaise}
            visitDate={justSaved.visitDate}
            patientLabel={justSaved.patientName}
            mrno={justSaved.mrno}
            patientId={justSaved.patientId}
            onClose={() => setTakingPayment(false)}
          />
        )}
        {invoicing && (
          <IssueInvoiceDialog
            clinicId={clinic.id}
            target={invoiceTarget}
            offerUnbilled
            onClose={() => setInvoicing(false)}
            returnTo={search.from ?? '/workspace'}
          />
        )}
      </div>
    );
  }
  const therapistChosen = therapistList.some((t) => t.id === therapistId);
  const clinicalHidden = role === 'front_desk' && !clinicalDetailsExpanded;

  const renewFinishedPackage = () => {
    if (!finishedPackage) return;
    const catItem = catalogItems.find((c) => c.id === finishedPackage.serviceCatalogId);
    if (!catItem) return;
    const newRow: DraftLine = {
      key: newDraftKey(),
      serviceCatalogId: catItem.id,
      assistingTherapistId: null,
    };
    setRows((prev) => {
      if (prev.length === 1 && !hasService(prev[0])) {
        return [newRow];
      }
      return [...prev, newRow];
    });
  };

  // Repeat visit fills a blank form straight away; when it would replace something already entered, it asks first.
  const repeatLastVisit = () => {
    if (!lastVisit) return;
    if (
      repeatWouldOverwrite({
        servicesChosen,
        treatmentCount: treatmentIds.length,
        notes,
        condition,
        defaultCondition: patient?.primaryCondition,
      })
    ) {
      setRepeatConfirmOpen(true);
      return;
    }
    applyLastVisit();
  };

  const applyLastVisit = () => {
    if (!lastVisit) return;
    if (lastVisit.therapistId && therapistList.some((t) => t.id === lastVisit.therapistId)) {
      setTherapistId(lastVisit.therapistId);
    }
    if (lastVisit.condition) setCondition(lastVisit.condition);
    // Treatments are the therapist's record: reception neither sees nor fills them, so Repeat visit does not copy them.
    if (!clinicalHidden && lastVisit.treatmentNotes) setNotes(lastVisit.treatmentNotes);
    if (!clinicalHidden && lastVisit.treatmentIds && lastVisit.treatmentIds.length > 0) {
      setTreatmentIds(lastVisit.treatmentIds);
    }
    if (lastVisit.packageGroupId) {
      const openPkg = openPackages?.find((op) => op.packageGroupId === lastVisit.packageGroupId);
      if (openPkg) {
        setRows([continuationLine(openPkg, null)]);
        return;
      }
    }
    if (lastVisit.serviceCatalogId) {
      const catItem = catalogItems.find((c) => c.id === lastVisit.serviceCatalogId);
      if (catItem) {
        setRows([
          {
            key: newDraftKey(),
            serviceCatalogId: catItem.id,
            assistingTherapistId: null,
          },
        ]);
      }
    }
  };

  const leftCard = (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 sm:p-4 shadow-sm space-y-4">
      {/* 1. Patient section */}
      {patient ? (
        <div className="space-y-3.5">
          {/* Patient identity header */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <h2 className="truncate font-display text-base font-semibold text-[var(--ink)]">{patient.name}</h2>
                <button
                  type="button"
                  className="shrink-0 text-xs font-medium text-[var(--teal)] hover:underline"
                  onClick={() => setEditingPatient(true)}
                >
                  Edit
                </button>
              </div>
              <div className="mt-0.5 text-xs text-[var(--muted)]">
                Patient ID <span className="font-num font-medium text-[var(--ink)]">{patient.mrno}</span>
                {patientAge(patient) != null && ` · ${patientAge(patient)}y`}
                {patient.sex && ` · ${patient.sex}`}
              </div>
            </div>

            {canChangePatient(search) && (
              <button
                type="button"
                className="inline-flex h-8 shrink-0 items-center rounded-lg border border-[var(--border)] bg-[var(--paper)] px-3 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface)] hover:text-[var(--teal)] transition-colors"
                onClick={requestChangePatient}
              >
                Change
              </button>
            )}
          </div>

          {patient && showLoggedBanner && (
            <AlreadyLoggedBanner
              patientName={patient.name}
              visits={loggedToday.map((v) => ({
                id: v.id,
                therapistName: allTherapists?.find((t) => t.id === v.therapistId)?.name ?? null,
              }))}
              onOpen={setOpeningLoggedVisitId}
              onSecondVisit={() => setSecondVisitOk(patient.id)}
            />
          )}

          {patientBalance && patientBalance.duePaise > 0 && (
            <div
              role="status"
              className="rounded-lg bg-[var(--amber-light)] px-3 py-1.5 text-xs font-medium text-[var(--amber-strong)]"
            >
              Balance due {formatAmount(patientBalance.duePaise)} · {patientBalance.unpaidVisits} unpaid{' '}
              {patientBalance.unpaidVisits === 1 ? 'visit' : 'visits'}
            </div>
          )}

          {/* Recessed History Well: Package status & Last visit grouped */}
          {(Boolean(openPackages?.length) || Boolean(finishedPackage) || Boolean(lastVisit)) && (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--paper)] p-3 space-y-3">
              {/* Package Row */}
              {openPackages !== undefined && openPackages.length > 0 ? (
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--muted)]">
                      {openPackages.length > 1 ? `Open packages (${openPackages.length})` : 'Open package'}
                    </span>
                    {packageBadge && (
                      <Pill tone={PAYMENT_CHIP[packageBadge.kind].tone}>
                        <span title={`The package itself: ${packageBadge.title}`}>{packageBadge.label}</span>
                      </Pill>
                    )}
                  </div>
                  <div className="mt-1 text-sm font-medium text-[var(--ink)]">{openPackages[0].serviceName}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--muted)]">
                    <span
                      className="inline-flex items-center gap-1"
                      title={`${openPackages[0].logged} of ${openPackages[0].packageTotal} sessions used`}
                    >
                      {Array.from({ length: openPackages[0].packageTotal }, (_, i) => (
                        <span
                          key={i}
                          className={`h-2 w-2 rounded-full ${i < openPackages[0].logged ? 'bg-[var(--teal)]' : 'border border-[var(--border)] bg-transparent'
                            }`}
                        />
                      ))}
                    </span>
                    <span>
                      {openPackages[0].logged} of {openPackages[0].packageTotal} used
                    </span>
                    <span>· started {formatDateDMY(openPackages[0].startedOn)}</span>
                  </div>
                </div>
              ) : finishedPackage ? (
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--muted)]">Package</span>
                    <button
                      type="button"
                      className={pillSmAccent}
                      onClick={renewFinishedPackage}
                    >
                      + Renew package
                    </button>
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--muted)]">
                    Last package finished {formatDateDMY(finishedPackage.finishedOn)} ·{' '}
                    {catalogNameById.get(finishedPackage.serviceCatalogId) ?? 'Package'} ({finishedPackage.total} of{' '}
                    {finishedPackage.total} used)
                  </div>
                </div>
              ) : null}

              {/* Last Visit Row */}
              {patientVisits !== undefined && lastVisit && (
                <div className={openPackages?.length || finishedPackage ? 'border-t border-[var(--border)] pt-2.5' : ''}>
                  {(() => {
                    const lastVisitDept = departmentOf(lastVisit);
                    const lastVisitIpMode = inpatientVisitBillingMode(lastVisit, clinic);
                    const state = computeVisitPaymentState(
                      lastVisit.actualBillPaise,
                      lastVisit.invoiceId,
                      lastVisitDirectPaymentPaise,
                      lastVisit.invoiceId ? statusByInvoiceId.get(lastVisit.invoiceId) : undefined
                    );
                    const badge = paymentBadge({
                      state,
                      billPaise: lastVisit.actualBillPaise,
                      collectedPaise: lastVisitDirectPaymentPaise,
                      visitDate: lastVisit.visitDate,
                      issuedAt: lastVisitInvoice && clinicDateOf(lastVisitInvoice.issuedAt, clinic),
                      isPackageSession: isPackageContinuation(
                        lastVisit.sessionIndex,
                        lastVisit.packageTotal
                      ),
                    });
                    const session =
                      lastVisit.sessionIndex && lastVisit.packageTotal && lastVisit.packageTotal > 1
                        ? `Session ${lastVisit.sessionIndex} of ${lastVisit.packageTotal}`
                        : null;
                    const who = allTherapists?.find((t) => t.id === lastVisit.therapistId)?.name ?? null;
                    const sessionAndWho = [session, who].filter(Boolean).join(' · ');

                    return (
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-medium text-[var(--muted)]">Last visit</span>
                            <Pill tone="slate">{DEPARTMENT_LABELS[lastVisitDept]}</Pill>
                            {lastVisitIpMode === 'partner_billed' ? (
                              <Pill tone="slate">
                                <span title="Hospital bills the patient; logged for clinical and payout tracking">Logged</span>
                              </Pill>
                            ) : lastVisitIpMode === 'stay_bill' ? (
                              <Pill tone="amber">
                                <span title="Part of this inpatient stay; billed together at discharge">IP Bill</span>
                              </Pill>
                            ) : (
                              <Pill tone={PAYMENT_CHIP[badge.kind].tone}>
                                <span title={badge.title}>
                                  {badge.kind === 'none' && lastVisit.packageGroupId ? 'Package session' : badge.label}
                                </span>
                              </Pill>
                            )}
                          </div>
                          <button
                            type="button"
                            className={pillSmAccent}
                            onClick={repeatLastVisit}
                            title="Pre-fill therapist, treatments, and service from last visit"
                          >
                            <span aria-hidden="true">↻</span> Repeat visit
                          </button>
                        </div>
                        <div className="mt-1 flex items-baseline gap-2">
                          <span className="shrink-0 text-xs font-medium tabular-nums text-[var(--ink)]">
                            {formatDateDMY(lastVisit.visitDate)}
                          </span>
                          <span className="min-w-0 truncate text-xs text-[var(--muted)]">
                            · {catalogNameById.get(lastVisit.serviceCatalogId) ?? 'Service'}
                          </span>
                        </div>
                        {sessionAndWho && <div className="mt-0.5 text-xs text-[var(--ink)]">{sessionAndWho}</div>}
                        {lastVisitTreatments && (
                          <div className="mt-0.5 text-xs text-[var(--muted)]">
                            Treatments: <span className="text-[var(--ink)]">{lastVisitTreatments}</span>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[var(--ink)]">Patient</h2>
          </div>
          <div className="space-y-3">
            <input
              type="search"
              enterKeyHint="search"
              aria-label="Find patient"
              className={inputCls}
              placeholder="Search ID, name or phone…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && matches?.[0]) {
                  e.preventDefault();
                  selectPatientFromSearch(matches[0]);
                }
              }}
              autoFocus
            />
            {query.trim() ? (
              <>
                {(matches ?? []).map((p) => {
                  const subtitle = formatPatientSearchResultSubtitle(p);
                  return (
                    <button
                      type="button"
                      key={p.id}
                      className="flex min-h-11 w-full items-center justify-between rounded-md border border-[var(--border)] px-3 py-2 text-left text-sm hover:bg-[var(--paper)] transition-colors"
                      onClick={() => selectPatientFromSearch(p)}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-display font-medium text-[var(--ink)]">{p.name}</div>
                        {subtitle && (
                          <div className="truncate text-xs text-[var(--muted)]">
                            {subtitle}
                          </div>
                        )}
                      </div>
                      <span className="ml-2 shrink-0 text-xs tabular-nums text-[var(--muted)]">{p.mrno}</span>
                    </button>
                  );
                })}
                {matches?.length === 0 && (
                  <p className="rounded-md border border-[var(--border)] bg-[var(--paper)] p-2 text-xs text-[var(--muted)]">
                    No existing patient found.
                  </p>
                )}
              </>
            ) : (
              recentPatients.length > 0 && (
                <div>
                  <p className="mb-1.5 text-xs font-medium text-[var(--muted)]">Recently seen</p>
                  <div className="flex flex-wrap gap-1.5">
                    {recentPatients.map((p) => (
                      <button
                        type="button"
                        key={p.patientId}
                        className="min-h-9 rounded-full border border-[var(--border)] px-3 py-1.5 text-xs text-[var(--ink)] hover:bg-[var(--paper)] transition-colors"
                        onClick={() =>
                          void repos.patients
                            .get(p.patientId)
                            .then((full) => full && selectPatientFromSearch(full))
                        }
                      >
                        <span className="font-display font-medium">{p.patientName}</span>{' '}
                        <span className="font-num text-[var(--muted)]">{p.mrno}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )
            )}
            <button type="button" className={btnSecondary} onClick={() => setAddingPatient(true)}>
              + New patient
            </button>
          </div>
        </div>
      )}

      {/* 2. Divider between Patient and This Visit */}
      <div className="border-t border-[var(--border)]" />

      {/* 3. This visit interactive inputs */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-[var(--ink)] whitespace-nowrap shrink-0">This visit</h2>
          {activeAdmission ? (
            <Pill tone="plum">
              {['Inpatient', activeAdmission.wardBed].filter(Boolean).join(' · ')}
            </Pill>
          ) : homeCareOn(clinic) ? (
            <div role="radiogroup" aria-label="Care location" className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5 font-medium">
              <button
                type="button"
                role="radio"
                aria-checked={visitDept === 'clinic'}
                aria-label="Clinic (OP)"
                className={`min-h-8 rounded-full px-3.5 py-1.5 text-sm transition-colors ${visitDept === 'clinic'
                    ? 'bg-[var(--teal)] text-white shadow-sm'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                onClick={() => {
                  setLocation('clinic');
                  locationDecidedRef.current = true;
                }}
              >
                OP
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={visitDept === 'home'}
                aria-label="Home Care"
                className={`min-h-8 rounded-full px-3.5 py-1.5 text-sm transition-colors ${visitDept === 'home'
                    ? 'bg-[var(--sky)] text-white shadow-sm'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                onClick={() => {
                  setLocation('home');
                  locationDecidedRef.current = true;
                }}
              >
                Home
              </button>
            </div>
          ) : (
            <DepartmentPill department={visitDept} full />
          )}
        </div>

        {visitDept === 'ward' && patient && admission !== undefined && !activeAdmission && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--amber)] bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--amber-strong)]"
          >
            <span>{patient.name} is not currently admitted as an inpatient.</span>
            <button
              type="button"
              className="font-semibold underline hover:no-underline"
              onClick={() => {
                setLocation('clinic');
                locationDecidedRef.current = true;
              }}
            >
              Log as OP visit instead
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <span className="mb-1 block text-xs font-medium text-[var(--muted)]">Date</span>
            <label className="relative flex h-8 cursor-pointer items-center justify-between rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--ink)] hover:border-[var(--teal)] transition-colors">
              <span className="truncate tabular-nums">{visitDateLabel}</span>
              <span aria-hidden="true" className="shrink-0 text-[10px] text-[var(--muted)] ml-1">▾</span>
              <input
                type="date"
                aria-label="Visit date"
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                value={visitDate}
                onChange={(e) => setVisitDate(e.target.value)}
                onClick={(e) => {
                  try {
                    e.currentTarget.showPicker?.();
                  } catch {
                    /* fallback */
                  }
                }}
              />
            </label>
          </div>

          <div>
            <span className="mb-1 block text-xs font-medium text-[var(--muted)]">Therapist *</span>
            <PickerMenu
              ariaLabel="Therapist"
              caption="Who treated the patient"
              value={therapistChosen ? therapistId : ''}
              options={therapistList.map((t) => ({
                value: t.id,
                label: t.id === myTherapistId ? `${t.name} (You)` : t.name,
                dotColor: therapistColor(t.id, t.color),
              }))}
              onChange={setTherapistId}
              triggerClassName={`flex h-8 w-full items-center justify-between rounded-full border px-3 text-xs font-medium transition-colors ${therapistChosen
                ? 'border-[var(--border)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
                : 'border-[var(--rust)] bg-[var(--surface)] text-[var(--ink)]'
                }`}
              renderTrigger={(selected) => (
                <>
                  <div className="flex min-w-0 items-center gap-1.5 truncate">
                    {selected?.dotColor && (
                      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: selected.dotColor }} />
                    )}
                    <span className="truncate">{selected?.label ?? 'Choose therapist'}</span>
                  </div>
                  <span aria-hidden="true" className="shrink-0 text-[10px] ml-1 opacity-70">▾</span>
                </>
              )}
            />
          </div>
        </div>

        {clinicalHidden && !condition ? (
          <button
            type="button"
            className="text-left text-xs font-medium text-[var(--teal)] hover:underline"
            onClick={() => setClinicalDetailsExpanded(true)}
          >
            + Add condition / treatments (optional)
          </button>
        ) : (
          <div>
            <span className="mb-1 block text-xs font-medium text-[var(--muted)]">Condition (this visit)</span>
            {customConditionOpen || (condition && !knownConditions.some((c) => c.toLowerCase() === condition.toLowerCase())) ? (
              <div className="flex items-center gap-2">
                <input
                  className={inputCls}
                  autoFocus
                  placeholder="Condition for this visit…"
                  value={condition}
                  onChange={(e) => setCondition(e.target.value)}
                />
                <button
                  type="button"
                  className="text-xs text-[var(--muted)] hover:text-[var(--ink)] shrink-0"
                  onClick={() => {
                    setCustomConditionOpen(false);
                    if (!knownConditions.some((c) => c.toLowerCase() === condition.toLowerCase())) setCondition('');
                  }}
                >
                  Cancel
                </button>
              </div>
            ) : knownConditions.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {knownConditions.map((cond) => {
                  const isSelected = condition === cond;
                  return (
                    <button
                      type="button"
                      key={cond}
                      onClick={() => setCondition(isSelected ? '' : cond)}
                      aria-pressed={isSelected}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${isSelected
                        ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
                        }`}
                    >
                      {isSelected && <span aria-hidden="true">✓</span>}
                      <span>{cond}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-full border border-dashed border-[var(--border)] px-2.5 py-1 text-xs font-medium text-[var(--teal)] hover:border-[var(--teal)]"
                  onClick={() => setCustomConditionOpen(true)}
                >
                  + Other
                </button>
              </div>
            ) : (
              <input
                className={inputCls}
                placeholder="e.g. Knee Pain"
                value={condition}
                onChange={(e) => setCondition(e.target.value)}
              />
            )}
            {conditionJustUpdated ? (
              <p className="mt-1.5 text-xs text-[var(--muted)]" data-testid="patient-condition-updated">
                Patient&apos;s condition updated
              </p>
            ) : conditionDiffers ? (
              <p
                className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--muted)]"
                data-testid="update-patient-condition-prompt"
              >
                <span>
                  Update {patientFirstName}&apos;s condition to &ldquo;{trimmedCondition}&rdquo;?
                </span>
                <button
                  type="button"
                  disabled={conditionUpdateBusy}
                  className="font-medium text-[var(--teal)] hover:underline disabled:opacity-50"
                  onClick={() => void handleUpdatePatientCondition()}
                >
                  {conditionUpdateBusy ? 'Updating…' : 'Yes, update'}
                </button>
              </p>
            ) : null}
            {clinicalHidden && (
              <button
                type="button"
                className="mt-2 text-left text-xs font-medium text-[var(--teal)] hover:underline"
                onClick={() => setClinicalDetailsExpanded(true)}
              >
                + Add treatments (optional)
              </button>
            )}
          </div>
        )}
      </div>

      {/* 4. Start note button (quiet clinical bridge at bottom, only when patient selected) */}
      {patient && clinic.clinicalDocsEnabled && canWriteNotes && (
        <div className="border-t border-[var(--border)] pt-1">
          <button
            type="button"
            className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--paper)] text-xs font-medium text-[var(--teal)] hover:border-[var(--teal)] hover:bg-[var(--surface)] transition-colors"
            onClick={() => {
              if (search.appointmentId) {
                const appointmentId = search.appointmentId;
                void bookingService.markAppointmentArrived(appointmentId).catch(() => undefined);
                void navigate({
                  to: '/patients/$patientId/notes/new',
                  params: { patientId: patient.id },
                  search: { appointmentId },
                });
              } else {
                setStartNoteOpen(true);
              }
            }}
            title="Start clinical note first (add service later)"
          >
            <IconPen className="h-3.5 w-3.5" />
            <span>Start a note first</span>
          </button>
        </div>
      )}
    </div>
  );

  // --- Treatments: always open; ticked chips stay highlighted, capped at 8 + "+N more".
  const orderedTreatments = [...rankedTreatments.frequent, ...rankedTreatments.rest];
  const visibleTreatments = visibleTreatmentOptions(orderedTreatments, treatmentIds, showAllTreatments, 8);
  const hiddenTreatments = orderedTreatments.length - visibleTreatments.length;
  const hasLastVisitTreatments = Boolean(lastVisitTreatments);
  const applyLastVisitTreatmentsOnly = () => {
    if (!lastVisit) return;
    if (lastVisit.treatmentIds && lastVisit.treatmentIds.length > 0) {
      setTreatmentIds(lastVisit.treatmentIds);
    }
    if (lastVisit.treatmentNotes) {
      setNotes(lastVisit.treatmentNotes);
    }
  };
  const treatmentsCard = clinicalHidden ? null : (
    <SectionCard title="Treatments">
      <div className="space-y-2">
        <div className="chip-row">
          {hasLastVisitTreatments && (
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1 rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--teal)] transition-colors hover:border-[var(--teal)]"
              onClick={applyLastVisitTreatmentsOnly}
            >
              ↺ Same as last visit
            </button>
          )}
          {visibleTreatments.map((t) => {
            const on = treatmentIds.includes(t.id);
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={on}
                className={`toggle-chip ${on ? 'on' : ''}`}
                onClick={() =>
                  setTreatmentIds(
                    on ? treatmentIds.filter((v) => v !== t.id) : [...treatmentIds, t.id]
                  )
                }
              >
                {t.name}
              </button>
            );
          })}
          {hiddenTreatments > 0 && (
            <button
              type="button"
              className="inline-flex h-8 items-center rounded-full border border-dashed border-[var(--border)] px-3 text-xs font-medium text-[var(--teal)] hover:border-[var(--teal)]"
              onClick={() => setShowAllTreatments(true)}
            >
              + {hiddenTreatments} more
            </button>
          )}
        </div>
        <p className="mb-1 text-xs font-medium text-[var(--muted)]">Other treatments / notes</p>
        <input
          className={inputCls}
          aria-label="Other treatments / notes"
          placeholder="Anything not in the list…"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </div>
    </SectionCard>
  );

  const visitPanel = (
    <div className="space-y-4">
      {treatmentsCard}

      {addService && (
        <ServiceFormSheet
          mode={{ kind: 'add', name: addService.name }}
          allItems={allCatalog}
          groupNames={[...new Set(allCatalog.map((i) => (i.category ?? '').trim()).filter(Boolean))].sort()}
          usage={EMPTY_USAGE}
          onClose={() => setAddService(null)}
          onSaved={(id) => {
            const key = addService.rowKey;
            setAddService(null);
            changeRows(rows.map((r) => (r.key === key ? { ...r, serviceCatalogId: id, continuation: undefined } : r)));
          }}
        />
      )}
      <SectionCard id="visit-services" title="Services">
        <div className="grid grid-cols-1 gap-3">
          <ServiceRows
            rows={rows}
            onChange={changeRows}
            catalog={catalogItems}
            openPackages={openPackages ?? []}
            therapists={therapistList}
            primaryId={therapistId}
            showAssistant={showAssistant}
            errors={rowErrors}
            revealProblems={revealRowProblems}
            patientName={patient?.name}
            quickServices={quickServices}
            onAddService={isAdmin ? (name, rowKey) => setAddService({ name, rowKey }) : undefined}
            askAdminToAdd={!isAdmin}
            visitDate={visitDate}
            billPaise={billPaise}
            place={visitDept}
            allowQuantity
          />

          {showAssistant && (
            <RevenueShareSummary
              items={draftLinesToItems(rows, catalogItems, visitDept)}
              primaryId={therapistId}
              billPaise={billPaise}
              therapistsById={therapistsById}
              splitEnabled={splitEnabled}
            />
          )}

          {packageMoveNote && (
            <p className="text-xs text-[var(--muted)]" data-testid="package-move-note">
              {packageMoveNote}
            </p>
          )}

          {billPaise > 0 && !canCollectPayment && (
            <p className="text-xs text-[var(--muted)]">
              {billingStaffOnly
                ? 'This visit will be saved without a payment. The front desk will collect it.'
                : 'This visit will be saved as unbilled — billing is handled separately at this clinic.'}
            </p>
          )}
        </div>
      </SectionCard>

      <div id="visit-payment" className="scroll-mt-24">
        <SectionCard title="Payment">
          <div className="space-y-4">
            {canCollectPayment && (catalogPricePaise > 0 || billPaise > 0) ? (
              <div className="space-y-3.5">
                <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4 sm:gap-y-2.5">
                  <SegmentedToggle
                    value={paymentChoice}
                    onChange={choosePayment}
                    options={[
                      { value: 'paid', label: 'Paid in full' },
                      { value: 'part', label: 'Part paid' },
                      { value: 'pending', label: 'Pay later' },
                    ]}
                  />
                  {paymentChoice !== 'pending' && splitRows ? null : paymentChoice === 'paid' ? (
                    <PaymentMethodChips
                      value={paymentMethod}
                      onChange={(method) => {
                        paymentMethodTouchedRef.current = true;
                        setPaymentMethod(method);
                      }}
                      options={paymentMethods}
                      advanceBalancePaise={showAdvancePayment ? advanceBalancePaise : undefined}
                      disabled={busy}
                    />
                  ) : (
                    <input
                      className={`${inputCls} w-full sm:min-w-[14rem] sm:flex-1`}
                      placeholder="Optional note — e.g. will pay next Monday"
                      value={pendingNote}
                      onChange={(e) => setPendingNote(e.target.value)}
                    />
                  )}
                </div>

                {paymentChoice !== 'pending' && splitRows && (
                  <SplitPaymentFields
                    rows={splitRows}
                    onChange={setSplitRows}
                    onClose={() => setSplitRows(null)}
                    options={splitOptions}
                    billPaise={billPaise}
                    disabled={busy}
                    partial={paymentChoice === 'part'}
                  />
                )}
                {paymentChoice === 'part' && (
                  <input
                    className={`${inputCls} w-full`}
                    aria-label="Note about the rest"
                    placeholder="Optional note about the rest, e.g. will pay next Monday"
                    value={pendingNote}
                    disabled={busy}
                    onChange={(e) => setPendingNote(e.target.value)}
                  />
                )}

                {showAdvancePayment && paymentChoice !== 'pending' && (
                  <p className="text-xs text-[var(--muted)]" data-testid="advance-line">
                    {formatAmount(advanceBalancePaise)} advance on file
                    {advanceUsedPaise > 0
                      ? ` · ${formatAmount(Math.max(0, advanceBalancePaise - advanceUsedPaise))} left after ${visitsToSave > 1 ? `these ${visitsToSave} visits` : 'this visit'}`
                      : ''}
                    {(visitsToSave > 1 || !splitRows) && advanceWantedPaise > advanceBalancePaise
                      ? ` · ${formatAmount(advanceWantedPaise - advanceBalancePaise)} still due after save`
                      : ''}
                  </p>
                )}

                {paymentChoice === 'paid' &&
                  !splitRows &&
                  paymentMethod !== 'advance' &&
                  paymentReferenceField(paymentMethod) && (
                  <input
                    className={`${inputCls} w-full`}
                    aria-label={paymentReferenceField(paymentMethod)?.label}
                    placeholder={paymentReferenceField(paymentMethod)?.label}
                    value={paymentRef}
                    disabled={busy}
                    onChange={(e) => setPaymentRef(e.target.value)}
                  />
                )}

                {paymentChoice === 'paid' && !splitRows && billPaise > 0 && (
                  <Button
                    type="button"
                    className={linkChip}
                    disabled={busy}
                    onClick={() => {
                      // An advance that falls short: use all of it and offer the rest to another method.
                      const short = paymentMethod === 'advance' && advanceBalancePaise < billPaise;
                      const other = splitOptions.find((o) => o.value !== paymentMethod && o.value !== 'advance');
                      setSplitRows([
                        { method: paymentMethod, amountRupees: short ? String(paiseToRupees(advanceBalancePaise)) : '', reference: paymentRef },
                        { method: other?.value ?? 'cash', amountRupees: short ? String(paiseToRupees(billPaise - advanceBalancePaise)) : '', reference: '' },
                      ]);
                    }}
                  >
                    Split between methods
                  </Button>
                )}

                {paymentChoice !== 'pending' && upiPaise > 0 && patient && (
                  <div className="flex items-center gap-2.5 pt-0.5">
                    <ShowUpiQrButton
                      amountPaise={upiPaise}
                      mrno={patient.mrno}
                      visitDate={visitDate}
                      patientName={patient.name}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--teal)] hover:border-[var(--teal)] hover:bg-[var(--paper)] transition-colors shadow-2xs"
                    />
                    <span className="text-xs text-[var(--muted)]">
                      Scan to collect {formatAmount(upiPaise)} directly to clinic UPI
                    </span>
                  </div>
                )}

              </div>
            ) : billPaise === 0 && servicesChosen > 0 ? (
              <p className="text-xs text-[var(--muted)]">
                {rows.some((r) => r.continuation)
                  ? 'Package session — nothing to pay for this session.'
                  : 'No charge for this visit.'}
              </p>
            ) : !canCollectPayment && billPaise > 0 ? (
              <p className="text-xs text-[var(--muted)]">
                {billingStaffOnly
                ? 'This visit will be saved without a payment. The front desk will collect it.'
                : 'This visit will be saved as unbilled — billing is handled separately at this clinic.'}
              </p>
            ) : (
              <p className="text-xs text-[var(--muted)]">
                Select a service above to calculate bill and record payment.
              </p>
            )}

            {((canCollectPayment && (catalogPricePaise > 0 || billPaise > 0)) || (patient && servicesChosen > 0)) && (
              <div className="flex flex-wrap items-start gap-2 border-t border-[var(--border)] pt-3" data-testid="visit-extras">
                {canCollectPayment && (catalogPricePaise > 0 || billPaise > 0) && (
                  <BillAdjustmentFields
                    chip
                    catalogPricePaise={catalogPricePaise}
                    catalogLabel="Subtotal"
                    totalLabel="Total"
                    hideSummaryBoxes
                    disabled={catalogPricePaise === 0}
                    mode={adjustmentMode}
                    valueType={adjustmentValueType}
                    value={adjustmentValue}
                    reason={adjustmentReason}
                    onModeChange={setAdjustmentMode}
                    onValueTypeChange={setAdjustmentValueType}
                    onValueChange={setAdjustmentValue}
                    onReasonChange={setAdjustmentReason}
                    hasPackageInCart={hasPackageInCart}
                  />
                )}
                {patient && servicesChosen > 0 && (
                  <RepeatOnDates
                    visitDate={visitDate}
                    today={today}
                    entries={repeatEntries}
                    onChange={setRepeatEntries}
                    existingByDate={existingVisitsByDate}
                    treatments={orderedTreatments}
                    therapists={repeatTherapists}
                    primaryId={therapistId}
                    formTreatmentIds={treatmentIds}
                    formNotes={notes}
                    billPaise={billPaise}
                    blockedReason={repeatBlockedReason}
                    disabled={busy}
                  />
                )}
              </div>
            )}
            {visitsToSave > 1 && billPaise > 0 && canCollectPayment && (
              <p className="text-xs text-[var(--muted)]" data-testid="repeat-payment-note">
                {paymentChoice === 'paid'
                  ? `Paid in full applies to all ${visitsToSave} visits: ${splitRows ? 'the same amounts for each' : 'one payment each'}, dated on its own day.`
                  : paymentChoice === 'part'
                    ? `Part paid applies to all ${visitsToSave} visits: the same amount received for each, dated on its own day.`
                    : `Each of the ${visitsToSave} visits will be left to collect later.`}
              </p>
            )}

            {/* Total & Save: Flush recessed footer inside Payment card */}
            <div className="-mx-5 -mb-5 mt-4 rounded-b-2xl border-t border-[var(--border)] bg-[var(--paper)] px-5 py-3.5 space-y-1.5">
              {/* Single clean line directly above the total */}
              {servicesChosen === 0 ? (
                <p className="text-xs text-[var(--muted)]">
                  Choose patient, therapist &amp; service to save
                </p>
              ) : footerSummaryLine && !footerSummaryLine.hasAdjustment ? (
                <p className="text-xs text-[var(--muted)] truncate" title={footerSummaryLine.text}>
                  {footerSummaryLine.text}
                </p>
              ) : footerSummaryLine && footerSummaryLine.hasAdjustment ? (
                <p className="flex flex-wrap items-center gap-x-1.5 font-num text-xs text-[var(--muted)]">
                  <span className="font-semibold text-[var(--ink)]">
                    {footerSummaryLine.subtotalFormatted}
                  </span>
                  <span className="font-sans text-[var(--muted)]">
                    ({footerSummaryLine.servicesTitle})
                  </span>
                  <span className="mx-1 font-sans font-bold text-[var(--ink)]">
                    {footerSummaryLine.sign}
                  </span>
                  <span className="font-semibold text-[var(--teal-strong)]">
                    {footerSummaryLine.diffFormatted}
                  </span>
                  <span className="text-[var(--teal-strong)] font-sans">
                    {footerSummaryLine.modeLabel}
                    {footerSummaryLine.reasonPart}
                  </span>
                </p>
              ) : null}

              {servicesChosen > 0 && billPaise > 0 && canCollectPayment && !activeAdmission && (
                <p className="font-num text-xs text-[var(--muted)]" data-testid="payment-footer">
                  Received <span className="font-semibold text-[var(--ink)]">{formatAmount(receivingPaise)}</span>
                  {' · '}Due{' '}
                  <span className={`font-semibold ${leavingDuePaise > 0 ? 'text-[var(--amber-strong)]' : 'text-[var(--ink)]'}`}>
                    {formatAmount(leavingDuePaise)}
                  </span>
                </p>
              )}

              {/* Execution row: Big price BEFORE label so numbers left-align cleanly, and actions on right */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pt-0.5">
                <div className="flex items-baseline gap-2">
                  <span
                    className={`font-num text-2xl font-extrabold tracking-tight tabular-nums ${servicesChosen === 0 ? 'text-[var(--muted)]' : 'text-[var(--ink)]'
                      }`}
                  >
                    {servicesChosen === 0 ? `${currencySymbol()}0` : formatAmount(billPaise * visitsToSave)}
                  </span>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                    {visitsToSave > 1 ? `Total · ${visitsToSave} visits` : 'Total'}
                  </span>
                </div>

                {/* Actions: Cancel & Save Visit (touch-friendly and responsive) */}
                <div className="flex w-full sm:w-auto items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    className={`${btnSecondary} inline-flex flex-1 items-center justify-center sm:min-w-24 sm:flex-initial h-11 rounded-xl px-5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface)]`}
                    disabled={busy}
                    onClick={requestExit}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    aria-label={busy ? 'Saving…' : visitsToSave > 1 ? `Save ${visitsToSave} visits` : 'Save visit'}
                    title="Save visit (⌘ + Enter)"
                    className={`${btnPrimary} inline-flex flex-1 items-center justify-center sm:min-w-24 sm:flex-initial h-11 shrink-0 rounded-xl border border-transparent whitespace-nowrap px-5 text-xs font-semibold shadow-xs hover:shadow-md transition-all`}
                    disabled={busy || servicesChosen === 0}
                    onClick={() => void save()}
                  >
                    <span>{busy ? 'Saving…' : visitsToSave > 1 ? `Save ${visitsToSave} visits` : 'Save visit'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </SectionCard>
      </div>

      <div ref={errorRef}>
        <ErrorNote message={error} />
      </div>
    </div>
  );

  // Said before the form, not after it is filled in. A form already started stays (the month can run out from another
  // device); its Save then explains.
  if (visitsUsedUp && !isDirty) {
    return (
      <div className="mx-auto max-w-5xl space-y-4">
        <button type="button" className={btnSecondary} onClick={goBack}>
          ← {backLabel}
        </button>
        <VisitsUsedUp />
      </div>
    );
  }

  return (
    <div
      className="nv-form mx-auto max-w-5xl space-y-4 pb-12"
      onPointerDownCapture={() => {
        touchedRef.current = true;
      }}
      onKeyDownCapture={() => {
        touchedRef.current = true;
      }}
    >
      {/* Page navigational header — phones hide the Shell bar, so back needs a 44px
          icon-only touch target; keep Unsaved compact on the right so appearing never shifts the form. */}
      <div className="flex items-center justify-between gap-2 sm:gap-3">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={requestExit}
            aria-label={`Back to ${backLabel}`}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-medium text-[var(--muted)] transition-colors hover:border-[var(--teal)]/40 hover:bg-[var(--paper)] hover:text-[var(--ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--teal)] disabled:opacity-50 shadow-2xs sm:min-h-9 sm:min-w-0 sm:justify-start sm:py-1 sm:pl-1.5 sm:pr-3"
            title={`Back to ${backLabel}`}
          >
            <IconChevronLeft className="h-5 w-5 sm:h-4 sm:w-4" aria-hidden="true" />
            <span className="hidden sm:inline">{backLabel}</span>
          </button>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 sm:gap-2.5">
            <h1 className="font-display text-lg font-semibold text-[var(--ink)] sm:text-2xl">
              Log visit
            </h1>
            <DepartmentPill department={visitDept} full />
          </div>
        </div>

        {isDirty && (
          <div className="flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--amber-light)] px-2 py-0.5 text-[11px] font-medium text-[var(--amber-strong)] sm:px-2.5 sm:py-1 sm:text-xs">
            <span
              role="img"
              aria-label="Unsaved changes"
              title="Unsaved changes"
              className="h-2 w-2 shrink-0 rounded-full bg-[var(--amber)]"
            />
            <span className="sm:hidden">Unsaved</span>
            <span className="hidden sm:inline">Unsaved changes</span>
          </div>
        )}
      </div>
      <VisitCapNotice />
      {search.fromSetup && (
        <p
          data-testid="first-visit-tip"
          className="mb-3 rounded-lg border border-[var(--teal-light)] bg-[var(--teal-mist)] px-3 py-2 text-xs text-[var(--teal-strong)]"
        >
          Pick a patient, choose a service and save — you can edit or collect payment right after.
        </p>
      )}

      {/* Same two-column shape (reference panel left, form right) whether or
          not a patient is picked yet — the *content* inside the left panel
          changes (search/create UI vs. confirmed-patient banner), but the
          page's own structure doesn't, so picking a patient doesn't cause a
          jarring column-count/width jump. Collapses to stacked below desktop:. */}
      <div className="grid grid-cols-1 gap-4 desktop:grid-cols-[22.5rem_minmax(0,1fr)] desktop:items-start">
        {/* Left card: unified patient info + this visit context */}
        <div className="min-w-0 desktop:sticky desktop:top-[calc(var(--app-header-h,4rem)+1rem)]">
          {leftCard}
        </div>
        <div className="min-w-0">{visitPanel}</div>
      </div>

      <AddPatientSheet
        open={addingPatient}
        onClose={() => setAddingPatient(false)}
        initialName={query.trim() || search.prefillName || ''}
        initialPhone={search.prefillPhone ?? ''}
        onCreated={patientAdded}
        onUseExisting={(existing) => {
          setAddingPatient(false);
          selectPatientFromSearch(existing);
        }}
      />

      {patient && editingPatient && (
        <EditPatientModal
          patient={patient}
          open={editingPatient}
          onClose={() => setEditingPatient(false)}
          onSave={async () => {
            const fresh = await repos.patients.get(patient.id);
            if (fresh) setPatient(fresh);
            setEditingPatient(false);
          }}
        />
      )}

      <StartVisitSheet
        open={startNoteOpen}
        initialPatientId={patient?.id}
        returnTo={search.from}
        onClose={() => setStartNoteOpen(false)}
      />

      {openingLoggedVisitId && (
        <EditVisitModal
          visitId={openingLoggedVisitId}
          onClose={() => {
            setOpeningLoggedVisitId(null);
            syncEngine.schedule(0);
          }}
          setError={setError}
        />
      )}

      <ConfirmDialog
        open={changePatientOpen}
        title="Change patient?"
        message={`The condition, notes, treatments, discount and payment details you entered for ${patient?.name ?? 'this patient'} will be cleared. The date, therapist and service stay.`}
        confirmLabel="Clear and change"
        cancelLabel="Keep this patient"
        onConfirm={() => {
          setChangePatientOpen(false);
          clearPatient();
        }}
        onCancel={() => setChangePatientOpen(false)}
      />
      <ConfirmDialog
        open={repeatConfirmOpen}
        title="Replace what you've entered?"
        message="Repeat visit will replace the services, treatments, notes and condition on this form with the ones from the last visit."
        confirmLabel="Replace"
        cancelLabel="Keep mine"
        onConfirm={() => {
          setRepeatConfirmOpen(false);
          applyLastVisit();
        }}
        onCancel={() => setRepeatConfirmOpen(false)}
      />
      <ConfirmDialog
        open={blocker.status === 'blocked' || discardOpen}
        title="Discard this visit?"
        message="You have unsaved changes on this visit. Are you sure you want to discard them and leave?"
        confirmLabel="Discard & leave"
        cancelLabel="Keep editing"
        destructive
        onConfirm={() => {
          touchedRef.current = false;
          isDirtyRef.current = false;
          if (blocker.status === 'blocked') {
            blocker.proceed?.();
          } else {
            setDiscardOpen(false);
            goBack();
          }
        }}
        onCancel={() => {
          if (blocker.status === 'blocked') {
            blocker.reset?.();
          }
          setDiscardOpen(false);
        }}
      />
    </div>
  );
}
