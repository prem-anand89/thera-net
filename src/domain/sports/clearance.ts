/**
 * The return-to-sport clearance record (sports spec 6.10): cleared / cleared with limits / not yet, the level (return
 * to participation, sport or performance), the limits, a review date, who confirmed and when. Recording a clearance is
 * the only way into phase 5 (Prevention) and the only way the status becomes "cleared"; "not yet" keeps the athlete in
 * phase 4. A snapshot of the gates is saved with it (spec 6.12). Clearing with goals not met needs a reason, as moving on
 * does, and a clearance can be taken back in the note that made it. Pure: the caller passes the clock and the user.
 */
import { formatDateDMY } from '../fiscalYear';
import { CONFIGS } from './aclTemplate';
import { confirmationSnapshot, type GateResult } from './gates';
import { heldElsewhere, openGoals, OVERRIDE_REASONS, reasonError, reasonLabel, type ReasonChip } from './overrides';
import type { PathwayRecord } from './pathway';
import { weeksSinceSurgery } from './time';
import type { ClearanceLevel, ClearanceOutcome, ClearanceRecord, ConfirmationSnapshot } from './types';

export const CLEARANCE_OUTCOMES: readonly { outcome: ClearanceOutcome; label: string }[] = [
  { outcome: 'cleared', label: 'Cleared' },
  { outcome: 'cleared_with_limits', label: 'Cleared with limits' },
  { outcome: 'not_yet', label: 'Not yet' },
];
export const CLEARANCE_LEVELS: readonly { level: ClearanceLevel; label: string }[] = [
  { level: 'participation', label: 'Return to participation' },
  { level: 'sport', label: 'Return to sport' },
  { level: 'performance', label: 'Return to performance' },
];

export const clearanceOutcomeLabel = (o: ClearanceOutcome): string => CLEARANCE_OUTCOMES.find((x) => x.outcome === o)!.label;
export const clearanceLevelLabel = (l: ClearanceLevel): string => CLEARANCE_LEVELS.find((x) => x.level === l)!.label;

export interface ClearanceInput {
  outcome: ClearanceOutcome;
  level?: ClearanceLevel;
  limits?: string;
  reviewOn?: string;
  note?: string;
  /** Needed to clear with goals not met (one of `CLEAR_ANYWAY_REASONS`; "other" needs `reason`). */
  reasonCode?: string;
  reason?: string;
  /** Needed to clear for sport or performance before the usual earliest time (one of `EARLY_REASONS`; "other" needs `earlyReason`). */
  earlyCode?: string;
  earlyReason?: string;
  /** The current phase's gate results (from `usePathwayStatus`). */
  results: readonly GateResult[];
  by: string;
  /** ISO timestamp. */
  at: string;
  /** Clinic date. */
  onDate: string;
}

export type ClearanceResult = { ok: true; pathway: PathwayRecord } | { ok: false; error: string };

/** A clearance can be recorded in phase 4 of an active pathway; once cleared, it can be edited (limits, level, review date). */
export function canRecordClearance(p: Pick<PathwayRecord, 'phase' | 'status' | 'kind'> | undefined): boolean {
  if (!p) return false;
  if (p.status === 'cleared') return true;
  return p.status === 'active' && p.phase === 4;
}

/** Whether the pathway is cleared (a "not yet" is not). */
export function isCleared(p: Pick<PathwayRecord, 'status' | 'clearance'> | undefined): boolean {
  return p?.status === 'cleared' && !!p.clearance && p.clearance.outcome !== 'not_yet';
}

/** The reasons offered for clearing with goals not met: the same ones as for moving on with goals not met. */
export const CLEAR_ANYWAY_REASONS = OVERRIDE_REASONS.move_anyway;

/** Why an athlete is cleared before the usual earliest time. Its own list: the goal reasons ("No device") do not fit a date. */
export const EARLY_REASONS: readonly ReasonChip[] = [
  { code: 'surgeon_agreed', label: 'Surgeon agreed' },
  { code: 'risk_explained', label: 'Athlete knows the higher risk and chooses to return' },
  { code: 'low_risk_sport', label: 'Sport puts little load on the knee' },
  { code: 'other', label: 'Other (say why)' },
];

export interface ClearanceTime {
  /** Months since surgery on the day; null when no surgery date is recorded or there was no surgery. */
  months: number | null;
  approximate: boolean;
  /** The usual earliest time for this pathway; null without surgery. */
  floorMonths: number | null;
  /** Before that time. False when the time is not known: then nothing is asked. */
  early: boolean;
}

