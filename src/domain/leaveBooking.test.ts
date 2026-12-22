import { describe, expect, it } from 'vitest';
import { leaveLookup } from './leave';
import { getDayStatus } from './publicBookingDays';
import { isPublicSlotTaken, workingIntervals } from './schedule';

const clinicHours = { startHour: 9, endHour: 18 };
const leave = leaveLookup([
  { therapistId: 't1', date: '2026-12-21', part: 'full' },
  { therapistId: 't2', date: '2026-12-21', part: 'am' },
]);

describe('leaveLookup', () => {
  it('finds a therapist\'s leave on a date and nothing else', () => {
    expect(leave('t1', '2026-12-21')).toEqual(['full']);
    expect(leave('t1', '2026-12-22')).toEqual([]);
    expect(leave('t3', '2026-12-21')).toEqual([]);
    expect(leave(null, '2026-12-21')).toEqual([]);
    expect(leaveLookup(undefined)('t1', '2026-12-21')).toEqual([]);
  });
});

describe('workingIntervals with leave', () => {
  it('is empty on a full leave day, also for a therapist without custom hours', () => {
    expect(workingIntervals(null, '2026-12-21', clinicHours, ['full'])).toEqual([]);
  });
  it('keeps the afternoon of a morning-leave day', () => {
    const out = workingIntervals(null, '2026-12-21', clinicHours, ['am']);
    expect(out).toEqual([{ start: 810, end: 1080 }]);
  });
  it('is unchanged with no leave', () => {
    expect(workingIntervals(null, '2026-12-21', clinicHours, [])).toEqual(workingIntervals(null, '2026-12-21', clinicHours));
  });
});

describe('public booking with leave', () => {
  const base = {
    dateIso: '2026-12-21',
    todayIso: '2026-12-17',
    closedWeekdays: [] as number[],
    closedDates: [],
    clinicHours,
    therapistLeave: leave,
  };
  it('a day is off when the only (preferred) therapist is on leave, even without custom hours', () => {
    expect(getDayStatus({ ...base, bookableTherapists: [{ id: 't1' }], preferredTherapistId: 't1' })).toBe('therapistOff');
  });
  it('with first available, the day is off only when every therapist is away', () => {
    expect(getDayStatus({ ...base, bookableTherapists: [{ id: 't1' }, { id: 't3' }] })).toBe('available');
    expect(getDayStatus({ ...base, bookableTherapists: [{ id: 't1' }] })).toBe('therapistOff');
  });
  it('a half-day leave does not turn the day off', () => {
    expect(getDayStatus({ ...base, bookableTherapists: [{ id: 't2' }], preferredTherapistId: 't2' })).toBe('available');
  });
  it('a time inside the leave is taken; a time outside it is not', () => {
    const taken = (minutes: number, who: string) => isPublicSlotTaken('2026-12-21', minutes, 30, [], [who], who, {}, clinicHours, leave);
    expect(taken(600, 't1')).toBe(true); // full leave
    expect(taken(600, 't2')).toBe(true); // morning leave
    expect(taken(900, 't2')).toBe(false); // afternoon is free
    expect(taken(600, 't3')).toBe(false);
  });
});
