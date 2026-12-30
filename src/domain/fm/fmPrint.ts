/**
 * FM's summary line and printed block (FM plan rev 3.1, §5). Never the 20-column grid: the graded points as a list
 * grouped by segment, both grades shown ("GE R La 2+ ✓ → 1").
 */
import { recheckOrder, type EarlierVisit } from './fmGrid';
import { FM_PLANES, FM_SEGMENTS, PAIR_TO_PLANE, PLANE_LABEL, type FmCell, type FmModuleV1, type FmMovePair, type FmPlane } from './fmPayload';
import { detectPatterns, hypothesisLabel, sideLetter } from './fmPatterns';
import { fmCounts } from './fmRemaining';

const SEGMENT_ORDER: readonly string[] = ['CP', ...FM_SEGMENTS];

/** "GE R La 2+ ✓ → 1" (original grade, ✓ when treated, → after-grade when re-checked). */
export function cellText(c: FmCell): string {
  const base = `${c.segment} ${sideLetter(c.side)} ${c.plane} ${c.grade ?? '–'}`;
  return base + (c.treated ? ' ✓' : '') + (c.post !== undefined ? ` → ${c.post}` : '');
}

/** Graded cells in print order: segment (head to foot), side (R then L), plane (grid order). */
export function sortedCells(fm: Pick<FmModuleV1, 'cells'>): FmCell[] {
  return (fm.cells ?? [])
    .filter((c) => c.grade)
    .sort(
      (a, b) =>
        SEGMENT_ORDER.indexOf(a.segment) - SEGMENT_ORDER.indexOf(b.segment) ||
        (a.side === b.side ? 0 : a.side === 'Right' ? -1 : 1) ||
        FM_PLANES.indexOf(a.plane) - FM_PLANES.indexOf(b.plane),
    );
}

/** "La balance (An + Re) · R · Ascending" — the chart's A / D marker rides on the hypothesis. */
const withDirection = (label: string | null, d?: string): string | null => (label && d ? `${label} · ${d}` : label);

/** One line for Impression and the print: "FM: La sequence · R — 4 points, 2 treated". `''` when nothing is recorded. */
export function fmSummaryLine(fm: FmModuleV1 | undefined): string {
  if (!fm) return '';
  const { graded, treated } = fmCounts(fm);
  if (!graded) return '';
  const label = withDirection(hypothesisLabel(fm.sequence), fm.direction) ?? detectPatterns(fm.cells ?? [])[0]?.text.replace(' (', ' · ').replace(')', '') ?? '';
  const pts = `${graded} point${graded === 1 ? '' : 's'}${treated ? `, ${treated} treated` : ''}`;
  return `FM: ${label ? `${label} — ` : ''}${pts}`;
}

/** "GE R Knee flexion (Re): 6 → 2" (a missing number reads –; diagonals use chart labels like Re-La). */
export function moVeLine(m: {
  segment: string;
  side?: string;
  movement: string;
  plane?: FmPlane;
  pair?: string;
  pre?: number;
  post?: number;
}): string {
  const plane = m.plane ?? (m.pair ? PAIR_TO_PLANE[m.pair as FmMovePair] : undefined);
  const planeTag = plane ? ` (${PLANE_LABEL[plane] ?? plane})` : '';
  return (
    `${m.segment}${m.side ? ` ${sideLetter(m.side)}` : ''} ${m.movement}${planeTag}` +
    (m.pre !== undefined || m.post !== undefined ? `: ${m.pre ?? '–'} → ${m.post ?? '–'}` : '')
  );
}

/** The treatment an FM visit gave, from its treated points: "Fascial Manipulation: SC R An, HU R An"; '' when none. */
export function fmTreatmentLine(fm: FmModuleV1 | undefined): string {
  const points = recheckOrder(fm).map((c) => `${c.segment} ${sideLetter(c.side)} ${c.plane}`);
  return points.length ? `Fascial Manipulation: ${points.join(', ')}` : '';
}

