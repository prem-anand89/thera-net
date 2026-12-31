import { describe, expect, it } from 'vitest';
import {
  buildTrendMonthsInRange,
  clampFocusMonth,
  prevFyMonth,
} from './insightsTrendPeriod';

describe('insightsTrendPeriod', () => {
  it('mom returns focus and prior month', () => {
    const list = buildTrendMonthsInRange('mom', {
      fyStartMonth: 4,
      momFocus: { year: 2026, month: 3 },
    });
    expect(list).toEqual([
      { year: 2026, month: 2 },
      { year: 2026, month: 3 },
    ]);
  });

  it('prevFyMonth crosses year boundary', () => {
    expect(prevFyMonth({ year: 2026, month: 1 })).toEqual({ year: 2025, month: 12 });
  });

  it('keeps the latest months while the month picked is one of them', () => {
    const o = { fyStartMonth: 4, asOf: new Date(2027, 0, 1) };
    const ends = (mode: '6m' | 'ytd' | 'fy', year: number, month: number) => {
      const l = buildTrendMonthsInRange(mode, { ...o, momFocus: { year, month } });
      return [l[0], l[l.length - 1], l.length].map((x) => (typeof x === 'number' ? x : `${x.year}-${x.month}`));
    };
    expect(ends('6m', 2026, 8)).toEqual(['2026-8', '2027-1', 6]);
    expect(ends('ytd', 2027, 1)).toEqual(['2027-1', '2027-1', 1]);
    expect(ends('fy', 2026, 5)).toEqual(['2026-4', '2027-1', 10]);
    // An older month moves the window to it, and the choice of period stays.
    expect(ends('6m', 2026, 7)).toEqual(['2026-2', '2026-7', 6]);
    expect(ends('ytd', 2026, 12)).toEqual(['2026-1', '2026-12', 12]);
    expect(ends('fy', 2026, 3)).toEqual(['2025-4', '2026-3', 12]);
    // A month that has not come yet is not a reason to move ahead.
    expect(ends('6m', 2027, 6)).toEqual(['2026-8', '2027-1', 6]);
    expect(ends('ytd', 2028, 1)).toEqual(['2027-1', '2027-1', 1]);
    expect(ends('fy', 2027, 6)).toEqual(['2026-4', '2027-1', 10]);
  });

  it('clampFocusMonth snaps to last in range', () => {
    const range = [{ year: 2026, month: 1 }, { year: 2026, month: 2 }];
    expect(clampFocusMonth({ year: 2020, month: 5 }, range)).toEqual({ year: 2026, month: 2 });
  });
});
