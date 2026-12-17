import type { Interval, LeavePart } from '@/domain/schedule';
import { toLocalDateStr } from '@/domain/schedule';
import { formatRange12h } from '@/features/settings/shiftUtils';

export interface WeekDay {
  date: string;
  /** "Mon 21 Dec". */
  label: string;
  /** "9:00 AM – 1:30 PM & 2:30 PM – 4:00 PM", "Closed" or "Off". */
  hours: string;
  /** What approved leave does to the day, or null. */
  leave: string | null;
}

const LEAVE_TEXT: Record<LeavePart, string> = { full: 'On leave', am: 'Morning off', pm: 'Afternoon off' };

/** The leave note for a day: a full day wins over a half. */
export function leaveNote(parts: readonly LeavePart[]): string | null {
  if (parts.length === 0) return null;
  if (parts.includes('full') || (parts.includes('am') && parts.includes('pm'))) return LEAVE_TEXT.full;
  return LEAVE_TEXT[parts[0]];
}

/** The next seven days (starting today) with the person's hours and any approved leave, as the page's "This week". */
export function weekPreview(input: {
  today: string;
  workingOn: (date: string) => Interval[];
  closedOn: (date: string) => boolean;
  leaveOn: (date: string) => readonly LeavePart[];
}): WeekDay[] {
  const out: WeekDay[] = [];
  const start = new Date(`${input.today}T00:00:00`);
  for (let i = 0; i < 7; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const date = toLocalDateStr(d);
    const intervals = input.workingOn(date);
    const closed = input.closedOn(date);
    out.push({
      date,
      label: d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }),
      hours: closed ? 'Closed' : intervals.length === 0 ? 'Off' : intervals.map(({ start: s, end: e }) => formatRange12h(s, e)).join(' & '),
      leave: leaveNote(input.leaveOn(date)),
    });
  }
  return out;
}
