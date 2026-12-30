import { confirmAndDeleteVisit } from '@/features/visits/confirmDeleteVisit';
import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { BackLink } from '@/components/BackLink';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { patientsReferredBy, referrerLabel, referrerState } from '@/domain/patientReferral';
import { patientsBackLink, type PatientProfileBackTarget } from '@/app/router';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  repos,
  dashboardService,
  consultationNoteService,
  advanceService,
} from '@/services';
import { useClinic } from '@/app/clinicContext';
import { PatientInvoicesList } from './PatientInvoicesList';
import { PatientViewTabs, type PatientView } from './PatientViewTabs';
import { FrontDeskNotesTab } from './FrontDeskNotesTab';
import { PatientNotesTab } from './PatientNotesTab';
import { HomeProgramTab } from '@/features/hep/HomeProgramTab';
import { useHomeProgramDot } from '@/features/hep/useHomeProgramDot';
import { invoicesForPatient } from '@/domain/patientInvoices';
import { remindToPay } from '@/features/invoices/remindToPay';
import { useVisitDetails } from '@/features/visits/visitDetails';
import { useAssistedVisits } from '@/features/visits/assistedVisits';
import type { AssistedVisitDisplay } from '@/features/visits/AssistedVisitList';
import { therapistColor } from '@/components/schedule/scheduleColors';
import { usePermissions } from '@/app/usePermissions';
import { PatientHeaderCard } from './PatientHeaderCard';
import { PatientClinicalPicture, type HomeProgramSummary } from './PatientClinicalPicture';
import { AthleteCard } from './AthleteCard';
import { PatientStatusStrip } from './PatientStatusStrip';
import { PatientProblems } from './PatientProblems';
import { problemList } from '@/domain/problems';
import { PatientAdmissionBar } from './PatientAdmissionBar';
import { PatientFollowUpLine } from '@/features/followUp/PatientFollowUpLine';
import { splitMissingNotes } from '@/domain/missingNotes';
import { noteDueVisitIds, reminderModeOf } from '@/domain/noteReminders';
import { dayOfStay, openAdmissionOf } from '@/domain/admissions';
import { useWorkspaceScope } from '@/app/useWorkspaceScope';
import { useSession } from '@/app/useSession';
import { addDaysISO } from '@/domain/hep';
import { hepService } from '@/services/hepService';
import { buildProgramRow } from '@/features/hep/programRows';
import { clinicToday, useOnline } from '@/features/hep/useHepData';
import { Button } from '@/components/Button';
import { Pager, usePagination } from '@/components/Pager';
import { btnPrimary, linkChip, pillSmPrimary } from '@/components/ui';
import { ResponsiveVisitList, type VisitCardData } from '@/components/VisitCard';
import { clinicCareLocations, placeLabelFor } from '@/domain/careLocations';
import { useDepartment } from '@/app/DepartmentContext';
import { useEntitlements } from '@/app/useEntitlements';
import { DEPARTMENT_LABELS, departmentOf, inDepartment, invoiceDepartment } from '@/domain/departments';
import { canBillInpatientStay, inpatientVisitBillingMode, isInpatientVisit } from '@/domain/departmentMoney';
import { db } from '@/lib/db';
import { PaymentsSheet } from '@/components/PaymentsSheet';
import { advancesForDepartment } from '@/domain/departmentMoney';
import { formatDateDMY } from '@/domain/fiscalYear';
import { safetyHistory, type PrecautionAnswer } from '@/domain/assessment/safetyHistory';
import { clinicalPicture } from '@/domain/assessment/clinicalPicture';
import { firstVisitDates, hasOpenDraft, headerNoteAction, isFollowUpDate, missingAssessment, noteSummary, noteTargetFor, STILL_COMING_DAYS } from '@/domain/noteEntry';
import { computeVisitPaymentState, hasDue, isCollected, visitDuePaise } from '@/domain/paymentState';
import { noteForVisit } from '@/domain/noteLinks';
import {
  REFERRING_SOURCE_LABELS,
  clinicBillingConfig,
  type Invoice,
} from '@/domain/types';
import { formatAmount, currencySymbol } from '@/domain/money';
import { EditPatientModal } from './EditPatientModal';
import { AdmissionSheet } from './AdmissionSheet';
import { partnerPaymentsByVisit } from '@/domain/paymentMethods';
import { clinicDateOf, clinicTimezone } from '@/domain/clinicRegion';
import { toLocalDateStr } from '@/domain/schedule';
import { daysSince } from '@/domain/packageTracking';
import { selectableForBilling, unbilledInRange, type BillingRange } from './billingSelection';
import { RecordAdvanceDialog } from '@/components/RecordAdvanceDialog';
import { IssueInvoiceDialog, type IssueInvoiceTarget } from '@/components/IssueInvoiceDialog';
import { TakePaymentDialog } from '@/components/TakePaymentDialog';
import { BulkCollectDialog } from '@/components/BulkCollectDialog';
import { BookSlotSheet } from '@/components/BookSlotSheet';
import { patientAge } from '@/domain/athleteProfile';

/**
 * Patient Hub — the patient-centric home of the app. One patient's identity,
 * care plan, latest clinical note, and a unified visit/documentation
 * activity feed, all on one page.
 */
