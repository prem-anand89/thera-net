import { describe, expect, it } from 'vitest';
import { resolveTeamTab, teamTabsFor } from './teamTabs';

describe('teamTabsFor', () => {
  it('is Leave, Shifts, Staff when HR is on and the clinic has shifts', () => {
    expect(teamTabsFor({ hr: true, hours: true })).toEqual(['leave', 'hours', 'people']);
  });
  it('is Shifts and Staff without HR, Staff alone for a one-therapist clinic', () => {
    expect(teamTabsFor({ hr: false, hours: true })).toEqual(['hours', 'people']);
    expect(teamTabsFor({ hr: false, hours: false })).toEqual(['people']);
  });
});

describe('resolveTeamTab', () => {
  const hr = teamTabsFor({ hr: true, hours: true });
  const noHr = teamTabsFor({ hr: false, hours: true });
  it('opens the asked tab when the clinic has it', () => {
    expect(resolveTeamTab('leave', hr)).toBe('leave');
    expect(resolveTeamTab('hours', hr)).toBe('hours');
  });
  it('falls back to Staff for an unknown or missing tab, including the old today', () => {
    expect(resolveTeamTab('nope', hr)).toBe('people');
    expect(resolveTeamTab('today', hr)).toBe('people');
    expect(resolveTeamTab(undefined, noHr)).toBe('people');
  });
  it('a link with no tab opens Leave only while requests wait and the clinic has it', () => {
    expect(resolveTeamTab(undefined, hr, true)).toBe('leave');
    expect(resolveTeamTab(undefined, hr, false)).toBe('people');
    expect(resolveTeamTab(undefined, noHr, true)).toBe('people');
    expect(resolveTeamTab('nope', hr, true)).toBe('people');
  });
  it('a clinic without HR opening ?tab=leave lands on Staff', () => {
    expect(resolveTeamTab('leave', noHr)).toBe('people');
  });
});
