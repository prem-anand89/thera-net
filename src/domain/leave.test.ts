import { describe, expect, it } from 'vitest';
import type { CareLocation } from './types';
import {
  closedForDepartment,
  datesBetween,
  isScheduledWorkday,
  leaveBlockedIntervals,
  leaveDayTotal,
  leaveDaysFor,
  leaveTypeLabel,
  subtractLeave,
} from './leave';

const day = [{ start: 540, end: 1080 }]; // 9:00-18:00
const split = [
  { start: 540, end: 780 }, // 9:00-13:00 (240)
  { start: 840, end: 1080 }, // 14:00-18:00 (240)
];

describe('datesBetween', () => {
  it('lists the days inclusively and is empty when reversed', () => {
    expect(datesBetween('2026-12-21', '2026-12-23')).toEqual(['2026-12-21', '2026-12-22', '2026-12-23']);
    expect(datesBetween('2026-12-23', '2026-12-21')).toEqual([]);
  });
});

describe('isScheduledWorkday', () => {
  it('needs hours and an open clinic', () => {
    expect(isScheduledWorkday(day, false)).toBe(true);
    expect(isScheduledWorkday(day, true)).toBe(false);
    expect(isScheduledWorkday([], false)).toBe(false);
  });
});

describe('leaveDaysFor', () => {
  // 2026-12-21 is a Monday; Sunday 27 has no hours; 25 is a closed holiday.
  const workingOn = (date: string) => (date === '2026-12-27' ? [] : day);
  const closedOn = (date: string) => date === '2026-12-25';
  it('counts only scheduled working days of a range', () => {
    const days = leaveDaysFor({ start: '2026-12-24', end: '2026-12-28', workingOn, closedOn });
    expect(days.map((d) => d.date)).toEqual(['2026-12-24', '2026-12-26', '2026-12-28']);
    expect(leaveDayTotal(days)).toBe(3);
  });
  it('makes a single day a half day when asked, and ignores the part on a range', () => {
    expect(leaveDaysFor({ start: '2026-12-21', end: '2026-12-21', part: 'am', workingOn, closedOn })).toEqual([{ date: '2026-12-21', part: 'am' }]);
    const range = leaveDaysFor({ start: '2026-12-21', end: '2026-12-22', part: 'am', workingOn, closedOn });
    expect(range.every((d) => d.part === 'full')).toBe(true);
  });
  it('is empty when the single day is a day off', () => {
    expect(leaveDaysFor({ start: '2026-12-27', end: '2026-12-27', workingOn, closedOn })).toEqual([]);
    expect(leaveDayTotal([{ date: 'x', part: 'pm' }, { date: 'y', part: 'full' }])).toBe(1.5);
  });
});

describe('leaveBlockedIntervals', () => {
  it('full blocks everything', () => {
    expect(leaveBlockedIntervals(split, 'full')).toEqual(split);
  });
  it('splits a continuous day at the middle of the real hours', () => {
    expect(leaveBlockedIntervals(day, 'am')).toEqual([{ start: 540, end: 810 }]);
    expect(leaveBlockedIntervals(day, 'pm')).toEqual([{ start: 810, end: 1080 }]);
  });
  it('splits a split shift by working minutes, not clock time (breaks are not counted)', () => {
    expect(leaveBlockedIntervals(split, 'am')).toEqual([{ start: 540, end: 780 }]);
    expect(leaveBlockedIntervals(split, 'pm')).toEqual([{ start: 840, end: 1080 }]);
  });
  it('handles a half that ends inside the second block', () => {
    const uneven = [{ start: 540, end: 660 }, { start: 720, end: 900 }]; // 120 + 180 = 300, half 150
    expect(leaveBlockedIntervals(uneven, 'am')).toEqual([{ start: 540, end: 660 }, { start: 720, end: 750 }]);
    expect(leaveBlockedIntervals(uneven, 'pm')).toEqual([{ start: 750, end: 900 }]);
  });
});

describe('subtractLeave', () => {
  it('returns the hours untouched with no leave, nothing on a full day', () => {
    expect(subtractLeave(day, [])).toEqual(day);
    expect(subtractLeave(day, ['full'])).toEqual([]);
  });
  it('removes the blocked half and keeps the other', () => {
    expect(subtractLeave(day, ['am'])).toEqual([{ start: 810, end: 1080 }]);
    expect(subtractLeave(split, ['pm'])).toEqual([{ start: 540, end: 780 }]);
  });
  it('am and pm together leave nothing', () => {
    expect(subtractLeave(day, ['am', 'pm'])).toEqual([]);
  });
});

describe('closedForDepartment', () => {
  const closures = [
    { closedDate: '2026-12-25', label: 'Christmas', departments: null, removedAt: null },
    { closedDate: '2026-12-30', label: 'Ward audit', departments: ['ward'] as CareLocation[], removedAt: null },
    { closedDate: '2026-12-31', label: 'Removed', departments: null, removedAt: '2026-12-01' },
  ];
  it('uses closures that apply to the department, and weekly closed days', () => {
    expect(closedForDepartment('2026-12-25', [], closures, 'clinic' as CareLocation)).toBe(true);
    expect(closedForDepartment('2026-12-30', [], closures, 'clinic' as CareLocation)).toBe(false);
    expect(closedForDepartment('2026-12-30', [], closures, 'ward' as CareLocation)).toBe(true);
    expect(closedForDepartment('2026-12-31', [], closures, 'clinic' as CareLocation)).toBe(false);
    expect(closedForDepartment('2026-12-27', [0], closures, 'clinic' as CareLocation)).toBe(true);
  });
});

describe('leaveTypeLabel', () => {
  it('follows the country', () => {
    expect(leaveTypeLabel('casual', true)).toBe('Casual leave (CL)');
    expect(leaveTypeLabel('casual', false)).toBe('Personal leave');
    expect(leaveTypeLabel('earned', false)).toBe('Annual leave');
  });
});
