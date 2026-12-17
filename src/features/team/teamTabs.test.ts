import { describe, expect, it } from 'vitest';
import { resolveTeamTab, teamTabsFor } from './teamTabs';

describe('teamTabsFor', () => {
  it('has all four tabs when HR is on and the clinic has shifts', () => {
    expect(teamTabsFor({ hr: true, hours: true })).toEqual(['today', 'people', 'hours', 'leave']);
  });
  it('is People and Hours without HR, People alone for a one-therapist clinic', () => {
    expect(teamTabsFor({ hr: false, hours: true })).toEqual(['people', 'hours']);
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
  it('falls back to the first tab for an unknown or missing tab', () => {
    expect(resolveTeamTab('nope', hr)).toBe('today');
    expect(resolveTeamTab(undefined, noHr)).toBe('people');
  });
  it('a clinic without HR opening ?tab=today or leave lands on People', () => {
    expect(resolveTeamTab('today', noHr)).toBe('people');
    expect(resolveTeamTab('leave', noHr)).toBe('people');
  });
});
