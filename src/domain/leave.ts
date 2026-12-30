import { isDepartmentClosedOn } from './departmentHours';
import type { Department } from './departments';
import { WEEKDAY_NUM_TO_STAFF_KEY, type StaffShiftSchedule } from './clinicStaff';
import { clinicIntervals, leaveBlockedIntervals, localDateTime, subtractLeave, toLocalDateStr, workingIntervals, type Interval, type LeavePart } from './schedule';
import type { ClinicClosedDate, ShiftTemplate, WorkingHours } from './types';

export { leaveBlockedIntervals, subtractLeave };
export type { LeavePart };

/** Which part of a day a leave day covers. A half day is the first (am) or second (pm) half of that day's REAL hours. */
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

const SHORT_INDIA: Record<LeaveType, string> = { casual: 'Casual (CL)', sick: 'Sick (SL)', earned: 'Earned (EL)', comp_off: 'Comp-off', unpaid: 'Unpaid' };
const SHORT_OTHER: Record<LeaveType, string> = { casual: 'Personal', sick: 'Sick', earned: 'Annual', comp_off: 'Comp-off', unpaid: 'Unpaid' };

/** The short type for tables and cards ("Casual (CL)"); the sheet keeps the full name. Same country rule as leaveTypeLabel. */
export function leaveTypeShortLabel(type: LeaveType, india: boolean): string {
  return (india ? SHORT_INDIA : SHORT_OTHER)[type];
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

/**
 * Is the person's workplace closed on a date? Follows the closed weekdays and holidays of the department(s) they work in
 * (a ward holiday does not use up an outpatient therapist's leave). Someone who works in several departments is closed
 * only when every one of them is. No departments listed = outpatient.
 */
export function closedForPerson(
  clinic: Parameters<typeof isDepartmentClosedOn>[0],
  departments: readonly Department[] | null | undefined,
  date: string,
  closedDates: readonly Pick<ClinicClosedDate, 'closedDate' | 'departments'>[]
): boolean {
  const list: readonly Department[] = departments && departments.length > 0 ? departments : ['clinic'];
  return list.every((d) => isDepartmentClosedOn(clinic, d, date, closedDates));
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

/** Two leave parts of one day together: a morning and an afternoon asked for separately make a full day. */
export const joinLeaveParts = (a: LeavePart | undefined, b: LeavePart): LeavePart => (a && a !== b ? 'full' : b);

/** Approved leave by person key (`t:<id>` / `s:<id>`) and date, for the month register and its absence rule. */
export function approvedLeaveDays(requests: readonly Pick<LeaveRequest, 'status' | 'therapistId' | 'staffId' | 'dayList'>[]): Map<string, Map<string, LeavePart>> {
  const out = new Map<string, Map<string, LeavePart>>();
  for (const r of requests) {
    if (r.status !== 'approved') continue;
    const key = r.therapistId ? `t:${r.therapistId}` : r.staffId ? `s:${r.staffId}` : '';
    if (!key) continue;
    const days = out.get(key) ?? new Map<string, LeavePart>();
    for (const d of r.dayList) days.set(d.date, joinLeaveParts(days.get(d.date), d.part));
    out.set(key, days);
  }
  return out;
}

/** Total days of a leave list (a half day is 0.5). */
export function leaveDayTotal(days: readonly LeaveDay[]): number {
  return days.reduce((sum, d) => sum + (d.part === 'full' ? 1 : 0.5), 0);
}

/** Working intervals of a therapist on a date, for counting leave (their own hours, else the clinic's). */
export function therapistWorkingOn(
  workingHours: WorkingHours | null | undefined,
  date: string,
  clinicHours: Parameters<typeof workingIntervals>[2]
): Interval[] {
  return workingIntervals(workingHours, date, clinicHours);
}

/** Working intervals of a support-staff member on a date: their shift for that weekday, else the clinic's open hours. */
export function staffWorkingOn(
  schedule: StaffShiftSchedule | null | undefined,
  templates: readonly Pick<ShiftTemplate, 'id' | 'startMinute' | 'endMinute'>[],
  date: string,
  clinicHours: Parameters<typeof workingIntervals>[2]
): Interval[] {
  const key = WEEKDAY_NUM_TO_STAFF_KEY[localDateTime(date, '00:00').getDay()];
  const entry = schedule?.[key];
  if (!entry) return clinicIntervals(clinicHours, date);
  if (entry.kind === 'off') return [];
  if (entry.kind === 'custom') {
    return entry.endMinute > entry.startMinute ? [{ start: entry.startMinute, end: entry.endMinute }] : [];
  }
  const tpl = templates.find((t) => t.id === entry.templateId);
  return tpl && tpl.endMinute > tpl.startMinute ? [{ start: tpl.startMinute, end: tpl.endMinute }] : clinicIntervals(clinicHours, date);
}

export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'cancelled';

/** A leave request as the server returns it (server-only, never stored on a device). */
export interface LeaveRequest {
  id: string;
  clinicId: string;
  therapistId: string | null;
  staffId: string | null;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  days: number;
  dayList: LeaveDay[];
  reason: string | null;
  status: LeaveStatus;
  requestedBy: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  /** The optional note typed when it was not approved; the person it belongs to sees it. */
  decisionNote?: string | null;
  /** Asked for at the clinic's shared desk login on this person's behalf (they have no login of their own). */
  askedAtDesk?: boolean;
  createdAt: string;
  /** When the request last changed; sent back with an approval so a stale decision is refused. */
  updatedAt?: string;  /** The person's name as read with the row (also for someone no longer on the roster); null when it could not be read. */
  personName?: string | null;
}

export const LEAVE_STATUS_LABELS: Record<LeaveStatus, string> = {
  pending: 'Waiting for approval',
  approved: 'Approved',
  rejected: 'Not approved',
  withdrawn: 'Withdrawn',
  cancelled: 'Cancelled',
};

/** "21 Dec" or "21–23 Dec" (same month) or "30 Dec – 2 Jan". */
export function leaveRangeLabel(start: string, end: string): string {
  const s = localDateTime(start, '00:00');
  const e = localDateTime(end, '00:00');
  const d = (x: Date, withMonth: boolean) => x.toLocaleDateString('en-IN', withMonth ? { day: 'numeric', month: 'short' } : { day: 'numeric' });
  if (start === end) return d(s, true);
  if (s.getMonth() === e.getMonth() && s.getFullYear() === e.getFullYear()) return `${d(s, false)}–${d(e, true)}`;
  return `${d(s, true)} – ${d(e, true)}`;
}

/** "2 days", "1 day", "½ day (morning)". */
export function leaveDaysLabel(days: number, part?: LeavePart): string {
  if (days === 0.5) return part === 'pm' ? '½ day (afternoon)' : part === 'am' ? '½ day (morning)' : '½ day';
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

/** Approved leave of one therapist on one date, as the booking pages and the Schedule read it (no type, no reason). */
export interface LeaveDayRow {
  therapistId: string;
  date: string;
  part: LeavePart;
}

/** Looks up what approved leave covers for a therapist on a date; [] when there is none. Pending leave is never in the rows. */
export type LeaveLookup = (therapistId: string | null | undefined, date: string) => LeavePart[];

export function leaveLookup(rows: readonly LeaveDayRow[] | null | undefined): LeaveLookup {
  const byKey = new Map<string, LeavePart[]>();
  for (const r of rows ?? []) {
    const key = `${r.therapistId}|${r.date}`;
    const list = byKey.get(key);
    if (list) list.push(r.part);
    else byKey.set(key, [r.part]);
  }
  return (therapistId, date) => (therapistId ? byKey.get(`${therapistId}|${date}`) ?? [] : []);
}

/** One person's yearly allowance for one tracked leave type (casual, sick or earned), for a calendar year. */
export interface LeaveBalance {
  therapistId: string | null;
  staffId: string | null;
  leaveType: LeaveType;
  entitled: number;
  /** Approved days taken this year. */
  used: number;
  /** Days asked for and still waiting. */
  pending: number;
}

/** Days still free: the allowance less approved and waiting days, never below 0. */
export function leaveLeft(b: Pick<LeaveBalance, 'entitled' | 'used' | 'pending'>): number {
  return Math.max(0, b.entitled - b.used - b.pending);
}

/** "8 of 12 days left this year" (half days show as 7.5). */
export function leaveBalanceText(b: Pick<LeaveBalance, 'entitled' | 'used' | 'pending'>): string {
  const left = leaveLeft(b);
  return `${left} of ${b.entitled} day${b.entitled === 1 ? '' : 's'} left this year`;
}

/** The balance for a person and type, or null when that type is not tracked for them. */
export function findLeaveBalance(
  balances: readonly LeaveBalance[],
  who: { therapistId?: string | null; staffId?: string | null },
  type: LeaveType
): LeaveBalance | null {
  return (
    balances.find(
      (b) => b.leaveType === type && (who.therapistId ? b.therapistId === who.therapistId : who.staffId ? b.staffId === who.staffId : false)
    ) ?? null
  );
}

/** Leave limits per year (0 = not tracked). Casual, sick and earned only. */
export interface LeaveLimits {
  casual: number;
  sick: number;
  earned: number;
}
