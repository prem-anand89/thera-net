/**
 * Card 4 edits (FM plan rev 3.1, §4.4): the ordered treatment sequence and the clinical reasoning. Pure.
 * Treated lives on the grid cell only; the sequence only keeps the order of the points. The hypothesis label is
 * derived (fmPatterns.hypothesisLabel), never stored.
 */
import { cellKey, FM_PLANES, FM_SEGMENTS, gradeRank, type FmCell, type FmModuleV1, type FmSeqPoint } from './fmPayload';
import { topFindings, type FmPattern } from './fmPatterns';

const same = (a: FmSeqPoint, b: FmSeqPoint) => cellKey(a) === cellKey(b);
const point = (c: Pick<FmCell, 'segment' | 'side' | 'plane'>): FmSeqPoint => ({ segment: c.segment, side: c.side, plane: c.plane });

function withSequence(fm: FmModuleV1 | undefined, seq: FmSeqPoint[]): FmModuleV1 {
  const { sequence: _old, ...rest } = fm ?? { version: '1.0' as const };
  void _old;
  return { ...rest, ...(seq.length ? { sequence: seq } : {}) };
}

/** Appends points that are not already planned, keeping the order given. */
export function addToSequence(fm: FmModuleV1 | undefined, points: readonly FmSeqPoint[]): FmModuleV1 {
  const cur = fm?.sequence ?? [];
  const add = points.map(point).filter((p, i, all) => !cur.some((c) => same(c, p)) && all.findIndex((q) => same(q, p)) === i);
  return withSequence(fm, [...cur, ...add]);
}

export const removeFromSequence = (fm: FmModuleV1 | undefined, index: number): FmModuleV1 =>
  withSequence(fm, (fm?.sequence ?? []).filter((_, i) => i !== index));

/** Moves a point one step earlier (-1) or later (+1). */
export function moveInSequence(fm: FmModuleV1 | undefined, index: number, by: -1 | 1): FmModuleV1 {
  const seq = [...(fm?.sequence ?? [])];
  const to = index + by;
  if (index < 0 || index >= seq.length || to < 0 || to >= seq.length) return withSequence(fm, seq);
  [seq[index], seq[to]] = [seq[to], seq[index]];
  return withSequence(fm, seq);
}

/** Treated graded points from the grid, in grid order (segment, Right first, plane). */
export function treatedFromGrid(cells: readonly FmCell[]): FmSeqPoint[] {
  const order: readonly string[] = ['CP', ...FM_SEGMENTS];
  const segRank = (s: FmCell['segment']) => order.indexOf(s);
  return cells
    .filter((c) => c.treated && c.grade)
    .slice()
    .sort(
      (a, b) =>
        segRank(a.segment) - segRank(b.segment) ||
        (a.side === b.side ? 0 : a.side === 'Right' ? -1 : 1) ||
        FM_PLANES.indexOf(a.plane) - FM_PLANES.indexOf(b.plane),
    )
    .map(point);
}

/** Populates the sequence from points already marked treated in the grid. */
export const applyTreatedFromGrid = (fm: FmModuleV1 | undefined): FmModuleV1 =>
  addToSequence(fm, treatedFromGrid(fm?.cells ?? []));
export const useTreatedFromGrid = applyTreatedFromGrid;

/** "Apply top findings": the highest-graded points (grade 2 or higher). */
export const applyTopFindings = (fm: FmModuleV1 | undefined): FmModuleV1 => addToSequence(fm, topFindings(fm?.cells ?? []).map(point));

/** Tapping a detected pattern adds its points to the sequence. */
export const addPattern = (fm: FmModuleV1 | undefined, pattern: Pick<FmPattern, 'points'>): FmModuleV1 => addToSequence(fm, pattern.points);

/** Removes a detected pattern's points from the sequence (tapping an added pattern again). */
export const removePattern = (fm: FmModuleV1 | undefined, pattern: Pick<FmPattern, 'points'>): FmModuleV1 =>
  withSequence(fm, (fm?.sequence ?? []).filter((p) => !pattern.points.some((x) => same(x, p))));

export const clearSequence = (fm: FmModuleV1 | undefined): FmModuleV1 => withSequence(fm, []);

/** Orders the planned points densest first (grade before treatment); ungraded last; equal grades keep their order. */
export function sortSequenceByGrade(fm: FmModuleV1 | undefined): FmModuleV1 {
  const rank = new Map((fm?.cells ?? []).map((c) => [cellKey(c), gradeRank(c.grade)]));
  const seq = (fm?.sequence ?? []).map((p, i) => ({ p, i, r: rank.get(cellKey(p)) ?? 0 }));
  seq.sort((a, b) => b.r - a.r || a.i - b.i);
  return withSequence(fm, seq.map((x) => x.p));
}

/** Reasoning tags and text (empty values remove them). */
export function setReasoning(fm: FmModuleV1 | undefined, patch: { tags?: string[]; text?: string }): FmModuleV1 {
  const base: FmModuleV1 = fm ?? { version: '1.0' };
  const tags = patch.tags ?? base.reasoning?.tags ?? [];
  const text = patch.text ?? base.reasoning?.text ?? '';
  const { reasoning: _old, ...rest } = base;
  void _old;
  return { ...rest, ...(tags.length || text.trim() ? { reasoning: { ...(tags.length ? { tags } : {}), ...(text.trim() ? { text } : {}) } } : {}) };
}

export const REASONING_TAGS = ['Density chain', 'Referred pattern', 'Compensatory', 'Old trauma / scar', 'Contralateral'] as const;
