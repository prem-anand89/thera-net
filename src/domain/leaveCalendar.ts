import { LEAVE_TYPES, leaveDayTotal, leaveDaysFor, type LeaveDay, type LeavePart, type LeaveRequest, type LeaveType } from './leave';
import type { Interval } from './schedule';

/** Pure maths for the leave calendar: codes, week and person layouts, cover counts, month totals. No clock, no network. */

const CODE_INDIA: Record<LeaveType, string> = { casual: 'CL', sick: 'SL', earned: 'EL', comp_off: 'CO', unpaid: 'LOP' };
const CODE_OTHER: Record<LeaveType, string> = { casual: 'PL', sick: 'SL', earned: 'AL', comp_off: 'CO', unpaid: 'UL' };
const WORD_INDIA: Record<LeaveType, string> = { casual: 'Casual', sick: 'Sick', earned: 'Earned', comp_off: 'Comp off', unpaid: 'Unpaid' };
const WORD_OTHER: Record<LeaveType, string> = { casual: 'Personal', sick: 'Sick', earned: 'Annual', comp_off: 'Comp off', unpaid: 'Unpaid' };

export function leaveTypeCode(type: LeaveType, india: boolean): string {
  return (india ? CODE_INDIA : CODE_OTHER)[type];
}
export function leaveTypeWord(type: LeaveType, india: boolean): string {
  return (india ? WORD_INDIA : WORD_OTHER)[type];
}

/** One thing drawn on the calendar: a leave request or an absence, for one person. */
export interface CalendarItem {
  id: string;
  personKey: string;
  kind: 'leave' | 'absent';
  request?: LeaveRequest;
  start: string;
  end: string;
  part: LeavePart;
  waiting: boolean;
}

/** Approved and waiting requests as items, trimmed to the first and last day actually counted. */
export function itemsFromRequests(rows: readonly LeaveRequest[], personKeyOf: (r: LeaveRequest) => string): CalendarItem[] {
  const out: CalendarItem[] = [];
  for (const r of rows) {
    if (r.status !== 'approved' && r.status !== 'pending') continue;
    const dates = r.dayList.map((d) => d.date).sort();
    if (dates.length === 0) continue;
    out.push({
      id: r.id,
      personKey: personKeyOf(r),
      kind: 'leave',
      request: r,
      start: dates[0],
      end: dates[dates.length - 1],
      part: r.dayList.length === 1 ? r.dayList[0].part : 'full',
      waiting: r.status === 'pending',
    });
  }
  return out;
}

