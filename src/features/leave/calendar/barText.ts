import { leaveRangeLabel, leaveTypeLabel } from '@/domain/leave';
import { leaveTypeCode, leaveTypeWord, type CalendarItem } from '@/domain/leaveCalendar';

/** Wording on and around the leave calendar's bars, shared by both layouts so they never disagree. */

const plainDays = (n: number) => (Number.isInteger(n) ? String(n) : n < 1 ? '½' : `${Math.floor(n)}½`);

const shortDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Month view, after the name on a bar: "Casual", "Casual, PM", "Casual, to approve", "Earned, to 2 Jan" when it runs past this week, "Absent". */
export function monthBarDetail(item: CalendarItem, india: boolean, runsOn = false): string {
  if (item.kind === 'absent' || !item.request) return 'Absent';
  const word = leaveTypeWord(item.request.leaveType, india);
  const half = item.part === 'am' || item.part === 'pm' ? `, ${item.part.toUpperCase()}` : '';
  if (item.waiting) return `${word}${half}, to approve`;
  return `${word}${half}${runsOn ? `, to ${shortDate(item.request.endDate)}` : ''}`;
}

/**
 * By person: the bar's first line and optional second line. `halfCols` is the bar's width in half-day columns. In a month a
 * day is about 17px wide, so the code shows up to four days and the word from five.
 */
export function personBarText(item: CalendarItem, india: boolean, range: '2w' | 'm', halfCols: number): { main: string; sub: string | null } {
  if (item.kind === 'absent' || !item.request) return range === '2w' ? { main: 'Absent', sub: null } : { main: 'A', sub: null };
  const r = item.request;
  const half = item.part === 'am' || item.part === 'pm';
  const code = leaveTypeCode(r.leaveType, india);
  const word = leaveTypeWord(r.leaveType, india);
  if (range === '2w') {
    if (half) return { main: code, sub: item.part.toUpperCase() };
    return { main: halfCols <= 1 || (halfCols <= 2 && word.length > 6) ? code : word, sub: item.waiting ? 'To approve' : `${plainDays(r.days)} ${r.days === 1 ? 'day' : 'days'}` };
  }
  if (half) return { main: halfCols >= 2 ? code : '½', sub: null };
  const total = `${plainDays(r.days)} ${r.days === 1 ? 'day' : 'days'}`;
  if (halfCols >= 10) return { main: word, sub: item.waiting ? 'To approve' : total };
  return { main: code, sub: halfCols >= 6 ? total : null };
}

/** Screen-reader name for a bar. */
export function barAriaLabel(item: CalendarItem, name: string, india: boolean): string {
  if (item.kind === 'absent' || !item.request) return `${name}, absent with no leave, ${leaveRangeLabel(item.start, item.start)}`;
  const r = item.request;
  const part = item.part === 'am' ? ', morning' : item.part === 'pm' ? ', afternoon' : '';
  return `${name}, ${leaveTypeLabel(r.leaveType, india)}, ${leaveRangeLabel(r.startDate, r.endDate)}${part}, ${item.waiting ? 'to approve' : 'approved'}`;
}

/** "4" or "5→2" (now → if everything waiting is approved). */
export function coverText(inNow: number, ifApproved: number): string {
  return inNow === ifApproved ? plainDays(inNow) : `${plainDays(inNow)}→${plainDays(ifApproved)}`;
}

/** On a day under the minimum: "Only 2 in" as things stand, "2 in if approved" when only leave still to approve would do it; else null. */
export function shortText(c: { inNow: number; ifApproved: number }, min: number | null): string | null {
  if (min === null || c.ifApproved >= min) return null;
  return c.inNow < min ? `Only ${plainDays(c.inNow)} in` : `${plainDays(c.ifApproved)} in if approved`;
}

/** Bar colours: approved is a soft tint of the person's colour; one to approve is a dashed outline; an absence is outlined in rust. */
export function barStyle(item: CalendarItem, color: string): { className: string; style: Record<string, string> } {
  if (item.kind === 'absent') return { className: 'border border-[var(--rust)]/50 bg-[var(--surface)] text-[var(--rust)]', style: {} };
  const text = `color-mix(in srgb, ${color} 60%, black)`;
  if (item.waiting) return { className: 'border-[1.5px] border-dashed bg-[var(--surface)]', style: { borderColor: color, color: text } };
  return { className: '', style: { backgroundColor: `color-mix(in srgb, ${color} 18%, white)`, color: text } };
}

/** A half day drawn across its whole day (By person, month): only its own half is filled, inside an outline. */
export function halfDayStyle(item: CalendarItem, color: string): Record<string, string> {
  const tint = `color-mix(in srgb, ${color} ${item.waiting ? 8 : 22}%, white)`;
  return {
    background: `linear-gradient(to ${item.part === 'am' ? 'right' : 'left'}, ${tint} 50%, white 50%)`,
    border: `1px ${item.waiting ? 'dashed' : 'solid'} color-mix(in srgb, ${color} ${item.waiting ? 100 : 45}%, white)`,
    color: `color-mix(in srgb, ${color} 60%, black)`,
  };
}
