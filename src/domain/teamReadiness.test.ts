import { describe, expect, it } from 'vitest';
import { staffReadiness, therapistReadiness } from './teamReadiness';

describe('therapistReadiness', () => {
  it('lists everything missing', () => {
    expect(therapistReadiness({ joinedDate: null, phone: ' ', workingHours: null }, false)).toEqual([
      'joining_date', 'phone', 'hours', 'pay',
    ]);
  });
  it('is empty when all set', () => {
    expect(therapistReadiness({ joinedDate: '2026-12-01', phone: '9', workingHours: { '1': [[540, 1020]] } as never }, true)).toEqual([]);
  });
  it('never reports pay to a viewer who cannot see it', () => {
    expect(therapistReadiness({ joinedDate: '2026-12-01', phone: '9', workingHours: {} as never }, null)).toEqual([]);
  });
});

describe('staffReadiness', () => {
  it('needs a shift on at least one day', () => {
    expect(staffReadiness({ joinedDate: 'x', phone: '9', shiftSchedule: {} }, true)).toEqual(['hours']);
    expect(staffReadiness({ joinedDate: 'x', phone: '9', shiftSchedule: { '1': {} } as never }, false)).toEqual(['pay']);
  });
});
