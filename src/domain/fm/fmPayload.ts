/**
 * Fascial Manipulation (FM) module data (FM plan rev 3.1, 2026-12-02). Lives in `payload.modules.fm`; no migration.
 * Each note holds only its own visit's cells; earlier visits are read from earlier notes, never copied in.
 * Sides use Core's values ('Left' | 'Right' | 'Bilateral'); a blank side means midline / not set.
 */
import type { AssessmentPayloadV14 } from '../assessment/payload';

/** The 10 palpation points per side: the four CF diagonals first, then the six CC planes. */
export const FM_PLANES = ['AL', 'AM', 'RL', 'RM', 'An', 'Re', 'Me', 'La', 'Ir', 'Er'] as const;
export type FmPlane = (typeof FM_PLANES)[number];
export const FM_CF_PLANES: readonly FmPlane[] = ['AL', 'AM', 'RL', 'RM'];
export const isCfPlane = (p: FmPlane): boolean => FM_CF_PLANES.includes(p);

/** Palpation grade before treatment; the after-treatment grade also allows 0 (abolished). */
export const PV_GRADES = ['1', '2', '2+', '3', '3+'] as const;
export type PvGrade = (typeof PV_GRADES)[number];
export const PV_POST_GRADES = ['0', '1', '2', '2+', '3', '3+'] as const;
export type PvPostGrade = (typeof PV_POST_GRADES)[number];

/** FM segments. `CP` is the head as the Chief complaint records it; one tap sets CP1 / CP2 / CP3. */
export const FM_SEGMENTS = [
  'CP1', 'CP2', 'CP3', 'CL', 'TH', 'LU', 'PV',
  'SC', 'HU', 'CU', 'CA', 'DI',
  'CX', 'GE', 'TA', 'PE',
] as const;
export type FmSegment = (typeof FM_SEGMENTS)[number] | 'CP';

export type FmSide = 'Left' | 'Right';
export type FmRowSide = 'Left' | 'Right' | 'Bilateral';

export interface FmCell {
  segment: FmSegment;
  side: FmSide;
  plane: FmPlane;
  /** Palpation grade before treatment. */
  grade?: PvGrade;
  /** Optional grade after treatment. */
  post?: PvPostGrade;
  treated?: boolean;
}
export interface FmSegmentExtra {
  segment: FmSegment;
  side?: FmRowSide;
  vrs?: number;
  painful?: string[];
  /** Only for rows Level 3 routes in; Primary / Concurrent rows come from the Chief complaint. */
  role?: 'Int';
}
export interface FmSeqPoint {
  segment: FmSegment;
  side: FmSide;
  plane: FmPlane;
}
/** Legacy plane pairs (read-only on older notes; converted to `plane` on read). */
export const FM_MOVE_PAIRS = ['An-Me', 'Re-La', 'Re-Me', 'An-La'] as const;
export type FmMovePair = (typeof FM_MOVE_PAIRS)[number];
export const PAIR_TO_PLANE: Readonly<Record<FmMovePair, FmPlane>> = {
  'An-Me': 'AM',
  'Re-La': 'RL',
  'Re-Me': 'RM',
  'An-La': 'AL',
};
/** Display names for diagonal CF planes (chart wording). */
export const PLANE_LABEL: Readonly<Partial<Record<FmPlane, string>>> = {
  AM: 'An-Me',
  RL: 'Re-La',
  RM: 'Re-Me',
  AL: 'An-La',
};
export type FmDirection = 'Ascending' | 'Descending';
export type FmOutcome = 'Better' | 'Same' | 'Worse';
export interface FmMoVe {
  plane?: FmPlane;
  /** Legacy field on older notes; converted to `plane` on read and never written. */
  pair?: FmMovePair;
  segment: FmSegment;
  side?: FmRowSide;
  movement: string;
  pre?: number;
  post?: number;
}
export interface FmSymptomTest {
  label: string;
  pre?: number;
  post?: number;
}
export interface FmModuleV1 {
  version: '1.0';
  segments?: FmSegmentExtra[];
  cells?: FmCell[];
  sequence?: FmSeqPoint[];
  reasoning?: { tags?: string[]; text?: string };
  moVe?: FmMoVe[];
  /** Within-session symptom tests (0–10 before/after) for Int rows on Card 6 (C10). */
  symptomTests?: FmSymptomTest[];
  /** Optional overall post-session pain 0–10 (Card 6 Re-check). */
  postVrs?: number;
  /** Outcome since the last FM treatment ("treat 2°" on session notes). */
  sinceLast?: FmOutcome;
  /** The chart's HYP. A / D marker: does the chain run up or down from the segment treated. */
  direction?: FmDirection;
  internalDysfunction?: { apparatuses?: string[]; tensileStructures?: string[]; catenary?: string; notes?: string };
  notes?: string;
}

