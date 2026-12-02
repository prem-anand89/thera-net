/**
 * PV grid rules (FM plan rev 3.1, §4.3), kept from the prototype: 10 points per side, three layouts, rows by visit and
 * segment, earlier visits read-only. Pure; the screen only draws what these return.
 */
import { cellKey, FM_SEGMENTS, gradeRank, type FmCell, type FmModuleV1, type FmPlane, type FmSegment, type FmSide, type PvGrade, type PvPostGrade } from './fmPayload';

export type PvLayout = 'cf-cc' | 'ante-retro' | 'cc-only';

/** Column groups per layout — the prototype's `PV_LAYOUTS`, unchanged. */
export const PV_LAYOUTS: Readonly<Record<PvLayout, readonly { group: string; planes: readonly FmPlane[] }[]>> = {
  'cf-cc': [
    { group: 'CF (Diagonals)', planes: ['AL', 'AM', 'RL', 'RM'] },
    { group: 'CC (Coordination)', planes: ['An', 'Re', 'Me', 'La', 'Ir', 'Er'] },
  ],
  'ante-retro': [
    { group: 'Ante', planes: ['AL', 'AM', 'An', 'Ir', 'Me'] },
    { group: 'Retro', planes: ['RL', 'RM', 'Re', 'Er', 'La'] },
  ],
  'cc-only': [{ group: 'CC (Coordination)', planes: ['An', 'Re', 'Me', 'La', 'Ir', 'Er'] }],
};
export const PV_LAYOUT_LABEL: Readonly<Record<PvLayout, string>> = {
  'cf-cc': 'CF · CC',
  'ante-retro': 'Ante · Retro',
  'cc-only': 'CCs only',
};

export const layoutPlanes = (layout: PvLayout): FmPlane[] => PV_LAYOUTS[layout].flatMap((g) => [...g.planes]);

const SEGMENT_ORDER: readonly string[] = ['CP', ...FM_SEGMENTS];
export const bySegmentOrder = (a: string, b: string): number => SEGMENT_ORDER.indexOf(a) - SEGMENT_ORDER.indexOf(b);

/** Today's grid rows: Card 1's segments, segments already graded today and segments added to the grid, head to foot. */
export function todayGridSegments(
  card1: readonly FmSegment[],
  cells: readonly FmCell[],
  added: readonly FmSegment[] = [],
): FmSegment[] {
  const out = new Set<FmSegment>([...card1, ...cells.map((c) => c.segment), ...added]);
  return [...out].sort(bySegmentOrder);
}

export interface EarlierVisit {
  /** The note's clinical date (YYYY-MM-DD). */
  date: string;
  /** Assessment before session note on the same date. */
  kind: 'assessment' | 'session';
  fm: FmModuleV1;
}

/** Earlier visits in clinical order (oldest first; on one date the assessment first), only those with graded cells. */
export function orderEarlierVisits(visits: readonly EarlierVisit[]): EarlierVisit[] {
  return visits
    .filter((v) => (v.fm.cells ?? []).some((c) => c.grade))
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || (a.kind === b.kind ? 0 : a.kind === 'assessment' ? -1 : 1));
}

/** Graded points today per side, for the side toggle ("L · 3") so findings on a hidden side are never missed. */
export function sideCounts(cells: readonly FmCell[]): Record<FmSide, number> {
  const out: Record<FmSide, number> = { Right: 0, Left: 0 };
  for (const c of cells) if (c.grade) out[c.side]++;
  return out;
}

/** CF points graded but hidden by "CCs only" (the prototype's warning). */
export const hiddenCfCount = (cells: readonly FmCell[], layout: PvLayout): number =>
  layout === 'cc-only' ? cells.filter((c) => c.grade && ['AL', 'AM', 'RL', 'RM'].includes(c.plane)).length : 0;

// ---- cell edits (all return the new module) ----

type Point = { segment: FmSegment; side: FmSide; plane: FmPlane };

function putCell(fm: FmModuleV1 | undefined, p: Point, update: (cur: FmCell | undefined) => FmCell | undefined): FmModuleV1 {
  const base: FmModuleV1 = fm ?? { version: '1.0' };
  const key = cellKey(p);
  const cells = base.cells ?? [];
  const cur = cells.find((c) => cellKey(c) === key);
  const next = update(cur);
  const rest = cells.filter((c) => cellKey(c) !== key);
  const all = next ? [...rest, next] : rest;
  const { cells: _old, ...others } = base;
  void _old;
  return { ...others, ...(all.length ? { cells: all } : {}) };
}

/** Sets the grade before treatment (keeps ✓ and the after-grade). */
export const setGrade = (fm: FmModuleV1 | undefined, p: Point, grade: PvGrade): FmModuleV1 =>
  putCell(fm, p, (cur) => ({ ...(cur ?? { ...p }), grade }));

/** ✓ only on a graded point; un-ticking also removes the after-grade (it only exists once treated). */
export const toggleTreated = (fm: FmModuleV1 | undefined, p: Point): FmModuleV1 =>
  putCell(fm, p, (cur) => {
    if (!cur?.grade) return cur;
    if (cur.treated) {
      const { treated: _t, post: _p, ...rest } = cur;
      void _t;
      void _p;
      return rest;
    }
    return { ...cur, treated: true };
  });

/** The optional after-treatment grade (only on a treated point); `undefined` removes it. */
export const setPost = (fm: FmModuleV1 | undefined, p: Point, post: PvPostGrade | undefined): FmModuleV1 =>
  putCell(fm, p, (cur) => {
    if (!cur?.treated) return cur;
    const { post: _p, ...rest } = cur;
    void _p;
    return post === undefined ? rest : { ...rest, post };
  });

/** ⌫ clears the point (the screen offers Undo). The sequence keeps its point; its pill then asks to grade it first. */
export const clearCell = (fm: FmModuleV1 | undefined, p: Point): FmModuleV1 => putCell(fm, p, () => undefined);

/** Colour step for a grade (1 → g1 … 3+ → g5; 0 → g0). */
export const gradeTone = (g: string | undefined): string => (g === undefined ? '' : `g${gradeRank(g)}`);
