/**
 * The one place the gate context is built (pure). Every sports screen that needs gate results, the phase summary or the
 * involved side gets them from here (through `usePathwayStatus`), so nobody re-derives the injury date, the side or the
 * episode. Nothing here is stored: the status is always derived from the readings.
 */
import type { AssessmentPayloadV14 } from '../assessment/payload';
import { phaseDef as templatePhaseDef, type PhaseDef } from './aclTemplate';
import type { EpisodeNote } from './episode';
import { manualTicksOf, proceededAnyway } from './overrides';
import { evaluateGates, summarisePhase, type GateContext, type GateResult, type PhaseSummary } from './gates';
import type { PathwayRecord } from './pathway';
import { lastReinjury } from './reinjury';
import { addDays } from './time';
import type { LsiTargetPct, PathwayKind, PhaseNumber, Side } from './types';

/** Return-to-sport (phase 4) criteria count results from the last 6 weeks; older ones ask for a re-test (owner, 2026-12-22). */
export const RTS_RESULT_DAYS = 42;

/**
 * Results before this date do not count towards criteria (owner, 2026-12-22): a re-injury, else the surgery once it is
 * done, else the injury (pre-op and non-operative). Pre-op results stay as the healthy baseline and in the trends.
 */
export function resultsFloor(
  p: Pick<PathwayRecord, 'kind' | 'phase' | 'surgeryDate' | 'events'>, injuryDate: string | null,
): { sinceDate?: string; sinceReason?: GateContext['sinceReason'] } {
  const surgery = p.kind !== 'nonop' && p.phase >= 1 ? p.surgeryDate : undefined;
  const first: { sinceDate?: string; sinceReason?: GateContext['sinceReason'] } = surgery
    ? { sinceDate: surgery, sinceReason: 'surgery' }
    : injuryDate ? { sinceDate: injuryDate, sinceReason: 'injury' } : {};
  const again = lastReinjury(p)?.date;
  return again && (!first.sinceDate || again > first.sinceDate) ? { sinceDate: again, sinceReason: 'reinjury' } : first;
}

export interface PathwayGates {
  ctx: GateContext;
  results: GateResult[];
  summary: PhaseSummary;
  phaseDef: PhaseDef;
  /** The physio chose "Proceed anyway" in this phase: paused hurdles no longer stop testing (they still show). */
  proceeded: boolean;
}

export interface PathwayStatus {
  /** Pathway side, else the complaint side, else the saved battery side; null when none is known. */
  involved: Side | null;
  /** Where `involved` came from; only 'battery' (the saved chooser) can be changed in the Battery block. */
  sideSource: 'pathway' | 'complaint' | 'battery' | null;
  /** Pathway injury date, else the chief complaint's. */
  injuryDate: string | null;
  /** The slice of the pathway a test row needs. */
  rowPathway: { kind: PathwayKind; phase: PhaseNumber; lsiTarget?: LsiTargetPct } | undefined;
  /** Null when no pathway is attached or no involved side is known. */
  gates: PathwayGates | null;
}

export interface PathwayStatusInput {
  payload: AssessmentPayloadV14;
  /** The other completed notes of the episode (not the open one), oldest first. */
  episode: readonly EpisodeNote[];
  /** The note's clinic date (YYYY-MM-DD). */
  onDate: string;
  /**
   * The payload's own note is already in `episode` at its own date (a summary drawn later, like the athlete card), so it
   * is not added again as today's: an older assessment must not look newer than the sessions after it.
   */
  noteInEpisode?: boolean;
}

/** After "Proceed anyway" the paused hurdles stop pausing, so the next phase can be suggested again. */
function withProceed(s: PhaseSummary, proceeded: boolean): PhaseSummary {
  if (!proceeded || !s.paused) return s;
  return { ...s, paused: false, suggestAdvance: s.blockingCount > 0 && s.metCount === s.blockingCount };
}

export function buildPathwayStatus({ payload, episode, onDate, noteInEpisode }: PathwayStatusInput): PathwayStatus {
  const pathway = payload.pathway;
  const complaintSide: Side | null =
    payload.chiefComplaint.side === 'Right' ? 'R' : payload.chiefComplaint.side === 'Left' ? 'L' : null;
  const saved = payload.objective.testsInvolvedSide;
  const savedSide: Side | null = saved === 'R' || saved === 'L' ? saved : null;
  const involved: Side | null = pathway?.side ?? complaintSide ?? savedSide;
  const sideSource: PathwayStatus['sideSource'] = pathway?.side ? 'pathway' : complaintSide ? 'complaint' : savedSide ? 'battery' : null;
  const injuryDate = pathway?.injuryDate ?? payload.chiefComplaint.injuryDate ?? null;
  const rowPathway = pathway
    ? { kind: pathway.kind, phase: pathway.phase, ...(pathway.lsiTarget ? { lsiTarget: pathway.lsiTarget } : {}) }
    : undefined;
  if (!pathway || !involved) return { involved, sideSource, injuryDate, rowPathway, gates: null };

  // The gates must see what is typed today, so the open note joins the episode (last: it is dated today).
  const live: EpisodeNote = {
    note: { id: 'live', updatedAt: onDate, assessmentPayload: payload as unknown as Record<string, unknown> },
    date: onDate,
  };
  const ctx: GateContext = {
    involved,
    ...(pathway.surgeryDate ? { surgeryDate: pathway.surgeryDate } : {}),
    ...(injuryDate ? { injuryDate } : {}),
    ...(pathway.lsiTarget ? { lsiTarget: pathway.lsiTarget } : {}),
    onDate,
    ...resultsFloor(pathway, injuryDate),
    ...(pathway.phase === 4 ? { freshFrom: addDays(onDate, -RTS_RESULT_DAYS) } : {}),
    episode: noteInEpisode ? episode : [...episode, live],
    manualTicks: manualTicksOf(pathway),
  };
  const def = templatePhaseDef(pathway.kind, pathway.phase);
  const results = evaluateGates(def, ctx);
  const proceeded = proceededAnyway(pathway);
  return { involved, sideSource, injuryDate, rowPathway, gates: { ctx, results, summary: withProceed(summarisePhase(results), proceeded), phaseDef: def, proceeded } };
}
