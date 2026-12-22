import { describe, expect, it } from 'vitest';
import {
  buildPartialDate,
  daysInMonth,
  parsePartialDate,
  partialDateProblem,
  yearFromYearsAgo,
  yearsAgoFromYear,
} from './partialDate';

const TODAY = '2026-11-27';

describe('parse and build', () => {
  it('round-trips year, year-month and full dates', () => {
    for (const iso of ['2015', '2015-03', '2015-03-09'])
      expect(buildPartialDate(parsePartialDate(iso))).toBe(iso);
    expect(parsePartialDate('nonsense')).toEqual({ year: '', month: '', day: '' });
    expect(buildPartialDate({ year: '201', month: '', day: '' })).toBeUndefined();
    expect(buildPartialDate({ year: '2015', month: '3', day: '9' })).toBe('2015-03-09');
  });
});

describe('years ago', () => {
  it('links both ways from the clinic date', () => {
    expect(yearsAgoFromYear('2015', TODAY)).toBe(11);
    expect(yearFromYearsAgo('11', TODAY)).toBe('2015');
    expect(yearFromYearsAgo('0', TODAY)).toBe('2026');
    expect(yearFromYearsAgo('-2', TODAY)).toBeNull();
    expect(yearFromYearsAgo('abc', TODAY)).toBeNull();
    expect(yearFromYearsAgo('200', TODAY)).toBeNull();
    expect(yearsAgoFromYear('20', TODAY)).toBeNull();
  });
});

describe('daysInMonth', () => {
  it('knows short months and leap years', () => {
    expect(daysInMonth(2023, 2)).toBe(28);
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2025, 4)).toBe(30);
    expect(daysInMonth(2025, 12)).toBe(31);
  });
});

describe('partialDateProblem', () => {
  it('refuses dates after today at each precision', () => {
    expect(partialDateProblem({ year: '2027', month: '', day: '' }, TODAY)).toBe(
      "That's after today"
    );
    expect(partialDateProblem({ year: '2026', month: '12', day: '' }, TODAY)).toBe(
      "That's after today"
    );
    expect(partialDateProblem({ year: '2026', month: '11', day: '28' }, TODAY)).toBe(
      "That's after today"
    );
    expect(partialDateProblem({ year: '2026', month: '11', day: '27' }, TODAY)).toBeNull();
    expect(partialDateProblem({ year: '2026', month: '', day: '' }, TODAY)).toBeNull();
  });

  it('refuses days the month does not have, and very old years', () => {
    expect(partialDateProblem({ year: '2025', month: '02', day: '31' }, TODAY)).toBe(
      'That month has 28 days'
    );
    expect(partialDateProblem({ year: '2024', month: '02', day: '29' }, TODAY)).toBeNull();
    expect(partialDateProblem({ year: '1850', month: '', day: '' }, TODAY)).toBe(
      'Year must be 1900 or later'
    );
  });

  it('says nothing until the year is complete', () => {
    expect(partialDateProblem({ year: '20', month: '', day: '' }, TODAY)).toBeNull();
  });
});
