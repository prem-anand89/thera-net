/**
 * Pattern detection and the hypothesis label (FM plan rev 3.1, §4.4). Pure.
 *  - A pattern is 2+ segments graded 2 or higher on the same plane and side; a CF plane (AL AM RL RM) reads as a
 *    diagonal, a CC plane as a sequence.
 *  - Patterns, the hypothesis label and "top findings" ALWAYS read the grade before treatment (`grade`), never the
 *    after-grade: treating La from 3 to 0 must not make "La sequence · R" disappear.
 *  - Listed in grid order (plane order, Right first); the list never implies a priority.
 */
import { FM_PLANES, gradeRank, isCfPlane, type FmCell, type FmPlane, type FmSeqPoint, type FmSide } from './fmPayload';

/** The smallest grade that counts toward a pattern (grade 1 is too faint). */
export const PATTERN_MIN_RANK = 2;

export interface FmPattern {
  plane: FmPlane;
  side: FmSide;
  kind: 'diagonal' | 'sequence';
  segments: FmCell['segment'][];
  points: FmSeqPoint[];
  /** "La sequence (R)". */
  text: string;
  /** How dense it is: the grades (before treatment) of its points added up. Only used to suggest one. */
  score: number;
}

export const sideLetter = (s: string | undefined): string =>
  s === 'Right' ? 'R' : s === 'Left' ? 'L' : s === 'Bilateral' ? 'Both' : '';

export function detectPatterns(cells: readonly FmCell[]): FmPattern[] {
  const byLine = new Map<string, FmCell[]>();
  for (const c of cells) {
    if (gradeRank(c.grade) < PATTERN_MIN_RANK) continue;
    const k = `${c.plane}|${c.side}`;
    byLine.set(k, [...(byLine.get(k) ?? []), c]);
  }
  const out: FmPattern[] = [];
  for (const [, list] of byLine) {
    const segments = [...new Set(list.map((c) => c.segment))];
    if (segments.length < 2) continue;
    const { plane, side } = list[0];
    const kind = isCfPlane(plane) ? 'diagonal' : 'sequence';
    out.push({
      plane,
      side,
      kind,
      segments,
      points: segments.map((segment) => ({ segment, side, plane })),
      text: `${plane} ${kind} (${sideLetter(side)})`,
      score: list.reduce((n, c) => n + gradeRank(c.grade), 0),
    });
  }
  const sideOrder = (s: FmSide) => (s === 'Right' ? 0 : 1);
  return out.sort(
    (a, b) => FM_PLANES.indexOf(a.plane) - FM_PLANES.indexOf(b.plane) || sideOrder(a.side) - sideOrder(b.side),
  );
}

/** The highest-graded points (grade 2 or higher), for "Apply top findings". */
export function topFindings(cells: readonly FmCell[]): FmCell[] {
  let best = 0;
  for (const c of cells) best = Math.max(best, gradeRank(c.grade));
  if (best < PATTERN_MIN_RANK) return [];
  return cells.filter((c) => gradeRank(c.grade) === best);
}

/** Antagonist plane pairs: treating both is balancing, not a mixed sequence. */
export const ANTAGONIST_PAIRS: readonly { planes: readonly [FmPlane, FmPlane]; name: string }[] = [
  { planes: ['An', 'Re'], name: 'Sagittal' },
  { planes: ['La', 'Me'], name: 'Frontal' },
  { planes: ['Ir', 'Er'], name: 'Horizontal' },
  { planes: ['AL', 'RM'], name: 'Diagonal' },
  { planes: ['AM', 'RL'], name: 'Diagonal' },
];

/** Two antagonist planes both graded 2 or higher on one side: treating them together is balancing. */
export interface FmPair {
  planes: readonly [FmPlane, FmPlane];
  side: FmSide;
  /** "Sagittal balance (An + Re) (R)". */
  text: string;
  /** Segments graded on either plane. */
  segments: FmCell['segment'][];
  /** Segments where BOTH planes are graded 2 or higher (the strongest place to look). */
  bothOn: FmCell['segment'][];
  points: FmSeqPoint[];
  score: number;
}

