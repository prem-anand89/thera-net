/**
 * FM card definitions and data-presence rules for the assessment strip (N1, 2026-12-04).
 * Pure; drives the six FM card pills and their filled/empty dots.
 */
import type { AssessmentPayloadV14 } from '../assessment/payload';
import { fmSegmentRows } from './fmBridge';
import { fmHistoryRows } from './fmHistory';
import { readFm } from './fmPayload';

export type EditorView = 'core' | 'fm';

export type FmCardId =
  | 'fm-card-segments'
  | 'fm-card-history'
  | 'fm-card-movelist'
  | 'fm-card-grid'
  | 'fm-card-sequence'
  | 'fm-card-move';

export const FM_CARDS: readonly { id: FmCardId; label: string }[] = [
  { id: 'fm-card-segments', label: '1 Segments' },
  { id: 'fm-card-history', label: '2 History' },
  { id: 'fm-card-movelist', label: '3 MoVe' },
  { id: 'fm-card-grid', label: '4 Grid' },
  { id: 'fm-card-sequence', label: '5 Sequence' },
  { id: 'fm-card-move', label: '6 Re-check' },
];

/** Returns whether each of the six FM cards currently holds recorded data. */
export function fmCardHasData(p: AssessmentPayloadV14): Record<FmCardId, boolean> {
  const fm = readFm(p);
  const cells = fm?.cells ?? [];
  const moVe = fm?.moVe ?? [];
  return {
    'fm-card-segments': fmSegmentRows(p).length > 0,
    'fm-card-history': fmHistoryRows(p.history).length > 0,
    'fm-card-movelist': moVe.length > 0,
    'fm-card-grid': cells.some((c) => Boolean(c.grade)),
    'fm-card-sequence': Boolean(fm?.sequence?.length || fm?.reasoning),
    'fm-card-move': Boolean(
      cells.some((c) => c.post !== undefined) ||
        moVe.some((m) => m.post !== undefined) ||
        fm?.postVrs !== undefined ||
        Boolean(p.treatment.session?.response) ||
        Boolean(fm?.notes)
    ),
  };
}
