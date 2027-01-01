import { lazy } from 'react';
import { createRootRoute, createRoute, createRouter, redirect } from '@tanstack/react-router';
import { Shell } from './Shell';
import { WorkspacePage } from '@/features/workspace/WorkspacePage';
import {
  trendsPrintSearch,
  validateInsightsSearch,
} from '@/features/reports/insightsTrendPeriod';
import { parseSettingsSearch, type SettingsSearch } from '@/features/settings/sections';
import { validateHepSearch } from '@/features/hep/hepSearch';
import { ADMIN_TABS, type AdminTab } from '@/features/platformAdmin/tabs';
import { RouterErrorFallback } from './ErrorBoundary';

// Code-split every route except the default post-login landing page
// (Workspace) — that one stays eager so the most common path pays no extra
// chunk fetch. Everything else (ledger, insights, print pages, the Excel
// import UI, settings) only loads when actually visited.
const NewVisitPage = lazy(() =>
  import('@/features/visits/NewVisitPage').then((m) => ({ default: m.NewVisitPage }))
);
const HepPage = lazy(() =>
  import('@/features/hep/HepPage').then((m) => ({ default: m.HepPage }))
);
const SetupPage = lazy(() =>
  import('@/features/setup/SetupPage').then((m) => ({ default: m.SetupPage }))
);
const LedgerPage = lazy(() =>
  import('@/features/visits/LedgerPage').then((m) => ({ default: m.LedgerPage }))
);
const PatientProfilePage = lazy(() =>
  import('@/features/patients/PatientProfilePage').then((m) => ({ default: m.PatientProfilePage }))
);
const SessionNoteBatchPage = lazy(() =>
  import('@/features/patients/SessionNoteBatchPage').then((m) => ({
    default: m.SessionNoteBatchPage,
  }))
);
const NoteEditorDispatch = lazy(() =>
  import('@/features/patients/NoteEditorDispatch').then((m) => ({ default: m.NoteEditorDispatch }))
);
const SessionLogPrintPage = lazy(() =>
  import('@/features/patients/SessionLogPrintPage').then((m) => ({
    default: m.SessionLogPrintPage,
  }))
);
const InsurerPacketPage = lazy(() =>
  import('@/features/patients/InsurerPacketPage').then((m) => ({
    default: m.InsurerPacketPage,
  }))
);
const MyLeavePage = lazy(() => import('@/features/leave/MyLeavePage').then((m) => ({ default: m.MyLeavePage })));
const TeamPage = lazy(() => import('@/features/team/TeamPage').then((m) => ({ default: m.TeamPage })));
const PersonRoutePage = lazy(() => import('@/features/team/PersonRoutePage').then((m) => ({ default: m.PersonRoutePage })));
const MyPayPage = lazy(() => import('@/features/me/MyPayPage').then((m) => ({ default: m.MyPayPage })));
const PayslipPrintPage = lazy(() =>
  import('@/features/reports/PayslipPrintPage').then((m) => ({ default: m.PayslipPrintPage }))
);
const MonthlyLedgerPrintPage = lazy(() =>
  import('@/features/reports/MonthlyLedgerPrintPage').then((m) => ({
    default: m.MonthlyLedgerPrintPage,
  }))
);
const TrendsReviewPrintPage = lazy(() =>
  import('@/features/reports/TrendsReviewPrintPage').then((m) => ({
    default: m.TrendsReviewPrintPage,
  }))
);
const HospitalSlipPrintPage = lazy(() =>
  import('@/features/invoices/HospitalSlipPrintPage').then((m) => ({ default: m.HospitalSlipPrintPage }))
);
const InvoicePrintPage = lazy(() =>
  import('@/features/invoices/InvoicePrintPage').then((m) => ({ default: m.InvoicePrintPage }))
);
const AdvanceReceiptPrintPage = lazy(() =>
  import('@/features/invoices/AdvanceReceiptPrintPage').then((m) => ({
    default: m.AdvanceReceiptPrintPage,
  }))
);
const NotePrintPage = lazy(() =>
  import('@/features/patients/NotePrintPage').then((m) => ({ default: m.NotePrintPage }))
);
const SportsReportPrintPage = lazy(() =>
  import('@/features/patients/SportsReportPrintPage').then((m) => ({ default: m.SportsReportPrintPage }))
);
const PatientSummaryPrintPage = lazy(() =>
  import('@/features/patients/PatientSummaryPrintPage').then((m) => ({ default: m.PatientSummaryPrintPage }))
);
const SettingsPage = lazy(() =>
  import('@/features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const ImportVisitsPage = lazy(() =>
  import('@/features/import/ImportVisitsPage').then((m) => ({ default: m.ImportVisitsPage }))
);
const ReportsPage = lazy(() =>
  import('@/features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage }))
);
const MorePage = lazy(() =>
  import('@/features/more/MorePage').then((m) => ({ default: m.MorePage }))
);
const ResetPasswordPage = lazy(() =>
  import('@/features/auth/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage }))
);
const TherapistProfileOnboardingPage = lazy(() =>
  import('@/features/onboarding/TherapistProfileOnboardingPage').then((m) => ({
    default: m.TherapistProfileOnboardingPage,
  }))
);
const FeedbackFormPage = lazy(() =>
  import('@/features/publicFeedback/FeedbackFormPage').then((m) => ({
    default: m.FeedbackFormPage,
  }))
);
const PublicHepPage = lazy(() =>
  import('@/features/publicHep/PublicHepPage').then((m) => ({
    default: m.PublicHepPage,
  })),
);
const PlatformAdminPage = lazy(() =>
  import('@/features/platformAdmin/PlatformAdminPage').then((m) => ({ default: m.PlatformAdminPage }))
);
const UnsubscribePage = lazy(() => import('@/features/publicNews/UnsubscribePage').then((m) => ({ default: m.UnsubscribePage })));
const SharedBillPage = lazy(() =>
  import('@/features/publicBill/SharedBillPage').then((m) => ({ default: m.SharedBillPage }))
);
const PlanPaymentPage = lazy(() =>
  import('@/features/publicPayment/PlanPaymentPage').then((m) => ({ default: m.PlanPaymentPage }))
);
const BookingFormPage = lazy(() =>
  import('@/features/publicBooking/BookingFormPage').then((m) => ({
    default: m.BookingFormPage,
  }))
);
const EnquiriesPage = lazy(() =>
  import('@/features/enquiries/EnquiriesPage').then((m) => ({ default: m.EnquiriesPage }))
);
const SchedulePage = lazy(() =>
  import('@/features/schedule/SchedulePage').then((m) => ({ default: m.SchedulePage }))
);

const rootRoute = createRootRoute({ component: Shell });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/workspace' });
  },
});

