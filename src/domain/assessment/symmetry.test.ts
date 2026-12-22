import { describe, expect, it } from 'vitest';
import {
  HHD_LSI_FLAG,
  ROM_GAP_FLAG,
  peakOf,
  romDifference,
  strengthLsi,
  trialMean,
} from './symmetry';

describe('symmetry constants', () => {
  it('exposes the prototype threshold constants', () => {
    expect(HHD_LSI_FLAG).toBe(90);
    expect(ROM_GAP_FLAG).toBe(10);
  });
});

describe('trialMean and peakOf', () => {
  it('computes mean rounded to 1 decimal place when 2+ valid trials exist', () => {
    expect(trialMean([180, 182, 178])).toBe(180);
    expect(trialMean([240, 241])).toBe(240.5);
    expect(trialMean([18, 20, 19])).toBe(19);
    expect(trialMean([10.1, 10.2, 10.4])).toBe(10.2);
  });

  it('returns null for 0 or 1 valid trials (ignores non-positive values)', () => {
    expect(trialMean(undefined)).toBeNull();
    expect(trialMean([])).toBeNull();
    expect(trialMean([180])).toBeNull();
    expect(trialMean([180, 0, -5])).toBeNull();
  });

  it('takes the best positive trial for peakOf, falling back to manual peak', () => {
    expect(peakOf([180, 182, 178], 150)).toBe(182);
    expect(peakOf([18.24, 19.86], undefined)).toBe(19.9);
    expect(peakOf([], 210)).toBe(210);
    expect(peakOf(undefined, 210)).toBe(210);
    expect(peakOf([0, -2], 210)).toBe(210);
    expect(peakOf(undefined, 0)).toBeNull();
    expect(peakOf(undefined, undefined)).toBeNull();
  });
});

describe('strengthLsi', () => {
  it('uses involved ÷ uninvolved and label "LSI" when complaint has a side', () => {
    const rows = [
      { side: 'R' as const, trials: [180, 182, 178] },
      { side: 'L' as const, trials: [240, 241] },
    ];
    expect(strengthLsi(rows, 'Right')).toEqual({ pct: 76, label: 'LSI', flagged: true });
    // Involved (L) stronger than uninvolved (R) -> >100% LSI, not flagged
    expect(strengthLsi(rows, 'Left')).toEqual({ pct: 132, label: 'LSI', flagged: false });
  });

  it('uses weaker ÷ stronger and label "symmetry" when complaint has no single side', () => {
    const rows = [
      { side: 'R' as const, peak: 180 },
      { side: 'L' as const, peak: 200 },
    ];
    expect(strengthLsi(rows)).toEqual({ pct: 90, label: 'symmetry', flagged: false });
    expect(strengthLsi(rows, 'Bilateral')).toEqual({ pct: 90, label: 'symmetry', flagged: false });
    expect(strengthLsi(rows, 'N/A')).toEqual({ pct: 90, label: 'symmetry', flagged: false });
  });

  it('flags strictly below 90% and does not flag at exactly 90%', () => {
    const at90 = [
      { side: 'R' as const, peak: 180 },
      { side: 'L' as const, peak: 200 },
    ];
    expect(strengthLsi(at90, 'Right')).toEqual({ pct: 90, label: 'LSI', flagged: false });

    const below90 = [
      { side: 'R' as const, peak: 179 },
      { side: 'L' as const, peak: 200 },
    ];
    // 89.5%: shown as 90%, but flagged because the band uses one decimal (same as the sports engine)
    expect(strengthLsi(below90, 'Right')).toEqual({ pct: 90, label: 'LSI', flagged: true });

    const at89 = [
      { side: 'R' as const, peak: 178 },
      { side: 'L' as const, peak: 200 },
    ];
    expect(strengthLsi(at89, 'Right')).toEqual({ pct: 89, label: 'LSI', flagged: true });
  });

  it('agrees with the sports engine on the same numbers (44.8 / 50 = 89.6%)', () => {
    const rows = [
      { side: 'R' as const, peak: 44.8 },
      { side: 'L' as const, peak: 50 },
    ];
    expect(strengthLsi(rows, 'Right')).toEqual({ pct: 90, label: 'LSI', flagged: true });
  });

  it('returns null when either side is missing or non-positive', () => {
    expect(strengthLsi([{ side: 'R', peak: 180 }], 'Right')).toBeNull();
    expect(
      strengthLsi(
        [
          { side: 'R', peak: 0 },
          { side: 'L', peak: 200 },
        ],
        'Right',
      ),
    ).toBeNull();
  });
});

describe('romDifference', () => {
  it('computes bilateral gap, percentage, and strict > 10° flag', () => {
    expect(
      romDifference([
        { side: 'R', active: 90 },
        { side: 'L', active: 120 },
      ]),
    ).toEqual({
      text: 'R 30° less',
      sub: '75% of L',
      gap: 30,
      pct: 75,
      flagged: true,
    });

    // Exactly 10° is NOT flagged (prototype uses strict gap > 10)
    expect(
      romDifference([
        { side: 'R', active: 120 },
        { side: 'L', active: 110 },
      ]),
    ).toEqual({
      text: 'L 10° less',
      sub: '92% of R',
      gap: 10,
      pct: 92,
      flagged: false,
    });

    // 11° IS flagged
    expect(
      romDifference([
        { side: 'R', active: 120 },
        { side: 'L', active: 109 },
      ]),
    ).toEqual({
      text: 'L 11° less',
      sub: '91% of R',
      gap: 11,
      pct: 91,
      flagged: true,
    });
  });

  it('returns "equal" when both sides match', () => {
    expect(
      romDifference([
        { side: 'R', active: 135 },
        { side: 'L', active: 135 },
      ]),
    ).toEqual({ text: 'equal', gap: 0, pct: 100, flagged: false });
  });

  it('reports "<lim> limited" / "<full> full" (unflagged) when one side is Full/WNL', () => {
    expect(
      romDifference([
        { side: 'R', active: 110 },
        { side: 'L', full: true },
      ]),
    ).toEqual({
      text: 'R limited',
      sub: 'L full',
      flagged: false,
    });

    expect(
      romDifference([
        { side: 'R', full: true },
        { side: 'L', active: 95 },
      ]),
    ).toEqual({
      text: 'L limited',
      sub: 'R full',
      flagged: false,
    });

    // Both Full -> null (no numeric comparison)
    expect(
      romDifference([
        { side: 'R', full: true },
        { side: 'L', full: true },
      ]),
    ).toBeNull();
  });

  it('handles negative degrees (lacking extension) without a percentage', () => {
    expect(
      romDifference([
        { side: 'R', active: -5 },
        { side: 'L', active: 0 },
      ]),
    ).toEqual({
      text: 'R 5° less',
      gap: 5,
      pct: null,
      flagged: false,
    });

    expect(
      romDifference([
        { side: 'R', active: -15 },
        { side: 'L', active: 0 },
      ]),
    ).toEqual({
      text: 'R 15° less',
      gap: 15,
      pct: null,
      flagged: true,
    });
  });

  it('returns null when either side has no active measurement', () => {
    expect(romDifference([{ side: 'R', active: 120 }])).toBeNull();
    expect(romDifference([{ side: 'Value', active: 30 }])).toBeNull();
  });
});
