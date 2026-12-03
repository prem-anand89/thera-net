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
const ANTAGONIST_PAIRS: readonly { planes: readonly [FmPlane, FmPlane]; name: string }[] = [
  { planes: ['An', 'Re'], name: 'Sagittal' },
  { planes: ['La', 'Me'], name: 'Frontal' },
  { planes: ['Ir', 'Er'], name: 'Horizontal' },
  { planes: ['AL', 'RM'], name: 'Diagonal' },
  { planes: ['AM', 'RL'], name: 'Diagonal' },
];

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