// A therapist's own locked pay months (`list_my_pay`).
const myPayRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/my-pay',
  component: MyPayPage,
});

// Leave: a person's own requests, and the admin/manager view of everyone's.
const myLeaveRoute = createRoute({ getParentRoute: () => rootRoute, path: '/my-leave', component: MyLeavePage });
// Team: one page for the clinic's people (Today, People, Hours, Leave). The old /team-leave link opens its Leave tab.
const teamRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/team',
  validateSearch: (search: Record<string, unknown>): { tab?: string; filter?: string; fromSetup?: boolean; approvals?: boolean; card?: 'rules' } => ({
    tab: typeof search.tab === 'string' ? search.tab : undefined,
    filter: typeof search.filter === 'string' && search.filter ? search.filter : undefined,
    fromSetup: search.fromSetup === true || search.fromSetup === 'true' ? true : undefined,
    // Opens the Approvals list on arrival (the Schedule's "shift requests pending" link).
    approvals: search.approvals === true || search.approvals === 'true' ? true : undefined,
    // Opens the leave and attendance rules on Attendance (Settings › Modules, Settings search).
    card: search.card === 'rules' ? 'rules' : undefined,
  }),
  component: function TeamRouteComponent() {
    const { tab, filter, fromSetup, approvals, card } = teamRoute.useSearch();
    const navigate = teamRoute.useNavigate();
    return (
      <TeamPage
        openApprovals={approvals}
        openRules={card === 'rules'}
        onRulesOpened={() => void navigate({ search: (prev) => ({ ...prev, card: undefined }), replace: true })}
        onApprovalsClosed={() => void navigate({ search: (prev) => ({ ...prev, approvals: undefined }), replace: true })}
        tab={tab}
        filter={filter}
        fromSetup={fromSetup}
        onTabChange={(next) => void navigate({ search: (prev) => ({ tab: next, ...(prev.fromSetup ? { fromSetup: true } : {}) }), replace: true })}
        onFilterChange={(next) => void navigate({ search: (prev) => ({ ...prev, filter: next === 'all' ? undefined : next }), replace: true })}
      />
    );
  },
});
// A person's page: three routes, by which roster the person is on (therapist, then staff, then login-only).
const validatePersonSearch = (search: Record<string, unknown>): { filter?: string; invite?: boolean } => ({
  filter: typeof search.filter === 'string' && search.filter ? search.filter : undefined,
  invite: search.invite === true || search.invite === 'true' ? true : undefined,
});
const teamTherapistRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/team/therapists/$id',
  validateSearch: validatePersonSearch,
  component: function TeamTherapistRouteComponent() {
    const { id } = teamTherapistRoute.useParams();
    const { filter, invite } = teamTherapistRoute.useSearch();
    return <PersonRoutePage kind="therapist" id={id} filter={filter} invite={invite} />;
  },
});
const teamStaffRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/team/staff/$id',
  validateSearch: validatePersonSearch,
  component: function TeamStaffRouteComponent() {
    const { id } = teamStaffRoute.useParams();
    const { filter } = teamStaffRoute.useSearch();
    return <PersonRoutePage kind="staff" id={id} filter={filter} />;
  },
});
const teamLoginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/team/logins/$userId',
  validateSearch: validatePersonSearch,
  component: function TeamLoginRouteComponent() {
    const { userId } = teamLoginRoute.useParams();
    const { filter } = teamLoginRoute.useSearch();
    return <PersonRoutePage kind="login" id={userId} filter={filter} />;
  },
});
const teamLeaveRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/team-leave',
  beforeLoad: () => {
    throw redirect({ to: '/team', search: { tab: 'leave' } });
  },
});

const workspaceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/workspace',
  component: WorkspacePage,
});

export const LEDGER_TABS = ['visits', 'patients', 'invoices', 'daybook', 'credits'] as const;
export type LedgerTab = (typeof LEDGER_TABS)[number];

const ledgerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/ledger',
  validateSearch: (
    search: Record<string, unknown>
  ): {
    patientId?: string;
    tab?: (typeof LEDGER_TABS)[number];
    filter?: 'not_collected' | 'not_documented';
    year?: number;
    month?: number;
    therapist?: string;
    bill?: 1;
  } => {
    const year = Number(search.year);
    const month = Number(search.month);
    return {
      ...(typeof search.patientId === 'string' ? { patientId: search.patientId } : {}),
      // Landing straight on the unpaid visits (Workspace's Dues tile; the monthly statement adds year + month).
      ...(search.filter === 'not_collected' ? { filter: 'not_collected' as const } : {}),
      // Landing on visits that still need a note (the Workspace pending-notes sheet's "+N older").
      ...(search.filter === 'not_documented' ? { filter: 'not_documented' as const } : {}),
      ...(LEDGER_TABS.includes(search.tab as (typeof LEDGER_TABS)[number])
        ? { tab: search.tab as (typeof LEDGER_TABS)[number] }
        : {}),
      ...(Number.isInteger(year) && year >= 2000 && year <= 2100 ? { year } : {}),
      ...(Number.isInteger(month) && month >= 1 && month <= 12 ? { month } : {}),
      ...(typeof search.therapist === 'string' && search.therapist ? { therapist: search.therapist } : {}),
      ...(search.bill === 1 || search.bill === '1' || search.bill === true ? { bill: 1 as const } : {}),
    };
  },
  component: LedgerPage,
});

// Permanent redirect, not a 404 — preserves patientId for existing
// bookmarks/shared links pointing at the old path.
const archiveRedirectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/archive',
  validateSearch: (search: Record<string, unknown>): { patientId?: string } =>
    typeof search.patientId === 'string' ? { patientId: search.patientId } : {},
  beforeLoad: ({ search }) => {
    throw redirect({ to: '/ledger', search });
  },
});

