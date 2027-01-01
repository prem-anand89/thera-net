export type PushKind =
  | 'appointment_confirmed'
  | 'appointment_rescheduled'
  | 'appointment_cancelled'
  | 'appointment_reassigned'
  | 'booking_request'
  | 'overnight_requests'
  | 'low_rating_feedback'
  | 'hep_high_pain'
  | 'payslip_request'
  | 'payslip_decision'
  | 'leave_request'
  | 'leave_decision';

/**
 * A security alert, deliberately NOT a PushKind: PushKind needs a Settings switch (PUSH_CATEGORY_BY_KIND) and an admin
 * must not be able to mute "someone is guessing a desk PIN". No category means send-push never filters it out.
 */
export type DeskPushKind = 'desk_pin_locked';

/** Attendance alerts to one person; it has a Settings switch ('attendance' in PUSH_CATEGORY_BY_KIND). */
export type AttendancePushKind = 'clock_out_reminder';

/**
 * To a new clinic's admins, once, the day after joining while no visit is logged. Not a PushKind: one alert ever needs no switch
 * in Settings. TheraNet's owner has the switch (Messages, Automatic).
 */
export type SetupPushKind = 'setup_reminder';

export interface PushPayload {
  title: string;
  body: string;
  tag: string;
  url: string;
  /** Buzz again when this replaces a notification with the same tag. */
  renotify?: boolean;
}

export interface BookingDetails {
  patientName: string;
  date: string | null;
  timeLabel: string | null;
}

const SLOT_LABEL = /^(1[0-2]|0?[1-9]):[0-5]\d (AM|PM)$/;
const MAX_NAME_LENGTH = 60;

function formatTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric', minute: '2-digit', hour12: true, timeZone,
  }).format(new Date(iso));
}

function formatDate(ymd: string, _timeZone: string): string {
  // A calendar date has no time zone: format it as the UTC date it names.
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric', month: 'short', timeZone: 'UTC',
  }).format(new Date(`${ymd}T00:00:00Z`));
}

/** Only the booking form's own `H:MM AM|PM` slot labels pass; anything else is dropped. */
export function sanitizeSlotLabel(raw: string | null): string | null {
  return raw && SLOT_LABEL.test(raw) ? raw : null;
}

/** Strips control characters and caps length so a stored name can't break the notification. */
export function sanitizePatientName(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_NAME_LENGTH);
}

export function buildBookingRequestPayload(details: BookingDetails, timeZone: string, hideName = false): PushPayload {
  const name = hideName ? '' : sanitizePatientName(details.patientName);
  const date = details.date ? formatDate(details.date, timeZone) : null;
  const parts = [name, date, sanitizeSlotLabel(details.timeLabel)].filter(Boolean);
  return {
    title: 'New booking request',
    body: parts.join(' · '),
    tag: 'booking-request',
    url: '/schedule?tab=bookings',
  };
}

/**
 * The morning note for booking requests: those that arrived while pushes were paused (quiet hours) and those still
 * pending after more than a day. No names. Either count may be 0, never both.
 */
export function buildOvernightRequestsPayload(overnight: number, overADay = 0): PushPayload {
  const plural = (n: number) => `booking request${n === 1 ? '' : 's'}`;
  let body: string;
  if (overnight > 0 && overADay > 0) {
    body = `${overnight} new ${plural(overnight)} came in overnight, ${overADay} waiting over a day`;
  } else if (overnight > 0) {
    body = `${overnight} new ${plural(overnight)} came in overnight`;
  } else {
    body = `${overADay} ${plural(overADay)} waiting over a day`;
  }
  return {
    title: 'Booking requests waiting',
    body,
    tag: 'booking-request',
    url: '/schedule?tab=bookings',
  };
}

