import type { SinceUnit } from './payload';
import { sinceExactText } from './sentences/secondary';

export type ExactDuration = { n: number; unit: SinceUnit; to?: number; approx?: true };

/** Normalises a typed duration: returns null unless n > 0; drops `to` unless `to > n`. */
export function normalizeDuration(
  d: { n?: number; unit: SinceUnit; to?: number } | null | undefined,
): ExactDuration | null {
  if (!d) return null;
  const n = typeof d.n === 'number' && Number.isFinite(d.n) ? Math.floor(d.n) : 0;
  if (!(n > 0)) return null;
  const to = typeof d.to === 'number' && Number.isFinite(d.to) ? Math.floor(d.to) : undefined;
  return to !== undefined && to > n ? { n, unit: d.unit, to } : { n, unit: d.unit };
}

/** Formats an ExactDuration as "15–20 years", "1 week", "≈ 7 years", etc. */
export function durationText(d: ExactDuration | undefined): string {
  if (!d) return '';
  return sinceExactText(d.n, d.unit, d.to, d.approx);
}
