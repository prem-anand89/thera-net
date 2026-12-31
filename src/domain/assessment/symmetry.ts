/**
 * Objective symmetry & derived measurement calculations.
 *
 * Ported from `clinical-note.html`:
 * - `window.HHD_LSI_FLAG` / `window.hhdLsi` / trial mean & peak (≈ lines 6820–6915)
 * - ROM bilateral difference & percentage (≈ lines 6741–6761)
 *
 * Pure functions over payload inputs; derived values are never stored (spec section 6).
 */
import { levelDifference } from './handBehindBack';
import type { RomRowV14, Side, StrengthRowV14 } from './payload';

export const HHD_LSI_FLAG = 90;
export const ROM_GAP_FLAG = 10;

export interface StrengthLsiResult {
  pct: number;
  label: 'LSI' | 'symmetry';
  flagged: boolean;
}

export interface RomDifferenceResult {
  text: string;
  sub?: string;
  gap?: number;
  pct?: number | null;
  flagged: boolean;
}

function positiveFinite(values?: readonly number[] | null): number[] {
  if (!values) return [];
  return values.filter((n) => typeof n === 'number' && Number.isFinite(n) && n > 0);
}

/**
 * Mean of valid (> 0) dynamometer trials, rounded to 1 decimal place.
 * Matches prototype `syncTrials`: only produced when more than 1 trial is recorded.
 */
export function trialMean(trials?: readonly number[] | null): number | null {
  const vals = positiveFinite(trials);
  if (vals.length <= 1) return null;
  const sum = vals.reduce((acc, v) => acc + v, 0);
  return Math.round((sum / vals.length) * 10) / 10;
}

/**
 * Peak dynamometer value: best (> 0) trial rounded to 1 decimal place,
 * or the manually entered peak when no valid trials exist.
 */
export function peakOf(trials?: readonly number[] | null, manualPeak?: number | null): number | null {
  const vals = positiveFinite(trials);
  if (vals.length > 0) {
    return Math.round(Math.max(...vals) * 10) / 10;
  }
  if (typeof manualPeak === 'number' && Number.isFinite(manualPeak) && manualPeak > 0) {
    return manualPeak;
  }
  return null;
}

/** Shown as a whole percent, but banded on one decimal (as the sports engine's `lsiOf` does), so 89.6% is flagged and the card and the engine agree. */
function lsiResult(exact: number, label: 'LSI' | 'symmetry'): StrengthLsiResult {
  const oneDecimal = Math.round(exact * 10) / 10;
  return { pct: Math.round(exact), label, flagged: oneDecimal < HHD_LSI_FLAG };
}

/**
 * Limb Symmetry Index (LSI) / bilateral strength symmetry from a muscle's R & L rows.
 * - When `complaintSide` is `'Right'` or `'Left'`: involved ÷ uninvolved, labelled `'LSI'`.
 * - Otherwise (no side, Bilateral, or N/A): weaker ÷ stronger, labelled `'symmetry'`.
 * Flagged when the one-decimal value is below `HHD_LSI_FLAG` (90%); `pct` is the whole-percent display.
 */
export function strengthLsi(
  rows: readonly Pick<StrengthRowV14, 'side' | 'peak' | 'trials'>[],
  complaintSide?: Side | string,
): StrengthLsiResult | null {
  const rRow = rows.find((row) => row.side === 'R');
  const lRow = rows.find((row) => row.side === 'L');
  const r = rRow ? peakOf(rRow.trials, rRow.peak) : null;
  const l = lRow ? peakOf(lRow.trials, lRow.peak) : null;
  if (r === null || l === null || !(r > 0) || !(l > 0)) return null;

  if (complaintSide === 'Right' || complaintSide === 'Left') {
    const inv = complaintSide === 'Right' ? r : l;
    const uninv = complaintSide === 'Right' ? l : r;
    return lsiResult((100 * inv) / uninv, 'LSI');
  }
  return lsiResult((100 * Math.min(r, l)) / Math.max(r, l), 'symmetry');
}

/**
 * Bilateral active ROM difference between R and L rows of a movement.
 * - One side Full/WNL, the other measured: `"{lim} limited"` with sub `"{full} full"` (not flagged).
 * - Both measured and equal: `'equal'`.
 * - Both measured and unequal: `"{lo} {gap}° less"`, with sub `"{pct}% of {hi}"` only when both
 *   values are > 0 (not for negative extension deficits). Flagged when `gap > ROM_GAP_FLAG` (10°).
 */
export function romDifference(
  rows: readonly Pick<RomRowV14, 'side' | 'active' | 'full' | 'level'>[],
): RomDifferenceResult | null {
  const rRow = rows.find((row) => row.side === 'R');
  const lRow = rows.find((row) => row.side === 'L');
  const levels = levelDifference(rRow?.level, lRow?.level);
  if (levels) return { text: levels, flagged: false };
  const rFull = Boolean(rRow?.full);
  const lFull = Boolean(lRow?.full);
  const rVal = !rFull && typeof rRow?.active === 'number' && Number.isFinite(rRow.active) ? rRow.active : null;
  const lVal = !lFull && typeof lRow?.active === 'number' && Number.isFinite(lRow.active) ? lRow.active : null;

  if (rFull !== lFull) {
    const limSide = rFull ? 'L' : 'R';
    const fullSide = rFull ? 'R' : 'L';
    const limVal = rFull ? lVal : rVal;
    if (limVal === null) return null;
    return { text: `${limSide} limited`, sub: `${fullSide} full`, flagged: false };
  }

  if (rVal === null || lVal === null) return null;

  const gap = Math.abs(rVal - lVal);
  if (gap === 0) return { text: 'equal', gap: 0, pct: 100, flagged: false };

  const loSide = rVal < lVal ? 'R' : 'L';
  const hiSide = loSide === 'R' ? 'L' : 'R';
  const loVal = Math.min(rVal, lVal);
  const hiVal = Math.max(rVal, lVal);
  const pct = loVal > 0 && hiVal > 0 ? Math.round((100 * loVal) / hiVal) : null;

  return {
    text: `${loSide} ${gap}° less`,
    ...(pct !== null ? { sub: `${pct}% of ${hiSide}` } : {}),
    gap,
    pct,
    flagged: gap > ROM_GAP_FLAG,
  };
}
