import { zonedInstant } from '@/domain/shiftTimes';
import type { Interval, LeavePart } from '@/domain/schedule';
import type { AttendanceSession } from '@/services/attendanceService';

/**
 * The month register: one row per tracked person, one cell per clinic day. Every date and day boundary is read in the
 * clinic's zone, never the device's. Pure: no clock, no network.
 *
 * Codes: P clocked in; ½ worked under half the scheduled shift; A scheduled workday, past, no session, no approved
 * leave; L approved leave; ½L half-day leave with a session; WO no scheduled shift and no session; H clinic closed and
 * no session; blank for a future day (or today before it has ended), and for a missed workday before the person's first
 * clock-in ever (nobody is absent before they started clocking in).
 *
 * Half-day leave with no session stays L but counts half leave and half absent (the other half was a working half
 * not worked), except before the first clock-in, where it is half leave only.
 */
export type CellCode = 'P' | '½' | 'A' | 'L' | '½L' | 'WO' | 'H' | '';

export interface RegisterPerson {
  key: string;
  name: string;
  kind: 'therapist' | 'staff';
  personId: string;
  tracked: boolean;
  /** Clinic day of their first clock-in ever; null = never clocked in (never absent). */
  firstSessionDay: string | null;
  workingOn: (date: string) => Interval[];
  closedOn: (date: string) => boolean;
}

export interface RegisterCell {
  date: string;
  code: CellCode;
  /** Worked on a day with no scheduled shift (or a session recorded as a day off). */
  extra: boolean;
  /** A session touching this day was auto-closed and still needs a look. */
  check: boolean;
  hours: number;
  sessions: AttendanceSession[];
}

export interface RegisterTotals {
  /** Days with a session (P, ½ and ½L). */
  presentDays: number;
  absentDays: number;
  /** Leave days; a half day counts 0.5. */
  leaveDays: number;
  hours: number;
}

export interface RegisterRow {
  key: string;
  name: string;
  kind: 'therapist' | 'staff';
  personId: string;
  cells: RegisterCell[];
  totals: RegisterTotals;
}

export interface RegisterDay {
  date: string;
  dayOfMonth: number;
  /** 0 = Sunday. */
  weekday: number;
  weekend: boolean;
  closed: boolean;
}

export interface Register {
  year: number;
  month: number;
  days: RegisterDay[];
  rows: RegisterRow[];
}

const DAY_MIN = 24 * 60;
const HOUR_MS = 3_600_000;

export const sessionKey = (s: Pick<AttendanceSession, 'kind' | 'personId'>) => (s.kind && s.personId ? `${s.kind === 'therapist' ? 't' : 's'}:${s.personId}` : '');

/** Every date (YYYY-MM-DD) of the month, in order. */
export function monthDates(year: number, month: number): string[] {
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  return Array.from({ length: count }, (_, i) => `${year}-${mm}-${String(i + 1).padStart(2, '0')}`);
}

const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const scheduledMinutes = (iv: readonly Interval[]) => iv.reduce((n, i) => n + Math.max(0, i.end - i.start), 0);

