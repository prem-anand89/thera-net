/** The difference between the two sides of one reading, without needing an injured side. Pure. */
import { compareValue, likeWithLike } from './derive';
import { measureDef } from './measures';
import { hasNumber, type MeasureReading } from './readMeasure';

/** Sides this far apart are marked on a print. A guide, never a pass mark. */
export const WIDE_DIFFERENCE_PCT = 10;

export interface SideDifference { side: 'R' | 'L' | null; percent: number; wide: boolean; text: string }

/**
 * "R 14.5% less" (the weaker side against the stronger), "Equal", or null: one side missing, taken differently, or a
 * test whose sides are not compared.
 */
export function sideDifference(r: MeasureReading): SideDifference | null {
  if (measureDef(r.measureId)?.scoring !== 'lsi' || !hasNumber(r.right) || !hasNumber(r.left) || likeWithLike(r.right, r.left) !== 'ok') return null;
  const rt = compareValue(r.right, r.measureId);
  const lt = compareValue(r.left, r.measureId);
  const top = Math.max(rt, lt);
  if (top <= 0) return null;
  const percent = Math.round((1 - Math.min(rt, lt) / top) * 1000) / 10;
  if (percent === 0) return { side: null, percent, wide: false, text: 'Equal' };
  const side = rt < lt ? 'R' : 'L';
  return { side, percent, wide: percent > WIDE_DIFFERENCE_PCT, text: `${side} ${percent}% less` };
}
