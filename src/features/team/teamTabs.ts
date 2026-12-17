/** The sections of the Team page: Today and Leave (HR only), People, and Hours (when the clinic has more than one set of hours). */
export type TeamTab = 'today' | 'people' | 'hours' | 'leave';

export const TEAM_TAB_LABELS: Record<TeamTab, string> = { today: 'Today', people: 'People', hours: 'Hours', leave: 'Leave' };

/** The tabs a clinic has, in order. Today and Leave exist only when HR is on; Hours only when the clinic has real shifts to show. */
export function teamTabsFor(input: { hr: boolean; hours: boolean }): TeamTab[] {
  return [...(input.hr ? (['today'] as const) : []), 'people', ...(input.hours ? (['hours'] as const) : []), ...(input.hr ? (['leave'] as const) : [])];
}

/** The tab to show: the asked one when this clinic has it, otherwise its first tab (a link to a tab it lacks still opens). */
export function resolveTeamTab(asked: string | undefined, tabs: readonly TeamTab[]): TeamTab {
  return (tabs.find((t) => t === asked) ?? tabs[0] ?? 'people') as TeamTab;
}
