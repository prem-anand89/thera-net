/**
 * The pathway timeline and milestones (spec 6.8). Everything is derived from what is already stored (the pathway's
 * events, confirmations and milestones, and the questionnaire scores on the episode's notes); the only thing written
 * here is a milestone with its date. Pure.
 */
import { phaseDef } from './aclTemplate';
import { readingsOf, type EpisodeNote } from './episode';
import { daysBetween, EARLY_MILESTONES, parseSurgeryDate, weeksSinceSurgery } from './time';
import type { MilestoneKind, PathwayEvent, PathwayKind, PathwayMilestone, PhaseNumber } from './types';
import type { PathwayRecord } from './pathway';

export const MILESTONE_LABELS: Record<MilestoneKind, string> = {
  return_to_running: 'Return to running',
  return_to_training: 'Return to training',
  first_match: 'First match',
  return_to_performance: 'Return to performance',
};
export const MILESTONE_KINDS: readonly MilestoneKind[] = ['return_to_running', 'return_to_training', 'first_match', 'return_to_performance'];

export type TimelineKind = 'surgery' | 'phase' | 'step_back' | 'flare' | 'override' | 'status' | 'joined' | 'limit' | 'clearance' | 'reinjury' | 'milestone' | 'questionnaire';

export interface TimelineEntry {
  /** YYYY-MM-DD (a month-only surgery date sits on the 15th and is marked approximate). */
  date: string;
  kind: TimelineKind;
  label: string;
  detail?: string;
  /** Whole weeks since surgery (negative before it); null without a usable surgery date. */
  weeks: number | null;
  approximate?: boolean;
}

const ORDER: Record<TimelineKind, number> = {
  surgery: 0, joined: 1, phase: 2, step_back: 2, flare: 3, override: 3, status: 4, limit: 4, questionnaire: 5, milestone: 6, clearance: 7, reinjury: 7,
};

const SCORES: { id: string; name: string }[] = [
  { id: 'acl.rsi', name: 'ACL-RSI' },
  { id: 'tsk11', name: 'TSK-11' },
  { id: 'koos', name: 'KOOS' },
  { id: 'ikdc', name: 'IKDC' },
];

function eventEntry(kind: PathwayKind, e: PathwayEvent): { kind: TimelineKind; label: string; detail?: string } {
  const name = (p?: PhaseNumber) => (p === undefined ? '' : `phase ${p} · ${phaseDef(kind, p).name}`);
  switch (e.type) {
    case 'phase_confirmed': return { kind: 'phase', label: `Moved to ${name(e.phase)}`, ...(e.note ? { detail: e.note } : {}) };
    case 'step_back': return { kind: 'step_back', label: `Stepped back to ${name(e.phase)}`, ...(e.note ? { detail: e.note } : {}) };
    case 'flare': return { kind: 'flare', label: 'Flare', ...(e.note ? { detail: e.note } : {}) };
    case 'override': if (e.note?.startsWith('Ticked: ')) return { kind: 'override', label: 'Counted by hand', detail: e.note.slice('Ticked: '.length) };
      return { kind: 'override', label: 'Proceeded anyway', ...(e.note ? { detail: e.note } : {}) };
    case 'joined': return { kind: 'joined', label: `Joined at ${name(e.phase)}`, ...(e.note ? { detail: e.note } : {}) };
    case 'clearance': return { kind: 'clearance', label: 'Cleared for return to sport', ...(e.note ? { detail: e.note } : {}) };
    case 'reinjury': return { kind: 'reinjury', label: e.phase === undefined ? 'Re-injury' : `Re-injury: rehab from ${name(e.phase)}`, ...(e.note ? { detail: e.note } : {}) };
    case 'surgery': return { kind: 'surgery', label: 'Surgery', ...(e.note ? { detail: e.note } : {}) };
    case 'questionnaire': return { kind: 'questionnaire', label: e.note ?? 'Questionnaire' };
    case 'limit': return { kind: 'limit', label: e.note ?? 'Limit changed' };
    case 'status_change': return { kind: 'status', label: e.note ?? 'Status changed' };
  }
}

