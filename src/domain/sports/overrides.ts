/**
 * Overrides (spec 4, 6.12): moving on to the next phase (with a reason when some goals are not met), undoing a move made
 * by mistake, and stepping back a phase. A manual gate tick and "Proceed anyway" are no longer offered on screen (moving
 * on with one reason replaced both, 2026-12-23); their code stays so notes that hold them read the same. Every override asks why (a reason chip, plus a note when the
 * chip is "other") and saves a confirmation snapshot. Pure: callers pass the clock and the user, nothing is read here.
 * Gate results stay derived; the only things stored are the snapshots on the pathway record.
 */
import { confirmationSnapshot, type GateResult } from './gates';
import type { PathwayRecord } from './pathway';
import type { ConfirmationKind, ConfirmationSnapshot, PathwayEvent, PhaseNumber } from './types';

export interface ReasonChip {
  code: string;
  label: string;
}

const OTHER: ReasonChip = { code: 'other', label: 'Other (say why)' };

/** Chips per override kind. Moving on with every goal met needs no reason. */
export const OVERRIDE_REASONS: Readonly<Record<'move_anyway' | 'manual_tick' | 'proceed_anyway' | 'step_back', readonly ReasonChip[]>> = {
  move_anyway: [
    { code: 'clinical_judgement', label: 'Clinically sound despite the number' },
    { code: 'pain_limited', label: 'Pain or fear limited the effort' },
    { code: 'no_device', label: 'No device to test with' },
    { code: 'surgeon_agreed', label: 'Surgeon agreed' },
    OTHER,
  ],
  manual_tick: [
    { code: 'clinical_judgement', label: 'Clinically sound despite the number' },
    { code: 'tool_or_position', label: 'Tool or position differed from the usual' },
    { code: 'pain_limited', label: 'Pain or fear limited the effort' },
    { code: 'fair_acceptable', label: 'Fair landing accepted' },
    OTHER,
  ],
  proceed_anyway: [
    { code: 'surgeon_agreed', label: 'Surgeon agreed' },
    { code: 'support_in_place', label: 'Support in place for the concern' },
    { code: 'retest_planned', label: 'Re-test planned' },
    OTHER,
  ],
  step_back: [
    { code: 'effusion_flare', label: 'Effusion flare' },
    { code: 'lost_extension', label: 'Lost extension' },
    { code: 'giving_way', label: 'New giving way' },
    { code: 'new_pain', label: 'New pain' },
    OTHER,
  ],
};

export type OverrideKind = keyof typeof OVERRIDE_REASONS;

export function reasonLabel(kind: OverrideKind, code: string | undefined): string | undefined {
  return OVERRIDE_REASONS[kind].find((c) => c.code === code)?.label;
}

export interface ConfirmInput {
  kind: Exclude<ConfirmationKind, 'clearance'>;
  /** The current phase's gate results (from `usePathwayStatus`). */
  results: readonly GateResult[];
  /** manual_tick only. */
  gateId?: string;
  /** phase_change / step_back only; defaults to the next phase for a phase change. */
  toPhase?: PhaseNumber;
  reasonCode?: string;
  note?: string;
  lsiTarget?: PathwayRecord['lsiTarget'];
  /** Signed-in user's name. */
  by: string;
  /** ISO timestamp. */
  at: string;
  /** Clinic date, for the timeline event. */
  onDate: string;
}

export type ConfirmResult = { ok: true; pathway: PathwayRecord } | { ok: false; error: string };

/** What is wrong with the reason given for an override, or null. */
export function reasonError(kind: OverrideKind, code: string | undefined, note: string | undefined): string | null {
  if (!code || !OVERRIDE_REASONS[kind].some((c) => c.code === code)) return 'Pick a reason';
  if (code === 'other' && !note?.trim()) return 'Say why in a few words';
  return null;
}

/** Confirmations since the phase was last entered (a phase change, step-back or re-injury starts a fresh phase). */
function sincePhaseEntry(confirmations: readonly ConfirmationSnapshot[]): ConfirmationSnapshot[] {
  let start = 0;
  confirmations.forEach((c, i) => { if (c.kind === 'phase_change' || c.kind === 'step_back' || c.kind === 'reinjury') start = i + 1; });
  return confirmations.slice(start);
}

