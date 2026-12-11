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
  return {
    ...payload,
    phaseCheck: { phase: payload.pathway!.phase, startedOn: onDate, by },
    ...(payload.chiefComplaintCarried ? { chiefComplaintCarried: { ...payload.chiefComplaintCarried, confirmed: true } } : {}),
    ...(payload.historyCarried ? { historyCarried: { ...payload.historyCarried, confirmed: true } } : {}),
  };
}
