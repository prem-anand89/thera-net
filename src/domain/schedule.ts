import type { Appointment, WorkingHours } from './types';
import { phoneKey } from './phoneDigits';

export type ScheduleSlot = {
  minutes: number;
  time: string;
  label: string;
};

const pad = (value: number) => String(value).padStart(2, '0');

/** Calendar UI dates always use the browser's local day, never UTC. */
export function toLocalDateStr(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function localDateTime(date: string, time: string): Date {
  return new Date(`${date}T${time.length === 5 ? `${time}:00` : time}`);
}

export function localDateTimeToIso(date: string, time: string): string {
  return localDateTime(date, time).toISOString();
}

export function addDays(date: string, amount: number): string {
  const next = localDateTime(date, '00:00');
  next.setDate(next.getDate() + amount);
  return toLocalDateStr(next);
}

/** Monday is the first day of a TheraNet scheduling week. */
export function getWeekStart(date: string): string {
  const value = localDateTime(date, '00:00');
  const daysSinceMonday = (value.getDay() + 6) % 7;
  value.setDate(value.getDate() - daysSinceMonday);
  return toLocalDateStr(value);
}

export function addWeeks(date: string, amount: number): string {
  return addDays(getWeekStart(date), amount * 7);
}

export function weekDays(date: string): string[] {
  const start = getWeekStart(date);
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

export function generateScheduleSlots(
  slotDurationMinutes: number,
  startHour: number,
  endHour: number
): ScheduleSlot[] {
  const safeDuration = [15, 30, 45, 60].includes(slotDurationMinutes)
    ? slotDurationMinutes
    : 30;
  const slots: ScheduleSlot[] = [];
  for (let minutes = startHour * 60; minutes < endHour * 60; minutes += safeDuration) {
    const hour = Math.floor(minutes / 60);
    const minute = minutes % 60;
    const displayHour = hour % 12 || 12;
    slots.push({
      minutes,
      time: `${pad(hour)}:${pad(minute)}`,
      label: `${displayHour}:${pad(minute)} ${hour >= 12 ? 'PM' : 'AM'}`,
    });
  }
  return slots;
}

/** Staff start times come every 15 minutes: they fit a 30, 45 or 60 minute session alike. Public booking uses the slot length. */
export const START_STEP_MINUTES = 15;

/** How often staff can start an appointment (always 15 minutes; the old per-clinic setting is no longer read). */
export function startStepMinutes(): number {
  return START_STEP_MINUTES;
}

export function appointmentStartsOnDate(appointment: Appointment, date: string): boolean {
  return toLocalDateStr(new Date(appointment.scheduledAt)) === date;
}

/** Length of an appointment; rows cached before `duration_minutes` existed fall back. */
export function appointmentMinutes(appointment: Appointment, fallbackMinutes: number): number {
  return appointment.durationMinutes ?? fallbackMinutes;
}

/**
 * Does a live appointment intersect [candidateStart, candidateStart + candidateMinutes)?
 * Mirrors the server's `therapist_has_overlap`: each appointment uses its own length.
 */
export function appointmentsOverlap(
  appointment: Appointment,
  candidateStart: Date,
  candidateMinutes: number,
  fallbackMinutes: number = candidateMinutes
): boolean {
  if (appointment.status === 'cancelled') return false;
  const appointmentStart = new Date(appointment.scheduledAt).getTime();
  const appointmentEnd = appointmentStart + appointmentMinutes(appointment, fallbackMinutes) * 60_000;
  const candidateEnd = candidateStart.getTime() + candidateMinutes * 60_000;
  return appointmentStart < candidateEnd && appointmentEnd > candidateStart.getTime();
}

export function isTherapistSlotOccupied(
  appointments: Appointment[],
  therapistId: string,
  date: string,
  time: string,
  durationMinutes: number,
  options: { fallbackMinutes?: number; ignoreAppointmentId?: string } = {}
): boolean {
  const candidateStart = localDateTime(date, time);
  return appointments.some(
    (appointment) =>
      appointment.id !== options.ignoreAppointmentId &&
      appointment.therapistId === therapistId &&
      appointmentsOverlap(appointment, candidateStart, durationMinutes, options.fallbackMinutes)
  );
}

export type ClosedDayInfo = { closed: boolean; kind: 'weekday' | 'holiday' | null; label: string | null };

/** Weekly closed days come from `clinics.closed_weekdays` (0 = Sunday); one-off
 *  closures from `clinic_closed_dates`. A holiday label wins over the weekday. */
export function isClosedDay(
  date: string,
  closedWeekdays: number[] | undefined,
  closedDates: { closedDate: string; label: string | null }[]
): ClosedDayInfo {
  const holiday = closedDates.find((row) => row.closedDate === date);
  if (holiday) return { closed: true, kind: 'holiday', label: holiday.label };
  if ((closedWeekdays ?? []).includes(localDateTime(date, '00:00').getDay())) {
    return { closed: true, kind: 'weekday', label: null };
  }
  return { closed: false, kind: null, label: null };
}

/** Minutes after local midnight. */
export function minutesOfDay(iso: string): number {
  const value = new Date(iso);
  return value.getHours() * 60 + value.getMinutes();
}

export type Interval = { start: number; end: number }; // minutes after midnight

/**
 * Free intervals for one therapist inside booking hours, at least `minMinutes`
 * long. `notBefore` (minutes after midnight) clips time that has already passed.
 */
export function freeGaps(
  appointments: Appointment[],
  therapistId: string,
  date: string,
  hours: { startHour: number; endHour: number },
  fallbackMinutes: number,
  options: { minMinutes?: number; notBefore?: number; alignToSlots?: boolean; alignStep?: number; working?: Interval[] } = {}
): Interval[] {
  const open = hours.startHour * 60;
  // Round a start up onto the clinic's start-time grid (09:00, 09:30, …), so free
  // time after a 45-minute booking or "now" is offered at a bookable time.
  const step = options.alignStep ?? fallbackMinutes;
  const align = (minutes: number) =>
    options.alignToSlots ? open + Math.ceil((minutes - open) / step) * step : minutes;
  const dayStart = Math.max(open, options.notBefore ?? 0);
  const dayEnd = hours.endHour * 60;
  const busy = appointments
    .filter((a) => a.therapistId === therapistId && a.status !== 'cancelled' && appointmentStartsOnDate(a, date))
    .map((a) => {
      const start = minutesOfDay(a.scheduledAt);
      return { start, end: start + appointmentMinutes(a, fallbackMinutes) };
    })
    .sort((x, y) => x.start - y.start);
  let gaps: Interval[] = [];
  let cursor = dayStart;
  for (const block of busy) {
    if (block.start > cursor) gaps.push({ start: cursor, end: Math.min(block.start, dayEnd) });
    cursor = Math.max(cursor, block.end);
  }
  if (cursor < dayEnd) gaps.push({ start: cursor, end: dayEnd });
  if (options.working) gaps = clipToWorking(gaps, options.working);
  const min = options.minMinutes ?? fallbackMinutes;
  return gaps
    .map((gap) => ({ start: align(gap.start), end: gap.end }))
    .filter((gap) => gap.end - gap.start >= min);
}

/** Pixel placement of a block in a day column that starts at `dayStartHour`. */
export function blockGeometry(
  startMinutes: number,
  durationMinutes: number,
  dayStartHour: number,
  pxPerMinute: number
): { top: number; height: number } {
  return {
    top: (startMinutes - dayStartHour * 60) * pxPerMinute,
    height: Math.max(durationMinutes * pxPerMinute, 18),
  };
}

/**
 * Side-by-side lanes for blocks that overlap in one column (only possible for
 * the Unassigned column or legacy data — the server blocks same-therapist
 * overlaps). Returns lane index and lane count of the overlapping cluster.
 */
export function assignLanes(items: { id: string; start: number; end: number }[]): Map<string, { lane: number; lanes: number }> {
  const sorted = [...items].sort((a, b) => a.start - b.start || a.end - b.end);
  const result = new Map<string, { lane: number; lanes: number }>();
  let cluster: { id: string; end: number; lane: number }[] = [];
  let clusterEnd = -Infinity;
  const flush = () => {
    const lanes = cluster.reduce((max, item) => Math.max(max, item.lane + 1), 0);
    for (const item of cluster) result.set(item.id, { lane: item.lane, lanes });
    cluster = [];
  };
  for (const item of sorted) {
    if (item.start >= clusterEnd) {
      flush();
      clusterEnd = -Infinity;
    }
    const used = new Set(cluster.filter((c) => c.end > item.start).map((c) => c.lane));
    let lane = 0;
    while (used.has(lane)) lane += 1;
    cluster.push({ id: item.id, end: item.end, lane });
    clusterEnd = Math.max(clusterEnd, item.end);
  }
  flush();
  return result;
}

/** "4h30", "45m", "2h". */
export function formatMinutes(total: number): string {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (!hours) return `${minutes}m`;
  return minutes ? `${hours}h${String(minutes).padStart(2, '0')}` : `${hours}h`;
}

/** Appointment length chips, always in minutes: "30m", "60m", "90m" — no
 *  "1h"/"1h30" (the booking sheet's length picker and grid blocks use this,
 *  not `formatMinutes`, which stays for free-time gaps and durations elsewhere). */
export function lengthLabel(total: number): string {
  return `${total}m`;
}

/** Label for minutes after midnight, e.g. 630 -> "10:30 AM". */
export function minutesLabel(total: number): string {
  const hour = Math.floor(total / 60);
  const minute = total % 60;
  return `${hour % 12 || 12}:${pad(minute)} ${hour >= 12 ? 'PM' : 'AM'}`;
}

/**
 * Minutes after midnight for a time the public booking form saved as text ("10:30 AM", "2:00 PM", "14:30"), or
 * null when it isn't a clock time (older requests say "morning" or "after 5").
 */
export function clockTextMinutes(text: string | null | undefined): number | null {
  const match = /^\s*(\d{1,2}):(\d{2})\s*(am|pm)?\s*$/i.exec(text ?? '');
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const meridiem = match[3]?.toLowerCase();
  if (minute > 59) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (meridiem === 'pm' ? 12 : 0);
  } else if (hour > 23) {
    return null;
  }
  return hour * 60 + minute;
}

/**
 * The time to pre-select when staff confirm a booking request: the clock time the patient asked for, but only when
 * the day is not past, the therapist is known and that therapist is free then. Null otherwise (staff pick one).
 */
export function requestedSlotTime(
  request: { preferredDate: string | null; preferredTimeText: string | null; preferredTherapistId: string | null },
  appointments: Appointment[],
  today: string,
  slotMinutes: number
): string | null {
  const minutes = clockTextMinutes(request.preferredTimeText);
  if (minutes === null || !request.preferredDate || request.preferredDate < today || !request.preferredTherapistId) return null;
  const time = minutesToTime(minutes);
  const busy = isTherapistSlotOccupied(
    appointments.filter((a) => a.status !== 'cancelled'),
    request.preferredTherapistId,
    request.preferredDate,
    time,
    slotMinutes,
    { fallbackMinutes: slotMinutes }
  );
  return busy ? null : time;
}

export function minutesToTime(total: number): string {
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

export function isUnassigned(appointment: Appointment, knownTherapists: Map<string, string>): boolean {
  return !appointment.therapistId || !knownTherapists.has(appointment.therapistId);
}

/** '' is the synthetic "Unassigned" column: no therapist, or one no longer listed. */
export function belongsToColumn(
  appointment: Appointment,
  columnId: string,
  knownTherapists: Map<string, string>
): boolean {
  return columnId ? appointment.therapistId === columnId : isUnassigned(appointment, knownTherapists);
}

export function countByDate(dates: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const date of dates) counts.set(date, (counts.get(date) ?? 0) + 1);
  return counts;
}

export function filterHistory(
  appointments: Appointment[],
  filters: { from: string; query: string; status: string; therapistId: string }
): Appointment[] {
  const query = filters.query.trim().toLowerCase();
  return appointments
    .filter((a) => toLocalDateStr(new Date(a.scheduledAt)) >= filters.from)
    .filter((a) => !filters.status || a.status === filters.status)
    .filter((a) => !filters.therapistId || a.therapistId === filters.therapistId)
    .filter(
      (a) =>
        !query ||
        a.patientName.toLowerCase().includes(query) ||
        (a.patientPhone ?? '').toLowerCase().includes(query)
    )
    .sort((x, y) => y.scheduledAt.localeCompare(x.scheduledAt));
}

export type ClosedRange = { from: string; to: string; label: string | null };

/** Groups single closed dates into consecutive runs with the same label. */
export function groupClosedRanges(rows: { closedDate: string; label: string | null }[]): ClosedRange[] {
  const sorted = [...rows].sort((a, b) => a.closedDate.localeCompare(b.closedDate));
  const ranges: ClosedRange[] = [];
  for (const row of sorted) {
    const last = ranges[ranges.length - 1];
    if (last && last.label === row.label && addDays(last.to, 1) === row.closedDate) {
      last.to = row.closedDate;
    } else {
      ranges.push({ from: row.closedDate, to: row.closedDate, label: row.label });
    }
  }
  return ranges;
}

/**
 * Public booking form: is a start time unavailable? With a preferred
 * therapist, only their bookings count; with no preference the time is
 * taken only when every therapist is busy (any one of them could see the
 * patient). Each booking blocks its own length.
 */
export function isPublicSlotTaken(
  date: string,
  slotMinutes: number,
  lengthMinutes: number,
  booked: { scheduledAt: string; therapistId: string | null; durationMinutes?: number }[],
  therapistIds: string[],
  preferredTherapistId: string | null,
  /** Therapists with custom hours; others use the clinic's hours. */
  therapistHours: Record<string, WorkingHours> = {},
  clinicHours?: ClinicHoursInput,
  /** Approved leave: a therapist on leave takes no online bookings in the part of the day it covers. */
  leaveFor?: (therapistId: string, date: string) => readonly LeavePart[]
): boolean {
  const start = slotMinutes;
  const end = slotMinutes + lengthMinutes;
  // The clinic closes in the middle of the day: no patient is offered a time that runs into the closure.
  if (clinicHours?.operating && !withinWorking(clinicIntervals(clinicHours, date), start, lengthMinutes)) return true;
  const off = (therapistId: string | null) => {
    if (therapistId === null || clinicHours === undefined) return false;
    const leave = leaveFor?.(therapistId, date) ?? [];
    if (therapistHours[therapistId] === undefined && leave.length === 0) return false;
    return !withinWorking(workingIntervals(therapistHours[therapistId], date, clinicHours, leave), start, lengthMinutes);
  };
  const busy = (therapistId: string | null) =>
    off(therapistId) ||
    booked.some((b) => {
      if (b.therapistId !== therapistId) return false;
      if (toLocalDateStr(new Date(b.scheduledAt)) !== date) return false;
      const bStart = minutesOfDay(b.scheduledAt);
      return bStart < end && bStart + (b.durationMinutes ?? lengthMinutes) > start;
    });
  if (preferredTherapistId) return busy(preferredTherapistId);
  if (therapistIds.length === 0) return booked.some((b) => busy(b.therapistId));
  return therapistIds.every((id) => busy(id));
}

export type Attendance = { attended: number; noShows: number; cancelled: number };

/** 'high' = likely not to come; 'medium' / 'low' = worth knowing. null = say nothing. */
export type AttendanceLevel = 'high' | 'medium' | 'low' | null;

export const ATTENDANCE_MONTHS = 6;
/** This many attended visits in a row wipes the slate: earlier lapses stop counting. */
const CLEARING_STREAK = 3;

/**
 * No-shows are the strong signal. A cancellation is normal life, so it only counts once there are several and they
 * outnumber the visits the patient did attend.
 */
export function attendanceLevel(a: Attendance): AttendanceLevel {
  if (a.noShows >= 2) return 'high';
  if (a.noShows === 1) return 'medium';
  if (a.cancelled >= 3 && a.cancelled > a.attended) return 'low';
  return null;
}

/**
 * Counts one patient's appointments that are already in the past and inside the window. Every screen that warns about
 * attendance counts through here, so they cannot disagree.
 */
export function summariseAttendance(appointments: Appointment[], now: Date, sinceMonths = ATTENDANCE_MONTHS): Attendance {
  const since = new Date(now);
  since.setMonth(since.getMonth() - sinceMonths);
  const past = appointments
    .map((a) => ({ a, at: new Date(a.scheduledAt) }))
    .filter(({ at }) => at < now && at >= since)
    .sort((x, y) => x.at.getTime() - y.at.getTime());
  const result: Attendance = { attended: 0, noShows: 0, cancelled: 0 };
  const cancelledSeries = new Set<string>();
  let streak = 0;
  for (const { a } of past) {
    if (a.status === 'no_show') {
      result.noShows += 1;
      streak = 0;
    } else if (a.status === 'cancelled') {
      // A walk-in removed from the queue is not a cancelled booking; it does not count against the patient.
      if (a.source === 'walk_in') continue;
      streak = 0;
      // Cancelling a repeat booking is one decision, however many sessions it held.
      if (a.seriesId) {
        if (cancelledSeries.has(a.seriesId)) continue;
        cancelledSeries.add(a.seriesId);
      }
      result.cancelled += 1;
    } else if (a.status === 'arrived' || a.visitId) {
      result.attended += 1;
      streak += 1;
      if (streak >= CLEARING_STREAK) {
        result.noShows = 0;
        result.cancelled = 0;
        cancelledSeries.clear();
      }
    }
  }
  return result;
}

/**
 * A patient's recent track record, for the attendance warning on a booking.
 * Matches by patient id when known, otherwise by the last 10 phone digits
 * (appointments from public requests have no patient id until arrival).
 * `excludeId` skips the one being viewed.
 */
export function patientAttendance(
  appointments: Appointment[],
  who: { patientId?: string | null; phone?: string | null },
  now: Date,
  options: { sinceMonths?: number; excludeId?: string; countryCode?: string } = {}
): Attendance {
  const digits = phoneKey(who.phone, options.countryCode);
  const samePhone = (a: Appointment) => digits.length >= 7 && phoneKey(a.patientPhone, options.countryCode) === digits;
  const theirs = appointments.filter(
    (a) =>
      a.id !== options.excludeId &&
      (who.patientId ? a.patientId === who.patientId || (!a.patientId && samePhone(a)) : samePhone(a))
  );
  return summariseAttendance(theirs, now, options.sinceMonths);
}

/** Earliest upcoming live appointment for the same patient, to avoid double-booking them. */
export function nextAppointmentFor(
  appointments: Appointment[],
  who: { patientId?: string | null; phone?: string | null },
  now: Date,
  countryCode?: string
): Appointment | null {
  const digits = phoneKey(who.phone, countryCode);
  return (
    appointments
      .filter(
        (a) =>
          (a.status === 'confirmed' || a.status === 'rescheduled') &&
          new Date(a.scheduledAt) >= now &&
          ((who.patientId && a.patientId === who.patientId) ||
            (digits.length >= 7 && phoneKey(a.patientPhone, countryCode) === digits))
      )
      .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt))[0] ?? null
  );
}