/** Time since surgery against the pathway's usual earliest time (`CONFIGS`). Informs and asks why; never blocks. */
export function clearanceTime(p: Pick<PathwayRecord, 'kind' | 'surgeryDate'>, onDate: string): ClearanceTime {
  const { floorMonths } = CONFIGS[p.kind];
  const since = floorMonths === null ? null : weeksSinceSurgery(p.surgeryDate, onDate);
  const months = since ? since.months : null;
  return { months, approximate: since?.approximate ?? false, floorMonths, early: floorMonths !== null && months !== null && months < floorMonths };
}

/** Return to participation shows the time only; sport and performance also ask why when it is early. */
export const asksEarlyReason = (t: ClearanceTime, level: ClearanceLevel | undefined): boolean =>
  t.early && (level === 'sport' || level === 'performance');

/** "7.5 months after surgery, before the usual 9 (surgeon agreed)"; null when the decision was not early. */
export function clearedEarly(r: Pick<ClearanceRecord, 'early'>): string | null {
  const e = r.early;
  if (!e) return null;
  const why = e.reasonCode === 'other' ? e.reason : EARLY_REASONS.find((x) => x.code === e.reasonCode)?.label.toLowerCase();
  return `${e.months} months after surgery, before the usual ${e.floorMonths}${why ? ` (${why})` : ''}`;
}

/** "11 goals not met (surgeon agreed)"; null when every goal was met, or on a decision from before this was asked. */
export function clearedWithGoalsOpen(r: Pick<ClearanceRecord, 'goalsOpen' | 'reasonCode' | 'reason'>): string | null {
  if (!r.goalsOpen) return null;
  const why = r.reasonCode === 'other' ? r.reason : reasonLabel('move_anyway', r.reasonCode)?.toLowerCase();
  return `${r.goalsOpen} goal${r.goalsOpen === 1 ? '' : 's'} not met${why ? ` (${why})` : ''}`;
}

function summary(r: ClearanceRecord): string {
  const parts = [clearanceOutcomeLabel(r.outcome)];
  if (r.level) parts.push(clearanceLevelLabel(r.level).toLowerCase());
  if (r.limits) parts.push(`limits: ${r.limits}`);
  const open = clearedWithGoalsOpen(r);
  if (open) parts.push(open);
  const early = clearedEarly(r);
  if (early) parts.push(early);
  return parts.join(' · ');
}

/**
 * Records the decision. Validates it, saves a gate snapshot, and (for a clearance) moves to phase 5 with the status
 * "cleared". Editing an existing clearance replaces the record and keeps phase 5. Nothing is saved on an error.
 */