const SEGMENT_SET: ReadonlySet<string> = new Set([...FM_SEGMENTS, 'CP']);
export const isFmSegment = (x: unknown): x is FmSegment => typeof x === 'string' && SEGMENT_SET.has(x);
const isPlane = (x: unknown): x is FmPlane => (FM_PLANES as readonly unknown[]).includes(x);
const isSide = (x: unknown): x is FmSide => x === 'Left' || x === 'Right';
const isRowSide = (x: unknown): x is FmRowSide => isSide(x) || x === 'Bilateral';
const isGrade = (x: unknown): x is PvGrade => (PV_GRADES as readonly unknown[]).includes(x);
const isPostGrade = (x: unknown): x is PvPostGrade => (PV_POST_GRADES as readonly unknown[]).includes(x);

/** 1 → 1, 2 → 2, 2+ → 3, 3 → 4, 3+ → 5; 0 (abolished) → 0; unknown → 0. */
export function gradeRank(g: string | undefined): number {
  switch (g) {
    case '1': return 1;
    case '2': return 2;
    case '2+': return 3;
    case '3': return 4;
    case '3+': return 5;
    default: return 0;
  }
}
/** The grade a cell shows now: the after-treatment grade when given, else the original. */
export const currentGrade = (c: Pick<FmCell, 'grade' | 'post'>): string | undefined => c.post ?? c.grade;

export const cellKey = (c: { segment: string; side: string; plane: string }): string => `${c.segment}|${c.side}|${c.plane}`;

/** Valid FM data only, in the shapes above; `undefined` when `raw` is not FM data at all. */
export function cleanFm(raw: unknown): FmModuleV1 | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const out: FmModuleV1 = { version: '1.0' };
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

  const cells = new Map<string, FmCell>();
  for (const c of list(r.cells)) {
    const o = c as Record<string, unknown>;
    if (!isFmSegment(o?.segment) || !isSide(o.side) || !isPlane(o.plane)) continue;
    const cell: FmCell = { segment: o.segment, side: o.side, plane: o.plane };
    if (isGrade(o.grade)) cell.grade = o.grade;
    if (isPostGrade(o.post)) cell.post = o.post;
    if (o.treated === true) cell.treated = true;
    cells.set(cellKey(cell), cell);
  }
  if (cells.size) out.cells = [...cells.values()];

  const seq: FmSeqPoint[] = [];
  for (const c of list(r.sequence)) {
    const o = c as Record<string, unknown>;
    if (isFmSegment(o?.segment) && isSide(o.side) && isPlane(o.plane)) seq.push({ segment: o.segment, side: o.side, plane: o.plane });
  }
  if (seq.length) out.sequence = seq;

  const segs: FmSegmentExtra[] = [];
  for (const c of list(r.segments)) {
    const o = c as Record<string, unknown>;
    if (!isFmSegment(o?.segment)) continue;
    const s: FmSegmentExtra = { segment: o.segment };
    if (isRowSide(o.side)) s.side = o.side;
    if (typeof o.vrs === 'number' && o.vrs >= 0 && o.vrs <= 10) s.vrs = o.vrs;
    const painful = list(o.painful).filter((x): x is string => typeof x === 'string' && x.trim() !== '');
    if (painful.length) s.painful = painful;
    if (o.role === 'Int') s.role = 'Int';
    segs.push(s);
  }
  if (segs.length) out.segments = segs;

  const moVe: FmMoVe[] = [];
  for (const c of list(r.moVe)) {
    const o = c as Record<string, unknown>;
    if (!isFmSegment(o?.segment) || typeof o.movement !== 'string' || !o.movement.trim()) continue;
    const m: FmMoVe = { segment: o.segment, movement: o.movement };
    if (isRowSide(o.side)) m.side = o.side;
    if (isPlane(o.plane)) m.plane = o.plane;
    else if ((FM_MOVE_PAIRS as readonly unknown[]).includes(o.pair)) m.plane = PAIR_TO_PLANE[o.pair as FmMovePair];
    if (typeof o.pre === 'number') m.pre = o.pre;
    if (typeof o.post === 'number') m.post = o.post;
    moVe.push(m);
  }
  if (moVe.length) out.moVe = moVe;

  const symptomTests: FmSymptomTest[] = [];
  for (const c of list(r.symptomTests)) {
    const o = c as Record<string, unknown>;
    if (typeof o?.label !== 'string' || !o.label.trim()) continue;
    const item: FmSymptomTest = { label: o.label.trim() };
    if (typeof o.pre === 'number' && Number.isFinite(o.pre) && o.pre >= 0 && o.pre <= 10) {
      item.pre = Math.round(o.pre);
    }
    if (typeof o.post === 'number' && Number.isFinite(o.post) && o.post >= 0 && o.post <= 10) {
      item.post = Math.round(o.post);
    }
    symptomTests.push(item);
  }
  if (symptomTests.length) out.symptomTests = symptomTests;

  if (typeof r.postVrs === 'number' && Number.isFinite(r.postVrs) && r.postVrs >= 0 && r.postVrs <= 10) {
    out.postVrs = Math.round(r.postVrs);
  }
  if (r.sinceLast === 'Better' || r.sinceLast === 'Same' || r.sinceLast === 'Worse') {
    out.sinceLast = r.sinceLast;
  }
  if (r.direction === 'Ascending' || r.direction === 'Descending') out.direction = r.direction;

  const rs = r.reasoning as Record<string, unknown> | undefined;
  if (rs && typeof rs === 'object') {
    const tags = list(rs.tags).filter((x): x is string => typeof x === 'string');
    const text = typeof rs.text === 'string' && rs.text.trim() ? rs.text : undefined;
    if (tags.length || text) out.reasoning = { ...(tags.length ? { tags } : {}), ...(text ? { text } : {}) };
  }
  const id = r.internalDysfunction as Record<string, unknown> | undefined;
  if (id && typeof id === 'object') {
    const strs = (v: unknown) => list(v).filter((x): x is string => typeof x === 'string');
    const apparatuses = strs(id.apparatuses);
    const tensile = strs(id.tensileStructures);
    const catenary = typeof id.catenary === 'string' && id.catenary.trim() ? id.catenary : undefined;
    const notes = typeof id.notes === 'string' && id.notes.trim() ? id.notes : undefined;
    if (apparatuses.length || tensile.length || catenary || notes) {
      out.internalDysfunction = {
        ...(apparatuses.length ? { apparatuses } : {}),
        ...(tensile.length ? { tensileStructures: tensile } : {}),
        ...(catenary ? { catenary } : {}),
        ...(notes ? { notes } : {}),
      };
    }
  }
  if (typeof r.notes === 'string' && r.notes.trim()) out.notes = r.notes;
  return out;
}

