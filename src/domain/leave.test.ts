import { describe, expect, it } from 'vitest';
import type { Department } from './departments';
import {
  closedForPerson,
  findLeaveBalance,
  leaveBalanceText,
  leaveLeft,
  datesBetween,
  isScheduledWorkday,
  leaveBlockedIntervals,
  leaveDayTotal,
  leaveDaysFor,
  leaveTypeLabel,
  leaveTypeShortLabel,
  staffWorkingOn,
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

describe('closedForPerson', () => {
  const clinic = {
    bookingStartHour: 9, bookingEndHour: 17, operatingHours: null, closedWeekdays: [0], slotDurationMinutes: 30,
    startStepMinutes: 15, departmentHours: null,
  } as never;
  const closures = [
    { closedDate: '2026-12-25', departments: null },
    { closedDate: '2026-12-30', departments: ['ward'] as Department[] },
  ];
  it('uses the closed weekdays and the holidays that apply to the person’s department', () => {
    expect(closedForPerson(clinic, ['clinic'], '2026-12-25', closures)).toBe(true);
    expect(closedForPerson(clinic, ['clinic'], '2026-12-30', closures)).toBe(false);
    expect(closedForPerson(clinic, ['ward'], '2026-12-30', closures)).toBe(true);
    expect(closedForPerson(clinic, null, '2026-12-27', closures)).toBe(true);
  });
  it('a person in two departments is closed only when both are', () => {
    expect(closedForPerson(clinic, ['clinic', 'ward'], '2026-12-30', closures)).toBe(false);
    expect(closedForPerson(clinic, ['clinic', 'ward'], '2026-12-25', closures)).toBe(true);
  });
});

describe('leaveTypeLabel', () => {
  it('follows the country', () => {
    expect(leaveTypeLabel('casual', true)).toBe('Casual leave (CL)');
    expect(leaveTypeLabel('casual', false)).toBe('Personal leave');
    expect(leaveTypeLabel('earned', false)).toBe('Annual leave');
  });
});

describe('staffWorkingOn', () => {
  const hours = { startHour: 9, endHour: 17, operating: null };
  const templates = [{ id: 'tpl', startMinute: 480, endMinute: 960 }];
  // 2026-12-21 Monday, 2026-12-22 Tuesday, 2026-12-23 Wednesday, 2026-12-24 Thursday
  const schedule = {
    mon: { kind: 'off' as const },
    tue: { kind: 'custom' as const, startMinute: 600, endMinute: 900 },
    wed: { kind: 'template' as const, templateId: 'tpl' },
  };
  it('reads the shift for that weekday, else the clinic hours', () => {
    expect(staffWorkingOn(schedule, templates, '2026-12-21', hours)).toEqual([]);
    expect(staffWorkingOn(schedule, templates, '2026-12-22', hours)).toEqual([{ start: 600, end: 900 }]);
    expect(staffWorkingOn(schedule, templates, '2026-12-23', hours)).toEqual([{ start: 480, end: 960 }]);
    expect(staffWorkingOn(schedule, templates, '2026-12-24', hours)).toEqual([{ start: 540, end: 1020 }]);
    expect(staffWorkingOn(null, templates, '2026-12-24', hours)).toEqual([{ start: 540, end: 1020 }]);
  });
});

describe('leaveTypeShortLabel', () => {
  it('keeps the CL / SL / EL abbreviations for +91 clinics and plain words elsewhere', () => {
    expect(leaveTypeShortLabel('casual', true)).toBe('Casual (CL)');
    expect(leaveTypeShortLabel('earned', true)).toBe('Earned (EL)');
    expect(leaveTypeShortLabel('casual', false)).toBe('Personal');
    expect(leaveTypeShortLabel('earned', false)).toBe('Annual');
  });
});

describe('leave balances', () => {
  const b = { therapistId: 't1', staffId: null, leaveType: 'casual' as const, entitled: 12, used: 3, pending: 1 };
  it('leaves entitled minus used and waiting, never below zero', () => {
    expect(leaveLeft(b)).toBe(8);
    expect(leaveLeft({ ...b, used: 15 })).toBe(0);
  });
  it('reads as x of y days left', () => {
    expect(leaveBalanceText(b)).toBe('8 of 12 days left this year');
  });
  it('finds a person and type, or null', () => {
    expect(findLeaveBalance([b], { therapistId: 't1', staffId: null }, 'casual')).toBe(b);
    expect(findLeaveBalance([b], { therapistId: 't2', staffId: null }, 'casual')).toBeNull();
    expect(findLeaveBalance([b], { therapistId: 't1', staffId: null }, 'sick')).toBeNull();
  });
});