// Where Log visit's Done / Cancel returns to. Without it, a visit opened for
// a known patient (an appointment's Complete visit) landed on that patient's
// profile even when it was started from Workspace or Schedule.
const NEW_VISIT_BACK_TARGETS = ['/workspace', '/schedule', '/ledger', '/patients'] as const;
export type NewVisitBackTarget = (typeof NEW_VISIT_BACK_TARGETS)[number];

const newVisitRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/visits/new',
  validateSearch: (
    search: Record<string, unknown>
  ): {
    repeatVisitId?: string;
    newPatient?: string;
    patientId?: string;
    prefillName?: string;
    prefillPhone?: string;
    appointmentId?: string;
    /** Log a session on this inpatient stay (the ward-rounds card). */
    admissionId?: string;
    from?: NewVisitBackTarget;
    /** Opened from the "Finish setting up" card to show a one-line first-visit tip. */
    fromSetup?: boolean;
  } => ({
    ...(typeof search.repeatVisitId === 'string' ? { repeatVisitId: search.repeatVisitId } : {}),
    ...(typeof search.newPatient === 'string' ? { newPatient: search.newPatient } : {}),
    ...(typeof search.patientId === 'string' ? { patientId: search.patientId } : {}),
    ...(typeof search.prefillName === 'string' ? { prefillName: search.prefillName } : {}),
    ...(typeof search.prefillPhone === 'string' ? { prefillPhone: search.prefillPhone } : {}),
    ...(typeof search.appointmentId === 'string' ? { appointmentId: search.appointmentId } : {}),
    ...(typeof search.admissionId === 'string' ? { admissionId: search.admissionId } : {}),
    ...(NEW_VISIT_BACK_TARGETS.includes(search.from as NewVisitBackTarget)
      ? { from: search.from as NewVisitBackTarget }
      : {}),
    ...(search.fromSetup === true || search.fromSetup === 'true' || search.fromSetup === '1'
      ? { fromSetup: true }
      : {}),
  }),
  component: NewVisitPage,
});

// Patients moved fully under Ledger as a sub-view — redirect rather than
// 404, preserving bookmarks/external links.
const patientsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/patients',
  beforeLoad: () => {
    throw redirect({ to: '/ledger', search: { tab: 'patients' } });
  },
});

const PATIENT_PROFILE_BACK_TARGETS = ['/patients', '/workspace', '/ledger', '/schedule'] as const;
export type PatientProfileBackTarget = (typeof PATIENT_PROFILE_BACK_TARGETS)[number];

export type PatientsBackResult =
  | { to: '/ledger'; search: { tab: 'patients' } }
  | { to: '/ledger'; search?: undefined }
  | { to: '/workspace'; search?: undefined }
  | { to: '/schedule'; search?: undefined };

/** Maps a `from` return target to a route destination, keeping `/patients` alias pointing to `/ledger?tab=patients`. */
export function patientsBackLink(from?: string): PatientsBackResult {
  if (!from || from === '/patients') {
    return { to: '/ledger', search: { tab: 'patients' } };
  }
  if (from === '/ledger') {
    return { to: '/ledger' };
  }
  if (from === '/schedule') {
    return { to: '/schedule' };
  }
  return { to: '/workspace' };
}

const patientProfileRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/patients/$patientId',
  // Where "← Back" should return to — set by whichever screen linked here
  // (Patients list, Workspace, Ledger) so it doesn't always land on one
  // fixed page regardless of where the visitor came from.
  validateSearch: (search: Record<string, unknown>): { from?: PatientProfileBackTarget; view?: 'invoices' | 'home-program' | 'notes' } => ({
    ...(PATIENT_PROFILE_BACK_TARGETS.includes(search.from as PatientProfileBackTarget)
      ? { from: search.from as PatientProfileBackTarget }
      : {}),
    // 'invoices' opens the Invoices tab, 'home-program' the Home program tab and 'notes' the Notes tab (clinical staff); anything else is the Visits tab.
    ...(search.view === 'invoices' ? { view: 'invoices' as const } : search.view === 'home-program' ? { view: 'home-program' as const } : search.view === 'notes' ? { view: 'notes' as const } : {}),
  }),
  component: PatientProfilePage,
});

