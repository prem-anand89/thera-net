/**
 * Record a re-injury (owner, 2026-12-22): one action that closes the old clearance and says where rehab starts again.
 * - Same knee, no new surgery: the pathway goes on, active, in the phase the physio picks.
 * - New surgery on the same knee (a re-tear), or the other knee: the old pathway is closed and kept inside the new one.
 * Nothing is deleted: a closed clearance moves to `previousClearances`, a closed pathway to `previousPathways`. Results from
 * before the re-injury stop meeting criteria (see `resultsFloor`) but stay in the trends and the healthy baseline. Pure.
 */
import { formatDateDMY } from '../fiscalYear';
import { ACL_TEMPLATE_V1 } from './aclTemplate';
import { isCleared } from './clearance';
import { confirmationSnapshot, type GateResult } from './gates';
import type { PathwayRecord } from './pathway';
import { parseSurgeryDate } from './time';
import type { PathwayEvent, PhaseNumber, Side } from './types';

export interface ReinjuryInput {
  /** Date of the re-injury (YYYY-MM-DD). */
  date: string;
  side: Side;
  /** What happened, in a few words. */
  what: string;
  newSurgery: boolean;
  /** Where rehab starts again; needed only for the same knee without new surgery. */
  restartPhase?: PhaseNumber;
  /** The current phase's gate results, for the snapshot. */
  results: readonly GateResult[];
  by: string;
  /** ISO timestamp. */
  at: string;
  /** Clinic date of the note. */
  onDate: string;
}

export type ReinjuryResult = { ok: true; pathway: PathwayRecord } | { ok: false; error: string };

/** Offered once rehab has begun: not while the first surgery is still ahead. */
export function canRecordReinjury(p: Pick<PathwayRecord, 'phase' | 'status'> | undefined): boolean {
  return Boolean(p && p.phase >= 1 && p.status !== 'planned_surgery');
}

/** Phases rehab can start again from: any rehab phase after a clearance, else the current one or earlier. */
export function restartPhases(p: Pick<PathwayRecord, 'phase'>): PhaseNumber[] {
  return ([1, 2, 3, 4] as PhaseNumber[]).filter((n) => n <= p.phase);
}

/** True when the re-injury ends this pathway and starts another (new surgery, or the other knee). */
export function startsNewPathway(p: Pick<PathwayRecord, 'side'>, i: Pick<ReinjuryInput, 'side' | 'newSurgery'>): boolean {
  return i.newSurgery || i.side !== p.side;
}

function closeClearance(p: PathwayRecord, date: string, reason: string): PathwayRecord {
  const { clearance, ...rest } = p;
  if (!clearance) return p;
  return { ...rest, previousClearances: [...(p.previousClearances ?? []), { ...clearance, closedOn: date, closedReason: reason }] };
}

export function recordReinjury(p: PathwayRecord, i: ReinjuryInput): ReinjuryResult {
  if (!canRecordReinjury(p)) return { ok: false, error: 'Rehab has not started on this pathway' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.date) || !parseSurgeryDate(i.date)) return { ok: false, error: 'Enter the date of the re-injury' };
  if (i.date > i.onDate) return { ok: false, error: 'The re-injury cannot be in the future' };
  const surgery = p.surgeryDate;
  if (surgery && i.date.slice(0, surgery.length) < surgery) return { ok: false, error: 'That is before the surgery date' };
  const last = lastReinjury(p);
  if (last && i.date < last.date) return { ok: false, error: `That is before the re-injury already recorded on ${formatDateDMY(last.date)}` };
  const what = i.what.trim();
  if (!what) return { ok: false, error: 'Say what happened in a few words' };

  const fresh = startsNewPathway(p, i);
  const restart = i.restartPhase;
  if (!fresh && (restart === undefined || !restartPhases(p).includes(restart))) return { ok: false, error: 'Pick the phase to start again from' };

  const phase: PhaseNumber = fresh ? (i.newSurgery ? 0 : 1) : restart!;
  const event: PathwayEvent = { type: 'reinjury', date: i.date, phase, note: what };
  const snap = confirmationSnapshot({
    kind: 'reinjury', phase: p.phase, ...(phase !== p.phase && !fresh ? { toPhase: phase } : {}), results: i.results,
    thresholdVersion: p.templateVersion, lsiTarget: p.lsiTarget, by: i.by, at: i.at, reason: what,
  });
  const closed = closeClearance(p, i.date, `Re-injury: ${what}`);
  const { dischargeReason: _left, ...open } = closed;
  void _left;

  if (!fresh) {
    return {
      ok: true,
      pathway: {
        ...open, status: 'active', phase,
        events: [...(p.events ?? []), event],
        confirmations: [...(p.confirmations ?? []), snap],
      },
    };
  }

  const { previousPathways, ...old } = open;
  const oldRecord: PathwayRecord = {
    ...old, status: 'reinjury',
    events: [...(p.events ?? []), { type: 'reinjury', date: i.date, note: what }],
    confirmations: [...(p.confirmations ?? []), snap],
  };
  return {
    ok: true,
    pathway: {
      // A repeat reconstruction of the same knee is a revision; the other knee, or a knee never operated on, is a first one.
      kind: !i.newSurgery ? 'nonop' : i.side === p.side && p.kind !== 'nonop' ? 'revision' : 'aclr',
      status: i.newSurgery ? 'planned_surgery' : 'active',
      side: i.side,
      injuryDate: i.date,
      ...(p.lsiTarget ? { lsiTarget: p.lsiTarget } : {}),
      phase,
      templateVersion: ACL_TEMPLATE_V1,
      attachedAt: i.at,
      milestones: [],
      events: [event],
      previousPathways: [...(previousPathways ?? []), oldRecord],
    },
  };
}

/** The latest re-injury recorded on this pathway. */
export function lastReinjury(p: Pick<PathwayRecord, 'events'> | undefined): PathwayEvent | undefined {
  return (p?.events ?? []).filter((e) => e.type === 'reinjury').sort((a, b) => a.date.localeCompare(b.date)).at(-1);
}

/**
 * "Re-injury on 03/12/26, previously cleared 01/10/26", until the athlete is cleared again; null without a re-injury.
 * `fmt` lets the printed report use its own date style.
 */
export function reinjuryLine(p: PathwayRecord | undefined, fmt: (iso: string) => string = formatDateDMY): string | null {
  const e = lastReinjury(p);
  if (!p || !e || isCleared(p)) return null;
  const before = [...(p.previousClearances ?? []), ...(p.previousPathways ?? []).flatMap((x) => x.previousClearances ?? [])]
    .filter((c) => c.outcome !== 'not_yet' && c.closedOn === e.date).at(-1);
  return `Re-injury on ${fmt(e.date)}${before ? `, previously cleared ${fmt(before.date)}` : ''}`;
}