/**
 * Puts back only the named parts of an earlier FM value (an Undo for a removal), so edits made elsewhere in the module
 * since then are not rolled back with it. A part that was empty before is removed again.
 */
export function restoreFmKeys(cur: FmModuleV1 | undefined, before: FmModuleV1 | undefined, keys: readonly (keyof FmModuleV1)[]): FmModuleV1 {
  const out: Record<string, unknown> = { ...(cur ?? { version: '1.0' }) };
  for (const k of keys) {
    if (before && before[k] !== undefined) out[k] = before[k];
    else delete out[k];
  }
  return out as unknown as FmModuleV1;
}

/** The note's FM data (`undefined` when the note has none). */
export function readFm(p: Pick<AssessmentPayloadV14, 'modules'>): FmModuleV1 | undefined {
  return cleanFm(p.modules?.fm);
}

/** True once the note carries FM data of any kind (the FM tab is then always shown). */
export function hasFmData(p: Pick<AssessmentPayloadV14, 'modules'>): boolean {
  const fm = readFm(p);
  return Boolean(fm && Object.keys(fm).length > 1);
}

/**
 * True when an editable re-assessment of an episode that already has FM visits should show the Core | FM switch without
 * pressing `+ FM`. Initial assessments and read-only (completed) notes keep the manual behaviour, and a therapist who
 * removed FM on this note (`fmDismissed`) is never shown it again.
 */
export function fmShowsAutomatically(opts: {
  noteMode: 'initial' | 'followup';
  readOnly: boolean;
  earlierFmVisitCount: number;
  fmDismissed?: boolean;
}): boolean {
  return opts.noteMode === 'followup' && !opts.readOnly && opts.earlierFmVisitCount > 0 && !opts.fmDismissed;
}

/** The payload with `fm` stored as `modules.fm`; `undefined` removes it (and `modules` when it becomes empty). */
export function withFm<T extends Pick<AssessmentPayloadV14, 'modules'>>(p: T, fm: FmModuleV1 | undefined): T {
  const { fm: _old, ...rest } = p.modules ?? {};
  void _old;
  const modules: NonNullable<AssessmentPayloadV14['modules']> = fm ? { ...rest, fm: fm as unknown as { version: string } } : rest;
  const next = { ...p };
  if (Object.keys(modules).length) next.modules = modules;
  else delete next.modules;
  return next;
}
