/**
 * The FM log on a session note: which segments were treated, by date. Only the segments (e.g. "GE R"), never the
 * grades: the therapist re-palpates and re-tests movement and judges the change; grades live in the FM grid. Pure.
 */
import type { EarlierVisit } from './fmGrid';
import { sortedCells } from './fmPrint';
import { sideLetter } from './fmPatterns';
import type { FmModuleV1 } from './fmPayload';

export interface FmLogRow {
  date: string;
  kind: 'assessment' | 'session';
  /** "GE R", "TA R"… in head-to-foot order. Empty when nothing was marked treated. */
  segments: string[];
}

/** "GE R", "GE L" … once per segment and side, for cells marked treated. */
export function treatedSegments(fm: Pick<FmModuleV1, 'cells'> | undefined): string[] {
  if (!fm) return [];
  const seen = new Set<string>();
  for (const c of sortedCells({ cells: (fm.cells ?? []).filter((x) => x.treated) })) {
    seen.add(`${c.segment} ${sideLetter(c.side)}`);
  }
  return [...seen];
}

/** Earlier visits that treated something, newest first. */
export function fmLog(earlier: readonly EarlierVisit[]): FmLogRow[] {
  return earlier
    .map((v) => ({ date: v.date, kind: v.kind, segments: treatedSegments(v.fm) }))
    .filter((r) => r.segments.length > 0)
    .reverse();
}
