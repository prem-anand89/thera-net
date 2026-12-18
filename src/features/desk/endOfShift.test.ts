import { describe, expect, it } from 'vitest';
import { endOfShiftState } from './endOfShift';

const base = { scheduledEndAt: '2026-12-18T11:30:00.000Z', snoozedUntil: null as string | null };

describe('endOfShiftState', () => {
  it('stays quiet inside the buffer', () => {
    expect(endOfShiftState(base, new Date('2026-12-18T11:50:00.000Z'), 30)).toBe('quiet');
  });
  it('asks once the buffer has passed', () => {
    expect(endOfShiftState(base, new Date('2026-12-18T12:01:00.000Z'), 30)).toBe('ask');
  });
  it('stays quiet while snoozed', () => {
    expect(endOfShiftState({ ...base, snoozedUntil: '2026-12-18T12:30:00.000Z' }, new Date('2026-12-18T12:15:00.000Z'), 30)).toBe('quiet');
  });
  it('asks again after the snooze ends', () => {
    expect(endOfShiftState({ ...base, snoozedUntil: '2026-12-18T12:30:00.000Z' }, new Date('2026-12-18T12:31:00.000Z'), 30)).toBe('ask');
  });
  it('is quiet with no scheduled end', () => {
    expect(endOfShiftState({ scheduledEndAt: null, snoozedUntil: null }, new Date('2026-12-19T00:00:00.000Z'), 30)).toBe('quiet');
  });
});
