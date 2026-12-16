import { isClosedDay, localDateTime, toLocalDateStr, workingIntervals, type Interval } from './schedule';
import type { ClinicClosedDate, CareLocation, WorkingHours } from './types';

/** Which part of a day a leave day covers. A half day is the first (am) or second (pm) half of that day's REAL hours. */
export type LeavePart = 'full' | 'am' | 'pm';
export type LeaveDay = { date: string; part: LeavePart };

/** Leave types as stored (labels follow the clinic's country, see leaveTypeLabel). */
export const LEAVE_TYPES = ['casual', 'sick', 'earned', 'comp_off', 'unpaid'] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];

const LABELS_INDIA: Record<LeaveType, string> = {
  casual: 'Casual leave (CL)',
  sick: 'Sick leave (SL)',
  earned: 'Earned leave (EL)',
  comp_off: 'Comp-off',
  unpaid: 'Unpaid leave',
};
const LABELS_OTHER: Record<LeaveType, string> = {
  casual: 'Personal leave',
  sick: 'Sick leave',
  earned: 'Annual leave',
  comp_off: 'Comp-off',
  unpaid: 'Unpaid leave',
};

/** `india` follows the clinic's country code (`clinicCountryCode(clinic) === '+91'`), not tax registration. */
export function leaveTypeLabel(type: LeaveType, india: boolean): string {
  return (india ? LABELS_INDIA : LABELS_OTHER)[type];
}

/** The days between two dates, inclusive (yyyy-mm-dd). Empty when end is before start. */
export function datesBetween(start: string, end: string): string[] {
  const out: string[] = [];
  const cursor = localDateTime(start, '00:00');
  const last = localDateTime(end, '00:00');
  // A hard cap keeps a mistyped year from building a huge list.
  for (let i = 0; cursor <= last && i < 400; i += 1) {
    out.push(toLocalDateStr(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return out;
}

/**
 * Is this a day the person is scheduled to work? Needs real working hours that day and an open clinic. A weekday with no
 * working hours is never a workday (no fallback hours). One helper for leave, attendance and utilisation alike.
 */
export function isScheduledWorkday(working: Interval[], closed: boolean): boolean {
  return !closed && working.some((i) => i.end > i.start);
}

/** Is the date closed for this person's department? `departments` null/absent on a closure means every department. */
export function closedForDepartment(
  date: string,
  closedWeekdays: number[] | undefined,
  closedDates: readonly Pick<ClinicClosedDate, 'closedDate' | 'label' | 'departments' | 'removedAt'>[],
  department: CareLocation | null
): boolean {
  const applicable = closedDates.filter(
    (row) =>
      !row.removedAt &&
      (!row.departments || row.departments.length === 0 || department === null || row.departments.includes(department))
  );
  return isClosedDay(date, closedWeekdays, applicable).closed;
}

/**
 * The days a request counts: every scheduled working day in the range (full days), or, for a single-day request, that
 * day as a half day. Weekly offs and closed days are never counted. Empty means nothing to take leave on.
 */
export function leaveDaysFor(input: {
  start: string;
  end: string;
  /** Used only when start === end. */
  part?: LeavePart;
  workingOn: (date: string) => Interval[];
  closedOn: (date: string) => boolean;
}): LeaveDay[] {
  const single = input.start === input.end;
  const part: LeavePart = single ? (input.part ?? 'full') : 'full';
  return datesBetween(input.start, input.end)
    .filter((date) => isScheduledWorkday(input.workingOn(date), input.closedOn(date)))
    .map((date) => ({ date, part }));
}

/** Total days of a leave list (a half day is 0.5). */
export function leaveDayTotal(days: readonly LeaveDay[]): number {
  return days.reduce((sum, d) => sum + (d.part === 'full' ? 1 : 0.5), 0);
}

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

/** Working intervals of a therapist on a date, for counting leave (their own hours, else the clinic's). */
export function therapistWorkingOn(
  workingHours: WorkingHours | null | undefined,
  date: string,
  clinicHours: Parameters<typeof workingIntervals>[2]
): Interval[] {
  return workingIntervals(workingHours, date, clinicHours);
}