// Same "← Back" context-carrying as the patient profile route itself, one
// hop further out: a note/print screen is always reached via the patient
// profile, so it needs to forward the same `from` the profile got, or the
// profile's own "← Back" link has nothing to return to once the user comes
// back from the note and clicks it again — falling back to the bare
// patient list instead of wherever they actually started (Ledger,
// Workspace, Patients).
const validateFromSearch = (
  search: Record<string, unknown>
): { from?: PatientProfileBackTarget } =>
  PATIENT_PROFILE_BACK_TARGETS.includes(search.from as PatientProfileBackTarget)
    ? { from: search.from as PatientProfileBackTarget }
    : {};

// Shared by both note routes: `visitId` (only meaningful as "add a note for
// this specific visit") survives the redirect from "start a new note" to an
// already-open draft (NoteEditorPage.tsx re-navigates to noteEditorRoute in
// that case, carrying it along), so noteEditorRoute needs to accept it too,
// not just newNoteRoute.
const validateNoteSearch = (
  search: Record<string, unknown>
): { visitId?: string; appointmentId?: string; from?: PatientProfileBackTarget } => ({
  ...(typeof search.visitId === 'string' ? { visitId: search.visitId } : {}),
  ...(typeof search.appointmentId === 'string' ? { appointmentId: search.appointmentId } : {}),
  ...validateFromSearch(search),
});

// The one place a note is written. The three addresses below are its children, so that when the first save turns
// /notes/new into /notes/<id> the open editor stays as it is (an open form or a half-typed line is not lost). Which
// editor shows, and when a fresh one is needed, is decided in NoteEditorDispatch.tsx.
const noteEditorLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'note-editor',
  validateSearch: validateNoteSearch,
  component: NoteEditorDispatch,
});

const newNoteRoute = createRoute({
  getParentRoute: () => noteEditorLayoutRoute,
  path: '/patients/$patientId/notes/new',
});

// The light per-visit SOAP note's own entry point — a distinct path rather
// than a query param on /notes/new, since the two "new note" callers
// already differ (one always carries visitId, the other doesn't).
const newSessionNoteRoute = createRoute({
  getParentRoute: () => noteEditorLayoutRoute,
  path: '/patients/$patientId/notes/new-session',
});

// Batch/sequential session-note editing (Billing & Notes Rebuild Phase 3)
// — a caller (Patient Profile's "Write session notes") resolves the queue
// of visits needing a note once and carries it here as `visitIds`, so the
// queue survives a refresh instead of being re-derived from route state.
const validateSessionBatchSearch = (
  search: Record<string, unknown>
): { visitIds: string[] } & { from?: PatientProfileBackTarget } => ({
  visitIds: Array.isArray(search.visitIds)
    ? search.visitIds.filter((v): v is string => typeof v === 'string')
    : [],
  ...validateFromSearch(search),
});

const sessionNoteBatchRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/patients/$patientId/notes/session-batch',
  validateSearch: validateSessionBatchSearch,
  component: SessionNoteBatchPage,
});

// Dispatches to the heavy or light editor based on the note's own
// noteMode — see NoteEditorDispatch.tsx.
const noteEditorRoute = createRoute({
  getParentRoute: () => noteEditorLayoutRoute,
  path: '/patients/$patientId/notes/$noteId',
});

const validateNotePrintSearch = (
  search: Record<string, unknown>
): { from?: PatientProfileBackTarget; returnToNote?: '1' } => ({
  ...validateFromSearch(search),
  ...(search.returnToNote === '1' ? { returnToNote: '1' as const } : {}),
});

const notePrintRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/patients/$patientId/notes/$noteId/print',
  validateSearch: validateNotePrintSearch,
  component: NotePrintPage,
});

// The patient's Visit Summary for one assessment (print / save as PDF).
const patientSummaryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/patients/$patientId/notes/$noteId/summary',
  validateSearch: validateNotePrintSearch,
  component: PatientSummaryPrintPage,
});

// The ACL phase report for one completed assessment (one clinical page; print / save as PDF).
const sportsReportRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/patients/$patientId/notes/$noteId/acl-report',
  validateSearch: (search: Record<string, unknown>): { from?: PatientProfileBackTarget } => validateFromSearch(search),
  component: SportsReportPrintPage,
});

