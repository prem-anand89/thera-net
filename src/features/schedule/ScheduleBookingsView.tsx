import { notify } from '@/lib/notify';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useLeaveLookup } from '@/features/leave/useLeaveLookup';
import { BookSlotSheet, type BookedSlot } from '@/components/BookSlotSheet';
import { BookedStrip } from '@/components/schedule/BookedStrip';
import { AwaitingOpenedStrip, useAwaitingOpening, type OpenedSlot } from '@/components/schedule/AwaitingOpenedStrip';
import type { RequestGhost } from '@/components/schedule/RequestGhostBlock';
import { RequestDeclinedStrip, type DeclinedRequest } from '@/components/schedule/RequestDeclinedStrip';
import { MiniCalendarStrip } from '@/components/MiniCalendarStrip';
import { ConfirmDialog, Panel } from '@/components/ui';
import { useClinic } from '@/app/clinicContext';
import { useWorkspaceScope } from '@/app/useWorkspaceScope';
import { useDepartment } from '@/app/DepartmentContext';
import { departmentHours, closedDateAppliesTo } from '@/domain/departmentHours';
import { inDepartment, therapistsInDepartment } from '@/domain/departments';
import { useDialogBehavior } from '@/components/dialogBehavior';
import { toFriendlyMessage } from '@/lib/errors';
import { repos, bookingService } from '@/services';
import {
  addDays,
  addWeeks,
  appointmentMinutes,
  formatMinutes,
  getWeekStart,
  groupClosedRanges,
  isClosedDay,
  localDateTimeToIso,
  minutesToTime,
  patientAttendance,
  workingIntervals,
  minutesLabel,
  minutesOfDay,
  toLocalDateStr,
  weekDays,
  slotHoursStatus,
  displayHoursFor,
  dateForAppointment,
  monthDayState,
  type SlotHoursStatus,
  type ClosedRange,
  dayLoad,
  clockTextMinutes,
  requestedSlotTime,
  firstAvailableSlot,
  clinicIntervals,
  clinicGaps,
} from '@/domain/schedule';
import type { Admission, Appointment, AppointmentRequest, Patient, UUID, WorkingHours } from '@/domain/types';
import { InstallAppBanner } from '@/components/InstallAppBanner';
import { StartVisitSheet } from '@/components/StartVisitSheet';
import { usePermissions } from '@/app/usePermissions';
import { ReminderSheet } from '@/components/schedule/ReminderSheet';
import { WorkingHoursSheet } from '@/components/schedule/WorkingHoursSheet';
import { ShiftRequestSheet } from '@/components/schedule/ShiftRequestSheet';
import { AssignShiftSheet } from '@/components/schedule/AssignShiftSheet';
import { phoneKey } from '@/domain/phoneDigits';
import { awaitingMessage, awaitingWants, bookedAppointmentLabel, bookedNoteFor } from '@/domain/awaiting';
import { clinicCountryCode, clinicTimezone, clinicToday } from '@/domain/clinicRegion';
import { enquiryKind, isAppointmentRequest } from '@/domain/enquiry';
import { RequestsInbox, requestWants } from '@/components/schedule/RequestsInbox';
import { EnquiriesList } from '@/components/schedule/EnquiriesList';
import { useEnquiryActions, useReferralSources } from '@/components/schedule/EnquiryActions';
import { PendingRequestsBar } from '@/components/schedule/PendingRequestsBar';
import { TherapistFilter } from '@/components/schedule/TherapistFilter';
import { HistoryView } from '@/components/schedule/HistoryView';
import { usePatientFlagContext } from '@/components/schedule/usePatientFlagContext';
import { FlagLegend } from '@/components/schedule/BlockFlagBadges';
import { usePatientDirectory } from '@/components/usePatientDirectory';
import { appointmentsOutsideHours } from './hoursConflicts';
import {
  formatThreeDayTitle,
  historyAppointments,
  nextTherapistSearchParam,
  readStoredPhoneView,
  selectedTherapistIds,
  defaultTherapistSelection,
  readStoredTherapists,
  threeDayCountLabel,
  workingTodayIds,
  writeStoredTherapists,
  threeDayDates,
  toggleTherapistSelection,
  writeStoredPhoneView,
  type PhoneView,
} from './schedulePhoneHelpers';
import { useIsPhone } from './useIsPhone';
import { isActiveAppointmentStatus } from '@/domain/appointmentStatus';
import { appointmentReason, patientFlags } from '@/domain/patientFlags';
import { ScheduleTabs, type ScheduleTab } from './ScheduleTabs';
import { NoTherapistsNotice } from './NoTherapistsNotice';
import { AppointmentDetailsPanel } from '@/components/schedule/AppointmentDetailsPanel';
import { ClosedDaysSheet } from '@/components/schedule/ClosedDaysSheet';
import { AddToWaitlistSheet } from '@/components/schedule/AddToWaitlistSheet';
import { FindTimePanel } from '@/components/schedule/FindTimePanel';
import { MiniMonth, ScheduleRail, rangeLabel } from '@/components/schedule/ScheduleRail';
import { TherapistColorSheet } from '@/components/schedule/TherapistColorPicker';
import { ResourceDayGrid, WeekTimeGrid, type GridDragOptions, type GridTherapist, type LoadSummary, type MoveTarget } from '@/components/schedule/TimeGrid';
import { MobileDayGrid, MobileThreeDayGrid } from '@/components/schedule/MobileGrids';
import { ScheduleToolbar } from '@/components/schedule/ScheduleToolbar';
import { PhoneScheduleToolbar, PhoneStatusLine } from '@/components/schedule/PhoneScheduleToolbar';
import { BookFab } from '@/components/schedule/BookFab';
import { ScheduleMenu, type ScheduleMenuItem } from '@/components/schedule/ScheduleMenu';
import { UNASSIGNED_COLOR, therapistColor } from '@/components/schedule/scheduleColors';

type BookingView = 'schedule' | 'requests' | 'history';
type ScheduleMode = 'day' | 'week';
type ScheduleSearch = {
  tab?: 'feedback' | 'bookings';
  view?: BookingView;
  mode?: ScheduleMode;
  date?: string;
  /** Comma-separated therapist ids; empty = everyone. */
  therapist?: string;
  /** Opens this appointment's details on arrival (push notification links). */
  appointment?: string;
};

type SheetState = {
  date?: string;
  time?: string;
  therapistId?: UUID;
  /** Offer only these therapists (free at the tapped time in the multi-therapist week). */
  onlyTherapistIds?: UUID[];
  /** Open with this length selected (the stretch they are free for) instead of the default slot length. */
  lengthMinutes?: number;
  admissionId?: UUID;
  patientId?: UUID;
  requestId?: UUID;
  requestAsked?: string;
  patientName?: string;
  patientPhone?: string;
  requestNotes?: string;
  requestPreferredTimeText?: string;
  /** Snapshot taken when the sheet opens, so a sync mid-edit can't reset it. */
  reschedule?: Appointment;
};

