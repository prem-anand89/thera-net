import { useDialogBehavior } from '@/components/dialogBehavior';
import { askConfirm } from '@/lib/notify';
import { useUnsavedWorkProbe } from '@/lib/unsavedWork';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useLeaveLookup } from '@/features/leave/useLeaveLookup';
import { repos, bookingService, dashboardService } from '@/services';
import { toFriendlyMessage } from '@/lib/errors';
import { ErrorNote, Field, inputCls, btnPrimary, ConfirmDialog, pillSmAccent } from '@/components/ui';
import { PhoneField } from '@/components/PhoneField';
import { SimilarPatients } from '@/components/SimilarPatients';
import { usePatientDirectory } from '@/components/usePatientDirectory';
import { certainPatientMatch, findSimilarPatients, patientSummary } from '@/domain/similarPatients';
import { SearchableSelect } from '@/components/SearchableSelect';
import { useClinic } from '@/app/clinicContext';
import { clinicCountryCode } from '@/domain/clinicRegion';
import { zoneQuestion } from '@/domain/deviceZone';
import { TimeZoneNotice } from '@/components/schedule/TimeZoneNotice';
import { linkableEnquiry } from '@/domain/enquiry';
import { useWorkspaceScope } from '@/app/useWorkspaceScope';
import { useDepartment } from '@/app/DepartmentContext';
import { DepartmentPill } from '@/components/DepartmentSwitch';
import { departmentHours, closedDateAppliesTo } from '@/domain/departmentHours';
import { therapistsInDepartment } from '@/domain/departments';
import {
  addDays,
  appointmentMinutes,
  firstAvailableSlot,
  nextAppointmentFor,
  patientAttendance,
  lengthLabel,
  generateScheduleSlots,
  isClosedDay,
  isTherapistSlotOccupied,
  localDateTime,
  bookableWindow,
  localDateTimeToIso,
  minutesLabel,
  minutesOfDay,
  slotHoursStatus,
  toLocalDateStr,
  seriesDates,
  seriesProblem,
  WEEKDAY_NAMES,
  workingIntervals,
  clinicIntervals,
  closureOverlapping,
  clockTextMinutes,
  minutesToTime,
} from '@/domain/schedule';
import type { Appointment, CareLocation, UUID, Patient } from '@/domain/types';
import { AttendanceNote } from '@/components/schedule/AppointmentDetailsPanel';
import { therapistColor } from '@/components/schedule/scheduleColors';

export type BookedSlot = {
  kind: 'booked' | 'rescheduled';
  /** Set when a repeat booking created several sessions. */
  sessions?: number;
  appointmentId: UUID;
  scheduledAt: string;
  durationMinutes: number;
  patientName: string;
  patientPhone: string;
  therapistId: UUID;
  /** Where the visit is, for the message to the patient. */
  location?: CareLocation;
};

type BookSlotSheetProps = {
  isOpen: boolean;
  onClose: () => void;
  onBooked?: (result: BookedSlot) => void;
  appointments?: Appointment[];
  prefilledDate?: string;
  prefilledTime?: string;
  /** Open with this length selected instead of the clinic's default slot length. */
  prefilledLengthMinutes?: number;
  prefilledTherapistId?: UUID;
  prefilledPatientName?: string;
  prefilledPatientPhone?: string;
  /** An existing patient to book (e.g. from the Patients list). */
  prefilledPatientId?: UUID;
  prefilledAdmissionId?: UUID;
  requestId?: UUID;
  requestNotes?: string;
  requestPreferredTimeText?: string;
  /** What the person originally asked for ("Fri, 6 Nov, morning" / "Was for 3 Nov"), so it stays in view when the sheet opens on another time. */
  requestAsked?: string;
  /** Therapist logins book only for themselves. */
  lockTherapist?: boolean;
  /** Offer only these therapists (e.g. the ones free at a time picked in the multi-therapist week grid). */
  onlyTherapistIds?: UUID[];
  /** Set to move an existing appointment instead of creating one. Patient and
   *  therapist are then fixed; only date, time and length change. */
  rescheduleAppointment?: Appointment;
};

const LENGTH_OPTIONS = [15, 30, 45, 60, 90];

function displayDate(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', {
    weekday: 'short', day: 'numeric', month: 'short',
  });
}

