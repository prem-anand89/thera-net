/**
 * Derived numbers: mean / peak of trials, limb symmetry index (LSI), LSI against the healthy
 * baseline, per-kg values, the like-with-like rule and the upper (>110%) flag. Pure.
 */
import { hasNumber, type MeasureReading, type SideReading } from './readMeasure';
import type { Side } from './types';
import { lsiBasisOf } from './measures';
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

/**
 * The number an LSI compares for one leg: the best trial (peak) for strength, the mean of the trials for everything
 * else (`MeasureDef.lsiBasis`). A peak-only entry has peak = its value, so it compares fairly with a 3-trial leg.
 */
export function compareValue(s: SideReading, measureId: string): number {
  return lsiBasisOf(measureId) === 'peak' ? s.peak : s.value;
}

export type LikeWithLike = 'ok' | 'tool_mismatch' | 'position_mismatch' | 'conditions_mismatch' | 'unit_mismatch';

/**
 * Both legs (or a leg and a baseline / earlier reading) must share tool, position, stance conditions and unit
 * (both absent counts as the same: a tape-measured hop, eyes open on a firm surface).
 */
export function likeWithLike(a: SideReading, b: SideReading): LikeWithLike {
  if ((a.tool ?? null) !== (b.tool ?? null)) return 'tool_mismatch';
  if ((a.position ?? null) !== (b.position ?? null)) return 'position_mismatch';
  if ((a.conditions ?? null) !== (b.conditions ?? null)) return 'conditions_mismatch';
  if ((a.unit ?? null) !== (b.unit ?? null)) return 'unit_mismatch';
  return 'ok';
}

export type LsiStatus = 'ok' | 'one_leg_missing' | 'tool_mismatch' | 'position_mismatch' | 'conditions_mismatch' | 'unit_mismatch' | 'zero_uninvolved';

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

/** LSI = involved / uninvolved x 100, only when both legs share tool, position and stance conditions (one session). Strength compares peaks, the rest means. */
export function lsiOf(reading: MeasureReading, involved: Side): LsiResult {
  const inv = sideOf(reading, involved);
  const uninv = sideOf(reading, otherSide(involved));
  if (!hasNumber(inv) || !hasNumber(uninv)) return { lsi: null, status: 'one_leg_missing', upperFlag: false };
  const like = likeWithLike(inv, uninv);
  if (like !== 'ok') return { lsi: null, status: like, upperFlag: false };
  const invV = compareValue(inv, reading.measureId);
  const uninvV = compareValue(uninv, reading.measureId);
  if (uninvV <= 0) return { lsi: null, status: 'zero_uninvolved', upperFlag: false };
  const lsi = pct(invV, uninvV);
  return { lsi, status: 'ok', upperFlag: lsi > LSI_UPPER_FLAG };
}

export interface Baseline {
  /** The uninvolved leg, measured before surgery or at a screen. */
  side: SideReading;
  date: string;
  noteId?: string;
}

/**
 * The date the healthy baseline must precede: the surgery date when parseable, else the injury / onset date (a
 * non-operative pathway, or no surgery date yet). Null when neither is usable.
 */
export function baselineAnchor(surgeryDate?: string | null, injuryDate?: string | null): string | null {
  const sx = parseSurgeryDate(surgeryDate)?.date;
  if (sx) return sx;
  const raw = injuryDate?.trim();
  const full = raw && /^\d{4}-\d{2}-\d{2}T/.test(raw) ? raw.slice(0, 10) : raw;
  // A month-only injury date anchors at the 1st, so a test earlier in that month still counts as before the injury.
  return parseSurgeryDate(full, { monthOnlyDay: '01' })?.date ?? null;
}

/**
 * Healthy baseline = the UNINVOLVED leg's latest result strictly BEFORE the anchor date: the surgery date, else the
 * injury / onset date. With neither there is nothing to anchor "before the injury" to, so there is no baseline (the
 * episode compares with the other leg only, rather than guessing an old reading). `readings` are the same measure
 * from different notes.
 */
export function baselineFrom(
  readings: MeasureReading[], involved: Side, surgeryDate?: string | null, injuryDate?: string | null,
): Baseline | null {
  const sx = baselineAnchor(surgeryDate, injuryDate);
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
  if (!hasNumber(inv) || !baseline) return null;
  const base = compareValue(baseline.side, reading.measureId);
  if (base <= 0) return null;
  if (likeWithLike(inv, baseline.side) !== 'ok') return null;
  return pct(compareValue(inv, reading.measureId), base);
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

const G = 9.80665;
const LB_TO_N = 4.44822;

/**
 * Torque per kg (Nm/kg) from a hand-held dynamometer force: force (N) x shank length (m) / body weight. kg and lb
 * readings convert to N first (kg x 9.80665, lb x 4.44822). Display only; no gate uses it. Null without weight or
 * shank length, or for a unit that is not a force.
 */
export function torquePerKg(
  value: number, unit: string | undefined, shankLengthCm: number | null | undefined, weightKg: number | null | undefined,
): number | null {
  if (!weightKg || weightKg <= 0 || !shankLengthCm || shankLengthCm <= 0) return null;
  const u = (unit ?? '').toLowerCase();
  const newtons = u === 'n' ? value : u === 'kg' ? value * G : u === 'lb' ? value * LB_TO_N : null;
  if (newtons === null || !Number.isFinite(newtons)) return null;
  return Math.round(((newtons * (shankLengthCm / 100)) / weightKg) * 100) / 100;
}

/**
 * The per-kg text for one dynamometer side, by the row's tool. Hand-held (or blank): N/kg or kg/bw from the force, plus
 * Nm/kg with a shank length. Isokinetic: the value is already a torque in Nm, so only value / body weight, as Nm/kg.
 * 1RM: kg/bw only (never a torque). No tool: nothing. Null when nothing can be shown.
 */
export function perKgFigures(
  tool: 'hhd' | '1rm' | 'isokinetic' | 'none' | undefined, peak: number, unit: string | undefined, weightKg: number | null, shankCm?: number,
): string | null {
  if (tool === 'none') return null;
  if (tool === 'isokinetic') {
    if (!weightKg || weightKg <= 0) return null;
    return `${Math.round((peak / weightKg) * 100) / 100} Nm/kg`;
  }
  if (tool === '1rm') {
    const pk = perKg(peak, unit, weightKg);
    return pk && pk.unit === 'kg/bw' ? `${pk.value} kg/bw` : null;
  }
  const pk = perKg(peak, unit, weightKg);
  const nm = torquePerKg(peak, unit, shankCm, weightKg);
  if (!pk && nm === null) return null;
  return `${pk ? `${pk.value} ${pk.unit === 'N/kg' ? 'N/kg' : 'kg/bw'}` : ''}${pk && nm !== null ? ' · ' : ''}${nm !== null ? `${nm} Nm/kg` : ''}`;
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
