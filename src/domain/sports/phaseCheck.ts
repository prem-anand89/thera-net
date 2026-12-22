/**
 * Phase check (sports spec 6.7): a quick re-assessment, and the only place a phase is confirmed forward.
 * Stored on the note as `phaseCheck` (additive, optional, no migration). Starting one marks a carried Chief complaint and
 * History "Still the same" in one go; red flags are never carried, so they stay fresh. Pure.
 */
import type { AssessmentPayloadV14 } from '../assessment/payload';
import type { PathwayStatus, PhaseNumber } from './types';

export interface PhaseCheck {
  /** The phase the pathway was in when the check began. */
  phase: PhaseNumber;
  /** Clinic date, YYYY-MM-DD. */
  startedOn: string;
  by: string;
  /** Carried sections this check marked "Still the same" (put back if the check is cancelled). */
  marked?: ('chiefComplaint' | 'history')[];
  /** How many confirmation snapshots the pathway held when the check began; any new one ends the chance to cancel. */
  confirmationsAtStart?: number;
}

/** A check is offered while the athlete is still in the pathway and a phase has something to check (not Prevention). */
export function canStartPhaseCheck(payload: Pick<AssessmentPayloadV14, 'pathway' | 'phaseCheck'>): boolean {
  const p = payload.pathway;
  if (!p || payload.phaseCheck) return false;
  const closed: PathwayStatus[] = ['discharged', 'cleared', 'referred_back'];
  return !closed.includes(p.status) && p.phase <= 4;
}

/** Begin a phase check on this note. No-op without a pathway or when one has already begun. */
export function startPhaseCheck(payload: AssessmentPayloadV14, onDate: string, by: string): AssessmentPayloadV14 {
  if (!canStartPhaseCheck(payload)) return payload;
  const cc = payload.chiefComplaintCarried;
  const hi = payload.historyCarried;
  const marked: NonNullable<PhaseCheck['marked']> = [
    ...(cc && !cc.confirmed ? ['chiefComplaint' as const] : []),
    ...(hi && !hi.confirmed ? ['history' as const] : []),
  ];
  return {
    ...payload,
    phaseCheck: {
      phase: payload.pathway!.phase, startedOn: onDate, by,
      ...(marked.length ? { marked } : {}),
      confirmationsAtStart: payload.pathway!.confirmations?.length ?? 0,
    },
    ...(cc ? { chiefComplaintCarried: { ...cc, confirmed: true } } : {}),
    ...(hi ? { historyCarried: { ...hi, confirmed: true } } : {}),
  };
}

/** A check can be cancelled (a mistaken tap) until something has been confirmed in it. */
export function canCancelPhaseCheck(payload: Pick<AssessmentPayloadV14, 'pathway' | 'phaseCheck'>): boolean {
  const c = payload.phaseCheck;
  if (!c) return false;
  return (payload.pathway?.confirmations?.length ?? 0) <= (c.confirmationsAtStart ?? 0);
}

/** Undo a check begun by mistake: removes it and puts back the "Still the same" marks it made. */
export function cancelPhaseCheck(payload: AssessmentPayloadV14): AssessmentPayloadV14 {
  if (!canCancelPhaseCheck(payload)) return payload;
  const { phaseCheck, ...rest } = payload;
  const marked = phaseCheck!.marked ?? [];
  return {
    ...rest,
    ...(marked.includes('chiefComplaint') && rest.chiefComplaintCarried ? { chiefComplaintCarried: { ...rest.chiefComplaintCarried, confirmed: false } } : {}),
    ...(marked.includes('history') && rest.historyCarried ? { historyCarried: { ...rest.historyCarried, confirmed: false } } : {}),
  };
}

/** One forward move per check: the advance is offered only while the pathway is still in the phase the check began in. */
export function checkCanMoveForward(payload: Pick<AssessmentPayloadV14, 'pathway' | 'phaseCheck'>): boolean {
  return Boolean(payload.phaseCheck && payload.pathway && payload.pathway.phase === payload.phaseCheck.phase);
}
