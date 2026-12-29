import { describe, expect, it } from 'vitest';
import type { Clinic } from '@/domain/types';
import { clinicOpenNow, resolveTeamTab, teamTabsFor } from './teamTabs';

describe('teamTabsFor', () => {
  it('is Attendance, Leave, Shifts, Staff when HR is on; no Shifts for a clinic with one set of hours', () => {
    expect(teamTabsFor({ hr: true, hours: true })).toEqual(['attendance', 'leave', 'hours', 'people']);
    expect(teamTabsFor({ hr: true, hours: false })).toEqual(['attendance', 'leave', 'people']);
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
    expect(resolveTeamTab('hours', noHr)).toBe('hours');
  });
  it('a link to Shifts opens Shifts, with HR too', () => {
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

describe('resolveTeamTab default by clinic hours', () => {
  const hr = teamTabsFor({ hr: true, hours: true });
  const noHr = teamTabsFor({ hr: false, hours: true });
  it('a link with no tab opens Attendance while the clinic is open, Leave first when requests wait', () => {
    expect(resolveTeamTab(undefined, hr, false, true)).toBe('attendance');
    expect(resolveTeamTab(undefined, hr, true, true)).toBe('leave');
    expect(resolveTeamTab(undefined, hr, false, false)).toBe('people');
    expect(resolveTeamTab(undefined, noHr, false, true)).toBe('people');
  });
  it('an asked tab wins and an unknown one is Staff, open or not', () => {
    expect(resolveTeamTab('attendance', hr, false, false)).toBe('attendance');
    expect(resolveTeamTab('hours', noHr, false, true)).toBe('hours');
    expect(resolveTeamTab('nope', hr, false, true)).toBe('people');
    expect(resolveTeamTab('attendance', noHr)).toBe('people');
  });
});

describe('clinicOpenNow', () => {
  const clinic = { timezone: 'Asia/Kolkata', bookingStartHour: 9, bookingEndHour: 17 } as Clinic;
  it('reads the hour on the clinic clock, not the device clock', () => {
    expect(clinicOpenNow(clinic, new Date('2026-12-21T04:30:00Z'))).toBe(true); // 10:00 IST
    expect(clinicOpenNow(clinic, new Date('2026-12-21T03:00:00Z'))).toBe(false); // 8:30 IST
    expect(clinicOpenNow(clinic, new Date('2026-12-21T11:30:00Z'))).toBe(false); // 17:00 IST
  });
});