export interface Absence {
  personKey: string;
  date: string;
}
export function absenceItems(absences: readonly Absence[]): CalendarItem[] {
  return absences.map((a) => ({ id: `absent:${a.personKey}:${a.date}`, personKey: a.personKey, kind: 'absent', start: a.date, end: a.date, part: 'full', waiting: false }));
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Monday-first weeks covering 'YYYY-MM'; days outside the month are null. */
export function monthWeeks(month: string): (string | null)[][] {
  const [y, m] = month.split('-').map(Number);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const cells: (string | null)[] = [...Array<null>(lead).fill(null)];
  for (let d = 1; d <= count; d += 1) cells.push(`${y}-${pad(m)}-${pad(d)}`);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export interface WeekBar {
  item: CalendarItem;
  col0: number;
  col1: number;
  lane: number;
  contLeft: boolean;
  contRight: boolean;
}

/** Bars of one week row: column span (0..6 inclusive), lane, and whether the leave continues past either edge. */
export function layoutWeekBars(week: (string | null)[], items: readonly CalendarItem[]): WeekBar[] {
  const dates = week.filter((d): d is string => d !== null);
  if (dates.length === 0) return [];
  const first = dates[0];
  const last = dates[dates.length - 1];
  const placed = items
    .filter((it) => it.end >= first && it.start <= last)
    .map((it) => {
      const cols = week.map((d, i) => (d !== null && d >= it.start && d <= it.end ? i : -1)).filter((i) => i >= 0);
      return { item: it, col0: cols[0], col1: cols[cols.length - 1], contLeft: it.start < first, contRight: it.end > last };
    })
    .filter((b) => b.col0 !== undefined)
    .sort((a, b) => Number(a.item.kind === 'absent') - Number(b.item.kind === 'absent') || a.col0 - b.col0 || b.col1 - b.col0 - (a.col1 - a.col0));
  const lanes: { col0: number; col1: number }[][] = [];
  return placed.map((b) => {
    let lane = lanes.findIndex((l) => l.every((o) => o.col1 < b.col0 || o.col0 > b.col1));
    if (lane < 0) {
      lane = lanes.length;
      lanes.push([]);
    }
    lanes[lane].push({ col0: b.col0, col1: b.col1 });
    return { ...b, lane };
  });
}

/** The item cut to [from, to]; null when it misses the range. */
export function clipToRange(item: CalendarItem, from: string, to: string): CalendarItem | null {
  if (item.end < from || item.start > to) return null;
  return { ...item, start: item.start < from ? from : item.start, end: item.end > to ? to : item.end };
}

export interface PersonBar {
  item: CalendarItem;
  col0: number;
  /** Exclusive. */
  col1: number;
}

/** One person's bars in half-day columns: two per full day; a half day takes the first (am) or second (pm) column. */
export function layoutPersonBars(days: readonly string[], items: readonly CalendarItem[]): PersonBar[] {
  if (days.length === 0) return [];
  const bars: PersonBar[] = [];
  for (const it of items) {
    const clipped = clipToRange(it, days[0], days[days.length - 1]);
    if (!clipped) continue;
    const s = days.findIndex((d) => d >= clipped.start);
    let e = -1;
    days.forEach((d, i) => {
      if (d <= clipped.end) e = i;
    });
    if (s < 0 || e < s) continue;
    if (it.part === 'full') bars.push({ item: it, col0: s * 2, col1: (e + 1) * 2 });
    else {
      const c = s * 2 + (it.part === 'pm' ? 1 : 0);
      bars.push({ item: it, col0: c, col1: c + 1 });
    }
  }
  return bars.sort((a, b) => a.col0 - b.col0);
}

export interface DayCover {
  date: string;
  inNow: number;
  ifApproved: number;
}

/** Treating therapists in per day: now (approved leave and absences off) and if everything waiting is approved. */
export function coverFor(
  days: readonly string[],
  therapists: readonly { key: string; worksOn: (date: string) => boolean }[],
  items: readonly CalendarItem[]
): DayCover[] {
  return days.map((date) => {
    let inNow = 0;
    let ifApproved = 0;
    for (const t of therapists) {
      if (!t.worksOn(date)) continue;
      let now = 1;
      let after = 1;
      for (const it of items) {
        // An absence (the register's A) means they were not in, like approved leave.
        if (it.personKey !== t.key || date < it.start || date > it.end) continue;
        const amount = it.part === 'full' ? 1 : 0.5;
        if (!it.waiting) now -= amount;
        after -= amount;
      }
      inNow += Math.max(0, now);
      ifApproved += Math.max(0, after);
    }
    return { date, inNow, ifApproved };
  });
}

/** Dates where approving everything waiting would leave fewer than `min` therapists in. */
export function shortDays(cover: readonly DayCover[], min: number | null): string[] {
  return min === null ? [] : cover.filter((c) => c.ifApproved < min).map((c) => c.date);
}

export interface MonthSummary {
  byType: { code: string; days: number }[];
  waitingDays: number;
  absentDays: number;
}

/** One person's totals for a month ('YYYY-MM'), counting only counted leave days inside it. */
export function monthSummary(personKey: string, month: string, items: readonly CalendarItem[], india: boolean): MonthSummary {
  const totals = new Map<LeaveType, number>();
  let waitingDays = 0;
  let absentDays = 0;
  for (const it of items) {
    if (it.personKey !== personKey) continue;
    if (it.kind === 'absent') {
      if (it.start.startsWith(month)) absentDays += 1;
      continue;
    }
    if (!it.request) continue;
    for (const d of it.request.dayList) {
      if (!d.date.startsWith(month)) continue;
      const n = d.part === 'full' ? 1 : 0.5;
      if (it.waiting) waitingDays += n;
      else totals.set(it.request.leaveType, (totals.get(it.request.leaveType) ?? 0) + n);
    }
  }
  return { byType: LEAVE_TYPES.filter((t) => totals.has(t)).map((t) => ({ code: leaveTypeCode(t, india), days: totals.get(t) as number })), waitingDays, absentDays };
}

/** Days in words: 1, ½, 17½. */
export const dayText = (n: number) => (Number.isInteger(n) ? String(n) : n < 1 ? '½' : `${Math.floor(n)}½`);

export function summaryText(s: MonthSummary): { main: string; waiting: string | null; absent: string | null } {
  return {
    main: s.byType.length > 0 ? s.byType.map((t) => `${t.code} ${dayText(t.days)}`).join(' · ') : 'No leave',
    waiting: s.waitingDays > 0 ? `+${dayText(s.waitingDays)} to approve` : null,
    absent: s.absentDays > 0 ? `${s.absentDays} absent` : null,
  };
}

/** A leave whose stored days no longer match the person's current hours, with the days it would count now. */
export interface StaleLeave { request: LeaveRequest; days: LeaveDay[]; before: number; after: number }

/** What staleLeave needs to know about a person: their key (`t:<id>` / `s:<id>`) and their hours and closed days. */
export interface StaleLeavePerson {
  key: string;
  workingOn: (date: string) => Interval[];
  closedOn: (date: string) => boolean;
}

/**
 * Waiting or approved leave, not yet over, whose days differ from what the person's current hours give. Days before
 * today stay exactly as stored (they were already taken); only today onwards is recounted.
 */
export function staleLeave(rows: readonly LeaveRequest[], people: readonly StaleLeavePerson[], today: string): StaleLeave[] {
  const byKey = new Map(people.map((p) => [p.key, p]));
  const out: StaleLeave[] = [];
  for (const r of rows) {
    if ((r.status !== 'approved' && r.status !== 'pending') || r.endDate < today) continue;
    const person = byKey.get(r.therapistId ? `t:${r.therapistId}` : `s:${r.staffId}`);
    if (!person) continue;
    const stored = [...r.dayList].sort((a, b) => a.date.localeCompare(b.date));
    const kept = stored.filter((d) => d.date < today);
    const from = r.startDate > today ? r.startDate : today;
    const part = r.startDate === r.endDate ? r.dayList[0]?.part : undefined;
    const fresh = leaveDaysFor({ start: from, end: r.endDate, part, workingOn: person.workingOn, closedOn: person.closedOn });
    const days = [...kept, ...fresh];
    const same = days.length === stored.length && days.every((d, i) => d.date === stored[i].date && d.part === stored[i].part);
    if (same) continue;
    out.push({ request: r, days, before: leaveDayTotal(stored), after: leaveDayTotal(days) });
  }
  return out;
}
