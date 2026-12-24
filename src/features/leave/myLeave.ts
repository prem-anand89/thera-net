import type { LeavePart, LeaveRequest, LeaveType } from '@/domain/leave';
import { isScheduledWorkday } from '@/domain/leave';
import type { LeavePerson } from './useLeavePeople';

/** Pure helpers behind My leave: what is coming up, what each calendar day shows, and the wording of a request's progress. */

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const daysApart = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

/**
 * Coming up, soonest first: leave not over yet (waiting, approved or not approved, so an answer is never missed) and
 * anything still waiting whatever its dates. Everything else is earlier, newest first.
 */
export function splitLeave(rows: readonly LeaveRequest[], today: string): { upcoming: LeaveRequest[]; earlier: LeaveRequest[] } {
  const isUpcoming = (r: LeaveRequest) => r.status === 'pending' || ((r.status === 'approved' || r.status === 'rejected') && r.endDate >= today);
  return {
    upcoming: rows.filter(isUpcoming).sort((a, b) => a.startDate.localeCompare(b.startDate)),
    earlier: rows.filter((r) => !isUpcoming(r)).sort((a, b) => b.startDate.localeCompare(a.startDate)),
  };
}

export interface LeaveDayMark {
  type: LeaveType;
  waiting: boolean;
  /** null on a day off inside a longer leave: the band runs on, but the day is not counted. */
  part: LeavePart | null;
  /** The same leave also covers the day before / after. */
  before: boolean;
  after: boolean;
}

/** What each date shows on the calendar. Two half days on one date (asked for separately) show as a full day. */
export function leaveMarks(rows: readonly LeaveRequest[]): Map<string, LeaveDayMark> {
  const marks = new Map<string, LeaveDayMark>();
  for (const r of rows) {
    if ((r.status !== 'approved' && r.status !== 'pending') || r.dayList.length === 0) continue;
    const parts = new Map(r.dayList.map((d) => [d.date, d.part]));
    const dates = [...parts.keys()].sort();
    const last = dates[dates.length - 1];
    for (let date = dates[0]; date <= last; date = addDays(date, 1)) {
      const part = parts.get(date) ?? null;
      const other = marks.get(date);
      // A day off inside one leave never hides leave counted by another.
      if (other?.part && !part) continue;
      marks.set(date, {
        type: r.leaveType,
        waiting: r.status === 'pending' || Boolean(other?.part && other.waiting),
        part: other?.part && other.part !== part ? 'full' : part,
        before: date > dates[0],
        after: date < last,
      });
    }
  }
  return marks;
}

/** "in 5 days", "tomorrow", "today", "now" while it runs; null once it is over. */
export function startsIn(r: Pick<LeaveRequest, 'startDate' | 'endDate'>, today: string): string | null {
  if (r.endDate < today) return null;
  const n = daysApart(today, r.startDate);
  if (n < 0) return 'now';
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`;
}

/** The first working day after the leave, looking up to a month ahead; null when it cannot be told. */
export function backOn(r: Pick<LeaveRequest, 'endDate' | 'dayList'>, person: Pick<LeavePerson, 'workingOn' | 'closedOn'>): string | null {
  // Off for the morning only: back the same day.
  if (r.dayList.length === 1 && r.dayList[0].part === 'am') return null;
  for (let i = 1; i <= 31; i += 1) {
    const date = addDays(r.endDate, i);
    if (isScheduledWorkday(person.workingOn(date), person.closedOn(date))) return date;
  }
  return null;
}

/** 'YYYY-MM' moved by whole months. */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}