/** "Today", "Tomorrow" or "Wed 21 Oct" for a local date, relative to the local date `today`. */
export function relativeDayLabel(ymd: string, today: string): string {
  if (ymd === today) return 'Today';
  const [y, m, d] = today.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  const tomorrow = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
  if (ymd === tomorrow) return 'Tomorrow';
  return new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`));
}

export interface AppointmentPushInput {
  kind: Exclude<PushKind, 'booking_request' | 'overnight_requests' | 'low_rating_feedback' | 'hep_high_pain' | 'payslip_request' | 'payslip_decision' | 'leave_request' | 'leave_decision'>;
  appointmentId: string;
  therapistId: string;
  /** Null when the recipient asked to keep patient names off notifications. */
  patientName: string | null;
  startsAt: string;
  /** The appointment's local date and today's local date, both YYYY-MM-DD in the clinic's zone. */
  localDate: string;
  today: string;
  timeZone: string;
  /** Appointments added for this therapist in the last few minutes (this one included); more than one collapses into one notification. */
  recentNewCount?: number;
}

const TITLES: Record<AppointmentPushInput['kind'], string> = {
  appointment_confirmed: 'New appointment',
  appointment_rescheduled: 'Appointment moved',
  appointment_cancelled: 'Appointment cancelled',
  appointment_reassigned: 'Appointment reassigned',
};

/**
 * One notification per appointment change, telling what happened and to whom and when. A burst of new
 * bookings for one therapist shares one tag, so the phone shows a single "3 new appointments" instead of three.
 * Tapping opens that day with the appointment's details.
 */
export function buildAppointmentPayload(input: AppointmentPushInput): PushPayload & { renotify: boolean } {
  const when = `${relativeDayLabel(input.localDate, input.today)}, ${formatTime(input.startsAt, input.timeZone)}`;
  const who = input.patientName ? sanitizePatientName(input.patientName) : '';
  const url = `/schedule?tab=bookings&view=schedule&mode=day&date=${input.localDate}&appointment=${input.appointmentId}`;
  const burst = input.kind === 'appointment_confirmed' && (input.recentNewCount ?? 1) > 1;
  if (input.kind === 'appointment_confirmed') {
    return {
      title: burst ? `${input.recentNewCount} new appointments` : TITLES.appointment_confirmed,
      body: burst ? `Latest: ${[who, when].filter(Boolean).join(' · ')}` : [who, when].filter(Boolean).join(' · '),
      // Every new booking for this therapist replaces the last one, so a burst reads as one count.
      tag: `appt-new:${input.therapistId}`,
      url,
      renotify: true,
    };
  }
  const detail = input.kind === 'appointment_reassigned' ? `${[who, when].filter(Boolean).join(' · ')} · now with someone else` : [who, when].filter(Boolean).join(' · ');
  return { title: TITLES[input.kind], body: detail, tag: `appt:${input.appointmentId}`, url, renotify: true };
}

export function buildPayload(kind: PushKind, when: string | null, timeZone: string): PushPayload {
  const at = when ? formatTime(when, timeZone) : '';
  switch (kind) {
    case 'appointment_confirmed':
      return { title: 'TheraNet', body: `Appointment confirmed at ${at}`, tag: 'appointment', url: '/schedule?tab=bookings' };
    case 'appointment_rescheduled':
      return { title: 'TheraNet', body: `Appointment rescheduled to ${at}`, tag: 'appointment', url: '/schedule?tab=bookings' };
    case 'appointment_cancelled':
      return { title: 'TheraNet', body: `Appointment at ${at} cancelled`, tag: 'appointment', url: '/schedule?tab=bookings' };
    case 'appointment_reassigned':
      return { title: 'TheraNet', body: `Appointment at ${at} moved to another therapist`, tag: 'appointment', url: '/schedule?tab=bookings' };
    case 'low_rating_feedback':
      return { title: 'TheraNet', body: 'New low-rated feedback, open to review', tag: 'feedback', url: '/schedule?tab=feedback' };
    case 'booking_request':
      throw new Error('booking_request uses buildBookingRequestPayload');
    case 'overnight_requests':
      throw new Error('overnight_requests uses buildOvernightRequestsPayload');
    case 'hep_high_pain':
      throw new Error('hep_high_pain uses buildHepPainPayload');
    case 'payslip_request':
    case 'payslip_decision':
      throw new Error('payslip kinds use buildPayslipPayload');
    case 'leave_request':
    case 'leave_decision':
      throw new Error('leave kinds use buildLeavePayload');
  }
}

export interface HepPainDetails {
  /** The patient's first name, or null when the recipient hides patient names. */
  patientFirstName: string | null;
  painScore: number;
  /** The first exercise the patient marked as painful; null when none was marked or it must not be shown. */
  exerciseTitle: string | null;
  programId: string;
  patientId: string;
  /** The clinic day of the report (YYYY-MM-DD), so the phone keeps one alert per program per day. */
  logDate: string;
}

/**
 * HEP (amendment 53): a session pain score of 7 or more. With names hidden the alert names neither the patient nor the
 * exercise (an exercise title can itself be sensitive). Never contains a note, PIN, phone number or token.
 */
export function buildHepPainPayload(d: HepPainDetails, hideName = false): PushPayload {
  const score = `${Math.max(0, Math.min(10, Math.round(d.painScore)))}/10`;
  const who = hideName ? '' : sanitizePatientName(d.patientFirstName ?? '');
  const after = !hideName && d.exerciseTitle ? ` after ${sanitizePatientName(d.exerciseTitle)}` : '';
  return {
    title: `Pain ${score} reported`,
    body: who ? `${who} reported pain ${score}${after}` : `A patient reported pain ${score}${after}`,
    tag: `hep-pain-${d.programId}-${d.logDate}`,
    url: `/patients/${d.patientId}?view=home-program`,
    renotify: true,
  };
}

export interface PayslipDetails {
  kind: 'payslip_request' | 'payslip_decision';
  therapistName: string;
  year: number;
  month: number;
  /** For a decision: whether the slip was issued (true) or declined (false). */
  issued?: boolean;
  requestId: string;
}

/** A payslip request (to admins) or its answer (to the therapist). Never carries amounts. */
export function buildPayslipPayload(d: PayslipDetails): PushPayload {
  const monthLabel = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(d.year, d.month - 1, 1)));
  if (d.kind === 'payslip_request') {
    return {
      title: 'Payslip requested',
      body: `${sanitizePatientName(d.therapistName)} asked for the ${monthLabel} payslip`,
      tag: `payslip-${d.requestId}`,
      url: '/insights?tab=payouts&section=therapists',
      renotify: true,
    };
  }
  return {
    title: d.issued ? 'Payslip ready' : 'Payslip request declined',
    body: d.issued ? `Your ${monthLabel} payslip is ready` : `Your ${monthLabel} payslip request was declined`,
    tag: `payslip-${d.requestId}`,
    url: '/my-pay',
    renotify: true,
  };
}

export interface LeaveDetails {
  kind: 'leave_request' | 'leave_decision';
  /** Whose leave it is (shown to admins and managers on a request). */
  personName: string;
  startDate: string;
  endDate: string;
  /** For a decision: how it ended. */
  outcome?: 'approved' | 'rejected' | 'cancelled';
  /** For a request: approved leave its owner took back. */
  withdrawn?: boolean;
  requestId: string;
}

function leaveRange(start: string, end: string): string {
  const f = (ymd: string, withMonth: boolean) =>
    new Intl.DateTimeFormat('en-IN', withMonth ? { day: 'numeric', month: 'short', timeZone: 'UTC' } : { day: 'numeric', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`));
  if (start === end) return f(start, true);
  return start.slice(0, 7) === end.slice(0, 7) ? `${f(start, false)}–${f(end, true)}` : `${f(start, true)} – ${f(end, true)}`;
}

