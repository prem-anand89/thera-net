/**
 * The return-to-sport clearance record (sports spec 6.10): cleared / cleared with limits / not yet, the level (return
 * to participation, sport or performance), the limits, a review date, who confirmed and when. Recording a clearance is
 * the only way into phase 5 (Prevention) and the only way the status becomes "cleared"; "not yet" keeps the athlete in
 * phase 4. A snapshot of the gates is saved with it (spec 6.12). Pure: the caller passes the clock and the user.
 */
import { formatDateDMY } from '../fiscalYear';
import { confirmationSnapshot, type GateResult } from './gates';
import type { PathwayRecord } from './pathway';
import type { ClearanceLevel, ClearanceOutcome, ClearanceRecord } from './types';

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

function summary(r: ClearanceRecord): string {
  const parts = [clearanceOutcomeLabel(r.outcome)];
  if (r.level) parts.push(clearanceLevelLabel(r.level).toLowerCase());
  if (r.limits) parts.push(`limits: ${r.limits}`);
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

  const record: ClearanceRecord = {
    outcome: i.outcome,
    ...(cleared && i.level ? { level: i.level } : {}),
    ...(i.outcome === 'cleared_with_limits' && limits ? { limits } : {}),
    ...(i.reviewOn ? { reviewOn: i.reviewOn } : {}),
    ...(note ? { note } : {}),
    date: editing && pathway.clearance ? pathway.clearance.date : i.onDate,
    by: i.by,
    at: i.at,
  };
  const snap = confirmationSnapshot({
    kind: 'clearance',
    phase: pathway.phase,
    ...(cleared && !editing ? { toPhase: 5 as const } : {}),
    results: i.results,
    thresholdVersion: pathway.templateVersion,
    lsiTarget: pathway.lsiTarget,
    by: i.by,
    at: i.at,
    ...(note ? { reason: note } : limits ? { reason: limits } : {}),
  });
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