/** Gates the physio ticked in the current phase, as `${phase}:${gateId}` (what `GateContext.manualTicks` expects). */
export function manualTicksOf(p: Pick<PathwayRecord, 'confirmations'> | undefined): string[] {
  return sincePhaseEntry(p?.confirmations ?? [])
    .filter((c) => c.kind === 'manual_tick' && c.gateId)
    .map((c) => `${c.phase}:${c.gateId}`);
}

/** True once the physio chose "Proceed anyway" in the current phase. */
export function proceededAnyway(p: Pick<PathwayRecord, 'confirmations'> | undefined): boolean {
  return sincePhaseEntry(p?.confirmations ?? []).some((c) => c.kind === 'proceed_anyway');
}

/**
 * Confirm something: validates the reason and the rule for the kind, then returns the pathway with the snapshot and a
 * timeline event added. Nothing is saved on an error.
 */
export function applyConfirmation(pathway: PathwayRecord, i: ConfirmInput): ConfirmResult {
  const phase = pathway.phase;
  let event: PathwayEvent;
  let nextPhase: PhaseNumber = phase;
  let reasonCode: string | undefined;
  let note: string | undefined;

  if (i.kind === 'manual_tick' || i.kind === 'proceed_anyway' || i.kind === 'step_back') {
    const err = reasonError(i.kind, i.reasonCode, i.note);
    if (err) return { ok: false, error: err };
    reasonCode = i.reasonCode;
    note = i.note?.trim() || undefined;
  }

  if (i.kind === 'manual_tick') {
    const g = i.results.find((r) => r.gateId === i.gateId);
    if (!g) return { ok: false, error: 'That gate is not in this phase' };
    if (!g.manualTickAllowed) return { ok: false, error: 'This gate cannot be ticked by hand' };
    if (g.status === 'met') return { ok: false, error: 'This gate is already met' };
    event = { type: 'override', date: i.onDate, phase, note: `Ticked: ${g.label}` };
  } else if (i.kind === 'proceed_anyway') {
    if (!i.results.some((r) => r.pauses)) return { ok: false, error: 'Nothing is paused' };
    if (proceededAnyway(pathway)) return { ok: false, error: 'Already proceeding' };
    event = { type: 'override', date: i.onDate, phase, note: 'Proceeded past a paused hurdle' };
  } else if (i.kind === 'step_back') {
    const to = i.toPhase ?? ((phase - 1) as PhaseNumber);
    const floor = pathway.kind === 'nonop' ? 1 : 0;
    if (!(to >= floor && to < phase)) return { ok: false, error: 'Step back to an earlier phase' };
    nextPhase = to;
    event = { type: 'step_back', date: i.onDate, phase: to, note: `Stepped back from phase ${phase}` };
  } else {
    const to = i.toPhase ?? ((phase + 1) as PhaseNumber);
    // Phase 5 (Prevention) is reached only through the clearance record (Step 3), never a plain move.
    if (!(to > phase && to <= 4)) return { ok: false, error: to === 5 ? 'Phase 5 needs a clearance record' : 'Move to a later phase' };
    nextPhase = to;
    note = i.note?.trim() || undefined;
    event = { type: 'phase_confirmed', date: i.onDate, phase: to };
  }

  const snap: ConfirmationSnapshot = {
    ...confirmationSnapshot({
      kind: i.kind,
      phase,
      ...(nextPhase !== phase ? { toPhase: nextPhase } : {}),
      results: i.results,
      thresholdVersion: pathway.templateVersion,
      lsiTarget: i.lsiTarget ?? pathway.lsiTarget,
      by: i.by,
      at: i.at,
      ...(note ? { reason: note } : {}),
    }),
    ...(reasonCode ? { reasonCode } : {}),
    ...(i.kind === 'manual_tick' && i.gateId ? { gateId: i.gateId } : {}),
  };
  return {
    ok: true,
    pathway: {
      ...pathway,
      phase: nextPhase,
      // Surgery done: the pathway is running, so reminders and the clearance work from here on.
      ...(phase === 0 && nextPhase >= 1 && pathway.status === 'planned_surgery' ? { status: 'active' as const } : {}),
      events: [...(pathway.events ?? []), event],
      confirmations: [...(pathway.confirmations ?? []), snap],
    },
  };
}

// ---------- moving on ----------

