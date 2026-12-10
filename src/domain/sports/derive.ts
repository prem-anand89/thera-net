/**
 * Derived numbers: mean / peak of trials, limb symmetry index (LSI), LSI against the healthy
 * baseline, per-kg values, the like-with-like rule and the upper (>110%) flag. Pure.
 */
import { hasNumber, type MeasureReading, type SideReading } from './readMeasure';
import type { Side } from './types';
import { daysBetween, parseSurgeryDate } from './time';

export const LSI_UPPER_FLAG = 110;
export const WEIGHT_LOOKBACK_DAYS = 30;

export function meanOfTrials(trials: number[]): number | null {
  const t = trials.filter((n) => Number.isFinite(n));
  if (t.length === 0) return null;
  return Math.round((t.reduce((a, b) => a + b, 0) / t.length) * 100) / 100;
}
export function peakOfTrials(trials: number[]): number | null {
  const t = trials.filter((n) => Number.isFinite(n));
  return t.length === 0 ? null : Math.max(...t);
}

export function otherSide(side: Side): Side {
  return side === 'R' ? 'L' : 'R';
}

export function sideOf(reading: MeasureReading, side: Side): SideReading | undefined {
  return side === 'R' ? reading.right : reading.left;
}

export type LikeWithLike = 'ok' | 'tool_mismatch' | 'position_mismatch' | 'unit_mismatch';

/** Both legs must share tool, position and unit (both absent counts as the same: a tape-measured hop). */
export function likeWithLike(a: SideReading, b: SideReading): LikeWithLike {
  if ((a.tool ?? null) !== (b.tool ?? null)) return 'tool_mismatch';
  if ((a.position ?? null) !== (b.position ?? null)) return 'position_mismatch';
  if ((a.unit ?? null) !== (b.unit ?? null)) return 'unit_mismatch';
  return 'ok';
}

export type LsiStatus = 'ok' | 'one_leg_missing' | 'tool_mismatch' | 'position_mismatch' | 'unit_mismatch' | 'zero_uninvolved';

export interface LsiResult {
  /** Percent, one decimal; null when it must not be shown. */
  lsi: number | null;
  status: LsiStatus;
  /** Above ~110%: the "uninvolved leg is weak too" amber. */
  upperFlag: boolean;
}

function pct(n: number, d: number): number {
  return Math.round((n / d) * 1000) / 10;
}

/** LSI = involved / uninvolved x 100, only when both legs share tool AND position (one session). */
export function lsiOf(reading: MeasureReading, involved: Side): LsiResult {
  const inv = sideOf(reading, involved);
  const uninv = sideOf(reading, otherSide(involved));
  if (!hasNumber(inv) || !hasNumber(uninv)) return { lsi: null, status: 'one_leg_missing', upperFlag: false };
  const like = likeWithLike(inv, uninv);
  if (like !== 'ok') return { lsi: null, status: like, upperFlag: false };
  if (uninv.value <= 0) return { lsi: null, status: 'zero_uninvolved', upperFlag: false };
  const lsi = pct(inv.value, uninv.value);
  return { lsi, status: 'ok', upperFlag: lsi > LSI_UPPER_FLAG };
}

export interface Baseline {
  /** The uninvolved leg, measured before surgery or at a screen. */
  side: SideReading;
  date: string;
  noteId?: string;
}

/**
 * Healthy baseline = the UNINVOLVED leg's latest result BEFORE the surgery date (pre-op). Without a
 * parseable surgery date there is nothing to anchor "before the injury" to, so there is no baseline
 * (a non-op or sport-pack episode compares with the other leg only, rather than guessing an old reading).
 * `readings` are the same measure from different notes.
 */