function PickAdmittedPatientDialog({
  isOpen,
  onClose,
  onPick,
  clinicId,
}: {
  isOpen: boolean;
  onClose: () => void;
  onPick: (stay: Admission, patient: Patient) => void;
  clinicId: UUID;
}) {
  const dialogRef = useDialogBehavior<HTMLDivElement>(isOpen, onClose);
  const stays = useLiveQuery(() => (isOpen ? repos.admissions.listOpen(clinicId) : undefined), [clinicId, isOpen]);
  const patients = useLiveQuery(() => (isOpen ? repos.patients.list(clinicId) : undefined), [clinicId, isOpen]);

  if (!isOpen) return null;

  const byPatient = new Map((patients ?? []).map((p) => [p.id, p]));
  const openStays = stays ?? [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="ward-book-title" className="w-full max-w-md rounded-xl bg-[var(--surface)] p-5 shadow-xl">
        <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
          <h2 id="ward-book-title" className="text-base font-semibold text-[var(--ink)]">Book ward rounds</h2>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-[var(--muted)] hover:text-[var(--ink)]" aria-label="Close">
            ✕
          </button>
        </div>
        <div className="mt-3 max-h-80 overflow-y-auto">
          {openStays.length === 0 ? (
            <p className="py-4 text-center text-sm text-[var(--muted)]">
              Nobody is currently admitted. Admit a patient first before booking ward rounds.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {openStays.map((stay) => {
                const patient = byPatient.get(stay.patientId);
                if (!patient) return null;
                return (
                  <li key={stay.id}>
                    <button
                      type="button"
                      onClick={() => onPick(stay, patient)}
                      className="flex w-full items-center justify-between p-3 text-left hover:bg-[var(--paper)]"
                    >
                      <div>
                        <p className="font-medium text-[var(--ink)]">{patient.name}</p>
                        {stay.wardBed && <p className="text-xs text-[var(--muted)]">{stay.wardBed}</p>}
                      </div>
                      <span className="text-xs font-medium text-[var(--teal)]">Select →</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function longDate(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', {
    weekday: 'long', day: 'numeric', month: 'long',
  });
}

/** "Thu, 1 Oct" — the phone toolbar has room for this, not the long form. */
const EMPTY_APPOINTMENTS: Appointment[] = [];

function shortDate(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', {
    weekday: 'short', day: 'numeric', month: 'short',
  });
}

// No display class here: callers pick `inline-flex` or `hidden tab:inline-flex`
// (a shared `inline-flex` used to override `hidden`, showing Reminders on phones).
const tabAction =
  'h-9 items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm font-medium text-[var(--ink)] hover:bg-[var(--paper)]';
const tabPrimary =
  'h-9 items-center rounded-lg bg-[var(--teal)] px-3.5 text-sm font-medium text-white hover:bg-[var(--teal-strong)]';

/** Re-renders every minute so the "now" line and past-slot checks stay current. */
function useNowMinutes() {
  const read = () => {
    const now = new Date();
    return { today: toLocalDateStr(now), minutes: now.getHours() * 60 + now.getMinutes() };
  };
  const [now, setNow] = useState(read);
  useEffect(() => {
    const timer = setInterval(() => setNow(read()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function isTypingTarget(target: EventTarget | null) {
  const element = target as HTMLElement | null;
  return Boolean(element?.closest('input, select, textarea, [contenteditable="true"], [role="dialog"]'));
}

export function ScheduleBookingsView({
  tabs,
}: {
  /** The page's tab row, rendered here so Reminders and + Book sit on its right. */
  tabs: { active: ScheduleTab; showFeedback: boolean; scheduleLabel: string };
}) {
  const clinic = useClinic();
  const navigate = useNavigate();
  const scope = useWorkspaceScope();
  const { canViewClinicalNotes, canManageHr } = usePermissions();
  const search = useSearch({ from: '/schedule' }) as ScheduleSearch;
  const now = useNowMinutes();
  const today = now.today;
  const view = search.view ?? 'schedule';
  const date = search.date ?? today;
  const canManageAll = scope.isClinicWideView;
  const isTherapist = scope.role === 'therapist';
  const myTherapistId = scope.myTherapistId;
  const { department } = useDepartment();
  const deptHours = useMemo(() => departmentHours(clinic, department), [clinic, department]);
  const slotMinutes = deptHours.slotMinutes;
  const stepMinutes = deptHours.startStepMinutes;
  const hours = deptHours.clinicHours;
  const closedWeekdays = deptHours.closedWeekdays;

  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const deptTherapists = useMemo(
    () => therapistsInDepartment(department, therapists ?? []),
    [department, therapists]
  );
  const allAppointments = useLiveQuery(() => repos.appointments.listByClinic(clinic.id), [clinic.id]);
  // OP and Home care share one calendar, except for people who only work in the other one: their appointments
  // stay over there (otherwise they read as "Unassigned"). A link straight to an appointment still opens it.
  const scopedAppointments = useMemo(() => {
    const inDept = new Set(deptTherapists.map((t) => t.id));
    const elsewhere = new Set((therapists ?? []).filter((t) => !inDept.has(t.id)).map((t) => t.id));
    return (allAppointments ?? []).filter((a) => {
      if (department === 'ward') return inDepartment('ward', a);
      if (inDepartment('ward', a)) return false;
      return inDepartment(department, a) || !a.therapistId || !elsewhere.has(a.therapistId) || a.id === search.appointment;
    });
  }, [allAppointments, department, deptTherapists, therapists, search.appointment]);
  const flagContext = usePatientFlagContext(clinic.id, allAppointments ?? EMPTY_APPOINTMENTS);
  const { mrnoFor, patients: directoryPatients } = usePatientDirectory(clinic.id);
  const doNotMessagePhones = useMemo(
    () => new Set(directoryPatients.filter((p) => p.doNotMessage && p.phone).map((p) => phoneKey(p.phone, clinicCountryCode(clinic)))),
    [directoryPatients, clinic]
  );
  const canMessageRequest = (request: AppointmentRequest) => !doNotMessagePhones.has(phoneKey(request.phone, clinicCountryCode(clinic)));
  const reasonFor = useCallback((appointment: Appointment) => appointmentReason(appointment, flagContext)?.text ?? null, [flagContext]);
  const requests = useLiveQuery(
    () => (canManageAll ? repos.appointmentRequests.listByClinic(clinic.id) : undefined),
    [canManageAll, clinic.id]
  );
  const closedDates = useLiveQuery(() => repos.clinicClosedDates.listByClinic(clinic.id), [clinic.id]);
  const leaveFor = useLeaveLookup(clinic.id);
  const leaveNote = (parts: readonly string[]) => (parts.includes('full') ? 'On leave' : parts.length > 0 ? 'Part-day leave' : null);
  const deptClosedDates = useMemo(
    () => (closedDates ?? []).filter((c) => closedDateAppliesTo(c, department)),
    [closedDates, department]
  );
  const shiftAssignments = useLiveQuery(
    () => (canManageAll ? repos.therapistShiftAssignments.listByClinic(clinic.id) : undefined),
    [canManageAll, clinic.id]
  );
  const pendingShiftRequestCount = useMemo(
    () => (shiftAssignments ?? []).filter((a) => a.status === 'pending').length,
    [shiftAssignments]
  );

  // Someone can still be booked here without normally working in this department (a home visit given to an OP
  // therapist). Anyone so booked within a week of the shown date gets their own named column, instead of
  // reading as "Unassigned". Booking pickers still offer `deptTherapists` only.
  const boardTherapists = useMemo(() => {
    const inDept = new Set(deptTherapists.map((t) => t.id));
    const near = new Set(
      scopedAppointments
        .filter((a) => a.status !== 'cancelled' && a.therapistId && Math.abs(Date.parse(dateForAppointment(a)) - Date.parse(date)) <= 7 * 86_400_000)
        .map((a) => a.therapistId as string)
    );
    return [...deptTherapists, ...(therapists ?? []).filter((t) => !inDept.has(t.id) && near.has(t.id))];
  }, [deptTherapists, therapists, scopedAppointments, date]);
  const guestIds = useMemo(() => {
    const inDept = new Set(deptTherapists.map((t) => t.id));
    return new Set(boardTherapists.filter((t) => !inDept.has(t.id)).map((t) => t.id));
  }, [deptTherapists, boardTherapists]);
  const roster = useMemo(
    () =>
      [...boardTherapists]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((therapist) => ({ id: therapist.id, name: therapist.name, active: therapist.active, phone: therapist.phone ?? null, workingHours: therapist.workingHours ?? null, color: therapistColor(therapist.id, therapist.color), photoPath: therapist.photoPath ?? null })),
    [boardTherapists]
  );
  const rosterById = useMemo(() => new Map(roster.map((t) => [t.id, t])), [roster]);
  /** Who can be booked or managed here: the department's own people, without guest columns. */
  const bookableRoster = useMemo(() => roster.filter((t) => !guestIds.has(t.id)), [roster, guestIds]);
  const workingFor = useCallback(
    (therapistId: string, day: string) => workingIntervals(rosterById.get(therapistId)?.workingHours, day, hours, leaveFor(therapistId, day)),
    [rosterById, hours, leaveFor]
  );
  const colorFor = useCallback(
    (appointment: Appointment) =>
      (appointment.therapistId && rosterById.get(appointment.therapistId)?.color) || UNASSIGNED_COLOR,
    [rosterById]
  );
  const therapistNameFor = useCallback(
    (appointment: Appointment) =>
      appointment.therapistId ? rosterById.get(appointment.therapistId)?.name ?? 'Former therapist' : 'Unassigned',
    [rosterById]
  );

  // Admin / front desk with no therapist in the link: their saved selection (else everyone), minus
  // anyone off that day, in Day only. Display-only — it never writes the URL, so there is no history
  // entry. "Show" (or "Show all") lifts it for this session without touching the saved selection.
  const [showOffToday, setShowOffToday] = useState(false);
  const implicitSelection = useMemo(() => {
    if (!canManageAll || isTherapist || search.therapist || (search.mode ?? 'day') !== 'day' || showOffToday) return null;
    const activeIds = roster.filter((t) => t.active !== false).map((t) => t.id);
    const withAppointments = new Set(
      (scopedAppointments)
        .filter((a) => a.status !== 'cancelled' && a.therapistId && dateForAppointment(a) === date)
        .map((a) => a.therapistId as string)
    );
    return defaultTherapistSelection({
      savedIds: readStoredTherapists(clinic.id),
      activeIds,
      workingIds: workingTodayIds(activeIds, (id) => workingFor(id, date).length > 0, withAppointments),
    });
  }, [canManageAll, isTherapist, search.therapist, search.mode, showOffToday, roster, scopedAppointments, date, workingFor, clinic.id]);
  const therapistParam = search.therapist ?? (implicitSelection?.ids.length ? implicitSelection.ids.join(',') : undefined);
  const offTodayCount = implicitSelection?.offCount ?? 0;

  // Selected therapists to display in columns.
  const selectedIds = useMemo(() => {
    return selectedTherapistIds(
      scope.role,
      myTherapistId,
      therapistParam,
      roster.map((t) => t.id)
    );
  }, [scope.role, myTherapistId, therapistParam, roster]);

  // Explicit therapist selection from URL ?therapist= or therapist's own ID (never implicitSelection).
  // Decoupled from the Day grid's column filtering so selecting a date never alters other dates' dots.
  const explicitSelectedIds = useMemo(() => {
    return selectedTherapistIds(
      scope.role,
      myTherapistId,
      search.therapist,
      roster.map((t) => t.id)
    );
  }, [scope.role, myTherapistId, search.therapist, roster]);
  const [showCancelled, setShowCancelled] = useState(false);
  const monthAppointments = useMemo(
    () =>
      scopedAppointments.filter(
        (a) =>
          a.status !== 'cancelled' &&
          (!explicitSelectedIds.length || (a.therapistId !== null && explicitSelectedIds.includes(a.therapistId)))
      ),
    [scopedAppointments, explicitSelectedIds]
  );
  const monthByDate = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const appointment of monthAppointments) {
      const key = dateForAppointment(appointment);
      map.set(key, [...(map.get(key) ?? []), appointment]);
    }
    for (const list of map.values()) list.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
    return map;
  }, [monthAppointments]);
  const monthRoster = useMemo(
    () =>
      explicitSelectedIds.length
        ? roster.filter((t) => explicitSelectedIds.includes(t.id) && t.active !== false)
        : roster.filter((t) => t.active !== false),
    [explicitSelectedIds, roster]
  );
  const historyList = useMemo(
    () => historyAppointments(allAppointments ?? [], scope.role, myTherapistId),
    [allAppointments, scope.role, myTherapistId]
  );
  const visibleAppointments = useMemo(
    () =>
      scopedAppointments.filter(
        (a) =>
          (showCancelled || a.status !== 'cancelled') &&
          (!selectedIds.length || (a.therapistId !== null && selectedIds.includes(a.therapistId)))
      ),
    [scopedAppointments, showCancelled, selectedIds]
  );
  const byDate = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const appointment of visibleAppointments) {
      const key = dateForAppointment(appointment);
      map.set(key, [...(map.get(key) ?? []), appointment]);
    }
    for (const list of map.values()) list.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
    return map;
  }, [visibleAppointments]);
  const dayAppointments = useMemo(() => byDate.get(date) ?? [], [byDate, date]);

  // A guest (see `boardTherapists`) has a Day column only on a day they are booked.
  const visibleRoster = useMemo(
    () =>
      roster.filter((t) => {
        if (selectedIds.length && !selectedIds.includes(t.id)) return false;
        const booked = dayAppointments.some((a) => a.therapistId === t.id);
        if (guestIds.has(t.id)) return booked || search.mode === 'week';
        return t.active !== false || booked;
      }),
    [selectedIds, roster, dayAppointments, guestIds, search.mode]
  );
  const singleTherapist = visibleRoster.length === 1 ? visibleRoster[0] : null;
  // Week view is available for both single-therapist and multi-therapist (matrix) modes.
  const weekAvailable = true;
  const mode = search.mode ?? 'day';
  // Desktop's left panel (month, therapists, requests) steps aside in Week so the day columns get its width.
  const showRail = mode !== 'week';

  // Phone presentation: List · Day · 3-Day. The URL mode is untouched (Day/Week stay for tablet and desktop).
  const isPhone = useIsPhone();
  // 'list' was a separate phone view once; it is now the single-therapist Day (cards), so treat it as Day.
  const [storedPhoneView, setPhoneViewState] = useState<PhoneView>(readStoredPhoneView);
  const phoneView: PhoneView = storedPhoneView === 'list' ? 'day' : storedPhoneView;
  const setPhoneView = useCallback((next: PhoneView) => {
    setPhoneViewState(next);
    writeStoredPhoneView(next);
  }, []);
  const [threeDayPick, setThreeDayPick] = useState<string | null>(null);
  const [holdHintDismissed, setHoldHintDismissed] = useState(() => {
    try {
      return localStorage.getItem('theranet:schedule-phone-hint') === '1';
    } catch {
      return false;
    }
  });
  // Phone Day and 3-Day are always grids (Day with one therapist is one wide column).
  const showPhoneGrid = isPhone;
  const threeDays = useMemo(() => threeDayDates(date), [date]);
  // 3-Day shows one therapist: the one picked in the chip, else the viewer's own, else the first in the
  // current selection. The pick is local (the URL filter is untouched, so Day still shows everyone).
  const threeDayCandidates = roster.filter((t) => t.active !== false);
  const threeDayTherapist =
    threeDayCandidates.find((t) => t.id === threeDayPick) ??
    (isTherapist && myTherapistId ? threeDayCandidates.find((t) => t.id === myTherapistId) : undefined) ??
    visibleRoster[0] ??
    threeDayCandidates[0] ??
    null;
  const threeDayAppointments = useMemo(
    () =>
      scopedAppointments.filter(
        (a) => a.therapistId === threeDayTherapist?.id && (showCancelled || a.status !== 'cancelled') && threeDays.includes(dateForAppointment(a))
      ),
    [scopedAppointments, threeDayTherapist?.id, showCancelled, threeDays]
  );
  const bufferHours = clinic.staffBookingBufferHours ?? 3;
  const therapistHours = useMemo(() => roster.filter((t) => t.active !== false).map((t) => t.workingHours), [roster]);
  const phoneHours = useMemo(() => {
    if (phoneView !== '3day') {
      return displayHoursFor({ clinicHours: hours, appointments: dayAppointments, mode: 'day', date, slotMinutes, bufferHours, therapistHours });
    }
    return displayHoursFor({
      clinicHours: hours,
      appointments: threeDayAppointments,
      mode: 'day',
      date,
      slotMinutes,
      bufferHours,
      therapistHours,
    });
  }, [phoneView, hours, dayAppointments, threeDayAppointments, date, slotMinutes, bufferHours, therapistHours]);

  const displayHours = useMemo(
    () =>
      displayHoursFor({
        clinicHours: hours,
        appointments: mode === 'week' ? visibleAppointments : dayAppointments,
        mode,
        date,
        slotMinutes,
        bufferHours,
        therapistHours,
      }),
    [hours, mode, date, visibleAppointments, dayAppointments, slotMinutes, bufferHours, therapistHours]
  );

  const closedFor = useCallback(
    (day: string) => isClosedDay(day, closedWeekdays, deptClosedDates),
    [closedWeekdays, deptClosedDates]
  );
  const closedToday = closedFor(date);
  // The clinic's midday closure on a date, drawn on the grid even over a therapist whose own hours run through it.
  const closuresFor = useCallback((day: string) => clinicGaps(clinicIntervals(hours, day)), [hours]);
  const dayNow = date === today ? now.minutes : null;
  const closures = useMemo(
    () => groupClosedRanges(deptClosedDates).filter((range) => range.to >= today).slice(0, 8),
    [deptClosedDates, today]
  );

  // Column headers + rail: how full each therapist's day is (capacity bar +
  // "3 booked, 4 slots free"). The unassigned column just counts.
  const summaryFor = useCallback(
    (therapistId: string): LoadSummary => {
      if (!therapistId) {
        const count = dayAppointments.filter((a) => a.status !== 'cancelled' && (!a.therapistId || !rosterById.has(a.therapistId))).length;
        return { text: count ? `${count} booked` : 'None', ratio: null };
      }
      const load = dayLoad(
        dayAppointments, therapistId, date, hours, slotMinutes, workingFor(therapistId, date),
        date === today ? now.minutes : undefined,
        closedFor(date).closed
      );
      return { text: load.text, ratio: load.ratio, tone: load.tone };
    },
    [dayAppointments, rosterById, slotMinutes, date, hours, workingFor, today, now.minutes, closedFor]
  );

  // Admins can recolor anyone; a therapist only their own column (the server enforces the same).
  const [colorEditId, setColorEditId] = useState<string | null>(null);
  const canEditColorOf = useCallback(
    (therapistId: string) => scope.role === 'admin' || (isTherapist && therapistId === myTherapistId),
    [scope.role, isTherapist, myTherapistId]
  );
  const gridTherapists: GridTherapist[] = useMemo(() => {
    const columns: GridTherapist[] = visibleRoster.map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      photoPath: t.photoPath,
      onPickColor: canEditColorOf(t.id) ? () => setColorEditId(t.id) : undefined,
    }));
    const orphaned = !selectedIds.length && dayAppointments.some((a) => !a.therapistId || !rosterById.has(a.therapistId));
    if (orphaned) columns.push({ id: '', name: 'Unassigned', color: UNASSIGNED_COLOR });
    return columns;
  }, [visibleRoster, selectedIds.length, dayAppointments, rosterById, canEditColorOf]);

  const weekGridTherapists: GridTherapist[] = useMemo(
    () => visibleRoster.map((t) => ({ id: t.id, name: t.name, color: t.color, photoPath: t.photoPath })),
    [visibleRoster]
  );

  const pendingRequests = useMemo(
    () => (requests ?? []).filter((r) => r.status === 'pending').sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [requests]
  );
  // The calendar, rail and strip show only requests for an appointment; a general enquiry has no day or time to place.
  const appointmentRequestsPending = useMemo(() => pendingRequests.filter(isAppointmentRequest), [pendingRequests]);
  const referralSources = useReferralSources(clinic.id);
  const requestById = useMemo(() => new Map((requests ?? []).map((r) => [r.id, r])), [requests]);
  const awaitingOpening = useAwaitingOpening(pendingRequests);


  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // A notification link (?appointment=…) opens that appointment's details once, when it is loaded.
  const openedFromLink = useRef<string | null>(null);
  useEffect(() => {
    const id = search.appointment;
    if (!id || openedFromLink.current === id) return;
    if (scopedAppointments.some((a) => a.id === id)) {
      openedFromLink.current = id;
      setSelectedId(id);
    }
  }, [search.appointment, scopedAppointments]);
  const [findTime, setFindTime] = useState(false);
  const [closedSheetOpen, setClosedSheetOpen] = useState(false);
  const [addWaitlistOpen, setAddWaitlistOpen] = useState(false);
  const [removing, setRemoving] = useState<ClosedRange | null>(null);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [hoursTherapistId, setHoursTherapistId] = useState<UUID | null>(null);
  // A therapist can't write hours directly (the server rejects it); "My hours"
  // opens the request sheet instead, same as the account menu.
  const [myHoursOpen, setMyHoursOpen] = useState(false);
  const [assignShiftTherapistId, setAssignShiftTherapistId] = useState<UUID | null>(null);
  const [pickingFor, setPickingFor] = useState<'shift' | 'hours' | null>(null);
  function openFor(kind: 'shift' | 'hours', id: UUID) {
    if (kind === 'shift') setAssignShiftTherapistId(id);
    else setHoursTherapistId(id);
  }
  function chooseTherapist(kind: 'shift' | 'hours') {
    const active = bookableRoster.filter((t) => t.active !== false);
    if (active.length === 1) openFor(kind, active[0].id);
    else if (singleTherapist) openFor(kind, singleTherapist.id);
    else setPickingFor(kind);
  }
  const [pendingHoursSave, setPendingHoursSave] = useState<{
    therapistId: UUID;
    value: WorkingHours | null;
    count: number;
    resolve: () => void;
    reject: (error: unknown) => void;
  } | null>(null);
  const handleHoursSave = useCallback(
    (value: WorkingHours | null) =>
      new Promise<void>((resolve, reject) => {
        const therapistId = hoursTherapistId;
        if (!therapistId) {
          reject(new Error('No therapist selected.'));
          return;
        }
        const todayIso = toLocalDateStr(new Date());
        const conflicts = appointmentsOutsideHours({
          appointments: scopedAppointments,
          therapistId,
          hours: value,
          clinicHours: hours,
          slotMinutes,
          todayIso,
        });
        if (conflicts.length === 0) {
          bookingService.assignCustomHours(therapistId, value).then(() => resolve(), reject);
          return;
        }
        setPendingHoursSave({ therapistId, value, count: conflicts.length, resolve, reject });
      }),
    [hoursTherapistId, scopedAppointments, hours, slotMinutes]
  );
  const [startNoteFor, setStartNoteFor] = useState<Appointment | null>(null);
  const [pendingMove, setPendingMove] = useState<{
    appointment: Appointment;
    target: MoveTarget;
    status?: SlotHoursStatus;
  } | null>(null);
  const [undo, setUndo] = useState<{ message: string; run: () => Promise<void> } | null>(null);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), 10_000);
    return () => clearTimeout(timer);
  }, [undo]);
  const [confirmed, setConfirmed] = useState<BookedSlot | null>(null);
  const [declined, setDeclined] = useState<DeclinedRequest | null>(null);
  const enquiryActions = useEnquiryActions({
    today: clinicToday(clinic),
    zone: clinicTimezone(clinic),
    therapists: bookableRoster.filter((t) => t.active !== false),
    onBook: (request) => {
      setSchedule({ view: 'schedule' });
      confirmRequest(request);
    },
    onMessage: (request) => messageAwaiting(request),
    canMessage: (request) => canMessageRequest(request),
    // Only a request for an appointment offers the "tell them" message; a question has nothing to cancel.
    onClosed: (request) => {
      if (!isAppointmentRequest(request)) return;
      setDeclined({ name: request.name, phone: request.phone, requestedFor: requestWants(request), doNotMessage: !canMessageRequest(request) });
    },
  });
  const [pickAdmittedOpen, setPickAdmittedOpen] = useState(false);
  const [pendingWardSlot, setPendingWardSlot] = useState<SheetState | null>(null);

  const selectedAppointment = selectedId ? scopedAppointments.find((a) => a.id === selectedId) ?? null : null;
  const seriesLabel = useMemo(() => {
    if (!selectedAppointment?.seriesId) return null;
    const members = (allAppointments ?? [])
      .filter((a) => a.seriesId === selectedAppointment.seriesId)
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
    return `Session ${members.findIndex((a) => a.id === selectedAppointment.id) + 1} of ${members.length}`;
  }, [selectedAppointment, allAppointments]);
  const selectedAttendance = useMemo(
    () =>
      selectedAppointment
        ? patientAttendance(allAppointments ?? [], { patientId: selectedAppointment.patientId, phone: selectedAppointment.patientPhone }, new Date(), { excludeId: selectedAppointment.id, countryCode: clinicCountryCode(clinic) })
        : null,
    [selectedAppointment, allAppointments, clinic]
  );

  const setSchedule = useCallback(
    (next: Partial<ScheduleSearch>) => {
      void navigate({
        to: '/schedule',
        replace: true,
        search: {
          tab: 'bookings',
          view,
          mode,
          date,
          ...(search.therapist ? { therapist: search.therapist } : {}),
          ...next,
        },
      });
    },
    [navigate, view, mode, date, search.therapist]
  );

  const step = useCallback(
    (direction: 1 | -1) => setSchedule({ date: mode === 'day' ? addDays(date, direction) : addWeeks(date, direction) }),
    [setSchedule, mode, date]
  );

  function setTherapists(ids: string[]) {
    const nextParam = nextTherapistSearchParam(
      ids,
      roster.map((t) => t.id),
      scope.role,
      myTherapistId
    );
    setSchedule({ therapist: nextParam });
    // Admin / front desk: remember the choice on this device. "Show all" also lifts the off-today default.
    if (canManageAll && !isTherapist) {
      writeStoredTherapists(clinic.id, nextParam ? nextParam.split(',') : []);
      if (!nextParam) setShowOffToday(true);
    }
  }
  function toggleTherapist(id: UUID) {
    const next = toggleTherapistSelection(
      id,
      selectedIds,
      roster.map((t) => t.id),
      scope.role,
      myTherapistId
    );
    setTherapists(next);
  }

  function openBooking(input: SheetState = {}) {
    setConfirmed(null);
    setSelectedId(null);
    setSheet({
      date,
      ...(isTherapist && myTherapistId ? { therapistId: myTherapistId } : {}),
      ...(singleTherapist && !input.therapistId ? { therapistId: singleTherapist.id } : {}),
      ...input,
    });
  }

  function handleStartBooking(slotParams: SheetState = {}) {
    if (department === 'ward' && !slotParams.admissionId) {
      setPendingWardSlot(slotParams);
      setPickAdmittedOpen(true);
    } else {
      openBooking(slotParams);
    }
  }

  const bookedNoteForRequest = (request: AppointmentRequest) => bookedNoteFor(request, allAppointments ?? [], new Date(), clinicTimezone(clinic), clinicCountryCode(clinic));

  function messageAwaiting(request: AppointmentRequest) {
    bookingService.sendText(awaitingMessage({ patientName: request.name, clinicName: clinic.name, kind: enquiryKind(request), missedCall: request.lastContactResult === 'no_reply' }), request.phone);
  }

  function confirmRequest(request: AppointmentRequest, opened?: OpenedSlot | null) {
    if (opened) {
      // From the "a time opened" strip: the freed time, not the person's own wish.
      openBooking({
        date: opened.date,
        time: opened.time,
        requestId: request.id,
        patientName: request.name,
        patientPhone: request.phone,
        therapistId: (opened.therapistId ?? request.preferredTherapistId ?? undefined) as UUID | undefined,
        requestNotes: request.notes ?? undefined,
        requestPreferredTimeText: request.preferredTimeText ?? undefined,
        requestAsked: awaitingWants(request, today),
      });
      return;
    }
    const wantedDate = request.preferredDate && request.preferredDate >= today ? request.preferredDate : null;
    let openOn = wantedDate ?? date;
    let time = requestedSlotTime(request, allAppointments ?? [], today, slotMinutes) ?? undefined;
    let therapistId: UUID | undefined = request.preferredTherapistId ?? undefined;
    // No usable day or time (a flexible request, or one whose day has passed): open the sheet on the earliest free slot in
    // the patient's morning / afternoon / evening wish, so staff see the resolved day and time before confirming, instead
    // of whatever day happens to be on screen. A request that named a day only looks within that day.
    if (!time) {
      const candidates = request.preferredTherapistId
        ? [request.preferredTherapistId]
        : bookableRoster.filter((t) => t.active !== false && canBookFor(t.id)).map((t) => t.id);
      const found = firstAvailableSlot({
        appointments: allAppointments ?? [],
        therapistIds: candidates,
        fromDate: wantedDate ?? today,
        days: wantedDate ? 1 : 30,
        hours,
        slotMinutes,
        stepMinutes,
        lengthMinutes: slotMinutes,
        now: new Date(),
        isClosed: (day) => closedFor(day).closed,
        workingFor,
        timeOfDay: request.preferredTimeOfDay,
      });
      if (found) {
        openOn = found.date;
        time = found.time;
        therapistId = therapistId ?? (found.therapistId as UUID);
      }
    }
    openBooking({
      date: openOn,
      time,
      requestId: request.id,
      patientName: request.name,
      patientPhone: request.phone,
      therapistId,
      requestNotes: request.notes ?? undefined,
      requestPreferredTimeText: request.preferredTimeText ?? undefined,
      requestAsked: awaitingWants(request, today),
    });
  }

  // A pending request drawn on the grid at the time the patient asked for, in the requested therapist's column (or the
  // clinic's only therapist when none was named). Requests with no readable time, day or column stay in the sidebar only.
  const [highlightRequestId, setHighlightRequestId] = useState<UUID | null>(null);
  const soleTherapistId = bookableRoster.filter((t) => t.active !== false).length === 1 ? bookableRoster.find((t) => t.active !== false)!.id : null;
  const requestGhosts: RequestGhost[] = useMemo(() => {
    if (!canManageAll) return [];
    return appointmentRequestsPending.flatMap((request) => {
      const minutes = clockTextMinutes(request.preferredTimeText);
      const therapistId = request.preferredTherapistId ?? soleTherapistId;
      if (minutes === null || !request.preferredDate || !therapistId) return [];
      return [
        {
          id: request.id,
          name: request.name,
          date: request.preferredDate,
          minutes,
          therapistId,
          highlight: request.id === highlightRequestId,
          onConfirm: () => confirmRequest(request),
          onUpdate: () => enquiryActions.updateRequest(request),
        },
      ];
    });
    // confirmRequest only reads values that change with the request list and the date
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManageAll, appointmentRequestsPending, soleTherapistId, highlightRequestId, date]);

  /** Sidebar card tapped: go to the requested day, make sure its therapist's column is shown, ring the marker. */
  function showRequestOnCalendar(request: AppointmentRequest) {
    if (request.preferredDate) setSchedule({ view: 'schedule', date: request.preferredDate });
    const therapistId = request.preferredTherapistId ?? soleTherapistId;
    if (therapistId && selectedIds.length && !selectedIds.includes(therapistId)) setTherapists([...selectedIds, therapistId]);
    setHighlightRequestId(request.id);
    setTimeout(() => setHighlightRequestId((current) => (current === request.id ? null : current)), 5000);
    // Nothing to draw without a day, a time and a column: say so. Anything on the calendar is a real booking.
    if (!requestGhosts.some((ghost) => ghost.id === request.id)) {
      notify.info(`${request.name} didn't ask for a specific day and time, so nothing is marked on the calendar. Use Book to choose one.`);
    }
  }

  const canManageAppointment = (appointment: Appointment) =>
    canManageAll || (Boolean(myTherapistId) && appointment.therapistId === myTherapistId);
  const canBookFor = (therapistId: string) => canManageAll || therapistId === myTherapistId;

  async function commitMove(appointment: Appointment, target: MoveTarget) {
    // Everything Undo needs to put back exactly (canDrag only allows
    // confirmed / rescheduled, so the status narrows safely).
    const previous = {
      id: appointment.id,
      scheduledAt: appointment.scheduledAt,
      durationMinutes: appointmentMinutes(appointment, slotMinutes),
      therapistId: appointment.therapistId ?? null,
      status: appointment.status === 'rescheduled' ? ('rescheduled' as const) : ('confirmed' as const),
      rescheduleCount: appointment.rescheduleCount ?? 0,
      previousScheduledAt: appointment.previousScheduledAt ?? null,
    };
    const reassign = target.therapistId && target.therapistId !== appointment.therapistId ? target.therapistId : undefined;
    try {
      await bookingService.rescheduleAppointment(appointment.id, localDateTimeToIso(target.date, minutesToTime(target.start)), target.duration, reassign);
      const resized = target.start === minutesOfDay(appointment.scheduledAt) && target.date === dateForAppointment(appointment) && !reassign;
      if (!resized) awaitingOpening.freed(previous);
      setUndo({
        message: resized
          ? `${appointment.patientName} is now ${formatMinutes(target.duration)}.`
          : `${appointment.patientName} moved to ${minutesLabel(target.start)}${reassign ? ` with ${rosterById.get(reassign)?.name ?? 'another therapist'}` : ''}.`,
        run: () => bookingService.restoreAppointmentSlot(previous),
      });
    } catch (error) {
      notify.error(toFriendlyMessage(error));
    }
  }

  const dragOptions: GridDragOptions = {
    canDrag: (appointment) =>
      (appointment.status === 'confirmed' || appointment.status === 'rescheduled') && canManageAppointment(appointment),
    onMove: (appointment, target) => {
      const isDifferentTherapist = Boolean(target.therapistId && target.therapistId !== appointment.therapistId);
      const isDifferentDate = target.date !== dateForAppointment(appointment);
      const targetTherapistId = target.therapistId ?? appointment.therapistId;
      if (targetTherapistId && !canBookFor(targetTherapistId)) return;
      const targetWorking = targetTherapistId ? workingFor(targetTherapistId, target.date) : [];
      const status = slotHoursStatus({
        minutes: target.start,
        length: target.duration,
        working: targetWorking,
        clinicHours: hours,
        clinicWorking: clinicIntervals(hours, target.date),
      });
      const isOffHours = status !== 'ok';

      if (isDifferentTherapist || isDifferentDate || isOffHours) {
        if (isDifferentTherapist && !canManageAll) return;
        setPendingMove({ appointment, target, status });
      } else {
        void commitMove(appointment, target);
      }
    },
  };

  // Keyboard shortcuts (Google Calendar's): t today, d / w view, arrows move.
  useEffect(() => {
    if (view !== 'schedule') return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isTypingTarget(event.target)) return;
      if (sheet || selectedId || closedSheetOpen || reminderOpen || hoursTherapistId || myHoursOpen) return;
      if (event.key === '?') {
        setShortcutsOpen((current) => !current);
        event.preventDefault();
        return;
      }
      if (event.key === 't') setSchedule({ date: toLocalDateStr(new Date()) });
      else if (event.key === 'd') setSchedule({ mode: 'day' });
      else if (event.key === 'w' && weekAvailable) setSchedule({ mode: 'week' });
      else if (event.key === 'ArrowLeft') step(-1);
      else if (event.key === 'ArrowRight') step(1);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, sheet, selectedId, closedSheetOpen, reminderOpen, hoursTherapistId, myHoursOpen, setSchedule, step, weekAvailable]);

  const dayState = useCallback(
    (day: string) =>
      monthDayState(day, {
        monthByDate,
        therapists: monthRoster,
        workingFor,
        closedFor,
        today,
        nowMinutes: now.minutes,
        clinicHours: hours,
        slotMinutes,
      }),
    [monthByDate, monthRoster, workingFor, closedFor, today, now.minutes, hours, slotMinutes]
  );

  if (scope.role === 'unknown') {
    return <ScheduleSkeleton />;
  }
  if (isTherapist && scope.isUnlinkedTherapist) {
    return (
      <p className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--muted)]">
        Your login isn't linked to a therapist on the team yet. Ask your clinic admin to link it in
        Settings → Team, then your schedule will appear here.
      </p>
    );
  }

  // Schedule / History tabs live in the page's one tab row (SchedulePage's
  // ScheduleTabs). Requests live in the inline inbox / "All requests" panel,
  // not a tab; ?view=requests (old links) opens that panel.
  const activeView = view === 'requests' ? 'schedule' : view;
  const requestsPanelOpen = canManageAll && view === 'requests';
  const liveDay = dayAppointments.filter((a) => a.status !== 'cancelled');
  const upcoming = liveDay.filter((a) => (a.status === 'confirmed' || a.status === 'rescheduled') && (date > today || (date === today && minutesOfDay(a.scheduledAt) >= now.minutes))).length;
  const arrived = liveDay.filter((a) => a.status === 'arrived').length;
  const noShow = liveDay.filter((a) => a.status === 'no_show').length;
  const daySummary = liveDay.length
    ? [
      `${liveDay.length} booked`,
      upcoming ? `${upcoming} to come` : '',
      arrived ? `${arrived} arrived` : '',
      noShow ? `${noShow} no-show` : '',
    ]
      .filter(Boolean)
      .join(' · ')
    : 'No appointments';
  const closureForDate = closures.find((range) => range.from <= date && range.to >= date)
    ?? groupClosedRanges(closedDates ?? []).find((range) => range.from <= date && range.to >= date);

  // ---- phone (List · Day · 3-Day) ----
  const phoneTitle = phoneView === '3day' ? formatThreeDayTitle(date) : shortDate(date);
  const threeDayBooked = threeDayAppointments.filter((a) => a.status !== 'cancelled').length;
  const phoneStatusSummary =
    phoneView === '3day' ? (threeDayBooked ? `${threeDayBooked} booked` : 'No appointments') : daySummary;
  const phoneTodayDisabled = phoneView === '3day' ? threeDays.includes(today) : date === today;
  const dismissHoldHint = () => {
    setHoldHintDismissed(true);
    try {
      localStorage.setItem('theranet:schedule-phone-hint', '1');
    } catch {
      // storage unavailable: the hint just comes back next time
    }
  };

  const menuItems: ScheduleMenuItem[] = [
    // On tablet and desktop Find a time / Reminders live in the page's own controls.
    ...(isPhone
      ? [
        {
          id: 'find-time',
          label: findTime ? 'Back to schedule' : 'Find a time',
          hint: findTime ? undefined : 'Free times by therapist',
          icon: 'find' as const,
          group: 'view' as const,
          onSelect: () => setFindTime((current) => !current),
        },
      ]
      : []),
    {
      id: 'show-cancelled',
      label: showCancelled ? 'Hide cancelled' : 'Show cancelled',
      icon: 'cancelled',
      group: 'view',
      onSelect: () => setShowCancelled((current) => !current),
    },
    ...(canManageAll
      ? ([
        ...(isPhone
          ? [{ id: 'reminders', label: 'Send reminders', hint: 'WhatsApp, one tap each', icon: 'bell' as const, group: 'actions' as const, onSelect: () => setReminderOpen(true) }]
          : []),
        { id: 'waitlist', label: 'New enquiry', hint: 'Someone who asked for a time or a question', icon: 'waitlist', group: 'actions', onSelect: () => setAddWaitlistOpen(true) },
        { id: 'closed-days', label: 'Set closed days', hint: 'Clinic holidays', icon: 'closed', group: 'manage', onSelect: () => setClosedSheetOpen(true) },
        { id: 'assign-shift', label: 'Assign shift…', hint: 'Per therapist', icon: 'shift', group: 'manage', onSelect: () => chooseTherapist('shift') },
        { id: 'working-hours', label: 'Working hours…', hint: 'Hours and breaks', icon: 'hours', group: 'manage', onSelect: () => chooseTherapist('hours') },
      ] satisfies ScheduleMenuItem[])
      : []),
    // Phones: "My hours" lives here so the tab row stays just Schedule · History.
    ...(isPhone && isTherapist && myTherapistId
      ? [{ id: 'my-hours', label: 'My hours', hint: 'View or request changes', icon: 'hours' as const, group: 'manage' as const, onSelect: () => setMyHoursOpen(true) }]
      : []),
    { id: 'shortcuts', label: 'Keyboard shortcuts', icon: 'keys', group: 'view', desktopOnly: true, onSelect: () => setShortcutsOpen(true) },
  ];
  const moreMenu = <ScheduleMenu items={menuItems} isPhone={isPhone} />;

  // Nobody on the roster yet: send the admin to add one instead of showing an empty grid.
  if (therapists !== undefined && !therapists.some((t) => t.active !== false)) {
    return (
      <div className="space-y-4 pb-24 tab:pb-20">
        <ScheduleTabs {...tabs} />
        <NoTherapistsNotice canManage={canManageAll} />
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-24 tab:pb-20">
      <ScheduleTabs
        {...tabs}
        actions={
          <>
            {isTherapist && myTherapistId && (
              <button type="button" className={`${tabAction} hidden tab:inline-flex`} onClick={() => setMyHoursOpen(true)}>
                My hours
              </button>
            )}
            {canManageAll && (
              <button type="button" className={`${tabAction} hidden tab:inline-flex`} onClick={() => setReminderOpen(true)}>
                Reminders
              </button>
            )}
            <button type="button" className={`${tabPrimary} hidden tab:inline-flex`} onClick={() => handleStartBooking()}>+ Book</button>
          </>
        }
      />
      {shortcutsOpen && (
        <div role="note" className="flex items-start justify-between gap-3 rounded-lg bg-[var(--paper)] px-3 py-2 text-xs text-[var(--muted)]">
          <span>
            <strong className="text-[var(--ink)]">Shortcuts:</strong> <kbd>t</kbd> today, <kbd>d</kbd> day, <kbd>w</kbd> week, <kbd>←</kbd> <kbd>→</kbd> previous and next, <kbd>Esc</kbd> close, <kbd>?</kbd> this help
          </span>
          <button type="button" className="font-medium text-[var(--teal)]" onClick={() => setShortcutsOpen(false)}>Close</button>
        </div>
      )}


      {activeView === 'schedule' && (
        <div className={showRail ? 'desktop:grid desktop:grid-cols-[240px_minmax(0,1fr)] desktop:gap-6' : ''}>
          {showRail && <div className="hidden desktop:block">
            <ScheduleRail
              date={date}
              today={today}
              onSelectDate={(selected) => setSchedule({ date: selected })}
              dayState={dayState}
              therapists={roster.filter(t => t.active !== false).map((t) => ({ ...t, summary: summaryFor(t.id) }))}
              visibleIds={selectedIds}
              onToggleTherapist={toggleTherapist}
              onShowAll={() => setTherapists(isTherapist ? roster.map((t) => t.id) : [])}
              showTherapistToggles={roster.length > 1}
              closures={closures}
              canEditClosures={canManageAll}
              onAddClosure={() => setClosedSheetOpen(true)}
              onRemoveClosure={setRemoving}
              onOnlyTherapist={(id) => setTherapists([id])}
              onEditHours={canManageAll ? (id) => setHoursTherapistId(id) : undefined}
              requests={
                canManageAll ? (
                  <RequestsInbox
                    variant="rail"
                    requests={appointmentRequestsPending}
                    therapistNameFor={(id) => (id ? rosterById.get(id)?.name ?? null : null)}
                    onConfirm={confirmRequest}
                    onUpdate={enquiryActions.updateRequest}
                    today={clinicToday(clinic)}
                    onMessage={messageAwaiting}
                    canMessage={canMessageRequest}
                    bookedNoteFor={bookedNoteForRequest}
                    onSeeAll={() => setSchedule({ view: 'requests' })}
                    onFocus={showRequestOnCalendar}
                    limit={3}
                  />
                ) : null
              }
            />
          </div>}

          <div className="min-w-0 space-y-3">
            <InstallAppBanner message={isTherapist ? 'Add TheraNet to your home screen to open My schedule in one tap.' : undefined} />
            {canManageAll && (
              <div className={showRail ? 'desktop:hidden' : ''}>
                <RequestsInbox
                  variant="strip"
                  requests={appointmentRequestsPending}
                  therapistNameFor={(id) => (id ? rosterById.get(id)?.name ?? null : null)}
                  onConfirm={confirmRequest}
                  onUpdate={enquiryActions.updateRequest}
                  today={clinicToday(clinic)}
                  onMessage={messageAwaiting}
                  canMessage={canMessageRequest}
                  bookedNoteFor={bookedNoteForRequest}
                  onSeeAll={() => setSchedule({ view: 'requests' })}
                />
              </div>
            )}

            {/* One toolbar for the day: date as the headline with ‹ › and
                Today, a plain-language summary, then the view controls.
                Replaces the old header row and the chips/summary row. */}
            {isPhone ? (
              <PhoneScheduleToolbar
                view={phoneView}
                onViewChange={setPhoneView}
                filter={
                  roster.length > 1 && phoneView === '3day' ? (
                    <TherapistFilter
                      therapists={threeDayCandidates.map((t) => ({
                        ...t,
                        summary: threeDayCountLabel(scopedAppointments, t.id, threeDays, showCancelled),
                      }))}
                      visibleIds={[]}
                      onToggle={() => { }}
                      onShowAll={() => { }}
                      showLabel
                      sheet
                      single={{ selectedId: threeDayTherapist?.id ?? null, onSelect: setThreeDayPick }}
                    />
                  ) : roster.length > 1 ? (
                    <TherapistFilter
                      therapists={roster.filter((t) => t.active !== false).map((t) => ({ ...t, summary: summaryFor(t.id).text }))}
                      visibleIds={selectedIds}
                      onToggle={toggleTherapist}
                      onShowAll={() => setTherapists(isTherapist ? roster.map((t) => t.id) : [])}
                      onOnly={(id) => setTherapists([id])}
                      showLabel
                      sheet
                    />
                  ) : null
                }
                menu={moreMenu}
              />
            ) : (
              <ScheduleToolbar
                mode={mode}
                weekAvailable={weekAvailable}
                onModeChange={(next) => setSchedule({ mode: next })}
                onStep={step}
                onToday={() => setSchedule({ date: today })}
                todayDisabled={mode === 'day' ? date === today : getWeekStart(date) === getWeekStart(today)}
                headline={
                  mode === 'day'
                    ? { short: shortDate(date), long: longDate(date) }
                    : { short: `Week of ${shortDate(getWeekStart(date))}`, long: `Week of ${shortDate(getWeekStart(date))}` }
                }
                summary={daySummary}
                offCount={offTodayCount}
                offIsToday={date === today}
                onShowOff={() => setShowOffToday(true)}
                filter={
                  roster.length > 1 ? (
                    <div className={showRail ? 'desktop:hidden' : ''}>
                      <TherapistFilter
                        therapists={roster.filter((t) => t.active !== false)}
                        visibleIds={selectedIds}
                        onToggle={toggleTherapist}
                        onShowAll={() => setTherapists(isTherapist ? roster.map((t) => t.id) : [])}
                      />
                    </div>
                  ) : null
                }
                monthPicker={(close) => (
                  <MiniMonth
                    date={date}
                    today={today}
                    onSelectDate={(selected) => {
                      setSchedule({ date: selected });
                      close();
                    }}
                    dayState={dayState}
                  />
                )}
                findTimeActive={findTime}
                onToggleFindTime={() => setFindTime((current) => !current)}
                menu={moreMenu}
              />
            )}

            <div className="desktop:hidden">
              <MiniCalendarStrip
                rangeDays={isPhone && phoneView === '3day' ? threeDays : undefined}
                selectedDate={date}
                onSelectDate={(selected) => setSchedule({ date: selected })}
                appointmentDates={monthAppointments.map(dateForAppointment)}
                closedFor={closedFor}
              />
            </div>
            {isPhone && (
              <PhoneStatusLine
                label={date === today && phoneView === 'day' ? 'Today' : phoneTitle}
                summary={phoneStatusSummary}
                onToday={() => setSchedule({ date: today })}
                showToday={!phoneTodayDisabled}
                offCount={phoneView === 'day' ? offTodayCount : 0}
                onShowOff={() => setShowOffToday(true)}
              />
            )}

            {closedToday.closed && (
              <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--slate-light)] px-3 py-2 text-sm text-[var(--slate)]`}>
                <span>
                  <strong>
                    {closedToday.kind === 'holiday'
                      ? `Closed${closedToday.label ? ` for ${closedToday.label}` : ''}`
                      : `Closed every ${new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' })}`}
                  </strong>
                  {closedToday.kind === 'holiday' && closureForDate ? ` (${rangeLabel(closureForDate)})` : ''}. Online booking is off.
                </span>
                {canManageAll && closedToday.kind === 'holiday' && closureForDate && (
                  <button type="button" className="text-xs font-medium text-[var(--rust)] hover:underline" onClick={() => setRemoving(closureForDate)}>
                    Reopen
                  </button>
                )}
              </div>
            )}

            {(scope.role === 'admin' || canManageHr) && pendingShiftRequestCount > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--teal-light)] px-3 py-2 text-sm text-[var(--teal-strong)]">
                <span>
                  <strong>{pendingShiftRequestCount}</strong> shift request{pendingShiftRequestCount === 1 ? '' : 's'} pending.
                </span>
                <Link to="/team" search={{ tab: 'hours', approvals: true }} className="text-xs font-medium underline hover:no-underline">
                  Review
                </Link>
              </div>
            )}

            {/* Beside the side list: on desktop with the side panel, the request wanted soonest stays here on every day,
                so it can be answered at once. Elsewhere the collapsible strip above does the same job. */}
            {canManageAll && showRail && (
              <div className="hidden desktop:block">
                <PendingRequestsBar
                  requests={appointmentRequestsPending}
                  therapistNameFor={(id) => (id ? rosterById.get(id)?.name ?? null : null)}
                  onConfirm={confirmRequest}
                  onUpdate={enquiryActions.updateRequest}
                  today={clinicToday(clinic)}
                  onFocus={showRequestOnCalendar}
                  onSeeAll={() => setSchedule({ view: 'requests' })}
                />
              </div>
            )}

            {/* Phones: Day / 3-Day grids, or the List below. Tablet and desktop keep Day/Week. */}
            {showPhoneGrid && !findTime && (
              <div className="space-y-2">
                {!holdHintDismissed && (
                  <p className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
                    <span>Tap a free time to book. Hold an appointment to move it.</span>
                    <button type="button" className="min-h-8 shrink-0 px-2 font-medium text-[var(--teal)]" onClick={dismissHoldHint}>
                      Got it
                    </button>
                  </p>
                )}
                {phoneView === 'day' ? (
                  <MobileDayGrid
                    reasonFor={reasonFor}
                    flagContext={flagContext}
                    date={date}
                    today={today}
                    nowMinutes={now.minutes}
                    therapists={gridTherapists}
                    appointments={dayAppointments}
                    hours={phoneHours}
                    slotMinutes={slotMinutes}
                    stepMinutes={stepMinutes}
                    closed={closedToday}
                    colorFor={colorFor}
                    selectedId={selectedId}
                    onSelect={(a) => setSelectedId(a.id)}
                    canBookFor={canBookFor}
                    onBook={({ time, therapistId }) => handleStartBooking({ date, time, therapistId })}
                    summaryFor={summaryFor}
                    workingFor={(therapistId) => workingFor(therapistId, date)}
                    leaveNoteFor={(therapistId) => leaveNote(leaveFor(therapistId, date))}
                    drag={dragOptions}
                    ghosts={requestGhosts}
                    closuresFor={closuresFor}
                  />
                ) : threeDayTherapist ? (
                  <MobileThreeDayGrid
                    reasonFor={reasonFor}
                    flagContext={flagContext}
                    days={threeDays}
                    today={today}
                    nowMinutes={now.minutes}
                    appointments={threeDayAppointments}
                    hours={phoneHours}
                    slotMinutes={slotMinutes}
                    stepMinutes={stepMinutes}
                    closedFor={closedFor}
                    colorFor={colorFor}
                    selectedId={selectedId}
                    onSelect={(a) => setSelectedId(a.id)}
                    onBook={({ date: day, time }) => handleStartBooking({ date: day, time, therapistId: threeDayTherapist.id })}
                    isColleague={!canBookFor(threeDayTherapist.id)}
                    onOpenDay={(day) => {
                      setPhoneView('day');
                      setSchedule({ date: day });
                    }}
                    workingFor={(day) => workingFor(threeDayTherapist.id, day)}
                    drag={dragOptions}
                    closuresFor={closuresFor}
                  />
                ) : null}
              </div>
            )}
            {!isPhone && !(findTime && mode === 'day') && (
              <div className="hidden tab:block">
                {mode === 'week' ? (
                  singleTherapist ? (
                    <WeekTimeGrid
                      reasonFor={reasonFor}
                      flagContext={flagContext}
                      days={weekDays(date)}
                      today={today}
                      nowMinutes={now.minutes}
                      appointments={visibleAppointments.filter((a) => a.therapistId === singleTherapist.id)}
                      hours={displayHours}
                      slotMinutes={slotMinutes}
                      stepMinutes={stepMinutes}
                      closedFor={closedFor}
                      colorFor={colorFor}
                      selectedId={selectedId}
                      onSelect={(a) => setSelectedId(a.id)}
                      onBook={canBookFor(singleTherapist.id) ? ({ date: day, time }) => handleStartBooking({ date: day, time, therapistId: singleTherapist.id }) : undefined}
                      onOpenDay={(day) => setSchedule({ date: day, mode: 'day' })}
                      workingFor={(day) => workingFor(singleTherapist.id, day)}
                      drag={dragOptions}
                      ghosts={requestGhosts.filter((g) => g.therapistId === singleTherapist.id)}
                      closuresFor={closuresFor}
                    />
                  ) : (
                    <WeekTimeGrid
                      days={weekDays(date)}
                      today={today}
                      nowMinutes={now.minutes}
                      appointments={visibleAppointments}
                      hours={displayHours}
                      slotMinutes={slotMinutes}
                      stepMinutes={stepMinutes}
                      closedFor={closedFor}
                      colorFor={colorFor}
                      reasonFor={reasonFor}
                      flagContext={flagContext}
                      selectedId={selectedId}
                      onSelect={(a) => setSelectedId(a.id)}
                      onOpenDay={(day) => setSchedule({ date: day, mode: 'day' })}
                      drag={dragOptions}
                      ghosts={requestGhosts.filter((g) => visibleRoster.some((t) => t.id === g.therapistId))}
                      closuresFor={closuresFor}
                      multi={{
                        therapists: weekGridTherapists,
                        canBookFor,
                        workingForTherapist: (therapistId, day) => workingFor(therapistId, day),
                        onBookFree: ({ date: day, time, freeTherapistIds, lengthMinutes }) =>
                          handleStartBooking({ date: day, time, onlyTherapistIds: freeTherapistIds as UUID[], lengthMinutes }),
                      }}
                    />
                  )
                ) : (
                  <ResourceDayGrid
                    reasonFor={reasonFor}
                    flagContext={flagContext}
                    date={date}
                    today={today}
                    nowMinutes={now.minutes}
                    therapists={gridTherapists}
                    appointments={dayAppointments}
                    hours={displayHours}
                    slotMinutes={slotMinutes}
                    stepMinutes={stepMinutes}
                    closed={closedToday}
                    colorFor={colorFor}
                    selectedId={selectedId}
                    onSelect={(a) => setSelectedId(a.id)}
                    canBookFor={canBookFor}
                    onBook={({ time, therapistId }) => handleStartBooking({ date, time, therapistId })}
                    summaryFor={summaryFor}
                    workingFor={(therapistId) => workingFor(therapistId, date)}
                    leaveNoteFor={(therapistId) => leaveNote(leaveFor(therapistId, date))}
                    drag={dragOptions}
                    ghosts={requestGhosts}
                    closuresFor={closuresFor}
                  />
                )}
              </div>
            )}
            {findTime && (isPhone || mode === 'day') && (
              <FindTimePanel
                date={date}
                therapists={visibleRoster.filter((t) => !guestIds.has(t.id) && canBookFor(t.id))}
                appointments={dayAppointments}
                hours={hours}
                slotMinutes={slotMinutes}
                stepMinutes={stepMinutes}
                closed={closedToday}
                nowMinutes={dayNow}
                onPick={({ therapistId, time }) => { setFindTime(false); handleStartBooking({ date, time, therapistId }); }}
                workingFor={(therapistId) => workingFor(therapistId, date)}
              />
            )}
            {flagContext && <FlagLegend />}
          </div>
        </div>
      )}

      <Panel open={requestsPanelOpen} onClose={() => setSchedule({ view: 'schedule' })} title={`Enquiries (${pendingRequests.length})`}>
        <EnquiriesList
          requests={requests ?? []}
          today={clinicToday(clinic)}
          zone={clinicTimezone(clinic)}
          countryCode={clinicCountryCode(clinic)}
          limit={Number.MAX_SAFE_INTEGER}
          therapistNameFor={(id) => (id ? rosterById.get(id)?.name ?? null : null)}
          sourceNameFor={referralSources.nameFor}
          onBook={enquiryActions.bookRequest}
          onUpdate={enquiryActions.updateRequest}
          onHistory={enquiryActions.historyRequest}
          onReopen={enquiryActions.reopenRequest}
          onMessage={messageAwaiting}
          canMessage={canMessageRequest}
          bookedNoteFor={bookedNoteForRequest}
          appointmentLabelFor={(request) => bookedAppointmentLabel(request, allAppointments ?? [], clinicTimezone(clinic))}
          onSeeAll={() => { }}
        />
      </Panel>

      {activeView === 'history' && (
        <HistoryView
          appointments={historyList}
          therapists={canManageAll ? roster.filter(t => t.active !== false) : []}
          today={today}
          colorFor={colorFor}
          therapistNameFor={therapistNameFor}
          onSelect={(a) => setSelectedId(a.id)}
          flagContext={flagContext}
          mrnoFor={mrnoFor}
        />
      )}

      {declined && <RequestDeclinedStrip declined={declined} clinicName={clinic.name} onDismiss={() => setDeclined(null)} />}

      <AwaitingOpenedStrip matches={awaitingOpening.matches} onBook={(request) => confirmRequest(request, awaitingOpening.slot)} onDismiss={awaitingOpening.clear} />
      {confirmed && (
        <BookedStrip
          booked={confirmed}
          clinicName={clinic.name}
          therapist={rosterById.get(confirmed.therapistId)}
          onDismiss={() => setConfirmed(null)}
        />
      )}

      <AppointmentDetailsPanel
        returnTo="/schedule"
        appointment={selectedAppointment}
        therapistName={selectedAppointment ? therapistNameFor(selectedAppointment) : ''}
        therapistColor={selectedAppointment ? colorFor(selectedAppointment) : UNASSIGNED_COLOR}
        therapistPhone={selectedAppointment?.therapistId ? rosterById.get(selectedAppointment.therapistId)?.phone ?? null : null}
        patientMrno={mrnoFor(selectedAppointment?.patientId) ?? null}
        attendance={selectedAttendance}
        requestNotes={selectedAppointment?.requestId ? requestById.get(selectedAppointment.requestId)?.notes ?? null : null}
        seriesLabel={seriesLabel}
        flags={selectedAppointment ? patientFlags(selectedAppointment, flagContext) : []}
        condition={selectedAppointment?.patientId ? flagContext?.conditionByPatient.get(selectedAppointment.patientId) ?? null : null}
        seriesFollowingCount={
          selectedAppointment?.seriesId
            ? (allAppointments ?? []).filter(
              (a) =>
                a.seriesId === selectedAppointment.seriesId &&
                a.scheduledAt >= selectedAppointment.scheduledAt &&
                isActiveAppointmentStatus(a.status)
            ).length
            : undefined
        }
        onCancelSeries={
          selectedAppointment?.seriesId
            ? (appointment) =>
              void bookingService
                .cancelAppointmentSeries(appointment.seriesId!, appointment.scheduledAt)
                .catch((error) => notify.error(toFriendlyMessage(error)))
            : undefined
        }
        slotMinutes={slotMinutes}
        canManage={selectedAppointment ? canManageAppointment(selectedAppointment) : false}
        canTransfer={canManageAll}
        onClose={() => setSelectedId(null)}
        onCancelled={awaitingOpening.freed}
        onReschedule={(appointment) => {
          setSelectedId(null);
          setConfirmed(null);
          setSheet({ reschedule: appointment });
        }}
        onStartNote={
          clinic.clinicalDocsEnabled && canViewClinicalNotes
            ? (appointment) => {
              setSelectedId(null);
              setStartNoteFor(appointment);
            }
            : undefined
        }
      />

      <TherapistColorSheet
        open={colorEditId !== null}
        onClose={() => setColorEditId(null)}
        therapistName={colorEditId ? rosterById.get(colorEditId)?.name ?? 'therapist' : ''}
        value={colorEditId ? rosterById.get(colorEditId)?.color ?? '#468adb' : '#468adb'}
        takenBy={Object.fromEntries(
          roster.filter((t) => t.id !== colorEditId && t.active !== false).map((t) => [t.color.toLowerCase(), t.name])
        )}
        onSave={async (hex) => {
          const target = (therapists ?? []).find((t) => t.id === colorEditId);
          if (!target) return;
          await repos.therapists.put({ ...target, color: hex, updatedAt: new Date().toISOString() });
        }}
      />

      <BookSlotSheet
        isOpen={sheet !== null}
        onClose={() => setSheet(null)}
        appointments={allAppointments ?? []}
        prefilledDate={sheet?.date}
        prefilledTime={sheet?.time}
        prefilledLengthMinutes={sheet?.lengthMinutes}
        prefilledTherapistId={sheet?.therapistId}
        onlyTherapistIds={sheet?.onlyTherapistIds}
        prefilledPatientName={sheet?.patientName}
        prefilledPatientPhone={sheet?.patientPhone}
        prefilledPatientId={sheet?.patientId}
        prefilledAdmissionId={sheet?.admissionId}
        requestId={sheet?.requestId}
        requestNotes={sheet?.requestNotes}
        requestPreferredTimeText={sheet?.requestPreferredTimeText}
        requestAsked={sheet?.requestAsked}
        lockTherapist={isTherapist}
        rescheduleAppointment={sheet?.reschedule}
        onBooked={(result) => {
          const old = sheet?.reschedule;
          if (old && (old.scheduledAt !== result.scheduledAt || (old.therapistId ?? null) !== (result.therapistId ?? null))) {
            awaitingOpening.freed(old);
          }
          setConfirmed(result);
          setSchedule({ view: 'schedule', date: toLocalDateStr(new Date(result.scheduledAt)) });
        }}
      />

      <PickAdmittedPatientDialog
        isOpen={pickAdmittedOpen}
        clinicId={clinic.id}
        onClose={() => {
          setPickAdmittedOpen(false);
          setPendingWardSlot(null);
        }}
        onPick={(stay, patient) => {
          setPickAdmittedOpen(false);
          const pending = pendingWardSlot ?? {};
          setPendingWardSlot(null);
          openBooking({
            ...pending,
            admissionId: stay.id,
            patientId: stay.patientId,
            patientName: patient.name,
            patientPhone: patient.phone ?? undefined,
          });
        }}
      />

      <StartVisitSheet open={startNoteFor !== null} appointment={startNoteFor} returnTo="/schedule" onClose={() => setStartNoteFor(null)} />

      <ReminderSheet
        open={reminderOpen}
        initialDate={addDays(today, 1)}
        clinicName={clinic.name}
        appointments={allAppointments ?? []}
        therapists={roster.filter(t => t.active !== false)}
        slotMinutes={slotMinutes}
        onClose={() => setReminderOpen(false)}
      />

      <WorkingHoursSheet
        open={hoursTherapistId !== null}
        therapistName={hoursTherapistId ? rosterById.get(hoursTherapistId)?.name ?? '' : ''}
        value={hoursTherapistId ? rosterById.get(hoursTherapistId)?.workingHours : null}
        clinic={{ ...hours, closedWeekdays }}
        onSave={handleHoursSave}
        onClose={() => setHoursTherapistId(null)}
      />

      {myTherapistId && (
        <ShiftRequestSheet
          open={myHoursOpen}
          therapistId={myTherapistId}
          therapistName={rosterById.get(myTherapistId)?.name ?? ''}
          clinicId={clinic.id}
          currentWorkingHours={rosterById.get(myTherapistId)?.workingHours ?? null}
          clinic={{ ...hours, closedWeekdays }}
          onClose={() => setMyHoursOpen(false)}
        />
      )}

      <AssignShiftSheet
        open={assignShiftTherapistId !== null}
        therapistId={assignShiftTherapistId ?? ''}
        therapistName={assignShiftTherapistId ? rosterById.get(assignShiftTherapistId)?.name ?? '' : ''}
        clinicId={clinic.id}
        closedWeekdays={closedWeekdays}
        onClose={() => setAssignShiftTherapistId(null)}
      />

      <Panel open={pickingFor !== null} onClose={() => setPickingFor(null)} title={pickingFor === 'shift' ? 'Choose therapist' : 'Choose therapist'}>
        <ul className="divide-y divide-[var(--border)]">
          {bookableRoster.filter((t) => t.active !== false).map((t) => (
            <li key={t.id}>
              <button
                type="button"
                className="flex min-h-11 w-full items-center gap-2 px-1 text-left text-sm text-[var(--ink)] hover:bg-[var(--paper)]"
                onClick={() => { const kind = pickingFor; setPickingFor(null); if (kind) openFor(kind, t.id); }}
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: t.color }} />
                {t.name}
              </button>
            </li>
          ))}
        </ul>
      </Panel>

      <ClosedDaysSheet open={closedSheetOpen} clinicId={clinic.id} initialDate={date < today ? today : date} onClose={() => setClosedSheetOpen(false)} />

      <AddToWaitlistSheet
        open={addWaitlistOpen}
        clinicId={clinic.id}
        today={clinicToday(clinic)}
        zone={clinicTimezone(clinic)}
        countryCode={clinicCountryCode(clinic)}
        therapists={bookableRoster.filter((t) => t.active !== false)}
        pending={pendingRequests}
        appointments={allAppointments ?? []}
        sources={referralSources.active}
        onClose={() => setAddWaitlistOpen(false)}
      />

      {undo && (
        <div role="status" className="fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 flex items-center justify-between gap-3 rounded-xl bg-[var(--ink)] p-3 text-sm text-white shadow-lg sm:bottom-4 sm:left-auto sm:max-w-md">
          <span>{undo.message}</span>
          <button
            type="button"
            className="min-h-9 shrink-0 text-xs font-semibold uppercase tracking-wide text-[var(--teal-light)]"
            onClick={() => {
              const action = undo;
              setUndo(null);
              void action.run().catch((error) => notify.error(toFriendlyMessage(error)));
            }}
          >
            Undo
          </button>
        </div>
      )}

      <ConfirmDialog
        open={pendingMove !== null}
        title={
          pendingMove?.status === 'outside_clinic'
            ? 'Move outside clinic hours?'
            : pendingMove?.status === 'outside_therapist'
              ? (rosterById.get(pendingMove.target.therapistId ?? pendingMove.appointment.therapistId ?? '')?.name
                ? `Move outside ${rosterById.get(pendingMove.target.therapistId ?? pendingMove.appointment.therapistId ?? '')!.name}'s hours?`
                : 'Move outside working hours?')
              : pendingMove && pendingMove.target.therapistId !== pendingMove.appointment.therapistId
                ? 'Move to another therapist?'
                : 'Move to another date?'
        }
        message={
          pendingMove
            ? `${pendingMove.appointment.patientName} → ${pendingMove.target.therapistId !== pendingMove.appointment.therapistId
              ? `${rosterById.get(pendingMove.target.therapistId ?? '')?.name ?? 'another therapist'}, `
              : ''
            }${shortDate(pendingMove.target.date)}, ${minutesLabel(pendingMove.target.start)}.${pendingMove.status === 'outside_clinic'
              ? ' Outside clinic hours.'
              : pendingMove.status === 'outside_therapist'
                ? ' Outside working hours.'
                : ''
            }`
            : ''
        }
        confirmLabel="Move"
        onCancel={() => setPendingMove(null)}
        onConfirm={() => {
          const move = pendingMove;
          setPendingMove(null);
          if (move) void commitMove(move.appointment, move.target);
        }}
      />

      {enquiryActions.sheets}

      <ConfirmDialog
        open={pendingHoursSave !== null}
        title="Save hours anyway?"
        message={
          pendingHoursSave
            ? `${pendingHoursSave.count} upcoming appointment${pendingHoursSave.count === 1 ? '' : 's'} fall outside them.`
            : ''
        }
        confirmLabel="Save anyway"
        onCancel={() => {
          const pending = pendingHoursSave;
          setPendingHoursSave(null);
          pending?.reject(new Error('Not saved — adjust the hours or save again to confirm.'));
        }}
        onConfirm={() => {
          const pending = pendingHoursSave;
          setPendingHoursSave(null);
          if (pending) void bookingService.assignCustomHours(pending.therapistId, pending.value).then(() => pending.resolve(), pending.reject);
        }}
      />

      <ConfirmDialog
        open={removing !== null}
        title="Reopen these days?"
        message={removing ? `${removing.label ?? 'Closed'} · ${rangeLabel(removing)} becomes bookable again, online too.` : ''}
        confirmLabel="Reopen"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          const range = removing;
          setRemoving(null);
          if (range) void bookingService.removeClosedDates(clinic.id, range.from, range.to).catch((e) => notify.error(toFriendlyMessage(e)));
        }}
      />

      {/* Phones: Book is a round floating button above the bottom nav (the tab-row button starts at `tab:`). */}
      {isPhone && activeView === 'schedule' && (
        <BookFab onClick={() => handleStartBooking()} />
      )}
    </div>
  );
}

function ScheduleSkeleton() {
  return (
    <div className="animate-pulse space-y-3" aria-busy="true" aria-label="Loading schedule">
      <div className="h-10 rounded-lg bg-[var(--border)]/60" />
      <div className="h-16 rounded-xl bg-[var(--border)]/50" />
      {Array.from({ length: 5 }, (_, index) => (
        <div key={index} className="h-14 rounded-xl bg-[var(--border)]/40" />
      ))}
    </div>
  );
}
