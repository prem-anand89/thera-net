import { describe, expect, it } from 'vitest';
import { formatHours, monthBounds, monthLabel, shiftMonth } from './myAttendanceTime';

describe('my attendance month helpers', () => {
  it('bounds a month on the clinic wall clock, not the device (UTC) clock', () => {
    const { from, to } = monthBounds('2026-12', 'Asia/Kolkata');
    expect(from.toISOString()).toBe('2026-11-30T18:30:00.000Z');
    expect(to.toISOString()).toBe('2026-12-31T18:30:00.000Z');
  });

  it('is at most 62 days for any month and handles a zone behind UTC', () => {
    const { from, to } = monthBounds('2026-01', 'America/New_York');
    expect(from.toISOString()).toBe('2026-01-01T05:00:00.000Z');
    expect((to.getTime() - from.getTime()) / 86_400_000).toBeLessThanOrEqual(62);
  });

  it('steps months across a year', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(monthLabel('2026-12')).toBe('December 2026');
  });

  it('formats hours worked', () => {
    expect(formatHours(7 * 3_600_000 + 40 * 60_000)).toBe('7h 40m');
    expect(formatHours(8 * 3_600_000)).toBe('8h');
    expect(formatHours(40 * 60_000)).toBe('40m');
    expect(formatHours(-5)).toBe('0m');
  });
});