// Multi-visit session log (C6) — one enrollment's completed session notes,
// the only print surface for session-note content.
const sessionLogPrintRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/patients/$patientId/session-log/$enrollmentId',
  validateSearch: validateFromSearch,
  component: SessionLogPrintPage,
});

// Insurer packet (C7) — assessment + session log + read-only invoice(s)
// composed in one print job for this enrollment.
const insurerPacketRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/patients/$patientId/insurer-packet/$enrollmentId',
  validateSearch: validateFromSearch,
  component: InsurerPacketPage,
});

// Advance receipt (Billing & Notes Rebuild Phase 1, 1.6) — always reached
// from Patient Profile, same back-target carrying as the note print routes.
const advanceReceiptPrintRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/patients/$patientId/advances/$advanceId/print',
  validateSearch: validateFromSearch,
  component: AdvanceReceiptPrintPage,
});

// The monthly statement lives under the Reports nav tab (/insights), not
// Ledger — see ReportsPage.tsx. This standalone route becomes a redirect
// rather than a hard delete-to-404: nothing in the app links here anymore,
// but an external bookmark or shared link might, and there's no way to be
// certain none exist.
const monthlyPrintSearch = (search: Record<string, unknown>): { year: number; month: number } => ({
  year: Number(search.year) || new Date().getFullYear(),
  month: Number(search.month) || new Date().getMonth() + 1,
});

// Monthly statement PDF/print view — lives under /insights (Reports nav) so
// TanStack Router <Link> doesn't resolve /reports/print through the /reports
// bookmark redirect (which sent Export as PDF back to Trends).
const insightsPrintRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/insights/print',
  validateSearch: monthlyPrintSearch,
  component: MonthlyLedgerPrintPage,
});

// Same search shape and parent nav (/insights, Reports) as the ledger print
// route above — a second, separate print view rather than a mode on the
// same page, since the two share nothing but the month/year picker.
const trendsPrintRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/insights/trends-print',
  validateSearch: trendsPrintSearch,
  component: TrendsReviewPrintPage,
});

// Payslips for a locked month (one therapist, or every therapist with `therapistId` left out).
const payslipPrintRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/insights/payslip-print',
  validateSearch: (search: Record<string, unknown>): { year: number; month: number; therapistId?: string } => ({
    ...monthlyPrintSearch(search),
    ...(typeof search.therapistId === 'string' && search.therapistId ? { therapistId: search.therapistId } : {}),
  }),
  component: PayslipPrintPage,
});

const performancePrintRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/insights/performance-print',
  validateSearch: monthlyPrintSearch,
  beforeLoad: ({ search }) => {
    const s = trendsPrintSearch(search as Record<string, unknown>);
    throw redirect({ to: '/insights/trends-print', search: s });
  },
});

const reportsRedirectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reports',
  beforeLoad: () => {
    throw redirect({ to: '/insights', search: { tab: 'monthly' } });
  },
});

const reportsPrintRedirectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reports/print',
  validateSearch: monthlyPrintSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: '/insights/print', search });
  },
});

const INVOICE_PRINT_BACK_TARGETS = ['/ledger', '/workspace', '/schedule', '/patients', '/visits/new'] as const;
export type InvoicePrintBackTarget = (typeof INVOICE_PRINT_BACK_TARGETS)[number];

const invoicePrintRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/invoices/$invoiceId/print',
  // Same "← Back" context-carrying as the patient profile route — this
  // print page is reachable from both Ledger and Workspace. `tab` additionally
  // carries which Ledger sub-tab to return to (only 'invoices' is meaningful
  // here — 'visits' is Ledger's default, so absence already means that).
  validateSearch: (
    search: Record<string, unknown>
  ): { from?: InvoicePrintBackTarget; tab?: 'invoices'; patient?: string } => ({
    ...(INVOICE_PRINT_BACK_TARGETS.includes(search.from as InvoicePrintBackTarget)
      ? { from: search.from as InvoicePrintBackTarget }
      : {}),
    ...(search.tab === 'invoices' ? { tab: 'invoices' as const } : {}),
    // The patient profile the bill was opened from, so Back returns to it.
    ...(typeof search.patient === 'string' && search.patient ? { patient: search.patient } : {}),
  }),
  component: InvoicePrintPage,
});

