/**
 * The one place the gate context is built (pure). Every sports screen that needs gate results, the phase summary or the
 * involved side gets them from here (through `usePathwayStatus`), so nobody re-derives the injury date, the side or the
 * episode. Nothing here is stored: the status is always derived from the readings.
 */
import type { AssessmentPayloadV14 } from '../assessment/payload';
import { phaseDef as templatePhaseDef, type PhaseDef } from './aclTemplate';
import type { EpisodeNote } from './episode';
import { evaluateGates, summarisePhase, type GateContext, type GateResult, type PhaseSummary } from './gates';
import type { LsiTargetPct, PathwayKind, PhaseNumber, Side } from './types';

export interface PathwayGates {
  ctx: GateContext;
  results: GateResult[];
  summary: PhaseSummary;
  phaseDef: PhaseDef;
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
}

export function buildPathwayStatus({ payload, episode, onDate }: PathwayStatusInput): PathwayStatus {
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
    episode: [...episode, live],
  };
  const def = templatePhaseDef(pathway.kind, pathway.phase);
  const results = evaluateGates(def, ctx);
  return { involved, sideSource, injuryDate, rowPathway, gates: { ctx, results, summary: summarisePhase(results), phaseDef: def } };
}

export interface PhaseSummaryLine {
  phase: PhaseNumber;
  metCount: number;
  blockingCount: number;
  /** Gates (not hurdles or targets) that have no result yet. A different state from not met. */
  notTestedCount: number;
  /** Gates tested and below target. */
  notMetCount: number;
  /** The first tested-but-not-met gate (else the first not tested), in plain words (its reason, or "<label> (not tested)"). */
  next: string | null;
  /** One entry per hurdle that is not met, e.g. "Hurdle not met: ..." or "Hurdle not tested: ...". */
  hurdles: string[];
  allMet: boolean;
  /** The line as plain text. */
  text: string;
}

export function phaseSummaryLine(g: PathwayGates): PhaseSummaryLine {
  const gates = g.results.filter((r) => r.blocking && r.role === 'gate');
  const notTestedCount = gates.filter((r) => r.status === 'not_tested').length;
  const notMetCount = gates.filter((r) => r.status === 'not_met').length;
  // A gate that was tested and missed comes first (it is the one to work on); then the first one not tested yet.
  const first = gates.find((r) => r.status === 'not_met') ?? gates.find((r) => r.status === 'not_tested');
  const next = first ? (first.status === 'not_tested' ? `${first.label} (not tested)` : first.reason) : null;
  const hurdles = g.results
    .filter((r) => r.role === 'hurdle' && r.status !== 'met')
    .map((r) => (r.status === 'not_tested' ? `Hurdle not tested: ${r.label}` : `Hurdle not met: ${r.reason}`));
  const { metCount, blockingCount, suggestAdvance } = g.summary;
  const parts = [`Phase ${g.phaseDef.phase}: ${metCount} of ${blockingCount} gates met`];
  if (notMetCount > 0) parts.push(`${notMetCount} not met`);
  if (notTestedCount > 0) parts.push(`${notTestedCount} not tested`);
  if (next) parts.push(`next: ${next}`);
  parts.push(...hurdles);
  return {
    phase: g.phaseDef.phase, metCount, blockingCount, notTestedCount, notMetCount, next, hurdles,
    allMet: suggestAdvance, text: parts.join(' · '),
  };
}