export function baselineFrom(
  readings: MeasureReading[], involved: Side, surgeryDate?: string | null,
): Baseline | null {
  const sx = parseSurgeryDate(surgeryDate)?.date;
  if (!sx) return null;
  const candidates = readings
    .filter((r) => !r.fatigued && hasNumber(sideOf(r, otherSide(involved))))
    .filter((r) => r.date < sx)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (candidates.length === 0) return null;
  const pick = candidates[candidates.length - 1]!;
  return { side: sideOf(pick, otherSide(involved))!, date: pick.date, ...(pick.noteId ? { noteId: pick.noteId } : {}) };
}

/** Involved leg today as a percent of the healthy baseline; null without a baseline or if not like-with-like. */
export function lsiVsBaseline(reading: MeasureReading, involved: Side, baseline: Baseline | null): number | null {
  const inv = sideOf(reading, involved);
  if (!hasNumber(inv) || !baseline || baseline.side.value <= 0) return null;
  if (likeWithLike(inv, baseline.side) !== 'ok') return null;
  return pct(inv.value, baseline.side.value);
}

// ---------- body weight and per-kg ----------

export interface WeightPoint {
  date: string;
  kg: number;
}
export interface ResolvedWeight {
  kg: number | null;
  source: 'note' | 'recent' | 'missing';
  /** Date of the borrowed weight when source is 'recent'. */
  from?: string;
}

/** Weight at the test: that note's own weight, else the latest on or before the test within 30 days, else flagged. */
export function resolveBodyWeight(
  testDate: string, ownKg: number | undefined, weights: WeightPoint[],
): ResolvedWeight {
  if (ownKg !== undefined && ownKg > 0) return { kg: ownKg, source: 'note' };
  let best: WeightPoint | null = null;
  for (const w of weights) {
    const d = daysBetween(w.date, testDate);
    if (d === null || d < 0 || d > WEIGHT_LOOKBACK_DAYS || w.kg <= 0) continue;
    if (!best || w.date > best.date) best = w;
  }
  return best ? { kg: best.kg, source: 'recent', from: best.date } : { kg: null, source: 'missing' };
}

export interface PerKg {
  value: number;
  unit: 'N/kg' | 'kg/bw';
}
/** N becomes N/kg; kg (and lb, converted) becomes a multiple of body weight; other units have no per-kg form. */
export function perKg(value: number, unit: string | undefined, weightKg: number | null): PerKg | null {
  if (!weightKg || weightKg <= 0) return null;
  const u = (unit ?? '').toLowerCase();
  if (u === 'lb') return { value: Math.round(((value * 0.45359237) / weightKg) * 100) / 100, unit: 'kg/bw' };
  if (u === 'n') return { value: Math.round((value / weightKg) * 100) / 100, unit: 'N/kg' };
  if (u === 'kg') return { value: Math.round((value / weightKg) * 100) / 100, unit: 'kg/bw' };
  return null;
}

// ---------- one-call summary for screens and reports ----------

export interface ReadingSummary {
  right?: { mean: number; peak: number; perKg?: PerKg };
  left?: { mean: number; peak: number; perKg?: PerKg };
  lsi: LsiResult;
  lsiVsBaseline: number | null;
  /** True when the only comparison is the other leg (no baseline): show a note. */
  noBaseline: boolean;
  weight: ResolvedWeight;
}

export function summariseReading(
  reading: MeasureReading,
  involved: Side,
  baseline: Baseline | null,
  weights: WeightPoint[] = [],
): ReadingSummary {
  const weight = resolveBodyWeight(reading.date, reading.bodyWeightKg, weights);
  const side = (s: SideReading | undefined) =>
    s ? { mean: s.value, peak: s.peak, ...(perKg(s.value, s.unit, weight.kg) ? { perKg: perKg(s.value, s.unit, weight.kg)! } : {}) } : undefined;
  return {
    right: side(reading.right),
    left: side(reading.left),
    lsi: lsiOf(reading, involved),
    lsiVsBaseline: lsiVsBaseline(reading, involved, baseline),
    noBaseline: baseline === null,
    weight,
  };
}