// The hospital billing slip of an inpatient bill (compact voucher for the hospital counter).
const hospitalSlipRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/invoices/$invoiceId/slip',
  validateSearch: (search: Record<string, unknown>): { from?: InvoicePrintBackTarget; patient?: string } => ({
    ...(INVOICE_PRINT_BACK_TARGETS.includes(search.from as InvoicePrintBackTarget)
      ? { from: search.from as InvoicePrintBackTarget }
      : {}),
    ...(typeof search.patient === 'string' && search.patient ? { patient: search.patient } : {}),
  }),
  component: HospitalSlipPrintPage,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  validateSearch: (search: Record<string, unknown>): SettingsSearch => parseSettingsSearch(search),
  // Team moved to its own page: an old ?tab=team link opens the People or Hours tab.
  beforeLoad: ({ search }) => {
    if (search.team) throw redirect({ to: '/team', search: { tab: search.team } });
  },
  component: SettingsPage,
});

// 'bookings' isn't built yet (later slice) but is accepted here so the tab
// shape doesn't need another route change to add it — SchedulePage just
// doesn't render anything for it today, same as the Bookings tab itself
// showing "coming later" rather than being absent.
const enquiriesRoute = createRoute({ getParentRoute: () => rootRoute, path: '/enquiries', component: EnquiriesPage });

const SCHEDULE_TABS = ['feedback', 'bookings'] as const;
const SCHEDULE_VIEWS = ['schedule', 'requests', 'history'] as const;
const SCHEDULE_MODES = ['day', 'week'] as const;

const scheduleRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/schedule',
  validateSearch: (
    search: Record<string, unknown>
  ): {
    tab?: (typeof SCHEDULE_TABS)[number];
    view?: (typeof SCHEDULE_VIEWS)[number];
    mode?: (typeof SCHEDULE_MODES)[number];
    date?: string;
    therapist?: string;
    /** An appointment to open its details panel on arrival (push notification links). */
    appointment?: string;
  } => ({
    ...(typeof search.tab === 'string' && (SCHEDULE_TABS as readonly string[]).includes(search.tab)
      ? { tab: search.tab as (typeof SCHEDULE_TABS)[number] }
      : {}),
    ...(typeof search.view === 'string' && (SCHEDULE_VIEWS as readonly string[]).includes(search.view)
      ? { view: search.view as (typeof SCHEDULE_VIEWS)[number] }
      : {}),
    ...(typeof search.mode === 'string' && (SCHEDULE_MODES as readonly string[]).includes(search.mode)
      ? { mode: search.mode as (typeof SCHEDULE_MODES)[number] }
      : {}),
    ...(typeof search.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(search.date)
      ? { date: search.date }
      : {}),
    ...(typeof search.therapist === 'string' && search.therapist ? { therapist: search.therapist } : {}),
    ...(typeof search.appointment === 'string' && /^[0-9a-f-]{36}$/i.test(search.appointment) ? { appointment: search.appointment } : {}),
  }),
  component: SchedulePage,
});

const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/setup',
  component: SetupPage,
});

const importVisitsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings/import-visits',
  component: ImportVisitsPage,
});

const importVisitsRedirectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/setup/import-visits',
  beforeLoad: () => {
    throw redirect({ to: '/settings/import-visits' });
  },
});

// Nav label is "Numbers" (renamed from "Reports", earlier "Insights") — path stays /insights
// since /reports is already the monthly-statement redirect above and can't
// be reused. Same rename-only-where-it-matters pattern as LedgerPage/
// SettingsPage: the label people see changed, the URL didn't need to.
const insightsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/insights',
  validateSearch: validateInsightsSearch,
  beforeLoad: ({ search }) => {
    if (search.tab === 'audit') {
      throw redirect({
        to: '/ledger',
        search: {
          tab: 'credits',
          ...(typeof search.year === 'number' ? { year: search.year } : {}),
          ...(typeof search.month === 'number' ? { month: search.month } : {}),
          ...(typeof search.therapist === 'string' && search.therapist ? { therapist: search.therapist } : {}),
          bill: 1,
        },
        replace: true,
      });
    }
  },
  component: ReportsPage,
});

