import type { Interval, LeavePart } from '@/domain/schedule';
import { formatRange12h } from '@/features/settings/shiftUtils';
import type { PeopleRow, StatusTone } from './peopleRows';

export interface TodayLine {
  text: string;
  tone: StatusTone | 'away';
}

/**
 * The one line that says what someone is doing today: "Working today · 9:00 AM – 5:00 PM", "On leave today", "Morning
 * off today", "Off today", or (for someone whose login is not set up, or who does not treat patients) their account
 * status. Used by the People cards and the person page header, so the two never disagree.
 */
export function todayLine(input: {
  row: Pick<PeopleRow, 'statusDetail' | 'tone' | 'lastSeen'>;
  /** Today's working intervals, or null when this person is not on a roster (an admin who does not treat patients). */
  workingOn: Interval[] | null;
  closed: boolean;
  leave: readonly LeavePart[];
  /** When the login last signed in; a login not seen for 3 days shows grey instead of green. Omit when unknown. */
  lastSeenAt?: string | null;
  /** Now, for tests. */
  nowMs?: number;
}): TodayLine {
  const { row, workingOn, closed, leave } = input;
  // An account that is not active yet (invited, setting up, no login) or is inactive says so before anything else.
  if (row.tone !== 'ok') return { text: row.statusDetail, tone: row.tone };
  if (workingOn === null) {
    const seen = input.lastSeenAt ? Date.parse(input.lastSeenAt) : NaN;
    const stale = Number.isFinite(seen) && (input.nowMs ?? Date.now()) - seen > 3 * 24 * 60 * 60 * 1000;
    return { text: row.lastSeen ?? 'Active', tone: stale ? 'off' : 'ok' };
  }
  if (leave.includes('full') || (leave.includes('am') && leave.includes('pm'))) return { text: 'On leave today', tone: 'away' };
  if (leave.includes('am')) return { text: 'Morning off today', tone: 'away' };
  if (leave.includes('pm')) return { text: 'Afternoon off today', tone: 'away' };
  if (closed) return { text: 'Clinic closed today', tone: 'off' };
  if (workingOn.length === 0) return { text: 'Off today', tone: 'off' };
  const start = Math.min(...workingOn.map((i) => i.start));
  const end = Math.max(...workingOn.map((i) => i.end));
  return { text: `Working today · ${formatRange12h(start, end)}`, tone: 'ok' };
}
