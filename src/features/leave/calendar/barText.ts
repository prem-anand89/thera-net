import { leaveRangeLabel, leaveTypeLabel } from '@/domain/leave';
import { leaveTypeCode, leaveTypeWord, type CalendarItem } from '@/domain/leaveCalendar';

/** Wording on and around the leave calendar's bars, shared by both layouts so they never disagree. */

const plainDays = (n: number) => (Number.isInteger(n) ? String(n) : n < 1 ? '½' : `${Math.floor(n)}½`);

/** Month calendar, the right side of a bar: "Casual · 3d", "CL · Waiting", "SL · AM", "Absent". */
export function monthBarDetail(item: CalendarItem, india: boolean, spanDays: number): string {
  if (item.kind === 'absent' || !item.request) return 'Absent';
  const r = item.request;
  const name = spanDays >= 2 ? leaveTypeWord(r.leaveType, india) : leaveTypeCode(r.leaveType, india);
  if (item.part === 'am' || item.part === 'pm') return `${leaveTypeCode(r.leaveType, india)} · ${item.part.toUpperCase()}`;
  // A one-day bar keeps room for the name: just the code (a waiting bar is still white with amber text).
  if (spanDays < 2 && r.dayList.length === 1) return name;
  if (item.waiting) return `${name} · Waiting`;
  return `${name} · ${plainDays(r.days)}d`;
}

/** By person: the bar's first line and optional second line. `halfCols` is the bar's width in half-day columns. */
export function personBarText(item: CalendarItem, india: boolean, range: '2w' | 'm', halfCols: number): { main: string; sub: string | null } {
  if (item.kind === 'absent' || !item.request) return range === '2w' ? { main: 'Absent', sub: null } : { main: 'A', sub: null };
  const r = item.request;
  const half = item.part === 'am' || item.part === 'pm';
  const code = leaveTypeCode(r.leaveType, india);
  const word = leaveTypeWord(r.leaveType, india);
  if (range === '2w') {
    if (half) return { main: code, sub: item.part.toUpperCase() };
    return { main: halfCols <= 1 || (halfCols <= 2 && word.length > 6) ? code : word, sub: item.waiting ? 'Waiting' : `${plainDays(r.days)} ${r.days === 1 ? 'day' : 'days'}` };
  }
  if (half) return { main: '½', sub: null };
  if (halfCols >= 6) return { main: word, sub: item.waiting ? 'Waiting' : `${plainDays(r.days)} ${r.days === 1 ? 'day' : 'days'}` };
  return { main: code, sub: null };
}

/** Screen-reader name for a bar. */
export function barAriaLabel(item: CalendarItem, name: string, india: boolean): string {
  if (item.kind === 'absent' || !item.request) return `${name}, absent with no leave, ${leaveRangeLabel(item.start, item.start)}`;
  const r = item.request;
  const part = item.part === 'am' ? ', morning' : item.part === 'pm' ? ', afternoon' : '';
  return `${name}, ${leaveTypeLabel(r.leaveType, india)}, ${leaveRangeLabel(r.startDate, r.endDate)}${part}, ${item.waiting ? 'waiting' : 'approved'}`;
}

/** "4" or "5→2" (now → if everything waiting is approved). */
export function coverText(inNow: number, ifApproved: number): string {
  return inNow === ifApproved ? plainDays(inNow) : `${plainDays(inNow)}→${plainDays(ifApproved)}`;
}

/** Bar colours: approved is the person's colour at 20%; waiting is white with the coloured edge; an absence is rust. */
export function barStyle(item: CalendarItem, color: string): { className: string; style: Record<string, string> } {
  if (item.kind === 'absent') return { className: 'border-[var(--rust)] bg-[var(--rust-light)] text-[var(--rust)]', style: {} };
  if (item.waiting) return { className: 'border border-l-4 border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]', style: { borderLeftColor: color } };
  return { className: 'text-[var(--ink)]', style: { borderLeftColor: color, backgroundColor: `color-mix(in srgb, ${color} 20%, white)` } };
}