// Invoices moved fully under Ledger as a sub-view — redirect rather than
// delete, since nothing in the app links here anymore but an external
// bookmark or shared link might. Lands on the Visits tab instead if the
// viewer can't bill (LedgerPage.tsx resets an invalid `tab` — same guard
// PR 13 added for invoicingAccess changing mid-session).
const invoicesRedirectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/invoices',
  beforeLoad: () => {
    throw redirect({ to: '/ledger', search: { tab: 'invoices' } });
  },
});

// HEP (home exercise programs). Clinical staff only: HepPage sends front desk back to Workspace.
const hepRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/hep',
  validateSearch: validateHepSearch,
  component: HepPage,
});

const moreRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/more',
  component: MorePage,
});

const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reset-password',
  component: ResetPasswordPage,
});

// The old setup wizard is gone: anything still linking to /onboarding lands on Workspace.
const onboardingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/onboarding',
  beforeLoad: () => {
    throw redirect({ to: '/workspace' });
  },
});

const onboardingProfileRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/onboarding/profile',
  component: TherapistProfileOnboardingPage,
});

// Public, unauthenticated patient feedback link — see Shell.tsx's early
// bypass for this path (renders before the session/clinic gating below).
const feedbackFormRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/f/$token',
  component: FeedbackFormPage,
});

// Public, unauthenticated booking request link — see Shell.tsx's early
// bypass, shared with /f/$token.
const bookingFormRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/book/$clinicSlug',
  component: BookingFormPage,
});

// Public, unauthenticated home-exercise page (link + PIN) — see Shell.tsx's early bypass.
const publicHepRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/p/$token',
  component: PublicHepPage,
});

// Public, unauthenticated: a patient's bill, from the link sent on WhatsApp. See Shell.tsx's early bypass.
const sharedBillRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/b/$token',
  component: SharedBillPage,
});

// Public, unauthenticated: how a clinic pays TheraNet for its plan. See Shell.tsx's early bypass.
const planPaymentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/pay/$requestId',
  component: PlanPaymentPage,
});

// Public: stopping product news from TheraNet, from the link in the email. See Shell.tsx's early bypass.
const unsubscribeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/unsubscribe/$messageId',
  component: UnsubscribePage,
});

// TheraNet's owner only; the server refuses everyone else. Shell shows it without the clinic around it.
const platformAdminRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platform-admin',
  validateSearch: (s: Record<string, unknown>): { clinic?: string; tab?: AdminTab; setup?: 1 } => ({
    ...(typeof s.clinic === 'string' ? { clinic: s.clinic } : {}),
    ...(ADMIN_TABS.includes(s.tab as AdminTab) ? { tab: s.tab as AdminTab } : {}),
    ...(Number(s.setup) === 1 ? { setup: 1 as const } : {}),
  }),
  component: PlatformAdminPage,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  workspaceRoute,
  myPayRoute,
  myLeaveRoute,
  teamRoute,
  teamTherapistRoute,
  teamStaffRoute,
  teamLoginRoute,
  teamLeaveRoute,
  ledgerRoute,
  archiveRedirectRoute,
  newVisitRoute,
  patientsRoute,
  patientProfileRoute,
  noteEditorLayoutRoute.addChildren([newNoteRoute, newSessionNoteRoute, noteEditorRoute]),
  sessionNoteBatchRoute,
  notePrintRoute,
  patientSummaryRoute,
  sportsReportRoute,
  sessionLogPrintRoute,
  insurerPacketRoute,
  advanceReceiptPrintRoute,
  insightsPrintRoute,
  payslipPrintRoute,
  trendsPrintRoute,
  performancePrintRoute,
  reportsRedirectRoute,
  reportsPrintRedirectRoute,
  invoicePrintRoute,
  hospitalSlipRoute,
  invoicesRedirectRoute,
  settingsRoute,
  scheduleRoute,
  enquiriesRoute,
  setupRoute,
  importVisitsRoute,
  importVisitsRedirectRoute,
  insightsRoute,
  hepRoute,
  moreRoute,
  resetPasswordRoute,
  onboardingRoute,
  onboardingProfileRoute,
  feedbackFormRoute,
  bookingFormRoute,
  publicHepRoute,
  planPaymentRoute,
  sharedBillRoute,
  unsubscribeRoute,
  platformAdminRoute,
]);

export const router = createRouter({
  routeTree,
  defaultErrorComponent: RouterErrorFallback,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