export function recordClearance(pathway: PathwayRecord, i: ClearanceInput): ClearanceResult {
  if (!canRecordClearance(pathway)) return { ok: false, error: 'A clearance is recorded in phase 4' };
  const editing = pathway.status === 'cleared';
  if (editing && i.outcome === 'not_yet') return { ok: false, error: 'Already cleared; edit the limits or record a re-injury instead' };
  const cleared = i.outcome !== 'not_yet';
  if (cleared && !i.level) return { ok: false, error: 'Pick the level' };
  const limits = i.limits?.trim();
  if (i.outcome === 'cleared_with_limits' && !limits) return { ok: false, error: 'Say what the limits are' };
  const note = i.note?.trim();
  if (i.outcome === 'not_yet' && !note && !i.reviewOn) return { ok: false, error: 'Say when to test again, or the next step' };
  if (i.reviewOn) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(i.reviewOn)) return { ok: false, error: 'Enter a valid review date' };
    if (i.reviewOn < i.onDate) return { ok: false, error: 'The review date cannot be in the past' };
  }
  // The goals are phase 4's: an edit in phase 5 keeps what was said when the athlete was cleared.
  const open = cleared && !editing ? openGoals(i.results).length : 0;
  if (open > 0) {
    const err = reasonError('move_anyway', i.reasonCode, i.reason);
    if (err) return { ok: false, error: err };
  }
  const before = pathway.clearance;
  // The time: a reason given for sport or performance stays with an edit; a level raised to one of them while still early asks.
  const time = clearanceTime(pathway, i.onDate);
  const kept = editing && i.level !== 'participation' ? before?.early : undefined;
  let early = kept;
  if (cleared && !kept && asksEarlyReason(time, i.level)) {
    if (!EARLY_REASONS.some((r) => r.code === i.earlyCode)) return { ok: false, error: 'Say why it is before the usual time' };
    const words = i.earlyReason?.trim();
    if (i.earlyCode === 'other' && !words) return { ok: false, error: 'Say why it is before the usual time, in a few words' };
    early = { months: time.months!, floorMonths: time.floorMonths!, reasonCode: i.earlyCode!, ...(i.earlyCode === 'other' ? { reason: words! } : {}) };
  }
  const why = open > 0
    ? { goalsOpen: open, reasonCode: i.reasonCode!, ...(i.reasonCode === 'other' ? { reason: i.reason!.trim() } : {}) }
    : editing && before?.goalsOpen
      ? { goalsOpen: before.goalsOpen, ...(before.reasonCode ? { reasonCode: before.reasonCode } : {}), ...(before.reason ? { reason: before.reason } : {}) }
      : {};

  const record: ClearanceRecord = {
    outcome: i.outcome,
    ...(cleared && i.level ? { level: i.level } : {}),
    ...(i.outcome === 'cleared_with_limits' && limits ? { limits } : {}),
    ...(i.reviewOn ? { reviewOn: i.reviewOn } : {}),
    ...(note ? { note } : {}),
    ...why,
    ...(cleared && early ? { early } : {}),
    date: editing && pathway.clearance ? pathway.clearance.date : i.onDate,
    by: i.by,
    at: i.at,
  };
  const snapReason = open > 0 && i.reasonCode === 'other' ? i.reason!.trim() : note || limits;
  const snap: ConfirmationSnapshot = {
    ...confirmationSnapshot({
      kind: 'clearance',
      phase: pathway.phase,
      ...(cleared && !editing ? { toPhase: 5 as const } : {}),
      results: i.results,
      thresholdVersion: pathway.templateVersion,
      lsiTarget: pathway.lsiTarget,
      by: i.by,
      at: i.at,
      ...(snapReason ? { reason: snapReason } : {}),
    }),
    ...(open > 0 ? { reasonCode: i.reasonCode! } : {}),
    ...(cleared && !editing && before ? { fromClearance: before } : {}),
  };
  const event = cleared
    ? { type: 'clearance' as const, date: i.onDate, phase: 5 as const, note: editing ? `Clearance updated: ${summary(record)}` : summary(record) }
    : { type: 'status_change' as const, date: i.onDate, phase: 4 as const, note: `Return to sport: not yet (${[i.reviewOn ? `test again ${formatDateDMY(i.reviewOn)}` : null, note].filter(Boolean).join('; ')})` };
  return {
    ok: true,
    pathway: {
      ...pathway,
      ...(cleared ? { status: 'cleared' as const, phase: 5 as const } : {}),
      clearance: record,
      events: [...(pathway.events ?? []), event],
      confirmations: [...(pathway.confirmations ?? []), snap],
    },
  };
}

/**
 * The clearance made in this note, if it still stands: where it sits among the confirmations. Edits made to it since (also
 * in this note) go back with it; a re-injury or any other step after it, or another note that already holds it, does not
 * allow taking it back.
 */
function clearanceMadeHere(p: PathwayRecord | undefined, otherNotes: Parameters<typeof heldElsewhere>[1]): number {
  if (!p || p.status !== 'cleared' || p.phase !== 5) return -1;
  const all = p.confirmations ?? [];
  const at = all.map((c) => c.kind === 'clearance' && c.toPhase === 5).lastIndexOf(true);
  if (at < 0 || all.slice(at).some((c) => c.kind !== 'clearance') || heldElsewhere(all[at]!.at, otherNotes)) return -1;
  return at;
}

export const canUndoClearance = (p: PathwayRecord | undefined, otherNotes: Parameters<typeof heldElsewhere>[1]): boolean =>
  clearanceMadeHere(p, otherNotes) >= 0;

/** Take back a clearance made in this note: phase 4, active, the decision before it, and nothing of it on the timeline. */
export function undoClearance(p: PathwayRecord, otherNotes: Parameters<typeof heldElsewhere>[1]): PathwayRecord {
  const at = clearanceMadeHere(p, otherNotes);
  if (at < 0) return p;
  const removed = p.confirmations!.slice(at);
  const confirmations = p.confirmations!.slice(0, at);
  const events = [...(p.events ?? [])];
  for (let n = removed.length; n > 0; n -= 1) {
    const e = events.map((x) => x.type === 'clearance').lastIndexOf(true);
    if (e >= 0) events.splice(e, 1);
  }
  const { confirmations: _all, clearance: _made, ...rest } = p;
  void [_all, _made];
  return {
    ...rest,
    status: 'active',
    phase: removed[0]!.phase,
    events,
    ...(removed[0]!.fromClearance ? { clearance: removed[0]!.fromClearance } : {}),
    ...(confirmations.length ? { confirmations } : {}),
  };
}