export interface FmPrintBlock {
  heading: string;
  hypothesis: string | null;
  /** Ascending / Descending when there is no sequence for it to ride on. */
  direction?: string;
  /** Internal segments: "LU R, VRS 4, painful: flexion". */
  internal?: string[];
  sequence: string[];
  /** Graded points grouped by segment, e.g. { segment: 'GE', points: ['R La 2+ ✓ → 1'] }. */
  points: { segment: string; points: string[] }[];
  moVe: string[];
  symptomTests?: string[];
  overallPain?: string;
  sinceLast?: string;
  reasoning?: string;
  notes?: string;
}

export function fmPrintBlock(fm: FmModuleV1 | undefined, painNow?: number): FmPrintBlock | null {
  if (!fm) return null;
  const cells = sortedCells(fm);
  const internal = (fm.segments ?? [])
    .filter((e) => e.role === 'Int')
    .map((e) =>
      [
        `${e.segment}${e.side ? ` ${e.side === 'Bilateral' ? 'both sides' : sideLetter(e.side)}` : ''}`,
        ...(e.vrs !== undefined ? [`VRS ${e.vrs}`] : []),
        ...(e.painful?.length ? [`painful: ${e.painful.join(', ')}`] : []),
      ].join(', ')
    );
  const hypothesis = withDirection(hypothesisLabel(fm.sequence), fm.direction);
  const hasAny = Boolean(
    cells.length ||
      fm.sequence?.length ||
      fm.moVe?.length ||
      fm.symptomTests?.length ||
      internal.length ||
      fm.direction ||
      fm.notes ||
      fm.reasoning ||
      fm.postVrs !== undefined ||
      fm.sinceLast,
  );
  if (!hasAny) return null;
  const groups = new Map<string, string[]>();
  for (const c of cells) {
    const text = cellText(c).split(' ').slice(1).join(' ');
    groups.set(c.segment, [...(groups.get(c.segment) ?? []), text]);
  }
  const overallPain =
    fm.postVrs !== undefined
      ? painNow !== undefined
        ? `${painNow} → ${fm.postVrs}`
        : `${fm.postVrs}/10 after`
      : undefined;
  const symptomTests = (fm.symptomTests ?? []).map((t) =>
    t.pre !== undefined || t.post !== undefined
      ? `${t.label} ${t.pre ?? '–'} → ${t.post ?? '–'}`
      : t.label
  );
  return {
    heading: 'Fascial Manipulation (FM)',
    hypothesis,
    ...(!hypothesis && fm.direction ? { direction: fm.direction } : {}),
    ...(internal.length ? { internal } : {}),
    sequence: (fm.sequence ?? []).map((p, i) => `${i + 1}. ${p.segment} ${sideLetter(p.side)} ${p.plane}`),
    points: [...groups].map(([segment, points]) => ({ segment, points })),
    moVe: (fm.moVe ?? []).map(moVeLine),
    ...(symptomTests.length ? { symptomTests } : {}),
    ...(overallPain ? { overallPain } : {}),
    ...(fm.sinceLast ? { sinceLast: fm.sinceLast } : {}),
    ...(fm.reasoning ? { reasoning: [...(fm.reasoning.tags ?? []), ...(fm.reasoning.text ? [fm.reasoning.text] : [])].join(' · ') } : {}),
    ...(fm.notes ? { notes: fm.notes } : {}),
  };
}

export interface LastTreatmentSummary {
  date: string;
  hypothesis: string | null;
  treated: string[];
  moVe: string[];
}

/** Latest earlier visit in the episode with at least one treated FM cell, for the session-note "treat 2°" banner. */
export function lastTreatmentSummary(earlier: readonly EarlierVisit[]): LastTreatmentSummary | null {
  const ordered = earlier
    .filter((v) => (v.fm.cells ?? []).some((c) => c.treated && c.grade))
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || (a.kind === b.kind ? 0 : a.kind === 'assessment' ? -1 : 1));
  const last = ordered[ordered.length - 1];
  if (!last) return null;
  const treated = recheckOrder(last.fm).map((c) => `${c.segment} ${sideLetter(c.side)} ${c.plane}`);
  const moVe = (last.fm.moVe ?? [])
    .filter((m) => m.pre !== undefined && m.post !== undefined)
    .map(moVeLine);
  return {
    date: last.date,
    hypothesis: withDirection(hypothesisLabel(last.fm.sequence), last.fm.direction),
    treated,
    moVe,
  };
}
