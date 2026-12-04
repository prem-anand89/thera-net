/**
 * PV grid rules (FM plan rev 3.1, §4.3), kept from the prototype: 10 points per side, three layouts, rows by visit and
 * segment, earlier visits read-only. Pure; the screen only draws what these return.
 */
import { segmentNeighbours, type StecSegment } from '../assessment/complaintAreas';
import type { HistoryV14 } from '../assessment/payload';
import { fmHistoryRows } from './fmHistory';
import { cellKey, FM_PLANES, FM_SEGMENTS, gradeRank, type FmCell, type FmModuleV1, type FmPlane, type FmSegment, type FmSide, type PvGrade, type PvPostGrade } from './fmPayload';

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

export interface PvColumnGroup {
  lead?: string;
  heading: string;
  side: FmSide;
  planes: readonly FmPlane[];
  /** Left border before this group's first column: 'heavy' between major halves, 'group' between sub-groups. */
  leftDivider: 'heavy' | 'group' | 'none';
}

/**
 * Ordered column groups for the PV grid.
 * In `ante-retro` with both sides visible, columns group by Ante then Retro:
 * ANTE Right · ANTE Left | heavy divider | RETRO Right · RETRO Left.
 * With one side (or phone), that side's Ante then Retro.
 * `cf-cc` and `cc-only` keep Right then Left.
 */
export function gridColumnGroups(layout: PvLayout, sides: readonly FmSide[]): PvColumnGroup[] {
  const groups = PV_LAYOUTS[layout];
  if (layout === 'ante-retro' && sides.length === 2) {
    const [ante, retro] = groups;
    return [
      { lead: 'Ante ·', heading: sides[0], side: sides[0], planes: ante.planes, leftDivider: 'none' },
      { lead: 'Ante ·', heading: sides[1], side: sides[1], planes: ante.planes, leftDivider: 'group' },
      { lead: 'Retro ·', heading: sides[0], side: sides[0], planes: retro.planes, leftDivider: 'heavy' },
      { lead: 'Retro ·', heading: sides[1], side: sides[1], planes: retro.planes, leftDivider: 'group' },
    ];
  }
  return sides.flatMap((side, si) =>
    groups.map((g, gi) => ({
      lead: gi === 0 ? `${side} ·` : undefined,
      heading: g.group.replace(' (Diagonals)', '').replace(' (Coordination)', ''),
      side,
      planes: g.planes,
      leftDivider: si > 0 && gi === 0 ? 'heavy' : gi > 0 ? 'group' : 'none',
    }))
  );
}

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

/** Puts removed cells back (Undo) without touching anything else in the module; a cell already there is replaced. */
export function restoreCells(fm: FmModuleV1 | undefined, cells: readonly FmCell[]): FmModuleV1 {
  const keep = (fm?.cells ?? []).filter((c) => !cells.some((x) => cellKey(x) === cellKey(c)));
  return { ...(fm ?? { version: '1.0' as const }), cells: [...keep, ...cells] };
}

/** Treated graded points for Card 6 Palpatory re-check: Card 5 sequence order first, then any other treated points in grid order. */
export function recheckOrder(fm: FmModuleV1 | undefined): FmCell[] {
  const treated = (fm?.cells ?? []).filter((c) => c.treated && c.grade);
  const byKey = new Map(treated.map((c) => [cellKey(c), c]));
  const seen = new Set<string>();
  const out: FmCell[] = [];
  for (const s of fm?.sequence ?? []) {
    const k = cellKey(s);
    const cell = byKey.get(k);
    if (cell && !seen.has(k)) {
      seen.add(k);
      out.push(cell);
    }
  }
  const rest = treated
    .filter((c) => !seen.has(cellKey(c)))
    .sort(
      (a, b) =>
        bySegmentOrder(a.segment, b.segment) ||
        (a.side === b.side ? 0 : a.side === 'Right' ? -1 : 1) ||
        FM_PLANES.indexOf(a.plane) - FM_PLANES.indexOf(b.plane),
    );
  return [...out, ...rest];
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

// ---- what to palpate next (owner, 2026-12-03) ----

export interface GridSuggestion {
  segment: FmSegment;
  /** Why it is offered: "old injury · residual issues", "next to HU, SC". */
  why: string;
}

const stecOf = (s: FmSegment): StecSegment => (s === 'CP1' || s === 'CP2' || s === 'CP3' ? 'CP' : (s as StecSegment));
const covered = (inGrid: readonly FmSegment[]) => new Set(inGrid.map(stecOf));

/**
 * Segments to add to the grid next: old injuries and surgeries from History first (with the reason), then the
 * segments next to the rows already in the grid. Nothing already in the grid, nothing twice. The full list stays
 * behind "Other segments".
 */
export function gridSuggestions(
  history: HistoryV14,
  inGrid: readonly FmSegment[],
): { fromHistory: GridSuggestion[]; neighbours: GridSuggestion[] } {
  const have = covered(inGrid);
  const seen = new Set<string>();
  const fromHistory: GridSuggestion[] = [];
  for (const r of fmHistoryRows(history)) {
    // Every surgery and injury counts; a past pain episode only while it is still ongoing.
    if (r.kind === 'Past pain' && r.tone !== 'rust') continue;
    const what = r.kind === 'Surgery' ? 'surgery' : r.kind === 'Injury' ? 'old injury' : 'ongoing pain';
    const detail = r.residual.length || r.status === 'Residual issues' ? 'residual issues'
      : r.status === 'Still symptomatic' ? 'still symptomatic'
      : r.scar ? 'adherent scar'
      : r.status?.toLowerCase() ?? '';
    for (const seg of r.segments) {
      const k = stecOf(seg);
      if (have.has(k) || seen.has(k)) continue;
      seen.add(k);
      fromHistory.push({ segment: seg, why: [what + (r.date ? ` ${r.date.slice(0, 4)}` : ''), detail].filter(Boolean).join(' · ') });
    }
  }
  const nextTo = new Map<StecSegment, StecSegment[]>();
  for (const g of inGrid) {
    for (const n of segmentNeighbours(stecOf(g))) {
      if (have.has(n) || seen.has(n)) continue;
      nextTo.set(n, [...(nextTo.get(n) ?? []), stecOf(g)]);
    }
  }
  const neighbours = [...nextTo.entries()]
    .sort((a, b) => b[1].length - a[1].length || bySegmentOrder(a[0], b[0]))
    .map(([segment, from]) => ({ segment: segment as FmSegment, why: `next to ${[...new Set(from)].join(', ')}` }));
  return { fromHistory, neighbours };
}
