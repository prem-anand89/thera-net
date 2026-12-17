/** The sections of the Team page. Phase A: Today and Leave (both need HR); People and Hours join in Phase B. */
export type TeamTab = 'today' | 'leave';

/** The tabs a clinic has. Today and Leave exist only when HR is on. */
export function teamTabsFor(input: { hr: boolean }): TeamTab[] {
  return input.hr ? ['today', 'leave'] : [];
}

/** The tab to show: the asked one when this clinic has it, otherwise its first tab (a link to a tab it lacks still opens). */
export function resolveTeamTab(asked: string | undefined, tabs: readonly TeamTab[]): TeamTab {
  return (tabs.find((t) => t === asked) ?? tabs[0] ?? 'today') as TeamTab;
}
