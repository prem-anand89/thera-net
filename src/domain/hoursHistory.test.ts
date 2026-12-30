import { describe, expect, it } from 'vitest';
import { hoursHistory, NO_HOURS_HISTORY, pastHoursState, type PastHoursEntry } from './hoursHistory';

const week = (before: string, days: number[]): PastHoursEntry => ({
  kind: 'therapist', subjectId: 'a', before, value: { workingHours: Object.fromEntries(days.map((d) => [d, [[540, 1020]]])), careLocations: ['clinic'] },
});
const daysOn = (h: ReturnType<typeof hoursHistory>, date: string) => Object.keys(h.on('therapist', 'a', date)?.workingHours ?? {}).join('');

describe('hoursHistory', () => {
  it('answers with the value that applied on the day, whatever order the entries came in', () => {
    const h = hoursHistory([week('2026-12-10', [1, 2]), week('2026-11-01', [1])]);
    expect(daysOn(h, '2026-10-31')).toBe('1');
    expect(daysOn(h, '2026-11-01')).toBe('12');
    expect(daysOn(h, '2026-12-09')).toBe('12');
    expect(h.on('therapist', 'a', '2026-12-10')).toBeNull(); // the hours they have now
  });
  it('knows nothing about anyone else, or another kind', () => {
    const h = hoursHistory([week('2026-12-10', [1])]);
    expect(h.on('therapist', 'b', '2026-01-01')).toBeNull();
    expect(h.on('staff', 'a', '2026-01-01')).toBeNull();
    expect(NO_HOURS_HISTORY.on('clinic', 'c1', '2026-01-01')).toBeNull();
  });
});

describe('pastHoursState', () => {
  it('is ready only when nobody is waiting', () => {
    expect(pastHoursState([])).toBe('ready');
    expect(pastHoursState([{}, {}])).toBe('ready');
    expect(pastHoursState([{}, { pastHours: 'failed' }])).toBe('failed');
  });
});
