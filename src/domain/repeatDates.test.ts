import { describe, expect, it } from 'vitest';
import { datesForCount, datesInRange, MAX_REPEAT_VISITS, weekdayOf } from './repeatDates';

const daily = { pattern: 'daily', weekdays: [] } as const;

describe('datesInRange', () => {
  it('lists every day, both ends included', () => {
    expect(datesInRange('2026-11-29', '2026-12-02', daily, '2026-12-11')).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
    ]);
  });
  it('takes every second day counted from the start', () => {
    expect(datesInRange('2026-12-01', '2026-12-07', { pattern: 'alternate', weekdays: [] }, '2026-12-11')).toEqual([
      '2026-12-01',
      '2026-12-03',
      '2026-12-05',
      '2026-12-07',
    ]);
  });
  it('keeps only the chosen weekdays (Mon–Sat leaves out Sundays)', () => {
    expect(weekdayOf('2026-12-06')).toBe(0); // a Sunday
    const dates = datesInRange('2026-12-01', '2026-12-08', { pattern: 'weekdays', weekdays: [1, 2, 3, 4, 5, 6] }, '2026-12-11');
    expect(dates).not.toContain('2026-12-06');
    expect(dates).toHaveLength(7);
  });
  it('never goes past today', () => {
    expect(datesInRange('2026-12-09', '2026-12-20', daily, '2026-12-11')).toEqual(['2026-12-09', '2026-12-10', '2026-12-11']);
  });
  it('is empty for a reversed or invalid range', () => {
    expect(datesInRange('2026-12-05', '2026-12-01', daily, '2026-12-11')).toEqual([]);
    expect(datesInRange('nope', '2026-12-01', daily, '2026-12-11')).toEqual([]);
  });
  it('stops at the cap', () => {
    expect(datesInRange('2026-01-01', '2026-12-11', daily, '2026-12-11')).toHaveLength(MAX_REPEAT_VISITS);
  });
});

describe('datesForCount', () => {
  it('counts forward from the start', () => {
    expect(datesForCount('2026-12-01', 3, daily, '2026-12-11')).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
  });
  it('skips days the rule leaves out until it has enough', () => {
    const rule = { pattern: 'weekdays', weekdays: [1, 3] } as const; // Mon, Wed
    expect(datesForCount('2026-12-01', 3, rule, '2026-12-31')).toEqual(['2026-12-02', '2026-12-07', '2026-12-09']);
  });
  it('returns fewer when today comes first', () => {
    expect(datesForCount('2026-12-09', 10, daily, '2026-12-11')).toHaveLength(3);
  });
});