export function PatientProfilePage() {
  const clinic = useClinic();
  const { canBill, canCollectPayment, canChangePayments, canViewClinicalNotes, canPrintNotes, canUseExercises, isAdmin, invoicingOnPlan, invoiceRoleOk } =
    usePermissions();
  const { myTherapistId, isClinicWideView, isFrontDesk } = useWorkspaceScope();
  const { session } = useSession();
  const online = useOnline();
  const [homeProgramSummary, setHomeProgramSummary] = useState<HomeProgramSummary | null>(null);
  const { patientId } = useParams({ strict: false }) as { patientId: string };
  const { from: backTo, view: viewParam } = useSearch({ strict: false }) as {
    from?: PatientProfileBackTarget;
    view?: 'invoices' | 'home-program' | 'notes';
  };
  const navigate = useNavigate();
  const [editOpen, setEditOpen] = useState(false);
  const [editPatientId, setEditPatientId] = useState<string | null>(null);
  const [selectedVisitIds, setSelectedVisitIds] = useState<Set<string>>(new Set());
  const [invoicing, setInvoicing] = useState<IssueInvoiceTarget | null>(null);
  const [takingPayment, setTakingPayment] = useState<VisitCardData | null>(null);
  const [takingInvoicePayment, setTakingInvoicePayment] = useState<Invoice | null>(null);
  const [bulkCollecting, setBulkCollecting] = useState(false);
  const [bulkCollectAll, setBulkCollectAll] = useState(false);
  const [selectMenuOpen, setSelectMenuOpen] = useState(false);
  const selectMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!selectMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (selectMenuRef.current && !selectMenuRef.current.contains(e.target as Node)) setSelectMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [selectMenuOpen]);

  const referringSources = useLiveQuery(
    () => repos.referringSourceCatalog.list(clinic.id),
    [clinic.id]
  ) ?? [];
  // Package sessions already billed as part of the package's own invoice
  // show up here as ₹0 visits — real activity, but noise when someone just
  // wants the payment/invoice trail. Off by default so nothing disappears
  // without the viewer choosing it.
  const [hideZeroBilled, setHideZeroBilled] = useState(false);
  const [recordingAdvance, setRecordingAdvance] = useState(false);
  const [viewingAdvances, setViewingAdvances] = useState(false);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [admitOpen, setAdmitOpen] = useState(false);

  const { department, departments, setDepartment } = useDepartment();
  const entitlements = useEntitlements(clinic.id);
  const patient = useLiveQuery(() => repos.patients.get(patientId), [patientId]);
  // Referrals (R1): who referred this patient, and whom this patient referred (this clinic's registered patients).
  const clinicPatients = useLiveQuery(() => repos.patients.list(clinic.id), [clinic.id]);
  const referrer = useMemo(() => {
    const state = referrerState(patient?.referredByPatientId, (id) => clinicPatients?.find((p) => p.id === id));
    const text = referrerLabel(state);
    if (!text) return null;
    return {
      text,
      ...(state.kind === 'found' || state.kind === 'archived' ? { patientId: state.patient.id } : {}),
    };
  }, [patient?.referredByPatientId, clinicPatients]);
  const referredPatients = useMemo(
    () => (clinicPatients ? patientsReferredBy(clinicPatients, patientId) : []),
    [clinicPatients, patientId]
  );
  // Billing & Notes Rebuild Phase 1, 1.6 — total open-advance balance for
  // this patient, re-runs on any local write (a new advance, a draw-down
  // payment) via the same live-query mechanism every other count here uses.
  const openAdvances = useLiveQuery(
    () => advanceService.openAdvancesWithBalance(clinic.id, patientId),
    [clinic.id, patientId]
  );
  const deptAdvances = useMemo(
    () => advancesForDepartment(department, openAdvances ?? []),
    [department, openAdvances]
  );
  // Removed ones count too: what happened to them is still worth finding.
  const hasAdvances = useLiveQuery(
    async () => canChangePayments && (await db.patient_advances.where('patientId').equals(patientId).count()) > 0,
    [canChangePayments, patientId]
  );
  const advanceBalancePaise = deptAdvances.reduce((sum, a) => sum + a.remainingPaise, 0);
  const editPatient = useLiveQuery(
    () => (editPatientId ? repos.patients.get(editPatientId) : undefined),
    [editPatientId]
  );
  const openPackages = useLiveQuery(
    () => dashboardService.openPackages(clinic.id, department),
    [clinic.id, department]
  );
  const notes = useLiveQuery(
    () => consultationNoteService.listByPatient(clinic.id, patientId),
    [clinic.id, patientId]
  );
  // The patient's currently-active episode, if any — used to resolve which
  // enrollment "View session log"/"Insurer packet" should point at (see
  // the Session notes section below), replacing the old most-recently-
  // touched-note heuristic that could point at a stale, non-active episode.
  const activeEnrollment = useLiveQuery(
    () => repos.patientModuleEnrollments.getActive(clinic.id, patientId, 'consultation_notes'),
    [clinic.id, patientId]
  );

  // The patient's stays, for the header's "Admitted · {ward} · day N" pill (the Stay card in the rail reads its own).
  const stays = useLiveQuery(() => repos.admissions.listByPatient(clinic.id, patientId), [clinic.id, patientId]);
  const openStay = openAdmissionOf(stays ?? []);
  const admittedLabel = openStay
    ? ['Admitted', openStay.wardBed, `day ${dayOfStay(openStay.admittedOn, toLocalDateStr(new Date()))}`].filter(Boolean).join(' · ')
    : null;

  const visits = useLiveQuery(
    () => repos.visits.list({ clinicId: clinic.id, patientId }),
    [clinic.id, patientId]
  );
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const catalog = useLiveQuery(() => repos.catalog.list(clinic.id, true), [clinic.id]);
  const treatments = useLiveQuery(() => repos.treatmentCatalog.list(clinic.id, true), [clinic.id]);
  const invoicePayments = useLiveQuery(() => repos.invoicePayments.list(clinic.id), [clinic.id]);
  const directPayments = useLiveQuery(() => repos.payments.list(clinic.id), [clinic.id]);
  const invoices = useLiveQuery(() => repos.invoices.list(clinic.id), [clinic.id]);

  const therapistName = useMemo(
    () => new Map((therapists ?? []).map((t) => [t.id, t.name])),
    [therapists]
  );
  const serviceName = useMemo(() => new Map((catalog ?? []).map((c) => [c.id, c.name])), [catalog]);
  const statusByInvoiceId = useMemo(
    () => new Map((invoicePayments ?? []).map((p) => [p.invoiceId, p.status])),
    [invoicePayments]
  );
  // Same fact-set as Ledger's payment chip (domain/paymentState.ts) — a
  // direct payment counts as collected even if the invoice's own status
  // row still says outstanding, or there's no invoice at all.
  const partnerPaymentByVisitId = useMemo(() => partnerPaymentsByVisit(directPayments ?? []), [directPayments]);
  const directPaymentByVisitId = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of directPayments ?? []) {
      map.set(p.visitId, (map.get(p.visitId) ?? 0) + p.amountPaise);
    }
    return map;
  }, [directPayments]);
  // D2's Overdue anchor (max(visitDate, issuedAt)) — see LedgerPage.tsx's
  // identical map for why statusByInvoiceId alone isn't enough.
  const issuedAtByInvoiceId = useMemo(
    () => new Map((invoices ?? []).map((inv) => [inv.id, clinicDateOf(inv.issuedAt, clinic)])),
    [invoices, clinic]
  );
  const invoiceNoById = useMemo(() => new Map((invoices ?? []).map((inv) => [inv.id, inv.invoiceNo])), [invoices]);
  // The patient's bills: who may see them, which ones are theirs, and what has been collected on each.
  // In IP, if the hospital partner bills, the clinic does not bill stays or show invoice tabs.
  const ipCanBill = department !== 'ward' || canBillInpatientStay(clinic);
  const showInvoicesTab = invoicingOnPlan && invoiceRoleOk && ipCanBill;
  // Front desk opens and prints completed notes only; everything else about notes stays clinical.
  const frontDeskNotesTab = isFrontDesk && canPrintNotes;
  const activeView: PatientView = (canViewClinicalNotes || frontDeskNotesTab) && viewParam === 'notes' ? 'notes' : canUseExercises && viewParam === 'home-program' ? 'home-program' : showInvoicesTab && viewParam === 'invoices' ? 'invoices' : 'visits';
  const homeProgramDot = useHomeProgramDot(patientId, canUseExercises);
  const supersededInvoiceIds = useMemo(
    () => new Set((invoices ?? []).map((i) => i.supersedesInvoiceId).filter((id): id is string => Boolean(id))),
    [invoices]
  );
  const deptVisits = useMemo(
    () => (visits ?? []).filter((v) => inDepartment(department, v)),
    [visits, department]
  );
  const deptInvoices = useMemo(
    () => (invoices ?? []).filter((inv) => invoiceDepartment(inv) === department),
    [invoices, department]
  );
  const patientInvoices = useMemo(
    () => invoicesForPatient(patientId, deptInvoices, deptVisits),
    [patientId, deptInvoices, deptVisits]
  );
  const activeInvoiceCount = patientInvoices.filter((i) => !supersededInvoiceIds.has(i.id)).length;
  const { recordedByInvoiceId, visitIdByInvoiceId } = useMemo(() => {
    const recorded = new Map<string, number>();
    const visitIds = new Map<string, string>();
    for (const v of deptVisits) {
      if (v.deleted || !v.invoiceId) continue;
      recorded.set(v.invoiceId, (recorded.get(v.invoiceId) ?? 0) + (directPaymentByVisitId.get(v.id) ?? 0));
      if (!visitIds.has(v.invoiceId)) visitIds.set(v.invoiceId, v.id);
    }
    return { recordedByInvoiceId: recorded, visitIdByInvoiceId: visitIds };
  }, [deptVisits, directPaymentByVisitId]);
  const setView = (next: PatientView) => {
    void navigate({
      to: '/patients/$patientId',
      params: { patientId },
      search: {
        ...(backTo ? { from: backTo } : {}),
        ...(next === 'invoices' ? { view: 'invoices' as const } : next === 'home-program' ? { view: 'home-program' as const } : next === 'notes' ? { view: 'notes' as const } : {}),
      },
      replace: true,
    });
  };

  const nameOfTherapist = useCallback((id: string) => therapistName.get(id) ?? 'Therapist', [therapistName]);
  // Visits a colleague billed where the signed-in therapist delivered a service: shown to them as
  // "Assisted" rows (their share only), not as the colleague's full visit with its bill.
  const assistedVisits = useAssistedVisits(
    clinic.id,
    isClinicWideView ? undefined : myTherapistId,
    { patientId },
    nameOfTherapist,
    clinicBillingConfig(clinic).therapistSplit
  );
  const assistedIds = useMemo(() => new Set(assistedVisits.map((a) => a.visitId)), [assistedVisits]);
  const myTherapistColor = useMemo(() => {
    const me = (therapists ?? []).find((t) => t.id === myTherapistId);
    return therapistColor(myTherapistId ?? '', me?.color);
  }, [therapists, myTherapistId]);
  const assistedDisplayRows: AssistedVisitDisplay[] = useMemo(
    () =>
      assistedVisits.map((visit) => ({
        visit,
        patientName: patient?.name ?? 'Patient',
        ringColor: myTherapistColor,
      })),
    [assistedVisits, patient?.name, myTherapistColor]
  );
  const visitRows = useMemo(
    () =>
      [...(visits ?? [])]
        .filter((v) => !v.deleted && !assistedIds.has(v.id))
        .sort((a, b) => b.visitDate.localeCompare(a.visitDate)),
    [visits, assistedIds]
  );
  const visitIds = useMemo(() => visitRows.map((v) => v.id), [visitRows]);
  const colorOfTherapist = useCallback(
    (id: string) => therapistColor(id, (therapists ?? []).find((t) => t.id === id)?.color),
    [therapists]
  );
  const visitDetails = useVisitDetails(visitIds, nameOfTherapist, clinicBillingConfig(clinic).therapistSplit, colorOfTherapist);
  const allAppointments = useLiveQuery(
    () => repos.appointments.listByClinic(clinic.id),
    [clinic.id]
  );
  const latestTherapistId = visitRows[0]?.therapistId;
  const upcomingAppointments = useMemo(() => {
    const now = Date.now();
    return (allAppointments ?? [])
      .filter(
        (a) =>
          a.patientId === patientId &&
          new Date(a.scheduledAt).getTime() >= now &&
          a.status !== 'cancelled' &&
          a.status !== 'no_show'
      )
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  }, [allAppointments, patientId]);

  const patientPackages = useMemo(
    () => (openPackages ?? []).filter((p) => p.patientId === patientId),
    [openPackages, patientId]
  );

  const treatmentName = useMemo(
    () => new Map((treatments ?? []).map((t) => [t.id, t.name])),
    [treatments]
  );

  // How many sessions of each treatment type this package has had so far —
  // e.g. "Manual Therapy: 4 · Exercise: 6 · Kinesio Taping: 2" — derived
  // from each visit's own treatmentIds rather than a separate aggregation
  // query, since every visit for this patient is already loaded above.
  const treatmentCountsByPackage = useMemo(() => {
    const byPackage = new Map<string, Map<string, number>>();
    for (const v of visits ?? []) {
      if (v.deleted || !v.packageGroupId || !v.treatmentIds?.length) continue;
      const counts = byPackage.get(v.packageGroupId) ?? new Map<string, number>();
      for (const id of v.treatmentIds) {
        const name = treatmentName.get(id);
        if (!name) continue;
        counts.set(name, (counts.get(name) ?? 0) + 1);
      }
      byPackage.set(v.packageGroupId, counts);
    }
    return byPackage;
  }, [visits, treatmentName]);

  // One pass over the patient's visits for all three headline money facts —
  // billed (every visit's bill, including ₹0 package sessions), collected
  // (money actually in hand: full bill when settled, the partial amount
  // when not), and outstanding (`visitDuePaise`: after a part payment, only
  // the rest), so it always agrees with the Collect button beside it.
  const billingSummary = useMemo(() => {
    let totalBilled = 0;
    let totalCollected = 0;
    let outstandingBalance = 0;
    for (const v of deptVisits) {
      if (v.deleted) continue;
      totalBilled += v.actualBillPaise;
      const ipMode = inpatientVisitBillingMode(v, clinic);
      if (ipMode === 'partner_billed' || ipMode === 'stay_bill') continue;
      const state = computeVisitPaymentState(
        v.actualBillPaise,
        v.invoiceId ?? null,
        directPaymentByVisitId.get(v.id) ?? 0,
        v.invoiceId ? statusByInvoiceId.get(v.invoiceId) : undefined
      );
      const paidPaise = directPaymentByVisitId.get(v.id) ?? 0;
      if (isCollected(state)) {
        totalCollected += v.actualBillPaise;
      } else if (state === 'partially_collected') {
        totalCollected += paidPaise;
      }
      outstandingBalance += visitDuePaise(state, v.actualBillPaise, paidPaise);
    }
    return { totalBilled, totalCollected, outstandingBalance };
  }, [deptVisits, clinic, statusByInvoiceId, directPaymentByVisitId]);

  const openPackageIds = useMemo(
    () => new Set((openPackages ?? []).map((p) => p.packageGroupId)),
    [openPackages]
  );

  // `notes` (fetched above via listByPatient) already covers this
  // patient's full history including drafts — no extra query needed,
  // unlike Ledger/Workspace which join against a separate clinic-wide fetch.

  const hasSessionNotes = (notes ?? []).some(
    (n) => n.noteMode === 'session' && n.status === 'completed'
  );
  // Which enrollment "View session log"/"Insurer packet" should point at —
  // prefer the patient's currently-active episode; only when there isn't
  // one (discharged with no new episode yet) fall back to the most
  // recently touched enrollment that actually has a completed session
  // note, rather than the old "most recently touched note of any kind"
  // heuristic, which could point at a stale, non-active episode.
  const sessionNotesEnrollmentId =
    activeEnrollment?.id ??
    (notes ?? []).find((n) => n.noteMode === 'session' && n.status === 'completed')?.enrollmentId ??
    null;

  // Which package groups have AT LEAST ONE invoiced sibling — `visits`
  // here is this one patient's full, unbounded history, so unlike
  // Ledger/Workspace (date/day-scoped) a direct scan is already accurate,
  // no need for the listByPackageGroup round-trip those pages need.
  const invoicedPackageGroupIds = useMemo(() => {
    const ids = new Set<string>();
    for (const v of visits ?? []) {
      if (v.deleted || !v.packageGroupId || !v.invoiceId) continue;
      ids.add(v.packageGroupId);
    }
    return ids;
  }, [visits]);

  const ageNow = patientAge(patient);
  // From every visit, not the department-filtered rows.
  const firstVisitOn = useMemo(() => firstVisitDates(visits ?? []).get(patientId), [visits, patientId]);
  // The clinic's reminder rule over every visit of the patient, so a department filter never makes a later visit "first".
  const episodes = useLiveQuery(
    () => (canViewClinicalNotes ? repos.patientModuleEnrollments.listByPatient(clinic.id, patientId, 'consultation_notes') : undefined),
    [clinic.id, patientId, canViewClinicalNotes]
  );
  const noteDue = useMemo(() => {
    const cadence = episodes?.find((e) => e.status === 'active')?.progressEvery;
    return noteDueVisitIds({
      mode: reminderModeOf(clinic),
      visits: visits ?? [],
      notes,
      today: clinicToday(clinic),
      timeZone: clinicTimezone(clinic),
      cadenceOf: cadence ? new Map([[patientId, cadence]]) : undefined,
    });
  }, [episodes, clinic, visits, notes, patientId]);
  const visitCardRows: VisitCardData[] = useMemo(
    () =>
      visitRows.map((v) => {
        const needsNote = v.clinicalStatus === 'pending';
        const linkedNote = noteForVisit(notes ?? [], v.id, patientId, needsNote && !isFollowUpDate(v.visitDate, firstVisitOn));
        // The visit's own note only (noteForVisit may fall back to the patient's open draft, which isn't this visit's).
        const ownNote = (notes ?? []).find((n) => n.visitId === v.id);
        return {
          visitId: v.id,
          visitDate: v.visitDate,
          patientId,
          patientName: patient?.name ?? '—',
          mrno: patient?.mrno ?? '—',
          age: ageNow,
          sex: patient?.sex,
          condition: v.condition ?? null,
          serviceName: serviceName.get(v.serviceCatalogId) ?? '—',
          placeLabel: clinicCareLocations(clinic).length > 1 ? DEPARTMENT_LABELS[departmentOf(v)] : null,
          details: visitDetails.get(v.id),
          sessionIndex: v.sessionIndex ?? null,
          packageTotal: v.packageTotal ?? null,
          therapistName: therapistName.get(v.therapistId) ?? '—',
          treatmentNotes: v.treatmentNotes ?? null,
          treatmentNames: (v.treatmentIds ?? [])
            .map((id) => treatmentName.get(id))
            .filter((n): n is string => !!n),
          billPaise: v.actualBillPaise,
          paymentState: computeVisitPaymentState(
            v.actualBillPaise,
            v.invoiceId ?? null,
            directPaymentByVisitId.get(v.id) ?? 0,
            v.invoiceId ? statusByInvoiceId.get(v.invoiceId) : undefined
          ),
          inpatientBilling: inpatientVisitBillingMode(v, clinic),
          invoiceId: v.invoiceId ?? null,
          invoiceNo: showInvoicesTab && v.invoiceId ? (invoiceNoById.get(v.invoiceId) ?? null) : null,
          collectedPaise: directPaymentByVisitId.get(v.id) ?? 0,
          paymentNote: v.pendingPaymentNote ?? null,
          partnerCollectedPaise: partnerPaymentByVisitId.get(v.id) ?? 0,
          issuedAt: v.invoiceId ? (issuedAtByInvoiceId.get(v.invoiceId) ?? null) : null,
          canCollect: canCollectPayment && inDepartment(department, v) && !isInpatientVisit(v),
          canRepeat: openPackageIds.has(v.packageGroupId ?? ''),
          // Pre-flight mirror of visits_delete's RLS check (is_clinic_admin or
          // is_own_therapist) — a patient's history is clinic-wide (any
          // therapist can view it), but only the visit's own therapist or an
          // admin can delete it.
          canDelete: !v.invoiceId && (isAdmin || v.therapistId === myTherapistId),
          needsNote,
          noteDue: noteDue.has(v.id),
          canViewNotes: canViewClinicalNotes,
          consultationNoteId: linkedNote?.id ?? null,
          noteStatus: linkedNote?.status ?? null,
          noteTarget: noteTargetFor(notes ?? [], isFollowUpDate(v.visitDate, firstVisitOn)),
          notePreview: canViewClinicalNotes && ownNote ? noteSummary(ownNote) || null : null,
          packageInvoicePending:
            v.actualBillPaise === 0 &&
            !!v.sessionIndex &&
            !!v.packageTotal &&
            !v.invoiceId &&
            !!v.packageGroupId &&
            invoicedPackageGroupIds.has(v.packageGroupId),
        };
      }),
    [
      visitRows,
      noteDue,
      patientId,
      patient?.name,
      patient?.mrno,
      ageNow,
      patient?.sex,
      serviceName,
      therapistName,
      treatmentName,
      directPaymentByVisitId,
      partnerPaymentByVisitId,
      statusByInvoiceId,
      issuedAtByInvoiceId,
      openPackageIds,
      isAdmin,
      myTherapistId,
      canViewClinicalNotes,
      invoicedPackageGroupIds,
      notes,
      firstVisitOn,
      visitDetails,
      clinic,
      showInvoicesTab,
      invoiceNoById,
      department,
      canCollectPayment,
    ]
  );

  const visibleVisitCardRows = useMemo(
    () => (hideZeroBilled ? visitCardRows.filter((r) => r.billPaise > 0) : visitCardRows),
    [visitCardRows, hideZeroBilled]
  );

  const handleVisitDelete = useCallback(async (visitId: string) => {
    await confirmAndDeleteVisit(visitId);
  }, []);

  const toggleVisitSelection = useCallback((visitId: string) => {
    setSelectedVisitIds((prev) => {
      const next = new Set(prev);
      if (next.has(visitId)) {
        next.delete(visitId);
      } else {
        next.add(visitId);
      }
      return next;
    });
  }, []);

  // What a row can be selected for: an invoice (billing users, not yet
  // invoiced) or, without billing, a payment (still owed). Anything else
  // drops out of the selection on its own, e.g. visits that just got invoiced.
  // Scoped strictly to the active department.
  const visitById = useMemo(() => new Map((visits ?? []).map((v) => [v.id, v])), [visits]);
  const selectableVisits = useMemo(
    () =>
      visitCardRows.filter((r) => {
        const v = visitById.get(r.visitId);
        return v ? inDepartment(department, v) : false;
      }),
    [visitCardRows, visitById, department]
  );
  const selectableIds = useMemo(
    () =>
      new Set(
        selectableForBilling(selectableVisits, {
          canBill: canBill && ipCanBill,
          canCollect: canCollectPayment && department !== 'ward',
        }).map((r) => r.visitId)
      ),
    [selectableVisits, canBill, canCollectPayment, ipCanBill, department]
  );
  const isSelectableRow = useCallback((row: VisitCardData) => selectableIds.has(row.visitId), [selectableIds]);
  const selectedRows = useMemo(
    () => visibleVisitCardRows.filter((r) => selectedVisitIds.has(r.visitId) && isSelectableRow(r)),
    [visibleVisitCardRows, selectedVisitIds, isSelectableRow]
  );
  const selectedBillPaise = selectedRows.reduce((sum, r) => sum + r.billPaise, 0);
  const selectedDuePaise = selectedRows.reduce((sum, r) => sum + visitDuePaise(r.paymentState, r.billPaise, r.collectedPaise), 0);

  const startBulkAction = useCallback(() => {
    if (selectedRows.length === 0) return;
    if (!canBill) {
      setBulkCollecting(true);
      return;
    }
    const first = selectedRows[0];
    setInvoicing({
      visitId: first.visitId,
      visitIds: selectedRows.map((r) => r.visitId),
      patientId: first.patientId,
      patientLabel: first.patientName,
      serviceLabel: `${selectedRows.length} visit${selectedRows.length === 1 ? '' : 's'}`,
      isPackage: false,
      alreadyCollected: selectedRows.every((r) => r.collectedPaise >= r.billPaise && r.billPaise > 0),
    });
  }, [selectedRows, canBill]);

  const visitsPaged = usePagination(
    visibleVisitCardRows,
    `${patientId}:${department}:${hideZeroBilled}`,
    'patientVisits',
    25
  );

  const todayIso = clinicToday(clinic);
  const missingNotes = useMemo(
    () =>
      splitMissingNotes(
        visitRows
          .filter((v) => noteDue.has(v.id))
          .map((v) => ({ id: v.id, visitDate: v.visitDate, clinicalStatus: v.clinicalStatus })),
        todayIso,
        30
      ),
    [visitRows, noteDue, todayIso]
  );
  const outstandingVisitRows = useMemo(
    () => selectableVisits.filter((r) => hasDue(r.paymentState)),
    [selectableVisits]
  );
  // What "Collect" will actually record: only visits that still owe (an invoice settled another way, or a ₹0 session, owes nothing).
  const outstandingDuePaise = outstandingVisitRows.reduce(
    (sum, r) => sum + visitDuePaise(r.paymentState, r.billPaise, r.collectedPaise),
    0
  );
  const wardOn = clinicCareLocations(clinic).includes('ward');
  const hasAnyStay = Boolean(
    (wardOn || (stays ?? []).length > 0) && (openStay || (stays ?? []).some((s) => s.dischargedOn))
  );
  const newestVisit = visitRows[0];
  const oldestVisit = visitRows[visitRows.length - 1];
  const lastVisitDaysAgo = newestVisit ? Math.max(0, daysSince(newestVisit.visitDate, todayIso)) : 0;
  const visitDates = useMemo(() => {
    const map = new Map<string, string>();
    for (const v of visits ?? []) {
      if (v.id && v.visitDate) map.set(v.id, v.visitDate);
    }
    return map;
  }, [visits]);
  // Contraindications: the last answer to each across the patient's assessments (a session note never clears one).
  const safetyFlags = useMemo(() => {
    const last = safetyHistory(notes ?? [], { drafts: true, visitDates, timeZone: clinicTimezone(clinic) });
    const when = (a: PrecautionAnswer) => `recorded ${formatDateDMY(a.on)}${a.fromDraft ? ', from a draft' : ''}`;
    const flags: string[] = [];
    if (last.bloodThinner?.answer === 'Yes') {
      flags.push(`On blood thinner — caution with dry needling and manual therapy (bleeding risk) · ${when(last.bloodThinner)}`);
    }
    if (last.implants?.answer === 'Yes') {
      flags.push(`Implants/pacemaker — avoid electrotherapy modalities (TENS, IFC, ultrasound over the site) · ${when(last.implants)}`);
    }
    if (last.pregnancy?.answer === 'Yes' && patient?.sex !== 'M') {
      flags.push(`Pregnant — avoid contraindicated modalities and positions · ${when(last.pregnancy)}, ask again`);
    }
    return flags;
  }, [notes, visitDates, clinic, patient?.sex]);
  const visitDays = useMemo(() => (visits ?? []).filter((v) => !v.deleted).map((v) => v.visitDate), [visits]);
  // For people still coming: an old file with no assessment is not a to-do.
  const assessmentMissing =
    notes !== undefined && newestVisit && lastVisitDaysAgo < STILL_COMING_DAYS ? missingAssessment(notes) : null;
  const picture = useMemo(
    () => (canViewClinicalNotes ? clinicalPicture(notes ?? [], todayIso, undefined, visitDates, undefined, visitDays) : null),
    [canViewClinicalNotes, notes, todayIso, visitDates, visitDays]
  );
  const problems = useMemo(
    () => (canViewClinicalNotes ? problemList(notes ?? [], visitDates, clinicTimezone(clinic)) : []),
    [canViewClinicalNotes, notes, visitDates, clinic]
  );

  useEffect(() => {
    if (!canViewClinicalNotes || !canUseExercises || !online || !patientId) {
      setHomeProgramSummary(null);
      return;
    }
    let live = true;
    const today = clinicToday(clinic);
    const windowStart = addDaysISO(today, -14);
    hepService
      .listPatientPrograms(patientId, windowStart)
      .then((list) => {
        if (!live) return;
        const cur = list.find((b) => b.program.status !== 'completed') ?? null;
        if (!cur) {
          setHomeProgramSummary(null);
          return;
        }
        const row = buildProgramRow(cur, { today, windowStart });
        setHomeProgramSummary({ habitPercent: row.habitPercent, exerciseCount: row.exerciseCount });
      })
      .catch(() => {
        if (live) setHomeProgramSummary(null);
      });
    return () => {
      live = false;
    };
  }, [canViewClinicalNotes, canUseExercises, online, patientId, clinic]);
  const noteAction = useMemo(
    () =>
      canViewClinicalNotes
        ? headerNoteAction({
            notes: notes ?? [],
            isAdmin,
            myTherapistId,
            reassessDue: Boolean(picture?.reassessDue),
          })
        : null,
    [canViewClinicalNotes, notes, isAdmin, myTherapistId, picture?.reassessDue]
  );

  if (!patient) {
    return (
      <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-8 text-sm text-[var(--muted)]">
        Patient not found (or not yet synced).
      </div>
    );
  }

  const matchedReferralName = patient.referringSourceId
    ? referringSources.find((s) => s.id === patient.referringSourceId)?.name
    : patient.referringSource
      ? REFERRING_SOURCE_LABELS[patient.referringSource]
      : null;

  const referral = matchedReferralName
    ? [matchedReferralName, patient.referringSourceDetail]
      .filter(Boolean)
      .join(' — ')
    : null;

  const back = patientsBackLink(backTo);
  const effectiveBack: PatientProfileBackTarget = backTo ?? '/patients';
  const backLabel =
    back.to === '/ledger' ? (back.search ? 'Patients' : 'Ledger') : back.to === '/schedule' ? 'Schedule' : 'Workspace';

  return (
    <div className="space-y-4">
      <div>
        <BackLink
          to={back.to}
          search={back.search as { tab: 'patients' } | undefined}
          label={backLabel}
        />
      </div>

      {safetyFlags.length > 0 && (
        <div className="flex items-start gap-2 rounded-[10px] border border-[var(--rust)] bg-[var(--rust-light)] px-3.5 py-3 text-sm text-[var(--rust-text)]">
          <span className="shrink-0" aria-hidden>
            ⚠
          </span>
          <div>
            <p className="font-semibold">Contraindications</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {safetyFlags.map((flag) => (
                <li key={flag}>{flag}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <PatientHeaderCard
        patient={patient}
        referral={referral}
        referralSource={matchedReferralName}
        referralDetail={patient.referringSourceDetail}
        referrer={referrer}
        admittedLabel={admittedLabel}
        painReported={homeProgramDot}
        canRecordAdvance={canCollectPayment && department !== 'ward'}
        isFrontDesk={isFrontDesk || !canViewClinicalNotes}
        noteAction={noteAction}
        backTo={effectiveBack}
        onEdit={() => setEditOpen(true)}
        onBook={() => setBookingOpen(true)}
        onRecordAdvance={() => setRecordingAdvance(true)}
        onAdmit={
          !openStay && !hasAnyStay && clinicCareLocations(clinic).includes('ward') && departments.includes('ward') && entitlements.can('inpatient')
            ? () => setAdmitOpen(true)
            : undefined
        }
      />

      {referredPatients.length > 0 && (
        <details data-testid="referred-patients" className="px-1 text-sm text-[var(--muted)]">
          <summary className="cursor-pointer">
            Referred {referredPatients.length} {referredPatients.length === 1 ? 'patient' : 'patients'}
          </summary>
          <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
            {referredPatients.map((p) => (
              <li key={p.id}>
                <Link
                  to="/patients/$patientId"
                  params={{ patientId: p.id }}
                  className="text-[var(--teal-strong)] hover:underline"
                >
                  {p.name}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}

      {canViewClinicalNotes && patient && (
        <AthleteCard
          patient={patient}
          notes={notes ?? []}
          activeEnrollmentId={activeEnrollment?.id}
          visitDates={visitDates}
          today={todayIso}
          timezone={clinicTimezone(clinic)}
          backTo={effectiveBack}
        />
      )}

      {canViewClinicalNotes && picture && (
        <PatientClinicalPicture
          patientId={patientId}
          picture={picture}
          therapistName={therapistName.get(picture.therapistId)}
          today={todayIso}
          userId={session?.user?.id}
          homeProgram={homeProgramSummary}
          backTo={effectiveBack}
          onOpenHomeProgram={canUseExercises ? () => setView('home-program') : undefined}
        />
      )}

      <PatientProblems problems={problems} />

      <PatientStatusStrip
        patientId={patientId}
        backTo={effectiveBack}
        roles={{
          clinical: canViewClinicalNotes,
          canCollect: canCollectPayment && department !== 'ward',
        }}
        payments={
          visitRows.length > 0 || advanceBalancePaise > 0 || hasAdvances
            ? {
                billedPaise: billingSummary.totalBilled,
                collectedPaise: billingSummary.totalCollected,
                outstandingPaise: billingSummary.outstandingBalance,
                collectDuePaise: outstandingVisitRows.length > 0 ? outstandingDuePaise : undefined,
                billCount: showInvoicesTab ? activeInvoiceCount : 0,
                advancePaise: advanceBalancePaise,
                onViewBills: () => setView('invoices'),
                onRecordAdvance: canCollectPayment ? () => setRecordingAdvance(true) : undefined,
                onViewAdvances: hasAdvances ? () => setViewingAdvances(true) : undefined,
                onCollect:
                  canCollectPayment &&
                  billingSummary.outstandingBalance > 0 &&
                  (outstandingVisitRows.length > 0 || showInvoicesTab)
                    ? () => {
                        if (outstandingVisitRows.length > 0) {
                          setBulkCollectAll(true);
                          setBulkCollecting(true);
                        } else {
                          setView('invoices');
                        }
                      }
                    : undefined,
              }
            : null
        }
        packages={patientPackages}
        treatmentCounts={treatmentCountsByPackage}
        schedule={{
          next: upcomingAppointments[0],
          nextMore: Math.max(0, upcomingAppointments.length - 1),
          nextPlace: upcomingAppointments[0] ? (placeLabelFor(clinic, upcomingAppointments[0]) ?? undefined) : undefined,
          nextTherapist: therapistName.get(upcomingAppointments[0]?.therapistId ?? ''),
          lastVisit: newestVisit
            ? {
                date: newestVisit.visitDate,
                daysAgo: lastVisitDaysAgo,
                therapist: therapistName.get(newestVisit.therapistId) ?? 'Therapist',
              }
            : undefined,
          totalVisits: visitRows.length,
          firstVisitOn: oldestVisit?.visitDate,
        }}
        followUp={
          <PatientFollowUpLine
            patient={patient}
            label={patient.followUpOn ? 'Follow-up' : ''}
            emptyText="No follow-up planned ·"
          />
        }
        onBook={() => setBookingOpen(true)}
        stay={hasAnyStay ? <PatientAdmissionBar patient={patient} bare /> : null}
        attention={
          canViewClinicalNotes
            ? {
                recentMissing: missingNotes.recentIds.length,
                olderMissing: missingNotes.olderIds.length,
                painToReview: homeProgramDot,
                assessmentMissing: clinic.clinicalDocsEnabled ? assessmentMissing : null,
                batchVisitIds: missingNotes.recentIds,
                onReviewPain: () => setView('home-program'),
                onOpenNotesTab: () => setView('notes'),
              }
            : null
        }
      />

      <div className="min-w-0 space-y-4">
          {(showInvoicesTab || canUseExercises || canViewClinicalNotes || frontDeskNotesTab) && (
            <PatientViewTabs
              active={activeView}
              visitCount={visitRows.length}
              invoiceCount={activeInvoiceCount}
              notesCount={frontDeskNotesTab ? undefined : (notes ?? []).length}
              notesMissing={missingNotes.recentIds.length}
              showInvoices={showInvoicesTab}
              showNotes={canViewClinicalNotes || frontDeskNotesTab}
              notesDot={hasOpenDraft(notes ?? [])}
              showHomeProgram={canUseExercises}
              homeProgramDot={homeProgramDot}
              onChange={setView}
            />
          )}
          {activeView === 'notes' && frontDeskNotesTab ? (
            <FrontDeskNotesTab
              patientId={patientId}
              therapistName={nameOfTherapist}
              visitDates={visitDates}
              timezone={clinicTimezone(clinic)}
              backTo={effectiveBack}
            />
          ) : activeView === 'notes' ? (
            <PatientNotesTab
              patientId={patientId}
              notes={notes ?? []}
              therapistName={nameOfTherapist}
              needsNoteVisitIds={missingNotes.recentIds}
              olderNeedsNoteVisitIds={missingNotes.olderIds}
              visitDates={visitDates}
              timezone={clinicTimezone(clinic)}
              canWriteNotes={canViewClinicalNotes && visitRows.length > 0}
              noteAction={noteAction}
              backTo={backTo}
              effectiveBack={effectiveBack}
              sessionLogEnrollmentId={
                visitRows.length > 0 && hasSessionNotes && canPrintNotes ? sessionNotesEnrollmentId : null
              }
              printLocked={visitRows.length > 0 && hasSessionNotes && Boolean(sessionNotesEnrollmentId) && !canPrintNotes}
            />
          ) : activeView === 'home-program' ? (
            <HomeProgramTab patientId={patientId} />
          ) : activeView === 'invoices' ? (
            <section className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--border)] px-4 py-2.5 text-xs text-[var(--muted)]" data-testid="invoices-totals-bar">
                <span>
                  Billed <strong className="font-num text-[var(--ink)]">{formatAmount(billingSummary.totalBilled)}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Collected <strong className="font-num text-[var(--teal-strong)]">{formatAmount(billingSummary.totalCollected)}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Outstanding{' '}
                  <strong className={`font-num ${billingSummary.outstandingBalance > 0 ? 'text-[var(--rust)]' : 'text-[var(--ink)]'}`}>
                    {formatAmount(billingSummary.outstandingBalance)}
                  </strong>
                </span>
              </div>
              <PatientInvoicesList
                invoices={patientInvoices}
                statusByInvoiceId={statusByInvoiceId}
                recordedByInvoiceId={recordedByInvoiceId}
                supersededInvoiceIds={supersededInvoiceIds}
                visitIdByInvoiceId={visitIdByInvoiceId}
                patientId={patientId}
                canCollect={canCollectPayment}
                onTakePayment={setTakingInvoicePayment}
                onRemind={(inv, remainingPaise) =>
                  remindToPay({ clinic, invoice: inv, remainingPaise, phone: patient?.phone ?? inv.patientSnapshot?.phone })
                }
              />
            </section>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <SectionLabel>Visit history</SectionLabel>
                {visitRows.length > 0 && (
                  <label className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
                    <input
                      type="checkbox"
                      checked={hideZeroBilled}
                      onChange={(e) => setHideZeroBilled(e.target.checked)}
                    />
                    Hide {currencySymbol()}0 visits (package sessions)
                  </label>
                )}
              </div>
              {selectableIds.size > 0 && (
                <div ref={selectMenuRef} className="relative inline-block">
                  <Button
                    type="button"
                    className={linkChip}
                    aria-haspopup="menu"
                    aria-expanded={selectMenuOpen}
                    onClick={() => setSelectMenuOpen((o) => !o)}
                  >
                    Select unbilled ▾
                  </Button>
                  {selectMenuOpen && (
                    <div
                      role="menu"
                      aria-label="Select unbilled visits"
                      className="absolute left-0 top-full z-20 mt-1 min-w-[160px] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] py-1 shadow-lg"
                    >
                      {(
                        [
                          ['all', 'All unbilled'],
                          ['this_month', 'This month'],
                          ['last_month', 'Last month'],
                        ] as [BillingRange, string][]
                      ).map(([range, label]) => (
                        <Button
                          key={range}
                          type="button"
                          role="menuitem"
                          className="flex min-h-9 w-full items-center px-3 text-left text-xs font-medium text-[var(--ink)] hover:bg-[var(--paper)]"
                          onClick={() => {
                            setSelectedVisitIds(
                              new Set(
                                unbilledInRange(
                                  selectableVisits,
                                  { canBill, canCollect: canCollectPayment },
                                  range,
                                  toLocalDateStr(new Date())
                                )
                              )
                            );
                            setSelectMenuOpen(false);
                          }}
                        >
                          {label}
                        </Button>
                      ))}
                      {selectedVisitIds.size > 0 && (
                        <Button
                          type="button"
                          role="menuitem"
                          className="flex min-h-9 w-full items-center border-t border-[var(--border)] px-3 text-left text-xs font-medium text-[var(--muted)] hover:bg-[var(--paper)]"
                          onClick={() => {
                            setSelectedVisitIds(new Set());
                            setSelectMenuOpen(false);
                          }}
                        >
                          Clear
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              )}
              <section className="divide-y divide-[var(--border)] rounded-[10px] border border-[var(--border)] bg-[var(--surface)]">
                {selectedRows.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--teal-light)] px-4 py-2.5">
                    <span className="text-sm font-medium text-[var(--teal)]">
                      {selectedRows.length} selected · {formatAmount(canBill ? selectedBillPaise : selectedDuePaise)}
                    </span>
                    <button
                      type="button"
                      className={pillSmPrimary}
                      disabled={canBill && selectedBillPaise <= 0}
                      title={canBill && selectedBillPaise <= 0 ? 'These visits have no charge to bill' : undefined}
                      onClick={startBulkAction}
                    >
                      {canBill ? 'Issue invoice / collect' : `Collect ${formatAmount(selectedDuePaise)}`}
                    </button>
                    {canBill && selectedBillPaise <= 0 && (
                      <span className="text-xs text-[var(--muted)]">These visits have no charge to bill</span>
                    )}
                  </div>
                )}
                {visitRows.length === 0 && assistedDisplayRows.length === 0 ? (
                  <div className="p-8 text-center">
                    <p className="text-sm text-[var(--muted)]">No visits recorded yet.</p>
                    <div className="mt-3">
                      <Link to="/visits/new" search={{ patientId }} className={`${btnPrimary} inline-flex items-center justify-center`}>
                        Record first visit
                      </Link>
                    </div>
                  </div>
                ) : visibleVisitCardRows.length === 0 && assistedDisplayRows.length === 0 ? (
                  <p className="p-4 text-sm text-[var(--muted)]">
                    All visits are {currencySymbol()}0 (package sessions) — uncheck "Hide {currencySymbol()}0 visits" to see them.
                  </p>
                ) : (
                  <div className="p-5 space-y-4">
                    <ResponsiveVisitList
                      rows={visitsPaged.visible}
                      assistedRows={visitsPaged.page === visitsPaged.pageCount ? assistedDisplayRows : []}
                      assistedPlacement="after"
                      showDate={true}
                      showPatient={false}
                      columnRole={isFrontDesk || !canViewClinicalNotes ? 'front_desk' : 'clinical'}
                      onInvoice={(row) =>
                        setInvoicing({
                          visitId: row.visitId,
                          patientId: row.patientId,
                          patientLabel: row.patientName,
                          serviceLabel: row.serviceName,
                          isPackage: row.packageTotal != null,
                          alreadyCollected: row.paymentState === 'collected_no_receipt',
                        })
                      }
                      onTakePayment={(row) => {
                        const v = visitById.get(row.visitId);
                        if (inDepartment(department, v)) {
                          setTakingPayment(row);
                        }
                      }}
                      onEditPatient={(row) => setEditPatientId(row.patientId)}
                      onDelete={(row) => handleVisitDelete(row.visitId)}
                      canInvoice={canBill && ipCanBill}
                      canCollect={canCollectPayment}
                      selection={{
                        selectedIds: selectedVisitIds,
                        onToggle: toggleVisitSelection,
                        isSelectable: isSelectableRow,
                      }}
                      backTo={backTo}
                    />
                    <Pager list={visitsPaged} noun="visits" />
                  </div>
                )}
              </section>
            </>
          )}
      </div>

      {invoicing && (
        <IssueInvoiceDialog
          clinicId={clinic.id}
          target={invoicing}
          onClose={() => setInvoicing(null)}
          returnTo="/patients"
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

      {takingInvoicePayment && (
        <TakePaymentDialog
          clinicId={clinic.id}
          visitId={visitIdByInvoiceId.get(takingInvoicePayment.id) ?? ''}
          invoiceId={takingInvoicePayment.id}
          amountPaise={takingInvoicePayment.totalPaise}
          visitDate={toLocalDateStr(new Date())}
          patientLabel={takingInvoicePayment.patientSnapshot.name}
          mrno={takingInvoicePayment.patientSnapshot.mrno}
          patientId={patientId}
          onClose={() => setTakingInvoicePayment(null)}
        />
      )}

      {bulkCollecting && (
        <BulkCollectDialog
          clinicId={clinic.id}
          patientLabel={patient?.name ?? ''}
          rows={(bulkCollectAll ? outstandingVisitRows : selectedRows).map((r) => ({
            visitId: r.visitId,
            duePaise: visitDuePaise(r.paymentState, r.billPaise, r.collectedPaise),
          }))}
          onClose={() => {
            setBulkCollecting(false);
            setBulkCollectAll(false);
          }}
        />
      )}

      {patient && (
        <EditPatientModal
          patient={patient}
          open={editOpen}
          onClose={() => setEditOpen(false)}
          onSave={() => {
            setEditOpen(false);
          }}
        />
      )}

      {editPatientId && editPatient && (
        <EditPatientModal
          patient={editPatient}
          open={true}
          onClose={() => setEditPatientId(null)}
          onSave={() => {
            setEditPatientId(null);
          }}
        />
      )}

      {viewingAdvances && patient && (
        <PaymentsSheet of={{ patientId }} patientName={patient.name} onClose={() => setViewingAdvances(false)} />
      )}
      {recordingAdvance && patient && (
        <RecordAdvanceDialog
          clinicId={clinic.id}
          patientId={patientId}
          patientLabel={patient.name}
          backTo={backTo}
          onClose={() => setRecordingAdvance(false)}
        />
      )}

      {bookingOpen && (
        <BookSlotSheet
          isOpen={bookingOpen}
          onClose={() => setBookingOpen(false)}
          appointments={allAppointments ?? []}
          prefilledPatientId={patientId}
          prefilledPatientName={patient.name}
          prefilledPatientPhone={patient.phone ?? undefined}
          prefilledTherapistId={latestTherapistId ?? myTherapistId ?? undefined}
        />
      )}

      {admitOpen && (
        <AdmissionSheet
          open={admitOpen}
          onClose={() => setAdmitOpen(false)}
          patient={patient}
          onSaved={() => setDepartment('ward')}
        />
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-0.5 text-hint font-bold uppercase tracking-wider text-[var(--muted)]/80">
      {children}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