/**
 * Earliest bookable start across the given therapists, searching forward
 * from `fromDate` for up to `days` days. Skips closed days, times that have
 * passed, times that would run past closing, and anything overlapping an
 * existing (non-cancelled) appointment for the chosen length.
 */
export function firstAvailableSlot(input: {
  appointments: Appointment[];
  therapistIds: string[];
  fromDate: string;
  days: number;
  hours: ClinicHoursInput;
  slotMinutes: number;
  lengthMinutes: number;
  now: Date;
  isClosed: (date: string) => boolean;
  ignoreAppointmentId?: string;
  /** Working intervals per therapist and date; omit to use booking hours. */
  workingFor?: (therapistId: string, date: string) => Interval[];
  /** Start times are offered every this many minutes; defaults to `slotMinutes`. */
  stepMinutes?: number;
  /** Only start times in this part of the day (a patient's morning / afternoon / evening wish); 'any' or omitted = all. */
  timeOfDay?: 'morning' | 'afternoon' | 'evening' | 'any' | null;
}): { date: string; time: string; therapistId: string } | null {
  const slots = generateScheduleSlots(input.stepMinutes ?? input.slotMinutes, input.hours.startHour, input.hours.endHour);
  const partOfDay = (minutes: number) => (minutes < 12 * 60 ? 'morning' : minutes < 17 * 60 ? 'afternoon' : 'evening');
  for (let offset = 0; offset < input.days; offset += 1) {
    const date = addDays(input.fromDate, offset);
    if (input.isClosed(date)) continue;
    const clinicOpen = input.hours.operating ? clinicIntervals(input.hours, date) : null;
    for (const slot of slots) {
      // Never offer a time that runs into the clinic's midday closure.
      if (clinicOpen && closureOverlapping(clinicOpen, slot.minutes, input.lengthMinutes)) continue;
      if (input.timeOfDay && input.timeOfDay !== 'any' && partOfDay(slot.minutes) !== input.timeOfDay) continue;
      if (slot.minutes + input.lengthMinutes > input.hours.endHour * 60) continue;
      if (localDateTime(date, slot.time).getTime() < input.now.getTime()) continue;
      for (const therapistId of input.therapistIds) {
        if (input.workingFor && !withinWorking(input.workingFor(therapistId, date), slot.minutes, input.lengthMinutes)) continue;
        const busy = isTherapistSlotOccupied(input.appointments, therapistId, date, slot.time, input.lengthMinutes, {
          fallbackMinutes: input.slotMinutes,
          ignoreAppointmentId: input.ignoreAppointmentId,
        });
        if (!busy) return { date, time: slot.time, therapistId };
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Therapist working hours
// ---------------------------------------------------------------------------

/**
 * The clinic's hours as the code passes them around: the outer envelope (`startHour`..`endHour`, what the grid spans)
 * and, for a clinic that closes in the middle of the day (a lunch break), `operating`: the real open intervals per
 * weekday, in the same shape as a therapist's `WorkingHours`. `operating` null / absent = one block, as before.
 */
export type ClinicHoursInput = { startHour: number; endHour: number; operating?: WorkingHours | null };

/** The clinic's open intervals on a date: that weekday's entry in `operating`, else the one block start..end. */
export function clinicIntervals(clinicHours: ClinicHoursInput, date: string): Interval[] {
  const block = [{ start: clinicHours.startHour * 60, end: clinicHours.endHour * 60 }];
  const operating = clinicHours.operating;
  if (!operating || typeof operating !== 'object') return block;
  const day: unknown = (operating as Record<string, unknown>)[String(localDateTime(date, '00:00').getDay())];
  if (!Array.isArray(day)) return block;
  const parsed = day
    .filter((pair): pair is [number, number] => Array.isArray(pair) && typeof pair[0] === 'number' && typeof pair[1] === 'number')
    .map(([start, end]) => ({ start, end }))
    .sort((a, b) => a.start - b.start);
  return parsed.length > 0 ? parsed : block;
}

/** The closed stretches between a clinic's open intervals (a lunch break): [end of one, start of the next). */
export function clinicGaps(intervals: Interval[]): Interval[] {
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const gaps: Interval[] = [];
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i].start > sorted[i - 1].end) gaps.push({ start: sorted[i - 1].end, end: sorted[i].start });
  }
  return gaps;
}

/** The clinic closure ("Closed 1:00 PM – 4:00 PM") that [start, start + length) runs into, if any. */
export function closureOverlapping(intervals: Interval[], start: number, length: number): Interval | null {
  return clinicGaps(intervals).find((gap) => start < gap.end && start + length > gap.start) ?? null;
}

/** Which part of a day approved leave covers. */
export type LeavePart = 'full' | 'am' | 'pm';

/**
 * The stretches of `hours` (that day's working intervals) a leave part blocks. A full day blocks everything. am takes the
 * first half of the day's working MINUTES (breaks are not counted), pm the rest, so a split shift never blocks the wrong
 * times. Call it with the same hours the caller already uses (public booking: the therapist's hours; Schedule: shift
 * assignments).
 */
export function leaveBlockedIntervals(hours: readonly Interval[], part: LeavePart): Interval[] {
  const sorted = [...hours].filter((i) => i.end > i.start).sort((a, b) => a.start - b.start);
  if (part === 'full') return sorted;
  const total = sorted.reduce((sum, i) => sum + (i.end - i.start), 0);
  const half = total / 2;
  const out: Interval[] = [];
  let used = 0;
  for (const i of sorted) {
    const len = i.end - i.start;
    const firstHalfPart = Math.max(0, Math.min(len, half - used));
    if (part === 'am' && firstHalfPart > 0) out.push({ start: i.start, end: i.start + firstHalfPart });
    if (part === 'pm' && firstHalfPart < len) out.push({ start: i.start + firstHalfPart, end: i.end });
    used += len;
  }
  return out;
}

/** What is left of working `hours` after approved leave parts on that day (used by Schedule and the booking page). */
export function subtractLeave(hours: readonly Interval[], parts: readonly LeavePart[]): Interval[] {
  if (parts.length === 0) return [...hours];
  if (parts.includes('full')) return [];
  let remaining = [...hours].sort((a, b) => a.start - b.start);
  for (const part of parts) {
    const blocked = leaveBlockedIntervals(hours, part);
    remaining = remaining.flatMap((r) => {
      let pieces: Interval[] = [r];
      for (const b of blocked) {
        pieces = pieces.flatMap((p) => {
          if (b.end <= p.start || b.start >= p.end) return [p];
          const left = b.start > p.start ? [{ start: p.start, end: b.start }] : [];
          const right = b.end < p.end ? [{ start: b.end, end: p.end }] : [];
          return [...left, ...right];
        });
      }
      return pieces;
    });
  }
  return remaining;
}

/**
 * A therapist's working intervals on a date (minutes after midnight). No
 * custom hours = the clinic's open intervals (one block, or the split hours
 * when the clinic closes at midday). A weekday missing from custom
 * hours is a day off. Clinic closures are handled separately (isClosedDay).
 */
export function workingIntervals(
  workingHours: WorkingHours | null | undefined,
  date: string,
  clinicHours: ClinicHoursInput,
  /** Approved leave on this date (from leaveLookup): what it covers is taken out of the day. */
  leaveParts?: readonly LeavePart[]
): Interval[] {
  const base = baseWorkingIntervals(workingHours, date, clinicHours);
  return leaveParts && leaveParts.length > 0 ? subtractLeave(base, leaveParts) : base;
}

function baseWorkingIntervals(workingHours: WorkingHours | null | undefined, date: string, clinicHours: ClinicHoursInput): Interval[] {
  if (!workingHours) return clinicIntervals(clinicHours, date);
  if (typeof workingHours !== 'object') return clinicIntervals(clinicHours, date);
  const weekday = String(localDateTime(date, '00:00').getDay()) as keyof WorkingHours;
  const day: unknown = workingHours[weekday];
  // Defensive: a malformed day (not an array of [start, end] pairs) reads as
  // "not working" rather than crashing the Schedule or the public form.
  if (!Array.isArray(day)) return [];
  return day
    .filter((pair): pair is [number, number] => Array.isArray(pair) && typeof pair[0] === 'number' && typeof pair[1] === 'number')
    .map(([start, end]) => ({ start, end }));
}

/** Does [start, start + length) sit entirely inside one working interval? */
export function withinWorking(intervals: Interval[], start: number, length: number): boolean {
  return intervals.some((interval) => start >= interval.start && start + length <= interval.end);
}

export function bookableWindow(input: {
  clinicHours: { startHour: number; endHour: number };
  bufferHours: number;
  working: Interval[];
}): { startHour: number; endHour: number } {
  let start = input.clinicHours.startHour - input.bufferHours;
  let end = input.clinicHours.endHour + input.bufferHours;
  for (const w of input.working) {
    start = Math.min(start, Math.floor(w.start / 60));
    end = Math.max(end, Math.ceil(w.end / 60));
  }
  return { startHour: Math.max(0, start), endHour: Math.min(24, end) };
}

export type SlotHoursStatus = 'ok' | 'outside_therapist' | 'outside_clinic';

/**
 * Classifies whether a slot falls within therapist working hours, clinic operating hours, or outside.
 * Used by BookSlotSheet, TimeGrid, and ScheduleBookingsView to ensure consistent behavior and prompts.
 */
export function slotHoursStatus({
  minutes,
  length,
  working,
  clinicHours,
  clinicWorking,
}: {
  minutes: number;
  length: number;
  working: Interval[];
  clinicHours: { startHour: number; endHour: number };
  /** The clinic's open intervals that day (`clinicIntervals`). With a midday closure, a slot that runs into it is
   *  outside clinic hours even when the therapist's own hours span the gap. Omit for a one-block clinic. */
  clinicWorking?: Interval[];
}): SlotHoursStatus {
  const clinicStart = clinicHours.startHour * 60;
  const clinicEnd = clinicHours.endHour * 60;
  if (clinicWorking && closureOverlapping(clinicWorking, minutes, length)) return 'outside_clinic';
  if (withinWorking(working, minutes, length)) return 'ok';
  const inClinic = clinicWorking
    ? withinWorking(clinicWorking, minutes, length)
    : minutes >= clinicStart && minutes + length <= clinicEnd;
  return inClinic ? 'outside_therapist' : 'outside_clinic';
}

/** Extract YYYY-MM-DD date from an appointment's scheduledAt. */
export function dateForAppointment(appointment: Appointment): string {
  return toLocalDateStr(new Date(appointment.scheduledAt));
}

/**
 * A visit completed from an appointment starts with that appointment's therapist and day, not with
 * whoever saw the patient last. `therapistId` is null for an unassigned appointment (the usual default
 * then applies).
 */
export function visitPrefillFromAppointment(appointment: Appointment): { therapistId: string | null; visitDate: string } {
  return { therapistId: appointment.therapistId ?? null, visitDate: dateForAppointment(appointment) };
}

/**
 * Whether the "whoever saw them last" therapist default should stand back for an appointment: while the
 * appointment is still loading (undefined) and when it names a therapist. An unassigned appointment, or
 * one not found on this device (null), lets the usual default apply.
 */
export function appointmentSetsTherapist(
  appointmentId: string | undefined,
  appointment: Appointment | null | undefined
): boolean {
  if (!appointmentId) return false;
  if (appointment === undefined) return true;
  return Boolean(appointment?.therapistId);
}

/**
 * Calculates start and end hours for rendering schedule grid.
 * Widens clinic hours by the staff booking buffer, and further if non-cancelled appointments fall earlier or later,
 * filtering strictly to the displayed week in week mode.
 */
export function displayHoursFor({
  clinicHours,
  appointments,
  mode,
  date,
  slotMinutes,
  bufferHours = 0,
  therapistHours = [],
}: {
  clinicHours: { startHour: number; endHour: number };
  appointments: Appointment[];
  mode: 'day' | 'week';
  date: string;
  slotMinutes: number;
  /** Staff booking buffer: rows shown before opening and after closing so a block can be dragged or stretched outside clinic hours. */
  bufferHours?: number;
  /** Working hours of the therapists in view: a shift that runs past clinic hours must still have grid rows. */
  therapistHours?: (WorkingHours | null | undefined)[];
}): { startHour: number; endHour: number } {
  let minHour = Math.max(0, clinicHours.startHour - bufferHours);
  let maxHour = Math.min(24, clinicHours.endHour + bufferHours);
  for (const hours of therapistHours) {
    if (!hours || typeof hours !== 'object') continue;
    for (const day of Object.values(hours)) {
      if (!Array.isArray(day)) continue;
      for (const pair of day) {
        if (!Array.isArray(pair) || typeof pair[0] !== 'number' || typeof pair[1] !== 'number') continue;
        minHour = Math.min(minHour, Math.floor(pair[0] / 60));
        maxHour = Math.max(maxHour, Math.ceil(pair[1] / 60));
      }
    }
  }
  const currentWeekDates = mode === 'week' ? new Set(weekDays(date)) : null;
  const apptsToCheck = mode === 'week'
    ? appointments.filter((a) => currentWeekDates?.has(dateForAppointment(a)))
    : appointments;
  for (const a of apptsToCheck) {
    if (a.status === 'cancelled') continue;
    const startM = minutesOfDay(a.scheduledAt);
    const endM = startM + appointmentMinutes(a, slotMinutes);
    const startH = Math.floor(startM / 60);
    const endH = Math.ceil(endM / 60);
    if (startH < minHour) minHour = startH;
    if (endH > maxHour) maxHour = endH;
  }
  return { startHour: minHour, endHour: maxHour };
}

/** Intersects free gaps with working intervals (drops breaks and off-hours). */
export function clipToWorking(gaps: Interval[], working: Interval[], minMinutes = 1): Interval[] {
  const result: Interval[] = [];
  for (const gap of gaps) {
    for (const interval of working) {
      const start = Math.max(gap.start, interval.start);
      const end = Math.min(gap.end, interval.end);
      if (end - start >= minMinutes) result.push({ start, end });
    }
  }
  return result.sort((a, b) => a.start - b.start);
}

/** Validates the editor's value the same way the server does. */
export function workingHoursProblem(hours: WorkingHours): string | null {
  for (const [day, intervals] of Object.entries(hours)) {
    if ((intervals?.length ?? 0) > 4) return `${WEEKDAY_NAMES[Number(day)]}: no more than 3 breaks per day.`;
    let previousEnd = -1;
    for (const [start, end] of intervals ?? []) {
      if (start < 0 || end > 1440 || start >= end) return `${WEEKDAY_NAMES[Number(day)]}: each start must be before its end.`;
      if (start < previousEnd) return `${WEEKDAY_NAMES[Number(day)]}: times overlap — keep them in order without overlaps.`;
      previousEnd = end;
    }
  }
  return null;
}

export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "9:00 AM–1:00 PM, 2:00 PM–6:00 PM" or "Off". */
export function describeDayHours(intervals: Interval[]): string {
  if (intervals.length === 0) return 'Off';
  return intervals.map((i) => `${minutesLabel(i.start)}–${minutesLabel(i.end)}`).join(', ');
}

// ---------------------------------------------------------------------------
// Repeat bookings
// ---------------------------------------------------------------------------

/**
 * The next `count` dates from `startDate` (inclusive) that fall on one of
 * `weekdays` (0 = Sunday), skipping closed days. Capped at a year of looking.
 */
export function seriesDates(input: {
  startDate: string;
  weekdays: number[];
  count: number;
  isClosed?: (date: string) => boolean;
}): string[] {
  const days = new Set(input.weekdays);
  const result: string[] = [];
  if (days.size === 0) return result;
  for (let offset = 0; result.length < input.count && offset < 366; offset += 1) {
    const date = addDays(input.startDate, offset);
    if (!days.has(localDateTime(date, '00:00').getDay())) continue;
    if (input.isClosed?.(date)) continue;
    result.push(date);
  }
  return result;
}

export type SeriesProblem = 'clash' | 'past' | 'off-hours' | null;

/** Why one planned session can't be booked as-is (null = fine). */
export function seriesProblem(input: {
  appointments: Appointment[];
  therapistId: string;
  date: string;
  time: string;
  lengthMinutes: number;
  slotMinutes: number;
  now: Date;
  working: Interval[];
}): SeriesProblem {
  if (localDateTime(input.date, input.time).getTime() < input.now.getTime()) return 'past';
  const [h, m] = input.time.split(':').map(Number);
  if (!withinWorking(input.working, h * 60 + m, input.lengthMinutes)) return 'off-hours';
  if (
    isTherapistSlotOccupied(input.appointments, input.therapistId, input.date, input.time, input.lengthMinutes, {
      fallbackMinutes: input.slotMinutes,
    })
  ) {
    return 'clash';
  }
  return null;
}

// ---------------------------------------------------------------------------
// Drag to move / resize
// ---------------------------------------------------------------------------

/** Rounds a pixel offset to whole `step`-minute moves. */
export function snapMinutes(deltaPx: number, pxPerMinute: number, step = 15): number {
  return Math.round(deltaPx / pxPerMinute / step) * step;
}

/**
 * Where a dragged block lands: start clamped so the whole block stays inside
 * the day (booking hours), duration unchanged.
 */
export function dragTarget(input: {
  originalStart: number;
  duration: number;
  deltaPx: number;
  pxPerMinute: number;
  hours: { startHour: number; endHour: number };
  step?: number;
}): number {
  const moved = input.originalStart + snapMinutes(input.deltaPx, input.pxPerMinute, input.step);
  const earliest = input.hours.startHour * 60;
  const latest = input.hours.endHour * 60 - input.duration;
  return Math.min(Math.max(moved, earliest), latest);
}

/** New length when the bottom edge is dragged: snapped, at least one step, inside the day. */
export function resizeTarget(input: {
  start: number;
  originalDuration: number;
  deltaPx: number;
  pxPerMinute: number;
  hours: { startHour: number; endHour: number };
  step?: number;
}): number {
  const step = input.step ?? 15;
  const next = input.originalDuration + snapMinutes(input.deltaPx, input.pxPerMinute, step);
  return Math.min(Math.max(next, step), Math.min(240, input.hours.endHour * 60 - input.start));
}

/**
 * Tap-to-move targets (touch "placing" mode) every 30 minutes, whatever the
 * clinic's slot length: 15-minute targets would be under a finger's 44px, and
 * 15-minute moves are what dragging is for.
 */
export const PLACE_STEP_MINUTES = 30;

/** Pixels from the top/bottom of the scroll area where a drag starts auto-scrolling. */
export const EDGE_SCROLL_ZONE_PX = 60;

/**
 * Auto-scroll speed (px per frame) while dragging near an edge of the visible
 * area [top, bottom]: negative near the top, positive near the bottom,
 * growing to `max` at (or past) the edge, 0 in the middle.
 */
export function edgeScrollSpeed(pointerY: number, top: number, bottom: number, max = 16): number {
  const zone = Math.min(EDGE_SCROLL_ZONE_PX, (bottom - top) / 3);
  if (zone <= 0) return 0;
  if (pointerY < top + zone) return -Math.round(max * Math.min(1, (top + zone - pointerY) / zone));
  if (pointerY > bottom - zone) return Math.round(max * Math.min(1, (pointerY - (bottom - zone)) / zone));
  return 0;
}

/** Can this block go to [start, start + duration) in a column? */
export function dropAllowed(input: {
  columnAppointments: Appointment[];
  movingId: string;
  start: number;
  duration: number;
  slotMinutes: number;
  working?: Interval[];
  closed: boolean;
  isPast: boolean;
}): boolean {
  if (input.closed || input.isPast) return false;
  if (input.working && !withinWorking(input.working, input.start, input.duration)) return false;
  return !input.columnAppointments.some((a) => {
    if (a.id === input.movingId || a.status === 'cancelled') return false;
    const s = minutesOfDay(a.scheduledAt);
    const e = s + appointmentMinutes(a, input.slotMinutes);
    return s < input.start + input.duration && e > input.start;
  });
}

export type DayLoadTone = 'normal' | 'busy' | 'full' | 'off' | 'done';

export interface DayLoad {
  /** Live (not cancelled) appointments for this therapist on the day. */
  count: number;
  bookedMinutes: number;
  workingMinutes: number;
  /** Whole slots still bookable inside working hours (from `now` when today). */
  freeSlots: number;
  /** booked ÷ working, 0–1; null when the therapist isn't working. */
  ratio: number | null;
  /** normal → therapist colour; busy (≥70% or one slot left) → amber;
   *  full → rust; off → no bar; done (today, hours over) → grey bar. */
  tone: DayLoadTone;
  /** The next useful thing to know, in plain words: "4 free now",
   *  "3 free from 2:30 PM", "Break till 2:00 PM", "Fully booked",
   *  "Finished · 6 seen", "No slots left", "6 free",
   *  "Off today", "Closed". */
  text: string;
}

/**
 * How full a therapist's day is, and when they're next free — the Schedule
 * column headers and rail draw it as a capacity bar plus caption so "who can
 * take a walk-in?" reads at a glance.
 *
 * `now` (minutes after midnight) is passed only when `date` is today; it
 * switches the caption to "free now / free from / on break / finished".
 */
export function dayLoad(
  appointments: Appointment[],
  therapistId: string,
  date: string,
  hours: { startHour: number; endHour: number },
  slotMinutes: number,
  working: Interval[],
  now?: number,
  closed = false
): DayLoad {
  const live = appointments.filter(
    (a) => a.therapistId === therapistId && a.status !== 'cancelled' && appointmentStartsOnDate(a, date)
  );
  const bookedMinutes = live.reduce((sum, a) => sum + appointmentMinutes(a, slotMinutes), 0);
  const workingMinutes = working.reduce((sum, w) => sum + Math.max(0, w.end - w.start), 0);
  const base = { count: live.length, bookedMinutes, workingMinutes };
  const isToday = now !== undefined;

  if (closed) return { ...base, freeSlots: 0, ratio: null, tone: 'off', text: 'Closed' };
  if (workingMinutes === 0) return { ...base, freeSlots: 0, ratio: null, tone: 'off', text: isToday ? 'Off today' : 'Day off' };

  const gaps = freeGaps(appointments, therapistId, date, hours, slotMinutes, { working, alignToSlots: true, notBefore: now });
  const freeSlots = gaps.reduce((sum, gap) => sum + Math.floor((gap.end - gap.start) / slotMinutes), 0);
  const ratio = Math.min(1, bookedMinutes / workingMinutes);
  const tone: DayLoadTone = freeSlots === 0 || ratio >= 1 ? 'full' : freeSlots === 1 || ratio >= 0.7 ? 'busy' : 'normal';
  const result = (text: string): DayLoad => ({ ...base, freeSlots, ratio, tone, text });

  if (!isToday) {
    if (freeSlots === 0) return result('Fully booked');
    return result(`${freeSlots} free`);
  }

  // Hours over: a quiet recap (grey, not the rust "full" alarm).
  const lastEnd = Math.max(...working.map((w) => w.end));
  if (now >= lastEnd) {
    const seen = live.filter((a) => a.status !== 'no_show').length;
    return { ...base, freeSlots, ratio, tone: 'done', text: seen ? `Finished · ${seen} seen` : 'Finished today' };
  }
  if (freeSlots === 0) return result(live.length === 0 ? 'No slots left' : 'Fully booked');

  // Between two working intervals (a break), with more work later today.
  const inWork = working.some((w) => now >= w.start && now < w.end);
  const firstStart = Math.min(...working.map((w) => w.start));
  const nextWork = working.filter((w) => w.start > now).sort((x, y) => x.start - y.start)[0];
  if (!inWork && now > firstStart && nextWork) return result(`Break till ${minutesLabel(nextWork.start)}`);

  const first = gaps.find((gap) => gap.end - gap.start >= slotMinutes);
  if (!first) return result('Fully booked');
  const when = first.start - now < slotMinutes ? 'now' : `from ${minutesLabel(first.start)}`;
  return result(`${freeSlots} free ${when}`);
}

export interface MonthDayStateOptions {
  /** Map of day string ("YYYY-MM-DD") to uncancelled appointments, or array/Map of appointments. */
  appointments?: Appointment[] | Map<string, Appointment[]>;
  monthByDate?: Map<string, Appointment[]>;
  /** Candidate therapists (filtered by explicit selection if any, active !== false). */
  therapists: readonly { id: string; active?: boolean }[];
  /** Working intervals for therapist on day. */
  workingFor: (therapistId: string, day: string) => Interval[];
  /** Closure info for the day. */
  closedFor: (day: string) => ClosedDayInfo;
  /** Today's date string ("YYYY-MM-DD"). */
  today: string;
  /** Current time in minutes from midnight (used for clipping free gaps on today). */
  nowMinutes?: number;
  /** Clinic operating hours. */
  clinicHours: { startHour: number; endHour: number };
  /** Slot duration in minutes (e.g. 15, 30, 45, 60). */
  slotMinutes: number;
}

/**
 * Per-day state for the schedule's mini-month calendar (dots and free-time status).
 * Pure and decoupled from the Day grid's column filtering so that selecting a date
 * never alters the dot counts or free-time indicators of other dates in the month.
 */
export function monthDayState(
  day: string,
  options: MonthDayStateOptions
): { closed: ClosedDayInfo; hasFreeTime: boolean; booked: number } {
  const {
    therapists,
    workingFor,
    closedFor,
    today,
    nowMinutes,
    clinicHours,
    slotMinutes,
  } = options;

  const closed = closedFor(day);
  const map = options.monthByDate ?? (options.appointments instanceof Map ? options.appointments : undefined);
  const list = map
    ? (map.get(day) ?? [])
    : Array.isArray(options.appointments)
      ? options.appointments.filter((a) => dateForAppointment(a) === day)
      : [];
  const booked = list.filter((a) => a.status !== 'cancelled').length;

  if (closed.closed || day < today) {
    return { closed, hasFreeTime: false, booked };
  }

  const notBefore = day === today ? nowMinutes : undefined;
  const workingTherapists = therapists.filter(
    (t) => t.active !== false && workingFor(t.id, day).length > 0
  );
  const hasFreeTime = workingTherapists.some(
    (t) => freeGaps(list, t.id, day, clinicHours, slotMinutes, { notBefore, working: workingFor(t.id, day) }).length > 0
  );

  return { closed, hasFreeTime, booked };
}

/** How many bookings a therapist still has from now on (cancelled and missed ones don't count). */
export function upcomingBookings(
  appointments: Pick<Appointment, 'therapistId' | 'status' | 'scheduledAt'>[],
  therapistId: string,
  now = Date.now()
): number {
  return appointments.filter(
    (a) => a.therapistId === therapistId && a.status !== 'cancelled' && a.status !== 'no_show' && Date.parse(a.scheduledAt) >= now
  ).length;
}
