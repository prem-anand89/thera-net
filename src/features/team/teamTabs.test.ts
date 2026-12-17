import { describe, expect, it } from 'vitest';
import { resolveTeamTab, teamTabsFor } from './teamTabs';

describe('teamTabsFor', () => {
  it('has Today and Leave when HR is on, nothing otherwise (Phase A)', () => {
    expect(teamTabsFor({ hr: true })).toEqual(['today', 'leave']);
    expect(teamTabsFor({ hr: false })).toEqual([]);
  });
});

describe('resolveTeamTab', () => {
  const tabs = teamTabsFor({ hr: true });
  it('opens the asked tab when the clinic has it', () => {
    expect(resolveTeamTab('leave', tabs)).toBe('leave');
    expect(resolveTeamTab('today', tabs)).toBe('today');
  });
  it('falls back to the first tab for an unknown or missing tab', () => {
    expect(resolveTeamTab('people', tabs)).toBe('today');
    expect(resolveTeamTab(undefined, tabs)).toBe('today');
  });
});
