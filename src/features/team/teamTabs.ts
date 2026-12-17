/** The sections of the Team page: Leave (HR only), Shifts (the usual week; key `hours`), and Staff (the directory; key `people`). */
export type TeamTab = 'people' | 'hours' | 'leave';

export const TEAM_TAB_LABELS: Record<TeamTab, string> = { leave: 'Leave', hours: 'Shifts', people: 'Staff' };

/**
 * The tabs a clinic has, in order of how often they are opened: Leave (HR only), Shifts (only when the clinic has real
 * shifts to show), Staff. The Today tab is gone: Attendance will take its place when clock-in exists.
 */
export function teamTabsFor(input: { hr: boolean; hours: boolean }): TeamTab[] {
  return [...(input.hr ? (['leave'] as const) : []), ...(input.hours ? (['hours'] as const) : []), 'people'];
}

/**
 * The tab to show: the asked one when this clinic has it. Otherwise Staff, except that a link with no tab opens Leave
 * while requests are waiting (the Team badge in the header) so the reason you came is the first thing you see.
 */
export function resolveTeamTab(asked: string | undefined, tabs: readonly TeamTab[], leaveWaiting = false): TeamTab {
  const found = tabs.find((t) => t === asked);
  if (found) return found;
  if (asked === undefined && leaveWaiting && tabs.includes('leave')) return 'leave';
  return 'people';
}