/** A leave request (to admins and managers) or its outcome (to the person). Never carries the type or the reason. */
export function buildLeavePayload(d: LeaveDetails): PushPayload {
  const range = leaveRange(d.startDate, d.endDate);
  if (d.kind === 'leave_request') {
    return {
      title: d.withdrawn ? 'Leave withdrawn' : 'Leave requested',
      body: d.withdrawn ? `${sanitizePatientName(d.personName)} will be in after all, ${range}` : `${sanitizePatientName(d.personName)} asked for leave, ${range}`,
      tag: `leave-${d.requestId}`,
      url: '/team-leave',
      renotify: true,
    };
  }
  const outcome = d.outcome === 'rejected' ? 'was not approved' : d.outcome === 'cancelled' ? 'was cancelled' : 'is approved';
  return {
    title: d.outcome === 'rejected' ? 'Leave not approved' : d.outcome === 'cancelled' ? 'Leave cancelled' : 'Leave approved',
    body: `Your leave, ${range}, ${outcome}`,
    tag: `leave-${d.requestId}`,
    url: '/my-leave',
    renotify: true,
  };
}

/** The day after joining. The same words are in platform_admin.auto_emails ('alert'), for the owner to read. */
export function buildSetupReminderPayload(): PushPayload {
  return { title: 'Ready for your first visit?', body: 'Finish setting up, or log a visit now. It takes a minute.', tag: 'setup', url: '/setup' };
}

/** A desk PIN locked after 5 wrong tries (to the admins). Never carries the PIN or the attempts. */
export function buildDeskPinLockedPayload(d: { personName: string; pinId: string }): PushPayload {
  return {
    title: 'Desk PIN locked',
    body: `${sanitizePatientName(d.personName)}'s desk PIN is locked after 5 wrong tries.`,
    tag: `desk-pin-${d.pinId}`,
    url: '/team',
    renotify: true,
  };
}

/** To the person still clocked in after their shift (or 9 hours on a day off). No patient data. */
export function buildClockOutReminderPayload(d: { firstName: string; sessionId: string }): PushPayload {
  return {
    title: 'Still clocked in',
    body: `${sanitizePatientName(d.firstName)}, you are still clocked in. Tap to clock out.`,
    tag: `clock-out-${d.sessionId}`,
    url: '/workspace',
    renotify: true,
  };
}
