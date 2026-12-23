/**
 * The pathway record stored in the assessment payload (spec 6.1) and small pure helpers around it.
 * Additive and optional on the payload (`payload.pathway`): old notes load unchanged.
 * Dates are clinic dates (YYYY-MM-DD); callers pass "today" from the clinic's time zone.
 */
import { parseSurgeryDate, weeksSinceSurgery } from './time';
import type { DischargeReason, Pathway, PathwayKind, PathwayStatus, PhaseNumber } from './types';

/** What the attach sheet writes. `milestones` and `events` are filled in by later steps. */
export type PathwayRecord = Omit<Pathway, 'milestones' | 'events'> & {
  milestones?: Pathway['milestones'];
  events?: Pathway['events'];
  /** Earlier pathways closed by a re-injury (a re-tear with new surgery, or the other knee), oldest first; kept whole. */
  previousPathways?: PathwayRecord[];
  /** ISO timestamp (or clinic date) when the pathway was attached to this episode. */
  attachedAt: string;
};

/**
 * Typical first week of each rehab phase, mirroring the `typical` wording in aclTemplate.ts
 * (Recovery from week 0, Strength about week 3, Running about month 3, Return to sport about month 9).
 * Used only to SUGGEST a starting phase; the physio always confirms (criteria decide, never dates).
 * Phase 5 (Prevention) is never suggested.
 */
export const TYPICAL_PHASE_START_WEEKS: readonly { phase: PhaseNumber; fromWeek: number }[] = [
  { phase: 1, fromWeek: 0 },
  { phase: 2, fromWeek: 3 },
  { phase: 3, fromWeek: 13 },
  { phase: 4, fromWeek: 39 },
];

function monthOf(iso: string): string {
  return iso.slice(0, 7);
}

/** True when surgery is still ahead. A month-only date is "ahead" only when the month itself is later than today's. */
function surgeryIsAhead(surgeryDate: string | undefined | null, today: string): boolean | null {
  const parsed = parseSurgeryDate(surgeryDate);
  if (!parsed) return null;
  if (parsed.approximate) return monthOf(parsed.date) > monthOf(today);
  return parsed.date > today;
}

/**
 * Suggested starting phase. Pre-op (0) when surgery is planned or the date is in the future; otherwise from
 * weeks since surgery using the template's typical timings. Non-operative or no usable date: phase 1.
 * A suggestion only, never a rule.
 */
export function suggestedStartPhase(
  surgeryDate: string | undefined | null,
  kind: PathwayKind,
  today: string,
): PhaseNumber {
  if (kind === 'nonop') return 1;
  const ahead = surgeryIsAhead(surgeryDate, today);
  if (ahead === null) return 0;
  if (ahead) return 0;
  const weeks = weeksSinceSurgery(surgeryDate, today)?.weeks ?? 0;
  let phase: PhaseNumber = 1;
  for (const p of TYPICAL_PHASE_START_WEEKS) if (weeks >= p.fromWeek) phase = p.phase;
  return phase;
}

/**
 * Default status for the attach sheet: non-operative is active; a future (or missing) surgery date is
 * planned surgery (unless the note shows past surgery with no usable date, then post-op); a past date is active (post-op).
 */
export function defaultStatus(
  surgeryDate: string | undefined | null,
  kind: PathwayKind,
  today: string,
  /** The note shows surgery already happened (a History row or the complaint's post-surgical block) but gives no usable date. */
  postOpEvidence = false,
): PathwayStatus {
  if (kind === 'nonop') return 'active';
  const ahead = surgeryIsAhead(surgeryDate, today);
  if (ahead === null) return postOpEvidence ? 'active' : 'planned_surgery';
  return ahead ? 'planned_surgery' : 'active';
}

/** Statuses the physio can set by hand. "Cleared" comes only from the clearance record, a re-injury only from "Record re-injury". */
export const MANUAL_STATUSES: readonly { status: PathwayStatus; label: string }[] = [
  { status: 'active', label: 'Active' },
  { status: 'paused', label: 'Paused' },
  { status: 'referred_back', label: 'Referred back' },
  { status: 'discharged', label: 'Left before clearance' },
];

export const DISCHARGE_REASONS: readonly { reason: DischargeReason; label: string }[] = [
  { reason: 'moved', label: 'Moved away' },
  { reason: 'cost', label: 'Cost' },
  { reason: 'stopped_attending', label: 'Stopped attending' },
  { reason: 'other', label: 'Other' },
];

const STATUS_LABEL: Record<PathwayStatus, string> = {
  planned_surgery: 'Planned surgery', active: 'Active', paused: 'Paused', cleared: 'Cleared',
  discharged: 'Left before clearance', reinjury: 'Re-injury', referred_back: 'Referred back',
};

export const statusLabel = (s: PathwayStatus): string => STATUS_LABEL[s];

/** Change the status and note it on the timeline. "Left before clearance" needs a reason; other statuses drop any old one. */
export function setPathwayStatus(
  pathway: PathwayRecord,
  status: PathwayStatus,
  onDate: string,
  dischargeReason?: DischargeReason,
): { ok: true; pathway: PathwayRecord } | { ok: false; error: string } {
  if (status === 'discharged' && !dischargeReason) return { ok: false, error: 'Pick why they left' };
  if (status === pathway.status) {
    // Same status: only a new leaving reason is saved, and no second timeline event.
    return status === 'discharged' && dischargeReason !== pathway.dischargeReason
      ? { ok: true, pathway: { ...pathway, dischargeReason } }
      : { ok: true, pathway };
  }
  const { dischargeReason: _old, ...rest } = pathway;
  void _old;
  const label = STATUS_LABEL[status];
  return {
    ok: true,
    pathway: {
      ...rest,
      status,
      ...(status === 'discharged' && dischargeReason ? { dischargeReason } : {}),
      events: [...(pathway.events ?? []), { type: 'status_change', date: onDate, phase: pathway.phase, note: label }],
    },
  };
}
