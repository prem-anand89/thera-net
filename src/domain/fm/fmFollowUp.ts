/**
 * FM at a follow-up visit (FM plan rev 3.1, §6). The plan is the episode's latest FM assessment: its sequence, or, with
 * no sequence, its points graded 2 or higher. Each planned point shows what it was LAST visit (the latest earlier cell,
 * `post ?? grade`) and today's own cell. Status: treated today · cleared (the latest `post ?? grade` is 1 or lower,
 * today's if graded else last visit's) · remaining. Remaining come first. Pure.
 */
import { cellKey, currentGrade, gradeRank, type FmCell, type FmModuleV1, type FmSeqPoint } from './fmPayload';
import { PATTERN_MIN_RANK } from './fmPatterns';
import { bySegmentOrder, type EarlierVisit } from './fmGrid';
import { isCleared } from './fmRemaining';

export type FollowUpStatus = 'remaining' | 'treated' | 'cleared';

export interface FollowUpRow {
  point: FmSeqPoint;
  /** The latest earlier visit's cell for this point: its current grade and date. */
  last?: { grade: string; date: string };
  today?: FmCell;
  status: FollowUpStatus;
  /** Planned in the assessment (false = a point added today). */
  planned: boolean;
}

/** The planned points of the assessment (sequence, else graded 2+), in order. */
export function plannedPoints(plan: FmModuleV1 | undefined): FmSeqPoint[] {
  if (!plan) return [];
  if (plan.sequence?.length) return [...plan.sequence];
  return (plan.cells ?? [])
    .filter((c) => gradeRank(c.grade) >= PATTERN_MIN_RANK)
    .map(({ segment, side, plane }) => ({ segment, side, plane }))
    .sort((a, b) => bySegmentOrder(a.segment, b.segment) || (a.side === b.side ? 0 : a.side === 'Right' ? -1 : 1));
}

export function followUpRows(plan: FmModuleV1 | undefined, earlier: readonly EarlierVisit[], today: FmModuleV1 | undefined): FollowUpRow[] {
  const todayCells = new Map((today?.cells ?? []).map((c) => [cellKey(c), c]));
  const lastOf = (p: FmSeqPoint): FollowUpRow['last'] => {
    for (let i = earlier.length - 1; i >= 0; i--) {
      const c = (earlier[i].fm.cells ?? []).find((x) => cellKey(x) === cellKey(p) && x.grade);
      if (c) return { grade: currentGrade(c) as string, date: earlier[i].date };
    }
    return undefined;
  };
  const planned = plannedPoints(plan);
  const seen = new Set(planned.map(cellKey));
  const points: { p: FmSeqPoint; planned: boolean }[] = [
    ...planned.map((p) => ({ p, planned: true })),
    ...(today?.cells ?? []).filter((c) => c.grade && !seen.has(cellKey(c))).map((c) => ({ p: { segment: c.segment, side: c.side, plane: c.plane }, planned: false })),
  ];
  const rows: FollowUpRow[] = points.map(({ p, planned: pl }) => {
    const t = todayCells.get(cellKey(p));
    const last = lastOf(p);
    const cleared = t?.grade ? isCleared(t) : last ? gradeRank(last.grade) <= 1 : false;
    const status: FollowUpStatus = t?.treated ? 'treated' : cleared ? 'cleared' : 'remaining';
    return { point: p, ...(last ? { last } : {}), ...(t ? { today: t } : {}), status, planned: pl };
  });
  const rank = { remaining: 0, treated: 1, cleared: 2 } as const;
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rank[a.r.status] - rank[b.r.status] || a.i - b.i)
    .map((x) => x.r);
}

/** The FM block opens by itself only when the episode's latest assessment holds FM points. */
export const hasFmPlan = (plan: FmModuleV1 | undefined): boolean => plannedPoints(plan).length > 0;
