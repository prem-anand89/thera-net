import { clinicTimezone } from '@/domain/clinicRegion';
import { departmentHours } from '@/domain/departmentHours';
import type { Clinic } from '@/domain/types';

/** The sections of the Team page: Attendance (with the weekly shifts under it) and Leave (HR only), Shifts (the usual week for a clinic without HR; key `hours`), and Staff (the directory; key `people`). */
export type TeamTab = 'people' | 'hours' | 'leave' | 'attendance';

export const TEAM_TAB_LABELS: Record<TeamTab, string> = { attendance: 'Attendance', leave: 'Leave', hours: 'Shifts', people: 'Staff' };

/**
 * The tabs a clinic has, in order of how often they are opened. With HR: Attendance, Leave, Staff; the weekly shifts are
 * under today's table in Attendance. Without: Shifts (only when the clinic has real shifts to show), Staff.
 */
export function teamTabsFor(input: { hr: boolean; hours: boolean }): TeamTab[] {
  return [...(input.hr ? (['attendance', 'leave'] as const) : input.hours ? (['hours'] as const) : []), 'people'];
}

/**
 * The tab to show: the asked one when this clinic has it. Otherwise Staff, except that a link with no tab opens Leave
 * while requests are waiting (the Team badge in the header) so the reason you came is the first thing you see, and
 * otherwise Attendance during clinic hours. An older link to Shifts opens Attendance where they moved; any other asked tab
 * this clinic does not have is Staff.
 */
export function resolveTeamTab(asked: string | undefined, tabs: readonly TeamTab[], leaveWaiting = false, clinicOpen = false): TeamTab {
  const found = tabs.find((t) => t === asked);
  if (found) return found;
  if (asked === 'hours' && tabs.includes('attendance')) return 'attendance';
  if (asked === undefined && leaveWaiting && tabs.includes('leave')) return 'leave';
  if (asked === undefined && clinicOpen && tabs.includes('attendance')) return 'attendance';
  return 'people';
}

/** Is it within the clinic's booking hours right now, on the clinic's own clock? */
export function clinicOpenNow(clinic: Clinic, now: Date = new Date()): boolean {
  const { startHour, endHour } = departmentHours(clinic, 'clinic').clinicHours;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: clinicTimezone(clinic), hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const minutes = get('hour') * 60 + get('minute');
  return minutes >= startHour * 60 && minutes < endHour * 60;
}
