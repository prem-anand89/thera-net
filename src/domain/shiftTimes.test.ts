import { describe, expect, it } from 'vitest';
import { shiftTimesToday } from './shiftTimes';
import type { Clinic } from './types';
import type { LeavePerson } from '@/features/leave/useLeavePeople';

const clinic = { id: 'c1', timezone: 'Asia/Kolkata' } as Clinic;
const person = (iv: { start: number; end: number }[]): LeavePerson => ({
  key: 't:1',
  label: 'A',
  therapistId: 't1',
  kind: 'therapist',
  color: '#468adb',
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
  it('is null on a declared closure even with a normal weekly schedule', () => {
    const p = { ...person([{ start: 540, end: 1200 }]), closedOn: (d: string) => d === '2026-12-21' };
    expect(shiftTimesToday(p, clinic, new Date('2026-12-21T02:00:00Z'))).toEqual({ start: null, end: null });
  });
  it('works in a negative-offset zone across local midnight', () => {
    const ny = { id: 'c2', timezone: 'America/New_York' } as Clinic;
    // 03:00Z on the 21st is still the 20th (22:00 EST) in New York.
    const p: LeavePerson = { ...person([]), workingOn: (d) => (d === '2026-12-20' ? [{ start: 540, end: 1020 }] : []) };
    const r = shiftTimesToday(p, ny, new Date('2026-12-21T03:00:00Z'));
    expect(r).toEqual({ start: '2026-12-20T14:00:00.000Z', end: '2026-12-20T22:00:00.000Z' });
    // 06:00Z on the 21st is 01:00 on the 21st locally.
    expect(shiftTimesToday(p, ny, new Date('2026-12-21T06:00:00Z'))).toEqual({ start: null, end: null });
  });
});