/** Everything that happened on the pathway, oldest first: surgery, phase moves, flares, overrides, status changes, questionnaires and milestones. */
export function buildTimeline(pathway: PathwayRecord, episode: readonly EpisodeNote[] = []): TimelineEntry[] {
  const weeksOf = (date: string) => weeksSinceSurgery(pathway.surgeryDate, date)?.weeks ?? null;
  const out: TimelineEntry[] = [];
  const sx = parseSurgeryDate(pathway.surgeryDate);
  if (sx) out.push({ date: sx.date, kind: 'surgery', label: 'Surgery', weeks: 0, ...(sx.approximate ? { approximate: true } : {}) });
  for (const e of pathway.events ?? []) {
    if (e.type === 'surgery' && sx) continue;
    const m = eventEntry(pathway.kind, e);
    out.push({ date: e.date, ...m, weeks: weeksOf(e.date) });
  }
  for (const m of pathway.milestones ?? []) {
    out.push({ date: m.date, kind: 'milestone', label: MILESTONE_LABELS[m.kind], ...(m.note ? { detail: m.note } : {}), weeks: weeksOf(m.date) });
  }
  const seen = new Set<string>();
  for (const q of SCORES) {
    for (const r of readingsOf(episode, q.id)) {
      if (typeof r.value !== 'number') continue;
      const k = `${q.id}|${r.date}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ date: r.date, kind: 'questionnaire', label: `${q.name} ${r.value}`, weeks: weeksOf(r.date) });
    }
  }
  return out
    .map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.date.localeCompare(b.e.date) || ORDER[a.e.kind] - ORDER[b.e.kind] || a.i - b.i)
    .map((x) => x.e);
}

export interface PhaseSpan {
  phase: PhaseNumber;
  from: string;
  to: string;
  days: number;
  /** Still going (the span ends today). */
  current?: boolean;
}

const ENDED = new Set(['cleared', 'discharged', 'referred_back']);

/**
 * Time in each phase, from the dated phase moves and step-backs. The first span starts at surgery (else the day the
 * athlete joined or the pathway was attached) in the phase the first move left; with no move there is one span in the
 * current phase. A finished pathway ends at its last dated event, not today. A step-back and a later return to the same
 * phase are separate spans; `daysByPhase` adds them up.
 */
export function timeInPhases(pathway: PathwayRecord, today: string): { spans: PhaseSpan[]; daysByPhase: Partial<Record<PhaseNumber, number>> } {
  const events = pathway.events ?? [];
  const lastReinjury = events.filter((e) => e.type === 'reinjury' && e.phase !== undefined).map((e) => e.date).sort().at(-1);
  const moves = events
    .map((e, i) => ({ e, i }))
    // A clearance opens phase 5; it needs its own span only when a re-injury later ended it.
    .filter((x) => x.e.type === 'phase_confirmed' || x.e.type === 'step_back' || (x.e.type === 'reinjury' && x.e.phase !== undefined)
      || (x.e.type === 'clearance' && !!lastReinjury && x.e.date <= lastReinjury))
    .sort((a, b) => a.e.date.localeCompare(b.e.date) || a.i - b.i)
    .map((x) => x.e);
  const firstFrom = (pathway.confirmations ?? []).find((c) => c.toPhase !== undefined && c.toPhase !== c.phase)?.phase;
  const joined = events.find((e) => e.type === 'joined');
  // A patient who joined mid-rehab is counted from the join date only (the time before it was at another clinic).
  const start = (joined?.date && /^\d{4}-\d{2}-\d{2}$/.test(joined.date) ? joined.date : undefined)
    ?? [parseSurgeryDate(pathway.surgeryDate)?.date, pathway.attachedAt?.slice(0, 10)]
      .filter((d): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort()[0] ?? today;
  const lastDated = events.map((e) => e.date).sort().at(-1);
  const end = ENDED.has(pathway.status) && lastDated && lastDated >= start ? lastDated : today;

  const spans: PhaseSpan[] = [];
  let phase: PhaseNumber = joined?.phase ?? (moves.length ? (firstFrom ?? ((moves[0]!.phase ?? pathway.phase) as PhaseNumber)) : pathway.phase);
  let from = start;
  const close = (to: string, next?: PhaseNumber) => {
    const days = Math.max(0, daysBetween(from, to) ?? 0);
    if (days > 0 || next === undefined) spans.push({ phase, from, to, days });
    if (next !== undefined) { phase = next; from = to; }
  };
  for (const m of moves) close(m.date < from ? from : m.date, m.phase ?? phase);
  const last = Math.max(0, daysBetween(from, end) ?? 0);
  spans.push({ phase, from, to: end < from ? from : end, days: last, ...(ENDED.has(pathway.status) ? {} : { current: true }) });

  const daysByPhase: Partial<Record<PhaseNumber, number>> = {};
  for (const s of spans) daysByPhase[s.phase] = (daysByPhase[s.phase] ?? 0) + s.days;
  return { spans, daysByPhase };
}

const EARLY_FOR: Partial<Record<MilestoneKind, keyof typeof EARLY_MILESTONES>> = {
  return_to_running: 'running',
  return_to_training: 'cutting',
};

/** A soft note when a milestone is dated earlier than usual (never blocks). */
export function milestoneEarlyNote(kind: MilestoneKind, surgeryDate: string | undefined | null, date: string): string | null {
  const key = EARLY_FOR[kind];
  const w = weeksSinceSurgery(surgeryDate, date);
  if (!key || !w) return null;
  return w.weeks < EARLY_MILESTONES[key].weeks ? EARLY_MILESTONES[key].label : null;
}

export type MilestoneResult = { ok: true; pathway: PathwayRecord } | { ok: false; error: string };

/** Records a milestone date; one per kind, so re-dating replaces it. A date in the future is refused. */
export function setMilestone(pathway: PathwayRecord, kind: MilestoneKind, date: string, today: string, note?: string): MilestoneResult {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || daysBetween(date, date) === null) return { ok: false, error: 'Enter the date' };
  if (date > today) return { ok: false, error: 'A milestone cannot be in the future' };
  const text = note?.trim();
  const m: PathwayMilestone = { kind, date, ...(text ? { note: text } : {}) };
  const rest = (pathway.milestones ?? []).filter((x) => x.kind !== kind);
  return { ok: true, pathway: { ...pathway, milestones: [...rest, m].sort((a, b) => a.date.localeCompare(b.date)) } };
}

export function removeMilestone(pathway: PathwayRecord, kind: MilestoneKind): PathwayRecord {
  return { ...pathway, milestones: (pathway.milestones ?? []).filter((x) => x.kind !== kind) };
}

/**
 * Time to return to sport: weeks from surgery to the first of "return to training" and "first match". Null until one
 * is dated, or without a surgery date.
 */
export function timeToReturnWeeks(pathway: PathwayRecord): number | null {
  const m = (pathway.milestones ?? [])
    .filter((x) => x.kind === 'return_to_training' || x.kind === 'first_match')
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  return m ? weeksSinceSurgery(pathway.surgeryDate, m.date)?.weeks ?? null : null;
}