export function buildRegister(input: {
  year: number;
  month: number;
  zone: string;
  people: readonly RegisterPerson[];
  sessions: readonly AttendanceSession[];
  leaveDaysByPerson: ReadonlyMap<string, ReadonlyMap<string, LeavePart>>;
  closedDates?: ReadonlySet<string>;
  /** The clinic's today (YYYY-MM-DD). */
  today: string;
  /** The instant "now" (open sessions count to it); defaults to the current time. */
  now?: Date;
}): Register {
  const { year, month, zone, people, sessions, leaveDaysByPerson, today } = input;
  const closedDates = input.closedDates ?? new Set<string>();
  const nowMs = (input.now ?? new Date()).getTime();
  const dates = monthDates(year, month);
  const bounds = dates.map((d) => ({ date: d, start: zonedInstant(d, 0, zone).getTime(), end: zonedInstant(d, DAY_MIN, zone).getTime() }));
  const days: RegisterDay[] = dates.map((date) => {
    const weekday = weekdayOf(date);
    return { date, dayOfMonth: Number(date.slice(8)), weekday, weekend: weekday === 0 || weekday === 6, closed: closedDates.has(date) };
  });

  const byPerson = new Map<string, AttendanceSession[]>();
  for (const s of sessions) {
    const k = sessionKey(s);
    if (!k) continue;
    const list = byPerson.get(k);
    if (list) list.push(s);
    else byPerson.set(k, [s]);
  }

  const rows: RegisterRow[] = [];
  for (const p of people) {
    if (!p.tracked) continue;
    const mine = (byPerson.get(p.key) ?? []).slice().sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
    const leave = leaveDaysByPerson.get(p.key);
    const totals: RegisterTotals = { presentDays: 0, absentDays: 0, leaveDays: 0, hours: 0 };
    const cells: RegisterCell[] = bounds.map(({ date, start, end }) => {
      const blank: RegisterCell = { date, code: '', extra: false, check: false, hours: 0, sessions: [] };
      if (date > today) return blank;
      const stop = Math.min(end, nowMs);
      const onDay: AttendanceSession[] = [];
      let ms = 0;
      for (const s of mine) {
        const from = Date.parse(s.startedAt);
        const to = s.endedAt === null ? nowMs : Date.parse(s.endedAt);
        if (from >= end || to <= start) continue;
        onDay.push(s);
        ms += Math.max(0, Math.min(to, stop) - Math.max(from, start));
      }
      const intervals = p.closedOn(date) ? [] : p.workingOn(date);
      const sched = scheduledMinutes(intervals);
      const part = leave?.get(date);
      const check = onDay.some((s) => s.needsCheck);

      // Only sessions that START on this day make it a present day. The morning after a night shift is the tail of
      // yesterday's shift: its hours still count, but today is judged on its own (so a missed shift today still shows A).
      const starting = onDay.filter((s) => Date.parse(s.startedAt) >= start);
      const hoursToday = ms / HOUR_MS;
      totals.hours += starting.length === 0 ? hoursToday : 0;
      if (starting.length > 0) {
        // Extra and the half-shift test judge only sessions that START on this day.
        const startedMs = starting.reduce((n, s) => n + Math.max(0, Math.min(s.endedAt === null ? nowMs : Date.parse(s.endedAt), nowMs) - Date.parse(s.startedAt)), 0);
        // Not judged while the shift is still running (today, or an open session): they show P.
        const settled = sched > 0 && nowMs >= zonedInstant(date, Math.max(...intervals.map((i) => i.end)), zone).getTime();
        let code: CellCode = 'P';
        if (part === 'am' || part === 'pm') code = '½L';
        else if (!part && starting.length > 0 && settled && startedMs < (sched * 60_000) / 2) code = '½';
        const extra = starting.length > 0 && (sched === 0 || starting.some((s) => s.offDay));
        const hours = hoursToday;
        // A half day (½, or ½L: half leave and half present) is half a present day.
        totals.presentDays += code === '½' || code === '½L' ? 0.5 : 1;
        totals.hours += hours;
        if (code === '½L') totals.leaveDays += 0.5;
        return { date, code, extra, check, hours, sessions: onDay };
      }
      const tail = { ...blank, hours: hoursToday, sessions: onDay, check };
      const started = p.firstSessionDay !== null && date >= p.firstSessionDay;
      if (part) {
        if (part === 'full') {
          totals.leaveDays += 1;
        } else {
          totals.leaveDays += 0.5;
          // The other half was a working half that was not worked, once that day's shift has ended.
          const ended = sched > 0 && nowMs >= zonedInstant(date, Math.max(...intervals.map((i) => i.end)), zone).getTime();
          if (started && ended) totals.absentDays += 0.5;
        }
        return { ...tail, code: 'L' };
      }
      if (closedDates.has(date) || p.closedOn(date)) return { ...tail, code: 'H' };
      if (sched === 0) return { ...tail, code: 'WO' };
      // Nobody is absent before their first clock-in ever (tracking may have been switched on long after they joined).
      if (!started) return tail;
      // Today is only an absence once the last scheduled interval has ended.
      if (date === today) {
        const lastEnd = Math.max(...intervals.map((i) => i.end));
        if (nowMs < zonedInstant(date, lastEnd, zone).getTime()) return tail;
      }
      totals.absentDays += 1;
      return { ...tail, code: 'A' };
    });
    rows.push({ key: p.key, name: p.name, kind: p.kind, personId: p.personId, cells, totals });
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return { year, month, days, rows };
}
