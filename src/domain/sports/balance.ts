/**
 * Balance tests: star excursion (SEBT) composite and leg-length percent, stance conditions (part of the
 * like-with-like key) and the head-turn (vestibular) pass / fail rule. Pure; readMeasure and the test row both use it.
 */
import type { HeadTurnResult, SebtDirections, StanceConditions, VestibularLeg } from './types';

/** An anterior R minus L difference above this (cm) gets a note. */
export const SEBT_ANTERIOR_DIFF_NOTE_CM = 4;

function best(xs: number[]): number | null {
  const t = xs.filter((n) => Number.isFinite(n));
  return t.length ? Math.max(...t) : null;
}
function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export interface SebtLeg {
  ant: number | null;
  pm: number | null;
  pl: number | null;
  /** Sum of the three direction reaches (each the best of its trials); null until all three are recorded. */
  composite: number | null;
}

/**
 * One leg's reaches: each direction is the best (maximum) reach, the composite is the sum of the three. The row stores
 * one best reach per direction (a one-element array), but older rows with several trials per direction read as their
 * best. The full-screen Test runner (Step 2) may capture the individual trials and write the best reach here.
 */
export function sebtLeg(d: SebtDirections | undefined): SebtLeg {
  const ant = best(d?.ant ?? []);
  const pm = best(d?.pm ?? []);
  const pl = best(d?.pl ?? []);
  const composite = ant !== null && pm !== null && pl !== null ? Math.round((ant + pm + pl) * 100) / 100 : null;
  return { ant, pm, pl, composite };
}

/** Composite as a percent of (3 x leg length), one decimal; null without a composite or a positive leg length. */
export function sebtPercentOfLegLength(composite: number | null, legLengthCm: number | undefined): number | null {
  if (composite === null || !legLengthCm || !(legLengthCm > 0)) return null;
  return round1((composite / (3 * legLengthCm)) * 100);
}

/** Anterior reach, right minus left (cm, one decimal); null unless both legs have an anterior reach. */
export function sebtAnteriorDiff(right: SebtLeg, left: SebtLeg): number | null {
  return right.ant === null || left.ant === null ? null : round1(right.ant - left.ant);
}

export function sebtAnteriorDiffNote(diff: number | null): string | null {
  return diff !== null && Math.abs(diff) > SEBT_ANTERIOR_DIFF_NOTE_CM
    ? `Anterior reach differs by more than ${SEBT_ANTERIOR_DIFF_NOTE_CM} cm between the legs.`
    : null;
}

// ---------- stance conditions ----------

/**
 * Canonical key for the stance conditions, or undefined for the default (eyes open, firm surface), so rows without the
 * field and rows with the defaults compare as the same. Compared like tool and position: different keys never form an LSI.
 */
export function conditionsKey(c: StanceConditions | undefined | null): string | undefined {
  if (!c) return undefined;
  const parts: string[] = [];
  if (c.eyes === 'closed') parts.push('eyes closed');
  if (c.surface === 'foam') parts.push('foam');
  return parts.length ? parts.join(', ') : undefined;
}

// ---------- head turns (vestibular) ----------

/** A leg passes when both items pass; fails when either fails; undefined while neither fail nor complete. */
export function vestibularLegResult(leg: VestibularLeg | undefined): HeadTurnResult | undefined {
  if (!leg) return undefined;
  if (leg.sideToSide === 'fail' || leg.upDown === 'fail') return 'fail';
  if (leg.sideToSide === 'pass' && leg.upDown === 'pass') return 'pass';
  return undefined;
}
