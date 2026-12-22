/**
 * Remaining and cleared points for follow-up visits (FM plan rev 3.1, §6). Pure.
 *  - Cleared: the latest `post ?? grade` is 1 or lower, so a point brought to 0 or 1 today drops off the next
 *    visit's remaining list.
 *  - Remaining: the sequence points not yet treated; with no sequence, graded 2+ cells not yet treated.
 */
import { cellKey, currentGrade, gradeRank, type FmCell, type FmModuleV1, type FmSeqPoint } from './fmPayload';
import { PATTERN_MIN_RANK } from './fmPatterns';

export const isCleared = (c: Pick<FmCell, 'grade' | 'post'>): boolean => {
  const g = currentGrade(c);
  return g !== undefined && gradeRank(g) <= 1;
};

export function remainingPoints(fm: Pick<FmModuleV1, 'cells' | 'sequence'> | undefined): FmSeqPoint[] {
  if (!fm) return [];
  const cells = new Map((fm.cells ?? []).map((c) => [cellKey(c), c]));
  if (fm.sequence?.length) {
    return fm.sequence.filter((p) => {
      const c = cells.get(cellKey(p));
      return !(c?.treated || (c && isCleared(c)));
    });
  }
  return (fm.cells ?? [])
    .filter((c) => gradeRank(c.grade) >= PATTERN_MIN_RANK && !c.treated && !isCleared(c))
    .map(({ segment, side, plane }) => ({ segment, side, plane }));
}

/** Counts for the tab badge and the summary strip. */
export function fmCounts(fm: Pick<FmModuleV1, 'cells'> | undefined): { graded: number; treated: number; untreatedHigh: number } {
  const cells = (fm?.cells ?? []).filter((c) => c.grade);
  return {
    graded: cells.length,
    treated: cells.filter((c) => c.treated).length,
    untreatedHigh: cells.filter((c) => !c.treated && gradeRank(c.grade) >= PATTERN_MIN_RANK).length,
  };
}