/** Antagonist pairs present in the grid, read from the grade BEFORE treatment (grid order, Right first). */
export function detectPairs(cells: readonly FmCell[]): FmPair[] {
  const out: FmPair[] = [];
  for (const side of ['Right', 'Left'] as const) {
    for (const pair of ANTAGONIST_PAIRS) {
      const on = (plane: FmPlane) => cells.filter((c) => c.side === side && c.plane === plane && gradeRank(c.grade) >= PATTERN_MIN_RANK);
      const a = on(pair.planes[0]);
      const b = on(pair.planes[1]);
      if (!a.length || !b.length) continue;
      const all = [...a, ...b];
      out.push({
        planes: pair.planes,
        side,
        text: `${pair.name} balance (${pair.planes[0]} + ${pair.planes[1]}) (${sideLetter(side)})`,
        segments: [...new Set(all.map((c) => c.segment))],
        bothOn: [...new Set(a.map((c) => c.segment))].filter((s) => b.some((c) => c.segment === s)),
        points: all.map((c) => ({ segment: c.segment, side, plane: c.plane })),
        score: all.reduce((n, c) => n + gradeRank(c.grade), 0),
      });
    }
  }
  return out;
}

/** The densest candidate (patterns and pairs together); the first one on a tie. `undefined` when there are none. */
export function strongestCandidate<T extends { score: number }>(candidates: readonly T[]): T | undefined {
  return candidates.reduce<T | undefined>((best, c) => (!best || c.score > best.score ? c : best), undefined);
}

/** "SC An 2 · HU An 2": the graded points behind a planned sequence (grade before treatment), for the banner. */
export function hypothesisReason(sequence: readonly FmSeqPoint[] | undefined, cells: readonly FmCell[]): string {
  const grade = new Map(cells.map((c) => [`${c.segment}|${c.side}|${c.plane}`, c.grade]));
  return (sequence ?? [])
    .map((p) => `${p.segment} ${p.plane} ${grade.get(`${p.segment}|${p.side}|${p.plane}`) ?? '–'}`)
    .join(' · ');
}

/**
 * The label derived from a planned sequence: all points on one plane and side → "La sequence · R" or
 * "AL diagonal · R"; points on one plane across both sides → "La sequence · R + L"; exactly an antagonist pair
 * (An + Re, La + Me, Ir + Er, AL + RM, AM + RL) → "Sagittal balance (An + Re) · R"; anything else → "Mixed".
 * `null` when there is no sequence. Never stored.
 */
export function hypothesisLabel(sequence: readonly FmSeqPoint[] | undefined): string | null {
  if (!sequence?.length) return null;
  const planes = new Set(sequence.map((p) => p.plane));
  const sides = new Set(sequence.map((p) => p.side));
  const side = sides.size === 1 ? sideLetter(sequence[0].side) : 'R + L';
  if (planes.size === 2) {
    const pair = ANTAGONIST_PAIRS.find((x) => planes.has(x.planes[0]) && planes.has(x.planes[1]));
    if (pair) return `${pair.name} balance (${pair.planes[0]} + ${pair.planes[1]}) · ${side}`;
  }
  if (planes.size !== 1) return 'Mixed';
  const plane = sequence[0].plane;
  const kind = isCfPlane(plane) ? 'diagonal' : 'sequence';
  return `${plane} ${kind} · ${side}`;
}

/** Hint when every planned point sits on one segment ("Consider points along the sequence"). */
export function sequenceOnOneSegment(sequence: readonly FmSeqPoint[] | undefined): string | null {
  if (!sequence || sequence.length < 2) return null;
  const first = sequence[0].segment;
  return sequence.every((p) => p.segment === first) ? first : null;
}
