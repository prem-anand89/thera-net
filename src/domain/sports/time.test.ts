import { describe, expect, it } from 'vitest';
import { earlyMilestoneNote, parseSurgeryDate, rtsTimeNote, weeksSinceSurgery } from './time';

describe('surgery date and weeks since', () => {
  it('a full date is exact', () => {
    expect(weeksSinceSurgery('2026-01-12', '2026-03-09')).toEqual({ weeks: 8, months: 1.8, approximate: false });
  });
  it('month-only assumes the 15th and is marked approximate', () => {
    expect(parseSurgeryDate('2026-01')).toEqual({ date: '2026-01-15', approximate: true });
    expect(weeksSinceSurgery('2026-01', '2026-03-12')).toMatchObject({ weeks: 8, approximate: true });
  });
  it('is negative before surgery and null for junk', () => {
    expect(weeksSinceSurgery('2026-01-12', '2025-12-29')!.weeks).toBe(-2);
    expect(weeksSinceSurgery('soon', '2026-03-01')).toBeNull();
    expect(parseSurgeryDate('2026-13')).toBeNull();
    expect(parseSurgeryDate('2026-02-31')).toBeNull();
    expect(parseSurgeryDate(undefined)).toBeNull();
  });
});

describe('time notes', () => {
  it('20 and over: soft note; under 20: stronger; never a block', () => {
    expect(rtsTimeNote(25, 6, 9).level).toBe('soft');
    expect(rtsTimeNote(25, 10, 9).level).toBe('none');
    const young = rtsTimeNote(17, 8, 9);
    expect(young.level).toBe('strong');
    expect(young.text).toMatch(/9 to 12 months/);
    expect(rtsTimeNote(null, 6, 9).level).toBe('soft');
  });
  it('revision uses 12 months; non-op has no floor', () => {
    expect(rtsTimeNote(30, 10, 12).level).toBe('soft');
    expect(rtsTimeNote(17, 3, null).level).toBe('none');
  });
  it('early-milestone notes are soft and only when early', () => {
    expect(earlyMilestoneNote('running', 8)).toMatch(/12 weeks/);
    expect(earlyMilestoneNote('running', 14)).toBeNull();
    expect(earlyMilestoneNote('cutting', 20)).toMatch(/5 to 6 months/);
    expect(earlyMilestoneNote('hops', null)).toBeNull();
  });
});