export function BookSlotSheet({
  isOpen,
  onClose,
  onBooked,
  appointments = [],
  prefilledDate,
  prefilledTime,
  prefilledLengthMinutes,
  prefilledTherapistId,
  prefilledPatientName,
  prefilledPatientPhone,
  prefilledPatientId,
  prefilledAdmissionId,
  requestId,
  requestNotes,
  requestPreferredTimeText,
  requestAsked,
  lockTherapist = false,
  onlyTherapistIds,
  rescheduleAppointment,
}: BookSlotSheetProps) {
  const clinic = useClinic();
  // The reset below reads the clinic's places but must not rerun when a sync refreshes the clinic.
  const clinicRef = useRef(clinic);
  clinicRef.current = clinic;
  const { myTherapistId, isClinicWideView } = useWorkspaceScope();
  const { department } = useDepartment();
  const deptHours = departmentHours(clinic, department);
  const slotMinutes = deptHours.slotMinutes;
  const stepMinutes = deptHours.startStepMinutes;
  const clinicHoursIn = deptHours.clinicHours;
  const closedWeekdays = deptHours.closedWeekdays;
  const location: CareLocation = rescheduleAppointment?.location ?? department;
  const today = toLocalDateStr(new Date());
  const isReschedule = Boolean(rescheduleAppointment);

  const dialogRef = useDialogBehavior<HTMLDivElement>(isOpen, () => void requestClose(), () => !busy);
  const [selectedDate, setSelectedDate] = useState(today);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [lengthMinutes, setLengthMinutes] = useState(prefilledLengthMinutes ?? slotMinutes);
  const [therapistId, setTherapistId] = useState<UUID | ''>('');
  /** "Any therapist": the times show when anyone is free, and picking one chooses who (still changeable). */
  const [anyTherapist, setAnyTherapist] = useState(false);
  const [patientId, setPatientId] = useState<UUID | ''>('');
  const [admissionId, setAdmissionId] = useState<UUID | ''>(
    prefilledAdmissionId ?? (rescheduleAppointment?.admissionId ?? '')
  );
  const [patientMode, setPatientMode] = useState<'find' | 'new'>('find');
  const [patientName, setPatientName] = useState('');
  const [patientPhone, setPatientPhone] = useState('');
  const [showLater, setShowLater] = useState(false);
  const [showOffHours, setShowOffHours] = useState(false);
  const [confirmPrompt, setConfirmPrompt] = useState<{
    title: string;
    message: string;
    confirmLabel?: string;
    run: () => void;
  } | null>(null);
  const [repeat, setRepeat] = useState(false);
  const [repeatDays, setRepeatDays] = useState<number[]>([]);
  const [repeatCount, setRepeatCount] = useState(6);
  const [repeatCountTouched, setRepeatCountTouched] = useState(false);
  const [rowOverrides, setRowOverrides] = useState<Record<string, { time?: string; skipped?: boolean }>>({});
  const [therapistTouched, setTherapistTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  // Typed-in patient details beyond whatever the sheet was opened with.
  const dirty = !isReschedule && (patientName !== (prefilledPatientName ?? '') || patientPhone !== (prefilledPatientPhone ?? ''));
  useUnsavedWorkProbe(() => isOpen && dirty);
  // Escape, the backdrop and the X all come through here: don't throw typed input away silently.
  async function requestClose() {
    if (busy) return;
    if (dirty) {
      const discard = await askConfirm({
        title: 'Discard this booking?',
        message: "You've typed patient details that haven't been saved.",
        confirmLabel: 'Discard',
        cancelLabel: 'Keep editing',
        destructive: true,
      });
      if (!discard) return;
    }
    onClose();
  }
  const [error, setError] = useState<string | null>(null);

  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const deptTherapists = useMemo(
    () => therapistsInDepartment(department, therapists ?? []),
    [department, therapists]
  );
  const patients = useLiveQuery(() => repos.patients.list(clinic.id), [clinic.id]);
  const openAdmissions = useLiveQuery(
    () => (department === 'ward' ? repos.admissions.listOpen(clinic.id) : undefined),
    [clinic.id, department]
  );
  const { lastVisitOn } = usePatientDirectory(clinic.id, true);
  // Booked from the calendar for someone with an open enquiry: offer to mark that enquiry booked (on by default).
  const openRequests = useLiveQuery(
    () => (isOpen && isClinicWideView && !requestId && !rescheduleAppointment && department !== 'ward' ? repos.appointmentRequests.listByClinic(clinic.id) : undefined),
    [isOpen, isClinicWideView, requestId, rescheduleAppointment, department, clinic.id]
  );
  const [skipEnquiryLink, setSkipEnquiryLink] = useState(false);
  useEffect(() => {
    if (isOpen) setSkipEnquiryLink(false);
  }, [isOpen]);
  const linkPhone = patientMode === 'find' ? (patientId ? patients?.find((p) => p.id === patientId) : undefined)?.phone || patientPhone : patientPhone;
  const linkableRequest = !repeat && openRequests ? linkableEnquiry(openRequests, linkPhone, clinicCountryCode(clinic)) : null;
  const linkedRequestId = linkableRequest && !skipEnquiryLink ? linkableRequest.id : null;
  // A new patient typed in may already be on file: ask before booking them as someone new.
  const similar = useMemo(
    () => (patientMode === 'new' ? findSimilarPatients(patients ?? [], patientName, patientPhone, 3, clinicCountryCode(clinic)) : []),
    [patientMode, patients, patientName, patientPhone, clinic]
  );
  const similarKey = similar.map((m) => m.patient.id).join(',');
  const [differentKey, setDifferentKey] = useState<string | null>(null);
  const differentConfirmed = similar.length > 0 && differentKey === similarKey;
  const closedDates = useLiveQuery(() => repos.clinicClosedDates.listByClinic(clinic.id), [clinic.id]);
  const leaveFor = useLeaveLookup(clinic.id);
  const deptClosedDates = useMemo(
    () => (closedDates ?? []).filter((c) => closedDateAppliesTo(c, department)),
    [closedDates, department]
  );

  useEffect(() => {
    if (prefilledAdmissionId) {
      setAdmissionId(prefilledAdmissionId);
    }
  }, [prefilledAdmissionId]);

  useEffect(() => {
    if (department === 'ward' && admissionId && openAdmissions && patients) {
      const stay = openAdmissions.find((s) => s.id === admissionId);
      if (stay) {
        setPatientId(stay.patientId);
        const p = patients.find((pt) => pt.id === stay.patientId);
        if (p) {
          setPatientName(p.name);
          setPatientPhone(p.phone ?? '');
        }
      }
    }
  }, [department, admissionId, openAdmissions, patients]);
  const openPackages = useLiveQuery(
    () => (isOpen && repeat && patientId ? dashboardService.openPackages(clinic.id, department) : undefined),
    [isOpen, repeat, patientId, clinic.id, department]
  );
  const packageLeft = useMemo(() => {
    const row = (openPackages ?? []).find((p) => p.patientId === patientId);
    return row ? Math.max(row.packageTotal - row.sessionsLogged, 0) : null;
  }, [openPackages, patientId]);
  useEffect(() => {
    if (repeat && !repeatCountTouched && packageLeft && packageLeft >= 2) setRepeatCount(Math.min(packageLeft, 52));
  }, [repeat, repeatCountTouched, packageLeft]);
  const patientOptions = useMemo(
    () =>
      [...(patients ?? [])]
        .sort((a: Patient, b: Patient) => a.name.localeCompare(b.name))
        .map((patient: Patient) => ({ value: patient.id, label: `${patient.name} · ${patientSummary(patient)}${patient.phone ? ` · ${patient.phone}` : ''}` })),
    [patients]
  );
  const quickDates = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(today, index)), [today]);
  const lengthOptions = useMemo(
    () =>
      [
        ...new Set([
          ...LENGTH_OPTIONS,
          slotMinutes,
          rescheduleAppointment ? appointmentMinutes(rescheduleAppointment, slotMinutes) : slotMinutes,
        ]),
      ].sort((a, b) => a - b),
    [slotMinutes, rescheduleAppointment]
  );

  useEffect(() => {
    if (!isOpen) return;
    if (rescheduleAppointment) {
      const at = new Date(rescheduleAppointment.scheduledAt);
      const date = toLocalDateStr(at);
      setSelectedDate(date);
      setSelectedTime(null);
      setLengthMinutes(appointmentMinutes(rescheduleAppointment, slotMinutes));
      setTherapistId(rescheduleAppointment.therapistId ?? '');
      setAnyTherapist(false);
      setTherapistTouched(true);
      setShowLater(date < today || date > addDays(today, 6));
    } else {
      const date = prefilledDate ?? today;
      setSelectedDate(date);
      setSelectedTime(prefilledTime ? prefilledTime.slice(0, 5) : null);
      setLengthMinutes(prefilledLengthMinutes ?? slotMinutes);
      setTherapistId(prefilledTherapistId ?? '');
      setAnyTherapist(!prefilledTherapistId);
      setTherapistTouched(Boolean(prefilledTherapistId));
      setShowLater(date < today || date > addDays(today, 6));
    }
    setPatientId(prefilledPatientId ?? '');
    setPatientName(prefilledPatientId ? '' : prefilledPatientName ?? '');
    setPatientPhone(prefilledPatientPhone ?? '');
    setPatientMode(prefilledPatientName && !prefilledPatientId ? 'new' : 'find');
    setShowOffHours(false);
    setConfirmPrompt(null);
    setRepeat(false);
    setRepeatDays([]);
    setRepeatCount(6);
    setRepeatCountTouched(false);
    setRowOverrides({});
    setBusy(false);
    setError(null);
  }, [isOpen, rescheduleAppointment, prefilledDate, prefilledPatientId, prefilledPatientName, prefilledPatientPhone, prefilledTherapistId, prefilledTime, prefilledLengthMinutes, today, slotMinutes]);
  // After the reset above, which starts a request on New patient.
  // A request from someone already on file opens on that patient, once per opening (switching to New patient sticks).
  const autoLinkedRequest = useRef<string | null>(null);
  useEffect(() => {
    if (!isOpen) {
      autoLinkedRequest.current = null;
      return;
    }
    if (!requestId || prefilledPatientId || !patients || autoLinkedRequest.current === requestId) return;
    autoLinkedRequest.current = requestId;
    const match = certainPatientMatch(patients, prefilledPatientName ?? '', prefilledPatientPhone ?? '', clinicCountryCode(clinicRef.current));
    if (match) {
      setPatientMode('find');
      setPatientId(match.id);
    }
  }, [isOpen, requestId, prefilledPatientId, prefilledPatientName, prefilledPatientPhone, patients]);

  // Solo clinics and therapist logins shouldn't have to pick themselves.
  useEffect(() => {
    if (!isOpen || therapistTouched || therapistId || !therapists) return;
    const fallback = myTherapistId && therapists.some((t) => t.id === myTherapistId)
      ? myTherapistId
      : therapists.length === 1 ? therapists[0].id : '';
    if (fallback) {
      setTherapistId(fallback);
      setAnyTherapist(false);
    }
  }, [isOpen, therapistTouched, therapistId, therapists, myTherapistId]);

  const lastPatientIdRef = useRef<string | null>(null);

  // Smart follow-up auto-fill: remember this patient's last therapist and length.
  useEffect(() => {
    if (!isOpen || rescheduleAppointment || !patientId || !appointments?.length) {
      lastPatientIdRef.current = patientId || null;
      return;
    }
    if (patientId === lastPatientIdRef.current) return;
    lastPatientIdRef.current = patientId;

    const lastAppt = appointments
      .filter((a) => a.patientId === patientId && a.status !== 'cancelled' && a.status !== 'no_show' && a.scheduledAt < new Date().toISOString())
      .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt))[0];

    // Only a booking with no time yet is filled in from the patient's history. A time picked on the calendar (or by
    // hand) is a deliberate choice: it, and the length and therapist it was picked with, stay as they are.
    if (lastAppt && !selectedTime) {
      if (lastAppt.therapistId && !therapistTouched && !lockTherapist) {
        setTherapistId(lastAppt.therapistId);
        setAnyTherapist(false);
      }
      setLengthMinutes(appointmentMinutes(lastAppt, slotMinutes));
    }
  }, [isOpen, patientId, rescheduleAppointment, appointments, therapistTouched, lockTherapist, slotMinutes, selectedTime]);

  // A request for a clock time that named no therapist: offer that very time with someone free then, once per opening.
  const askedFor = useRef<string | null>(null);
  const [pickAsked, setPickAsked] = useState(false);
  useEffect(() => {
    if (!isOpen) {
      askedFor.current = null;
      return;
    }
    if (!requestId || prefilledTime || prefilledTherapistId || !prefilledDate || !therapists?.length || askedFor.current === requestId) return;
    askedFor.current = requestId;
    setPickAsked(true);
  }, [isOpen, requestId, prefilledTime, prefilledTherapistId, prefilledDate, therapists]);

  if (!isOpen) return null;

  const closed = isClosedDay(selectedDate, closedWeekdays, deptClosedDates);
  const isPast = (time: string) => localDateTime(selectedDate, time).getTime() < Date.now();
  const occupied = (time: string) =>
    Boolean(therapistId) && isTherapistSlotOccupied(appointments, therapistId, selectedDate, time, lengthMinutes, {
      fallbackMinutes: slotMinutes,
      ignoreAppointmentId: rescheduleAppointment?.id,
    });
  // The time the patient asked for was taken in the meantime (nothing is locked at request time): say why it wasn't pre-selected.
  const askedMinutes = requestId ? clockTextMinutes(requestPreferredTimeText) : null;
  const therapistRow = (deptTherapists ?? []).find((t) => t.id === therapistId);
  const therapistName = therapistRow?.name;
  const workingNow = workingIntervals(therapistRow?.workingHours, selectedDate, clinicHoursIn, leaveFor(therapistId, selectedDate));
  const clinicOpenNow = clinicIntervals(clinicHoursIn, selectedDate);
  const bufferHours = clinic.staffBookingBufferHours ?? 3;
  const slotWindow = bookableWindow({
    clinicHours: clinicHoursIn,
    bufferHours,
    working: workingNow,
  });
  const slots = generateScheduleSlots(stepMinutes, slotWindow.startHour, slotWindow.endHour);
  const workingSlots = slots.filter(
    (slot) => slotHoursStatus({ minutes: slot.minutes, length: lengthMinutes, working: workingNow, clinicHours: clinicHoursIn, clinicWorking: clinicOpenNow }) === 'ok'
  );
  const outsideSlots = slots.filter(
    (slot) => slotHoursStatus({ minutes: slot.minutes, length: lengthMinutes, working: workingNow, clinicHours: clinicHoursIn, clinicWorking: clinicOpenNow }) !== 'ok'
  );
  const isOutsideExpanded =
    showOffHours ||
    workingSlots.length === 0 ||
    outsideSlots.some((slot) => slot.time === selectedTime);
  // Any therapist: who is free at a start time that day, the least booked first.
  const offered = (deptTherapists ?? []).filter((t) => t.active !== false && (!onlyTherapistIds || onlyTherapistIds.includes(t.id)));
  const bookedThatDay = (id: string) => appointments.filter((a) => a.therapistId === id && a.status !== 'cancelled' && toLocalDateStr(new Date(a.scheduledAt)) === selectedDate).length;
  const freeAt = (minutes: number) =>
    offered
      .filter(
        (t) =>
          slotHoursStatus({
            minutes,
            length: lengthMinutes,
            working: workingIntervals(t.workingHours, selectedDate, clinicHoursIn, leaveFor(t.id, selectedDate)),
            clinicHours: clinicHoursIn,
            clinicWorking: clinicOpenNow,
          }) === 'ok' && !isTherapistSlotOccupied(appointments, t.id, selectedDate, minutesToTime(minutes), lengthMinutes, { fallbackMinutes: slotMinutes })
      )
      .sort((a, b) => bookedThatDay(a.id) - bookedThatDay(b.id) || a.name.localeCompare(b.name));
  const anySlots = anyTherapist
    ? generateScheduleSlots(stepMinutes, 0, 24)
        .map((slot) => ({ ...slot, free: isPast(slot.time) ? [] : freeAt(slot.minutes) }))
        .filter((slot) => slot.free.length > 0)
    : [];
  const freeNow = anyTherapist && selectedTime ? freeAt(clockMinutes(selectedTime)) : [];
  const askedTimeTaken = askedMinutes !== null && selectedTime !== minutesToTime(askedMinutes) && (anyTherapist ? freeAt(askedMinutes).length === 0 : occupied(minutesToTime(askedMinutes)));
  const pickAnyTime = (time: string) => {
    const free = freeAt(clockMinutes(time));
    setSelectedTime(time);
    // Whoever was chosen stays if free then too; else the least booked.
    if (!free.some((t) => t.id === therapistId)) setTherapistId(free[0]?.id ?? '');
  };
  if (pickAsked) {
    setPickAsked(false);
    const free = askedMinutes !== null && !isPast(minutesToTime(askedMinutes)) ? freeAt(askedMinutes) : [];
    const pick = free.find((t) => t.id === therapistId) ?? free[0];
    if (pick) {
      setSelectedTime(minutesToTime(askedMinutes!));
      setTherapistId(pick.id);
    }
  }
  const renderSlot = (slot: (typeof slots)[number]) => {
    const unavailable = !anyTherapist && (occupied(slot.time) || isPast(slot.time));
    const selected = selectedTime === slot.time;
    return (
      <button
        key={slot.time}
        type="button"
        disabled={unavailable}
        aria-pressed={selected}
        onClick={() => (anyTherapist ? pickAnyTime(slot.time) : setSelectedTime(slot.time))}
        className={`min-h-11 rounded-lg border px-1 text-xs font-medium tabular-nums ${selected ? 'border-[var(--teal)] bg-[var(--teal)] text-white' : unavailable ? 'cursor-not-allowed border-transparent bg-[var(--paper)] text-[var(--muted)]/60' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)] hover:bg-[var(--teal-light)]'}`}
      >
        {slot.label}
      </button>
    );
  };
  const therapistLocked = isReschedule || (lockTherapist && Boolean(therapistId));
  const now = new Date();
  const chosenPatient = patientId ? patients?.find((p) => p.id === patientId) : undefined;
  const who = rescheduleAppointment
    ? { patientId: rescheduleAppointment.patientId, phone: rescheduleAppointment.patientPhone }
    : patientMode === 'find'
      ? chosenPatient ? { patientId: chosenPatient.id, phone: chosenPatient.phone } : null
      : patientPhone.replace(/\D/g, '').length >= 10 ? { phone: patientPhone } : null;
  const attendance = who ? patientAttendance(appointments, who, now, { excludeId: rescheduleAppointment?.id, countryCode: clinicCountryCode(clinic) }) : null;
  const alreadyBooked = who && !rescheduleAppointment ? nextAppointmentFor(appointments, who, now, clinicCountryCode(clinic)) : null;

  function pickFirstAvailable() {
    const candidates = therapistLocked || (therapistId && !anyTherapist) ? [therapistId].filter(Boolean) : (deptTherapists ?? []).map((t) => t.id);
    const found = firstAvailableSlot({
      appointments,
      therapistIds: candidates as string[],
      fromDate: selectedDate < today ? today : selectedDate,
      days: 21,
      hours: clinicHoursIn,
      slotMinutes,
      lengthMinutes,
      now,
      isClosed: (date) => isClosedDay(date, closedWeekdays, deptClosedDates).closed,
      ignoreAppointmentId: rescheduleAppointment?.id,
      workingFor: (id, date) =>
        workingIntervals((deptTherapists ?? []).find((t) => t.id === id)?.workingHours, date, clinicHoursIn, leaveFor(id, date)),
    });
    if (!found) return setError('No free time in 3 weeks for this length.');
    setError(null);
    setSelectedDate(found.date);
    setShowLater(found.date > addDays(today, 6));
    setTherapistId(found.therapistId as UUID);
    setTherapistTouched(true);
    setSelectedTime(found.time);
  }

  /**
   * Whether the time picked so far can still be booked once the date, therapist or length above it changes. Changing
   * one of those used to wipe the time even when it was still free, so the person had to find it again; now it goes
   * only when it no longer works (closed day, past, clashes, or outside what that therapist can be booked for).
   */
  function timeStillWorks(time: string | null, next: { date?: string; therapistId?: string; length?: number }): boolean {
    if (!time) return false;
    const date = next.date ?? selectedDate;
    const who = next.therapistId ?? therapistId;
    const length = next.length ?? lengthMinutes;
    if (isClosedDay(date, closedWeekdays, deptClosedDates).closed) return false;
    if (localDateTime(date, time).getTime() < Date.now()) return false;
    // Any therapist: a new day or length means looking again at who is free.
    if (anyTherapist && !next.therapistId) return false;
    if (
      who &&
      isTherapistSlotOccupied(appointments, who, date, time, length, {
        fallbackMinutes: slotMinutes,
        ignoreAppointmentId: rescheduleAppointment?.id,
      })
    ) {
      return false;
    }
    const row = (deptTherapists ?? []).find((t) => t.id === who);
    const window = bookableWindow({
      clinicHours: clinicHoursIn,
      bufferHours,
      working: workingIntervals(row?.workingHours, date, clinicHoursIn, leaveFor(who, date)),
    });
    return generateScheduleSlots(stepMinutes, window.startHour, window.endHour).some((slot) => slot.time === time);
  }
  const keepTimeIf = (next: { date?: string; therapistId?: string; length?: number }) => {
    if (timeStillWorks(selectedTime, next)) return;
    setSelectedTime(null);
    if (anyTherapist && !next.therapistId) setTherapistId('');
  };

  const isClosedDate = (date: string) => isClosedDay(date, closedWeekdays, deptClosedDates).closed;
  const workingOn = (date: string) => workingIntervals(therapistRow?.workingHours, date, clinicHoursIn, leaveFor(therapistId, date));
  const plannedRows =
    repeat && selectedTime && therapistId
      ? seriesDates({ startDate: selectedDate, weekdays: repeatDays, count: repeatCount, isClosed: isClosedDate }).map((date) => {
        const override = rowOverrides[date] ?? {};
        const time = override.time ?? selectedTime;
        return {
          date,
          time,
          skipped: Boolean(override.skipped),
          problem: seriesProblem({ appointments, therapistId, date, time, lengthMinutes, slotMinutes, now, working: workingOn(date) }),
        };
      })
      : [];
  const activeRows = plannedRows.filter((row) => !row.skipped);
  const unresolved = activeRows.filter((row) => row.problem !== null).length;

  function findTimeFor(date: string) {
    const found = firstAvailableSlot({
      appointments,
      therapistIds: [therapistId],
      fromDate: date,
      days: 1,
      hours: clinicHoursIn,
      slotMinutes,
      lengthMinutes,
      now,
      isClosed: () => false,
      workingFor: (_id, day) => workingOn(day),
    });
    setRowOverrides((current) => ({ ...current, [date]: found ? { time: found.time } : { skipped: true } }));
  }

  /** `zoneChecked`: the person has confirmed the time although this device is in another time zone than the clinic. */
  async function submit(zoneChecked = false) {
    if (!selectedTime) return setError('Choose a time.');
    if (!therapistId) return setError('Choose a therapist first.');

    if (!rescheduleAppointment) {
      if (department === 'ward') {
        if (!admissionId) return setError('Choose an admitted patient first.');
      } else {
        const existing = patientId ? patients?.find((patient) => patient.id === patientId) : undefined;
        const finalName = patientMode === 'find' ? existing?.name ?? '' : patientName.trim();
        const finalPhone = patientMode === 'find' ? (existing?.phone || patientPhone).trim() : patientPhone.trim();
        if (patientMode === 'find' && !existing) return setError('Choose a patient, or switch to New patient.');
        if (!finalName) return setError('Enter a patient name.');
        if (patientMode === 'new' && similar.length > 0 && !differentConfirmed) {
          return setError('This patient may already be on file. Choose "Use this patient" or "Different person".');
        }
        if (!finalPhone) return setError('No phone on file. Enter one to confirm the booking.');
      }

      if (repeat) {
        if (activeRows.length < 2) return setError('Repeat bookings need 2 or more sessions.');
        if (unresolved > 0) return setError('Some sessions clash. Change their time or skip them.');
      }
    }

    const zone = zoneChecked ? null : zoneQuestion(clinic, new Date(localDateTimeToIso(selectedDate, selectedTime)));
    if (zone) {
      setError(null);
      setConfirmPrompt({ ...zone, confirmLabel: 'Yes, save it', run: () => void submit(true) });
      return;
    }

    const scheduledMinutes = Number(selectedTime.slice(0, 2)) * 60 + Number(selectedTime.slice(3, 5));
    const hoursStatus = slotHoursStatus({
      minutes: scheduledMinutes,
      length: lengthMinutes,
      working: workingNow,
      clinicHours: clinicHoursIn,
      clinicWorking: clinicOpenNow,
    });

    if (hoursStatus !== 'ok') {
      const confirmMsg =
        hoursStatus === 'outside_clinic'
          ? (() => {
            const closure = closureOverlapping(clinicOpenNow, scheduledMinutes, lengthMinutes);
            return closure ? `The clinic is closed ${minutesLabel(closure.start)} – ${minutesLabel(closure.end)}. Book anyway?` : 'Outside clinic hours. Book anyway?';
          })()
          : workingNow.length > 0
            ? `Outside ${therapistName ? `${therapistName}'s` : 'working'} hours (${workingNow.map((i) => `${minutesLabel(i.start)}–${minutesLabel(i.end)}`).join(', ')}). Book anyway?`
            : `${therapistName ? `${therapistName}` : 'This therapist'} isn't working this day. Book anyway?`;

      setConfirmPrompt({
        title: hoursStatus === 'outside_clinic' ? 'Outside clinic hours' : 'Outside working hours',
        message: confirmMsg,
        confirmLabel: rescheduleAppointment ? 'Move anyway' : 'Book anyway',
        run: () => void executeSave(),
      });
      return;
    }

    await executeSave();
  }

  async function executeSave() {
    const scheduledAt = localDateTimeToIso(selectedDate, selectedTime!);

    if (rescheduleAppointment) {
      setBusy(true);
      setError(null);
      try {
        await bookingService.rescheduleAppointment(rescheduleAppointment.id, scheduledAt, lengthMinutes);
        onBooked?.({
          kind: 'rescheduled',
          appointmentId: rescheduleAppointment.id,
          scheduledAt,
          durationMinutes: lengthMinutes,
          patientName: rescheduleAppointment.patientName,
          patientPhone: rescheduleAppointment.patientPhone,
          therapistId,
          location,
        });
        onClose();
      } catch (submitError) {
        setError(toFriendlyMessage(submitError));
      } finally {
        setBusy(false);
      }
      return;
    }

    const existing = patientId ? patients?.find((patient) => patient.id === patientId) : undefined;
    const finalName = patientMode === 'find' ? existing?.name ?? '' : patientName.trim();
    const finalPhone = patientMode === 'find' ? (existing?.phone || patientPhone).trim() : patientPhone.trim();

    if (department === 'ward') {
      setBusy(true);
      setError(null);
      try {
        const starts = repeat ? activeRows.map((row) => localDateTimeToIso(row.date, row.time)) : [scheduledAt];
        const appointmentId = await bookingService.bookWardRounds({
          clinicId: clinic.id,
          admissionId: admissionId as UUID,
          therapistId,
          starts,
          durationMinutes: lengthMinutes,
        });
        onBooked?.({
          kind: 'booked',
          appointmentId,
          scheduledAt: starts[0],
          durationMinutes: lengthMinutes,
          patientName: finalName,
          patientPhone: finalPhone,
          therapistId,
          location,
          ...(repeat ? { sessions: starts.length } : {}),
        });
        onClose();
      } catch (submitError) {
        setError(toFriendlyMessage(submitError));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (repeat) {
      setBusy(true);
      setError(null);
      try {
        const starts = activeRows.map((row) => localDateTimeToIso(row.date, row.time));
        const seriesId = await bookingService.confirmBookingSeries({
          clinicId: clinic.id,
          patientId: patientMode === 'find' ? patientId || null : null,
          patientName: finalName,
          patientPhone: finalPhone,
          therapistId,
          starts,
          durationMinutes: lengthMinutes,
          location,
        });
        onBooked?.({
          kind: 'booked',
          appointmentId: seriesId,
          scheduledAt: starts[0],
          durationMinutes: lengthMinutes,
          patientName: finalName,
          patientPhone: finalPhone,
          therapistId,
          location,
          sessions: starts.length,
        });
        onClose();
      } catch (submitError) {
        setError(toFriendlyMessage(submitError));
      } finally {
        setBusy(false);
      }
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const appointmentId = await bookingService.confirmBookingSlot({
        clinicId: clinic.id,
        patientId: patientMode === 'find' ? patientId || null : null,
        patientName: finalName,
        patientPhone: finalPhone,
        therapistId,
        scheduledAt,
        requestId: requestId ?? linkedRequestId,
        durationMinutes: lengthMinutes,
        location,
      });
      onBooked?.({
        kind: 'booked',
        appointmentId,
        scheduledAt,
        durationMinutes: lengthMinutes,
        patientName: finalName,
        patientPhone: finalPhone,
        therapistId,
        location,
      });
      onClose();
    } catch (submitError) {
      setError(toFriendlyMessage(submitError));
    } finally {
      setBusy(false);
    }
  }

  const title = isReschedule ? 'Reschedule' : requestId ? 'Confirm request' : 'New booking';
  const submitLabel = isReschedule ? 'Move appointment' : repeat && activeRows.length > 1 ? `Book ${activeRows.length} sessions` : 'Confirm booking';
  const timeLabel = selectedTime ? minutesLabel(Number(selectedTime.slice(0, 2)) * 60 + Number(selectedTime.slice(3, 5))) : null;
  const summary = selectedTime
    ? `${displayDate(selectedDate)}, ${timeLabel} · ${lengthLabel(lengthMinutes)}${therapistName ? ` · ${therapistName}` : ''}`
    : null;
  const roster = [...(deptTherapists ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const colorOf = (id: string) => {
    const t = roster.find((t) => t.id === id);
    return t ? therapistColor(t.id, t.color) : 'var(--slate)';
  };
  const mainSlots = anyTherapist ? anySlots : workingSlots;
  const dayParts = [
    { label: 'Morning', slots: mainSlots.filter((slot) => slot.minutes < 12 * 60) },
    { label: 'Afternoon', slots: mainSlots.filter((slot) => slot.minutes >= 12 * 60 && slot.minutes < 17 * 60) },
    { label: 'Evening', slots: mainSlots.filter((slot) => slot.minutes >= 17 * 60) },
  ].filter((part) => part.slots.length > 0);
  const outsideDayParts = [
    { label: 'Morning', slots: outsideSlots.filter((slot) => slot.minutes < 12 * 60) },
    { label: 'Afternoon', slots: outsideSlots.filter((slot) => slot.minutes >= 12 * 60 && slot.minutes < 17 * 60) },
    { label: 'Evening', slots: outsideSlots.filter((slot) => slot.minutes >= 17 * 60) },
  ].filter((part) => part.slots.length > 0);
  const chip = (on: boolean) =>
    `flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium ${on ? 'border-[var(--teal)] bg-[var(--teal)] text-white' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]/50'
    }`;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--ink)]/45 sm:items-center sm:p-4" onClick={() => void requestClose()}>
      <div
        ref={dialogRef} role="dialog"
        aria-modal="true"
        aria-labelledby="book-slot-title"
        className="flex h-[94dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-[var(--surface)] shadow-xl sm:h-auto sm:max-h-[90dvh] sm:max-w-lg sm:rounded-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Header — stays put while the body scrolls. */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-4 pb-3 pt-3 sm:px-6 sm:pt-5">
          <div className="min-w-0">
            <span aria-hidden className="mx-auto mb-2 block h-1 w-10 rounded-full bg-[var(--border)] sm:hidden" />
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="book-slot-title" className="font-display text-lg font-semibold text-[var(--ink)]">{title}</h2>
              <DepartmentPill department={department} full />
            </div>
            {rescheduleAppointment && (
              <p className="truncate text-sm text-[var(--muted)]">
                <span className="font-display font-medium text-[var(--ink)]">{rescheduleAppointment.patientName}</span>, now{' '}
                {displayDate(toLocalDateStr(new Date(rescheduleAppointment.scheduledAt)))}, {minutesLabel(minutesOfDay(rescheduleAppointment.scheduledAt))}
              </p>
            )}
          </div>
          <button type="button" aria-label="Close" className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--paper)]" onClick={() => void requestClose()} disabled={busy}>
            <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-4 py-4 sm:px-6">
          <TimeZoneNotice clinic={clinic} />
          {requestId && (requestNotes || requestPreferredTimeText || requestAsked) && (
            <div className="rounded-xl bg-[var(--amber-light)] px-3 py-2.5 text-sm text-[var(--ink)]">
              {requestAsked && (
                <p>
                  <span className="text-[var(--muted)]">Asked for</span> {requestAsked}
                </p>
              )}
              {requestPreferredTimeText && (
                <p>
                  <span className="text-[var(--muted)]">Requested</span> {requestPreferredTimeText}
                  {askedTimeTaken && <span className="font-medium text-[var(--rust)]"> — now booked, pick another time</span>}
                </p>
              )}
              {requestNotes && <p className="mt-0.5"><span className="text-[var(--muted)]">Reason</span> {requestNotes}</p>}
            </div>
          )}

          {!isReschedule && department === 'ward' && (
            <section aria-labelledby="book-patient">
              <h3 id="book-patient" className={`${sectionTitle} mb-2`}>Admitted patient</h3>
              <label className="block text-xs font-medium text-[var(--muted)]">
                Patient (live stay)
                <select
                  className={`mt-1 block ${inputCls}`}
                  value={admissionId}
                  onChange={(e) => {
                    const aid = e.target.value as UUID;
                    setAdmissionId(aid);
                    const stay = (openAdmissions ?? []).find((s) => s.id === aid);
                    if (stay) {
                      setPatientId(stay.patientId);
                      const p = (patients ?? []).find((pt) => pt.id === stay.patientId);
                      if (p) {
                        setPatientName(p.name);
                        setPatientPhone(p.phone ?? '');
                      }
                    }
                  }}
                >
                  <option value="">Select admitted patient...</option>
                  {(openAdmissions ?? []).map((stay) => {
                    const p = (patients ?? []).find((pt) => pt.id === stay.patientId);
                    return (
                      <option key={stay.id} value={stay.id}>
                        {p?.name ?? 'Unknown'} {stay.wardBed ? `(${stay.wardBed})` : ''}
                      </option>
                    );
                  })}
                </select>
              </label>
              {(openAdmissions ?? []).length === 0 && (
                <p className="mt-1.5 text-xs text-[var(--rust)]">
                  Nobody is currently admitted. Admit a patient first before booking ward rounds.
                </p>
              )}
            </section>
          )}

          {!isReschedule && department !== 'ward' && (
            <section aria-labelledby="book-patient">
              <div className="mb-2 flex items-center justify-between gap-3">
                <h3 id="book-patient" className={sectionTitle}>Patient</h3>
                <div className="flex rounded-lg bg-[var(--paper)] p-0.5" role="group" aria-label="Patient type">
                  {(['find', 'new'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={patientMode === mode}
                      onClick={() => setPatientMode(mode)}
                      className={`min-h-9 rounded-md px-3 text-xs font-medium ${patientMode === mode ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm' : 'text-[var(--muted)]'}`}
                    >
                      {mode === 'find' ? 'Existing patient' : 'New patient'}
                    </button>
                  ))}
                </div>
              </div>
              {patientMode === 'find' ? (
                <div className="space-y-3">
                  <SearchableSelect label="" value={patientId} onChange={(value) => setPatientId(value as UUID)} options={patientOptions}
                    placeholder="Search name or phone"
                    emptyText="No patient found"
                    emptyAction={(query, close) => (
                      <button
                        type="button"
                        className={pillSmAccent}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => {
                          close();
                          setPatientId('');
                          setPatientMode('new');
                          // What was typed is a phone number or a name.
                          if (query.replace(/\D/g, '').length >= 5 && !/[a-z]/i.test(query)) setPatientPhone(query);
                          else setPatientName(query);
                        }}
                      >
                        Add {query} as a new patient
                      </button>
                    )}
                  />
                  {patientId && !patients?.find((p) => p.id === patientId)?.phone && (
                    <Field label="Phone (none on file)" htmlFor="book-phone"><PhoneField id="book-phone" value={patientPhone} onChange={setPatientPhone} /></Field>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Patient name"><input className={inputCls} autoComplete="name" value={patientName} onChange={(event) => setPatientName(event.target.value)} /></Field>
                  <Field label="Phone" htmlFor="book-phone"><PhoneField id="book-phone" value={patientPhone} onChange={setPatientPhone} /></Field>
                  <div className="sm:col-span-2">
                    <SimilarPatients
                      matches={similar}
                      lastVisitOn={lastVisitOn}
                      differentConfirmed={differentConfirmed}
                      onUse={(p) => {
                        setPatientMode('find');
                        setPatientId(p.id);
                      }}
                      onDifferent={() => setDifferentKey(similarKey)}
                    />
                  </div>
                </div>
              )}
              {(attendance || alreadyBooked) && (
                <div className="mt-3 space-y-2">
                  <AttendanceNote attendance={attendance} />
                  {alreadyBooked && (
                    <p className="rounded-lg bg-[var(--teal-light)] px-3 py-2 text-xs text-[var(--ink)]">
                      Already booked: {displayDate(toLocalDateStr(new Date(alreadyBooked.scheduledAt)))}, {minutesLabel(minutesOfDay(alreadyBooked.scheduledAt))}.
                    </p>
                  )}
                </div>
              )}
            </section>
          )}
          {isReschedule && attendance && <AttendanceNote attendance={attendance} />}

          <section aria-labelledby="book-who">
            <h3 id="book-who" className={`${sectionTitle} mb-2`}>Therapist and length</h3>
            {therapistLocked ? (
              <p className="mb-3 flex items-center gap-2 text-sm text-[var(--ink)]">
                <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: therapistId ? colorOf(therapistId) : 'var(--slate)' }} />
                {therapistName ?? 'Unassigned'}
              </p>
            ) : (
              <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0" role="radiogroup" aria-label="Therapist">
                {offered.length > 1 && (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={anyTherapist}
                    onClick={() => {
                      setAnyTherapist(true);
                      setTherapistTouched(true);
                      if (!selectedTime || !freeAt(clockMinutes(selectedTime)).some((t) => t.id === therapistId)) {
                        setSelectedTime(null);
                        setTherapistId('');
                      }
                    }}
                    className={chip(anyTherapist)}
                  >
                    Any therapist
                  </button>
                )}
                {roster.filter((t) => !onlyTherapistIds || onlyTherapistIds.includes(t.id) || t.id === therapistId).map((therapist) => (
                  <button
                    key={therapist.id}
                    type="button"
                    role="radio"
                    aria-checked={!anyTherapist && therapistId === therapist.id}
                    onClick={() => { setTherapistId(therapist.id); setAnyTherapist(false); setTherapistTouched(true); keepTimeIf({ therapistId: therapist.id }); }}
                    className={chip(!anyTherapist && therapistId === therapist.id)}
                  >
                    <span aria-hidden className="h-2.5 w-2.5 rounded-full ring-2 ring-white/70" style={{ background: colorOf(therapist.id) }} />
                    {therapist.name}
                  </button>
                ))}
              </div>
            )}
            {location === 'home' && chosenPatient && (
              <p className="mb-2 rounded-lg bg-[var(--teal-light)] px-2.5 py-1.5 text-xs text-[var(--teal-strong)]">
                {chosenPatient.address ? chosenPatient.address : 'No address on file yet. Add one from the patient profile.'}
              </p>
            )}
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Length">
              {lengthOptions.map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  role="radio"
                  aria-checked={lengthMinutes === minutes}
                  onClick={() => { setLengthMinutes(minutes); keepTimeIf({ length: minutes }); }}
                  className={`min-h-9 min-w-14 rounded-lg border px-2.5 text-xs font-medium ${lengthMinutes === minutes ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]' : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                >
                  {lengthLabel(minutes)}
                </button>
              ))}
            </div>
          </section>

          <section aria-labelledby="book-date">
            <div className="mb-2 flex items-center justify-between">
              <h3 id="book-date" className={sectionTitle}>Day</h3>
              <button type="button" className="min-h-9 text-xs font-medium text-[var(--teal)] hover:underline" onClick={() => setShowLater((current) => !current)}>
                {showLater ? 'Hide calendar' : 'Other date'}
              </button>
            </div>
            <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" role="radiogroup" aria-label="Day">
              {quickDates.map((date, index) => {
                const dayClosed = isClosedDay(date, closedWeekdays, deptClosedDates).closed;
                const value = new Date(`${date}T00:00:00`);
                const on = selectedDate === date;
                return (
                  <button
                    key={date}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={`${index === 0 ? 'Today' : index === 1 ? 'Tomorrow' : displayDate(date)}${dayClosed ? ', closed' : ''}`}
                    onClick={() => { setSelectedDate(date); keepTimeIf({ date }); }}
                    className={`flex h-14 w-12 shrink-0 flex-col items-center justify-center rounded-xl border text-center leading-none sm:w-auto sm:flex-1 ${on ? 'border-[var(--teal)] bg-[var(--teal)] text-white' : dayClosed ? 'border-[var(--border)] bg-[var(--slate-light)] text-[var(--muted)]' : 'border-[var(--border)] text-[var(--ink)] hover:border-[var(--teal)]/50'
                      }`}
                  >
                    <span className={`text-[10px] font-medium ${on ? 'text-white/80' : 'text-[var(--muted)]'}`}>
                      {index === 0 ? 'Today' : value.toLocaleDateString('en-IN', { weekday: 'short' })}
                    </span>
                    <span className="mt-1 text-base font-semibold tabular-nums">{value.getDate()}</span>
                  </button>
                );
              })}
            </div>
            {(showLater || !quickDates.includes(selectedDate)) && (
              <input type="date" aria-label="Date" className={`${inputCls} mt-3`} value={selectedDate} onChange={(event) => { setSelectedDate(event.target.value); keepTimeIf({ date: event.target.value }); }} />
            )}
          </section>

          <section aria-labelledby="book-time">
            <div className="mb-2 flex items-center justify-between">
              <h3 id="book-time" className={sectionTitle}>Time</h3>
              <button type="button" className={pillSmAccent} onClick={pickFirstAvailable}>
                First available
              </button>
            </div>
            {closed.closed && (
              <p role="status" className="mb-3 rounded-lg bg-[var(--slate-light)] p-3 text-sm text-[var(--slate)]">
                {closed.kind === 'holiday'
                  ? `The clinic is closed this day${closed.label ? ` (${closed.label})` : ''}.`
                  : 'The clinic is normally closed on this day.'}{' '}
                You can still book, but check first.
              </p>
            )}
            {!therapistId && !anyTherapist ? (
              <p className="rounded-lg bg-[var(--paper)] p-3 text-sm text-[var(--muted)]">Choose a therapist to see free times.</p>
            ) : (
              <>
                {anyTherapist && anySlots.length === 0 && (
                  <p className="mb-2 rounded-lg bg-[var(--paper)] p-3 text-sm text-[var(--muted)]">Nobody is free this day. Try another day, or choose a therapist to book outside hours.</p>
                )}
                {!anyTherapist && workingSlots.length === 0 && (
                  <p className="mb-2 rounded-lg bg-[var(--paper)] p-3 text-sm text-[var(--muted)]">{therapistName ?? 'This therapist'} isn't working this day.</p>
                )}
                {dayParts.length > 0 && (
                  <div className="space-y-3">
                    {dayParts.map((part) => (
                      <div key={part.label}>
                        <p className="mb-1.5 text-[11px] font-medium text-[var(--muted)]">{part.label}</p>
                        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5">{part.slots.map(renderSlot)}</div>
                      </div>
                    ))}
                  </div>
                )}
                {freeNow.length > 0 && (
                  <div className="mt-3 rounded-lg bg-[var(--paper)] px-3 py-2.5">
                    <p className="mb-1.5 text-xs font-medium text-[var(--muted)]">Free at {minutesLabel(clockMinutes(selectedTime!))}</p>
                    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Free then">
                      {freeNow.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          role="radio"
                          aria-checked={therapistId === t.id}
                          onClick={() => setTherapistId(t.id)}
                          className={`flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium ${therapistId === t.id ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'}`}
                        >
                          <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: colorOf(t.id) }} />
                          {t.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {!anyTherapist && outsideSlots.length > 0 && (
                  <div className="mt-3">
                    <button
                      type="button"
                      aria-expanded={isOutsideExpanded}
                      className="min-h-9 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)]"
                      onClick={() => setShowOffHours((current) => !current)}
                    >
                      <span aria-hidden="true">{isOutsideExpanded ? '▾ ' : '▸ '}</span>Outside hours ({outsideSlots.length})
                    </button>
                    {isOutsideExpanded && (
                      <div className="mt-2 space-y-3">
                        {outsideDayParts.map((part) => (
                          <div key={part.label}>
                            <p className="mb-1.5 text-[11px] font-medium text-[var(--muted)]">{part.label}</p>
                            <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5">{part.slots.map(renderSlot)}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </section>

          {!isReschedule && !requestId && (
            <section className="rounded-xl border border-[var(--border)]">
              <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 px-3 text-sm font-medium text-[var(--ink)]">
                <span>
                  Repeat this booking
                  <span className="block text-xs font-normal text-[var(--muted)]">Same time, selected days</span>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label="Repeat this booking"
                  className="h-5 w-9 shrink-0 cursor-pointer appearance-none rounded-full bg-[var(--border)] transition-colors before:block before:h-4 before:w-4 before:translate-x-0.5 before:rounded-full before:bg-white before:shadow before:transition-transform checked:bg-[var(--teal)] checked:before:translate-x-[18px]"
                  checked={repeat}
                  onChange={(event) => {
                    setRepeat(event.target.checked);
                    if (event.target.checked && repeatDays.length === 0) {
                      setRepeatDays([localDateTime(selectedDate, '00:00').getDay()]);
                    }
                  }}
                />
              </label>
              {repeat && (
                <div className="space-y-3 border-t border-[var(--border)] p-3">
                  <div>
                    <p className="mb-1.5 text-xs font-medium text-[var(--muted)]">On</p>
                    <div className="grid grid-cols-7 gap-1" role="group" aria-label="Repeat on">
                      {[1, 2, 3, 4, 5, 6, 0].map((day) => {
                        const on = repeatDays.includes(day);
                        return (
                          <button
                            key={day}
                            type="button"
                            aria-pressed={on}
                            onClick={() => setRepeatDays((current) => (on ? current.filter((d) => d !== day) : [...current, day]))}
                            className={`min-h-10 rounded-lg border text-xs font-medium ${on ? 'border-[var(--teal)] bg-[var(--teal)] text-white' : 'border-[var(--border)] text-[var(--ink)]'}`}
                          >
                            {WEEKDAY_NAMES[day].slice(0, 3)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="flex items-end gap-3">
                    <Field label="Sessions">
                      <input
                        type="number"
                        inputMode="numeric"
                        min={2}
                        max={52}
                        className={`${inputCls} w-24`}
                        value={repeatCount}
                        onChange={(event) => {
                          setRepeatCountTouched(true);
                          setRepeatCount(Math.max(2, Math.min(52, Number(event.target.value) || 2)));
                        }}
                      />
                    </Field>
                    {packageLeft !== null && packageLeft >= 2 && (
                      <p className="pb-2 text-xs text-[var(--muted)]">{packageLeft} sessions left in their package</p>
                    )}
                  </div>
                  {!selectedTime ? (
                    <p className="text-xs text-[var(--muted)]">Pick a time to see the dates.</p>
                  ) : (
                    <ul className="max-h-64 space-y-1.5 overflow-y-auto" aria-label="Planned sessions">
                      {plannedRows.map((row, index) => (
                        <li
                          key={row.date}
                          className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs ${row.skipped ? 'bg-[var(--paper)] text-[var(--muted)] line-through' : row.problem ? 'bg-[var(--rust-light)] text-[var(--rust-text)]' : 'bg-[var(--moss-light)] text-[var(--ink)]'
                            }`}
                        >
                          <span>
                            {index + 1}. {displayDate(row.date)}, {minutesLabel(Number(row.time.slice(0, 2)) * 60 + Number(row.time.slice(3, 5)))}
                            {!row.skipped && row.problem === 'clash' && ', clashes'}
                            {!row.skipped && row.problem === 'off-hours' && ', outside hours'}
                            {!row.skipped && row.problem === 'past' && ', in the past'}
                          </span>
                          <span className="flex shrink-0 gap-2">
                            {!row.skipped && row.problem && (
                              <button type="button" className="font-medium underline" onClick={() => findTimeFor(row.date)}>
                                Find a time
                              </button>
                            )}
                            <button
                              type="button"
                              className="font-medium underline"
                              onClick={() =>
                                setRowOverrides((current) => ({ ...current, [row.date]: { ...current[row.date], skipped: !row.skipped } }))
                              }
                            >
                              {row.skipped ? 'Undo' : 'Skip'}
                            </button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {selectedTime && (
                    <p className="text-xs text-[var(--muted)]">
                      {activeRows.length} session{activeRows.length === 1 ? '' : 's'}
                      {unresolved > 0 ? `, ${unresolved} need a new time or skip` : ', all free'}
                    </p>
                  )}
                </div>
              )}
            </section>
          )}
        </div>

        {/* Footer — what will be booked, then the action. */}
        <div className="border-t border-[var(--border)] bg-[var(--surface)] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-4">
          <ErrorNote message={error} />
          {linkableRequest && (
            <label className="mb-2 flex items-start gap-2 text-xs text-[var(--ink)]">
              <input type="checkbox" className="mt-0.5" checked={!skipEnquiryLink} onChange={(event) => setSkipEnquiryLink(!event.target.checked)} />
              <span>Also mark {linkableRequest.name}&apos;s open enquiry as booked</span>
            </label>
          )}
          <p className="mb-2 truncate text-sm text-[var(--ink)]" aria-live="polite">
            {summary ?? <span className="text-[var(--muted)]">Pick a time to continue</span>}
          </p>
          <button type="button" className={`${btnPrimary} w-full`} onClick={() => void submit()} disabled={busy}>
            {busy ? 'Saving…' : submitLabel}
          </button>
        </div>
      </div>
      {confirmPrompt && (
        <ConfirmDialog
          open={confirmPrompt !== null}
          title={confirmPrompt.title}
          message={confirmPrompt.message}
          confirmLabel={confirmPrompt.confirmLabel ?? 'Book anyway'}
          onCancel={() => setConfirmPrompt(null)}
          onConfirm={() => {
            const run = confirmPrompt.run;
            setConfirmPrompt(null);
            run();
          }}
        />
      )}
    </div>
  );
}

/** "17:30" as minutes after midnight. */
const clockMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

const sectionTitle = 'text-sm font-semibold text-[var(--ink)]';
