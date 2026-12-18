import { describe, expect, it } from 'vitest';
import { shiftTimesToday } from './shiftTimes';
import type { Clinic } from './types';
import type { LeavePerson } from '@/features/leave/useLeavePeople';

const clinic = { id: 'c1', timezone: 'Asia/Kolkata' } as Clinic;
const person = (iv: { start: number; end: number }[]): LeavePerson => ({
  key: 't:1',
  label: 'A',
  therapistId: 't1',
  userId: null,
  workingOn: (date) => (date === '2026-12-21' ? iv : []),
  closedOn: () => false,
});

describe('shiftTimesToday', () => {
  it('returns the first start and last end as instants in the clinic zone', () => {
    // 02:00Z is 07:30 in Kolkata, still 2026-12-21.
    const r = shiftTimesToday(person([{ start: 540, end: 1200 }]), clinic, new Date('2026-12-21T02:00:00Z'));
    expect(r).toEqual({ start: '2026-12-21T03:30:00.000Z', end: '2026-12-21T14:30:00.000Z' });
  });
  it('uses the clinic day, not the device day', () => {
    // 20:00Z on the 20th is already the 21st in Kolkata.
    const r = shiftTimesToday(person([{ start: 540, end: 1200 }]), clinic, new Date('2026-12-20T20:00:00Z'));
    expect(r.start).toBe('2026-12-21T03:30:00.000Z');
  });
  it('spans split shifts', () => {
    const r = shiftTimesToday(person([{ start: 540, end: 780 }, { start: 840, end: 1080 }]), clinic, new Date('2026-12-21T02:00:00Z'));
    expect(r).toEqual({ start: '2026-12-21T03:30:00.000Z', end: '2026-12-21T12:30:00.000Z' });
  });
  it('is null when closed or off', () => {
    expect(shiftTimesToday(person([]), clinic, new Date('2026-12-21T02:00:00Z'))).toEqual({ start: null, end: null });
  });
});
