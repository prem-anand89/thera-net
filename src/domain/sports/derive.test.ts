import { describe, expect, it } from 'vitest';
import {
  baselineFrom, likeWithLike, lsiOf, lsiVsBaseline, meanOfTrials, peakOfTrials, perKg, resolveBodyWeight,
  summariseReading,
} from './derive';
import { readMeasure } from './readMeasure';
import { note, row, tests } from './__fixtures__/aclEpisode';

const hop = (r: number[], l: number[], extra: Record<string, unknown> = {}, date = '2026-06-01') =>
  readMeasure(note('x', date, tests(row('acl.hop.single', r, l, extra))), 'acl.hop.single')!;

describe('mean, peak, LSI', () => {
  it('computes mean and peak of trials', () => {
    expect(meanOfTrials([160, 170, 165])).toBe(165);
    expect(peakOfTrials([160, 170, 165])).toBe(170);
    expect(meanOfTrials([])).toBeNull();
  });
  it('LSI = involved / uninvolved x 100 using the mean, involved side from the pathway', () => {
    const r = hop([162, 162, 162], [180, 180, 180]);
    expect(lsiOf(r, 'R')).toEqual({ lsi: 90, status: 'ok', upperFlag: false });
    // Same data, left as the injured leg: 200%, flagged.
    const flipped = lsiOf(r, 'L');
    expect(flipped.lsi).toBe(111.1);
    expect(flipped.upperFlag).toBe(true);
  });
  it('uses the mean, not the best trial', () => {
    const r = hop([150, 150, 180], [180, 180, 180]);
    expect(lsiOf(r, 'R').lsi).toBe(88.9);
  });
  it('gives no LSI with one leg missing', () => {
    expect(lsiOf(hop([150], undefined as unknown as number[]), 'R')).toMatchObject({ lsi: null, status: 'one_leg_missing' });
  });
});

describe('like-with-like', () => {
  const strength = (rUnit: string, rPos: string, lPos: string) =>
    readMeasure(note('s', '2026-06-01', {
      objective: { strength: [
        { muscle: 'Quadriceps', side: 'R', peak: 250, unit: rUnit, position: rPos },
        { muscle: 'Quadriceps', side: 'L', peak: 300, unit: 'N', position: lPos },
      ] },
    }), 'strength.quad')!;
  it('allows LSI when tool and position match', () => {
    expect(lsiOf(strength('N', 'seated', 'seated'), 'R').lsi).toBe(83.3);
  });
  it('gives no LSI when the position differs, but keeps the values', () => {
    const r = strength('N', 'seated', 'supine');
    expect(lsiOf(r, 'R')).toMatchObject({ lsi: null, status: 'position_mismatch' });
    expect(r.right!.value).toBe(250);
    expect(r.left!.value).toBe(300);
  });
  it('gives no LSI when the tool or unit differs', () => {
    const r = readMeasure(note('s', '2026-06-01', tests(row('strength.quad', [100], [120]))), 'strength.quad')!;
    const a = { ...r.right!, tool: 'hhd' };
    const b = { ...r.left!, tool: 'isokinetic' };
    expect(likeWithLike(a, b)).toBe('tool_mismatch');
    expect(likeWithLike(a, { ...a, unit: 'kg' })).toBe('unit_mismatch');
  });
});

describe('baseline', () => {
  const pre = hop([180], [200], {}, '2025-12-20');
  const mid = hop([150], [201], {}, '2026-04-01');
  it('is the UNINVOLVED leg measured before surgery', () => {
    const b = baselineFrom([pre, mid], 'R', '2026-01-12')!;
    expect(b.side.value).toBe(200);
    expect(b.date).toBe('2025-12-20');
  });
  it('gives LSI vs baseline', () => {
    const b = baselineFrom([pre, mid], 'R', '2026-01-12');
    expect(lsiVsBaseline(mid, 'R', b)).toBe(75);
  });
  it('has no baseline when nothing predates surgery (mid-rehab join): LSI vs other leg only, flagged', () => {
    const b = baselineFrom([mid], 'R', '2026-01-12');
    expect(b).toBeNull();
    const s = summariseReading(mid, 'R', b);
    expect(s.noBaseline).toBe(true);
    expect(s.lsiVsBaseline).toBeNull();
    expect(s.lsi.lsi).toBe(74.6);
  });
  it('has no baseline without a surgery date to anchor it (no guessing the earliest reading)', () => {
    expect(baselineFrom([pre], 'R', undefined)).toBeNull();
    expect(baselineFrom([pre], 'R', null)).toBeNull();
    expect(baselineFrom([pre], 'R', 'garbage')).toBeNull();
  });
  it('a month-only surgery date still splits before and after', () => {
    expect(baselineFrom([pre, mid], 'R', '2026-01')!.date).toBe('2025-12-20');
  });
});

describe('per-kg and body weight at the test', () => {
  it('converts N to N/kg and kg to a body-weight multiple', () => {
    expect(perKg(280, 'N', 70)).toEqual({ value: 4, unit: 'N/kg' });
    expect(perKg(105, 'kg', 70)).toEqual({ value: 1.5, unit: 'kg/bw' });
    expect(perKg(280, 'N', null)).toBeNull();
    expect(perKg(10, 'cm', 70)).toBeNull();
    expect(perKg(220, 'lb', 100)).toEqual({ value: 1, unit: 'kg/bw' });
  });
  it('prefers the note weight, else the latest within 30 days, else flags it', () => {
    const w = [{ date: '2026-05-01', kg: 70 }, { date: '2026-05-20', kg: 72 }, { date: '2026-06-10', kg: 99 }];
    expect(resolveBodyWeight('2026-06-01', 68, w)).toEqual({ kg: 68, source: 'note' });
    expect(resolveBodyWeight('2026-06-01', undefined, w)).toEqual({ kg: 72, source: 'recent', from: '2026-05-20' });
    expect(resolveBodyWeight('2026-07-15', undefined, w)).toEqual({ kg: null, source: 'missing' });
  });
  it('summarise uses the weight at the test for per-kg', () => {
    const r = readMeasure(note('s', '2026-06-01', {
      generalHealth: { weightKg: 70 },
      objective: { strength: [
        { muscle: 'Quadriceps', side: 'R', peak: 210, unit: 'N' },
        { muscle: 'Quadriceps', side: 'L', peak: 280, unit: 'N' },
      ] },
    }), 'strength.quad')!;
    const s = summariseReading(r, 'R', null);
    expect(s.weight.source).toBe('note');
    expect(s.right!.perKg).toEqual({ value: 3, unit: 'N/kg' });
    const noWeight = { ...r, bodyWeightKg: undefined };
    expect(summariseReading(noWeight, 'R', null, []).weight.source).toBe('missing');
    expect(summariseReading(noWeight, 'R', null, [{ date: '2026-05-25', kg: 70 }]).left!.perKg!.value).toBe(4);
  });
});