const CLOSED: readonly PathwayRecord['status'][] = ['discharged', 'cleared', 'referred_back'];

/** Phases 0 to 3 of a pathway still running can move on; phase 4 ends with the return-to-sport decision instead. */
export function canMoveOn(p: Pick<PathwayRecord, 'phase' | 'status'>): boolean {
  return p.phase < 4 && !CLOSED.includes(p.status);
}

/** The goals that decide moving on and are not met (pre-op targets never do). */
export function openGoals(results: readonly GateResult[]): GateResult[] {
  return results.filter((r) => r.blocking && r.status !== 'met');
}

export interface MoveOnInput {
  results: readonly GateResult[];
  /** Needed when a goal is not met. */
  reasonCode?: string;
  note?: string;
  by: string;
  at: string;
  onDate: string;
}

/** Move to the next phase. With a goal still open it needs one reason, saved with what still needs work. */
export function moveOn(pathway: PathwayRecord, i: MoveOnInput): ConfirmResult {
  if (!canMoveOn(pathway)) return { ok: false, error: 'This pathway cannot move on from here' };
  const open = openGoals(i.results);
  if (open.length > 0) {
    const err = reasonError('move_anyway', i.reasonCode, i.note);
    if (err) return { ok: false, error: err };
  }
  const { reasonCode, note, ...rest } = i;
  const r = applyConfirmation(pathway, { ...rest, kind: 'phase_change', ...(open.length && note ? { note } : {}) });
  if (!r.ok) return r;
  const confirmations = [...r.pathway.confirmations!];
  const snap = confirmations.pop()!;
  confirmations.push({
    ...snap,
    ...(open.length && reasonCode ? { reasonCode } : {}),
    ...(r.pathway.status !== pathway.status ? { fromStatus: pathway.status } : {}),
  });
  const events = [...r.pathway.events!];
  if (open.length) events.push({ ...events.pop()!, note: moveNote(confirmations.at(-1)!) });
  return { ok: true, pathway: { ...r.pathway, events, confirmations } };
}

/** "Moved on anyway: surgeon agreed. Still to work on: knee flexion, quad lag" (null when every goal was met). */
export function moveNote(c: ConfirmationSnapshot): string {
  const why = c.reasonCode === 'other' ? c.reason : reasonLabel('move_anyway', c.reasonCode);
  const left = c.gates.filter((g) => g.status !== 'met').map((g) => g.label).join(', ');
  return `Moved on anyway: ${(why ?? 'no reason saved').toLowerCase()}. Still to work on: ${left}`;
}

/**
 * The move made in this note, if it is the last thing confirmed: a phase change whose time stamp no other note of the
 * episode holds. It is the one that can be undone, and a note offers no second move after it.
 */
export function moveMadeHere(
  p: Pick<PathwayRecord, 'confirmations'> | undefined, otherNotes: readonly { assessmentPayload: Record<string, unknown> | null }[],
): ConfirmationSnapshot | null {
  const last = p?.confirmations?.at(-1);
  if (!last || last.kind !== 'phase_change') return null;
  return heldElsewhere(last.at, otherNotes) ? null : last;
}

/** True when another note's copy of the pathway already holds the confirmation made at this time. */
export function heldElsewhere(at: string, notes: readonly { assessmentPayload: Record<string, unknown> | null }[]): boolean {
  return notes.some((n) => ((n.assessmentPayload?.pathway as PathwayRecord | undefined)?.confirmations ?? []).some((c) => c.at === at));
}

/** Take back the last move: the phase, the status, the snapshot and its timeline event. Anything confirmed since blocks it. */
export function undoMove(p: PathwayRecord): PathwayRecord {
  const last = p.confirmations?.at(-1);
  if (!last || last.kind !== 'phase_change' || last.toPhase !== p.phase) return p;
  const events = [...(p.events ?? [])];
  const i = events.map((e) => e.type === 'phase_confirmed' && e.phase === last.toPhase).lastIndexOf(true);
  if (i >= 0) events.splice(i, 1);
  const confirmations = p.confirmations!.slice(0, -1);
  const { confirmations: _all, ...rest } = p;
  void _all;
  return {
    ...rest, phase: last.phase, events,
    ...(last.fromStatus ? { status: last.fromStatus } : {}),
    ...(confirmations.length ? { confirmations } : {}),
  };
}
