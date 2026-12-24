/**
 * What is due next on an ACL pathway (spec 6.8): testing the phase's goals again, the second return-to-sport session, a questionnaire.
 * Derived from what is stored (events, confirmations, the notes of the episode); nothing is stored here and there is no
 * new reminder mechanism: the physio sets the patient's existing follow-up review from a suggestion
 * (`suggestedFollowUp`), and the Workspace "Follow up" card does the rest. Pure.
 *
 * The intervals below are working defaults for the owner's physio to confirm; the spec fixes only the questionnaire
 * schedule and the 3-day gap between the two return-to-sport sessions.
 */
import { readingsOf, type EpisodeNote } from './episode';
import type { PathwayRecord } from './pathway';
import { phaseDef } from './aclTemplate';
import { phaseBattery } from './batteryPlan';
import { addDays, daysBetween, parseSurgeryDate } from './time';
import type { PhaseNumber } from './types';

export type ReminderKind = 'phase_check' | 'rts_session_2' | 'questionnaire';

export interface PathwayReminder {
  kind: ReminderKind;
  /** YYYY-MM-DD it is (or was) due. */
  dueOn: string;
  label: string;
}

/** Days between testing the phase's goals, by the phase the athlete is in. Phase 0 (pre-op) and 5 (prevention) have none. */
export const PHASE_CHECK_INTERVAL_DAYS: Partial<Record<PhaseNumber, number>> = { 1: 14, 2: 28, 3: 28, 4: 28 };

/** The two return-to-sport sessions are at least this many days apart (spec 6.5). */
export const RTS_SESSION_GAP_DAYS = 3;

/** Weeks since surgery at which each scale is due (spec 6.8): IKDC / KOOS before surgery and at 3, 6, 9, 12 months; ACL-RSI from about 4 months. */
export const QUESTIONNAIRE_SCHEDULE: readonly { id: string; name: string; weeks: readonly number[] }[] = [
  { id: 'koos', name: 'KOOS', weeks: [0, 13, 26, 39, 52] },
  { id: 'ikdc', name: 'IKDC', weeks: [0, 13, 26, 39, 52] },
  { id: 'acl.rsi', name: 'ACL-RSI', weeks: [17, 26, 39, 52] },
];
const WEEK_LABEL: Record<number, string> = { 0: 'before surgery', 13: '3 months', 17: '4 months', 26: '6 months', 39: '9 months', 52: '12 months' };

/** A result this many days before its slot still counts for it (filled at the visit just before). */
const EARLY_DAYS = 14;
const PRE_OP_EARLY_DAYS = 90;
const STALE_DAYS = 91;

const day = (s: string | undefined | null): string | null => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null);

/** The measures whose results count as "tested" for the phase: its strength, hop and endurance tests, else all its goals. */
function testedMeasures(p: PathwayRecord): string[] {
  const def = phaseDef(p.kind, p.phase);
  const big = def.gates.filter((g) => g.role === 'gate').flatMap((g) => g.metrics).flatMap((m) => (m.type === 'lsi' ? m.measureIds : []));
  return big.length ? [...new Set(big)] : phaseBattery(p.kind, p.phase).filter((b) => b.required).map((b) => b.measureId);
}

function testingReminder(p: PathwayRecord, episode: readonly EpisodeNote[]): PathwayReminder | null {
  const interval = PHASE_CHECK_INTERVAL_DAYS[p.phase];
  if (!interval) return null;
  const dates: string[] = [];
  for (const c of p.confirmations ?? []) { const d = day(c.at); if (d) dates.push(d); }
  for (const e of p.events ?? []) if (e.type === 'phase_confirmed' || e.type === 'step_back' || e.type === 'joined' || e.type === 'reinjury') dates.push(e.date);
  for (const e of episode) {
    const started = day((e.note.assessmentPayload as { phaseCheck?: { startedOn?: string } } | undefined)?.phaseCheck?.startedOn);
    if (started) dates.push(started);
  }
  for (const id of testedMeasures(p)) {
    const on = readingsOf(episode, id).filter((r) => r.source !== 'external').at(-1)?.date;
    if (on) dates.push(on);
  }
  const attached = day(p.attachedAt);
  if (attached) dates.push(attached);
  const last = dates.sort().at(-1);
  if (!last) return null;
  const dueOn = addDays(last, interval);
  return { kind: 'phase_check', dueOn, label: 'Testing due' };
}

function sessionTwoReminder(p: PathwayRecord, episode: readonly EpisodeNote[]): PathwayReminder | null {
  if (p.phase !== 4) return null;
  const startedPhase4 = (p.events ?? []).filter((e) => (e.type === 'phase_confirmed' || e.type === 'reinjury') && e.phase === 4).map((e) => e.date).sort().at(-1)
    ?? day(p.attachedAt) ?? '0000-00-00';
  const hops = readingsOf(episode, 'acl.hop.single').filter((r) => r.date >= startedPhase4);
  const session1 = hops.filter((r) => !r.fatigued).map((r) => r.date).sort().at(-1);
  if (!session1) return null;
  if (hops.some((r) => r.fatigued && r.date >= session1)) return null;
  return { kind: 'rts_session_2', dueOn: addDays(session1, RTS_SESSION_GAP_DAYS), label: 'Return-to-sport session 2 due (fatigued hops, fitness tests)' };
}

function questionnaireReminders(p: PathwayRecord, episode: readonly EpisodeNote[], today: string): PathwayReminder[] {
  const surgery = parseSurgeryDate(p.surgeryDate)?.date;
  if (!surgery) return [];
  const out: PathwayReminder[] = [];
  for (const s of QUESTIONNAIRE_SCHEDULE) {
    // The "before surgery" slot is asked only while surgery is ahead (afterwards it can no longer be filled in).
    const slots = s.weeks.map((w) => ({ w, on: addDays(surgery, w * 7) }));
    const passed = surgery > today ? slots.filter((x) => x.w === 0) : slots.filter((x) => x.w > 0 && x.on <= today);
    const slot = passed.at(-1);
    // A slot missed by more than a quarter is dropped (the next slot, or the end of the schedule, has taken over).
    if (!slot || addDays(slot.on, STALE_DAYS) < today) continue;
    const from = addDays(slot.on, -(slot.w === 0 ? PRE_OP_EARLY_DAYS : EARLY_DAYS));
    const done = readingsOf(episode, s.id).some((r) => typeof r.value === 'number' && r.date >= from);
    if (!done) out.push({ kind: 'questionnaire', dueOn: slot.on, label: `${s.name} due (${WEEK_LABEL[slot.w]})` });
  }
  return out;
}

/**
 * What is due, soonest first: everything on an active pathway, only the before-surgery questionnaires while surgery is
 * planned, nothing on a finished or paused one.
 */
export function pathwayReminders(input: { pathway: PathwayRecord; episode: readonly EpisodeNote[]; today: string }): PathwayReminder[] {
  const { pathway, episode, today } = input;
  if (pathway.status === 'planned_surgery') return questionnaireReminders(pathway, episode, today).filter((r) => r.dueOn > today);
  if (pathway.status !== 'active') return [];
  const out: PathwayReminder[] = [];
  const pc = testingReminder(pathway, episode);
  if (pc) out.push(pc);
  const s2 = sessionTwoReminder(pathway, episode);
  if (s2) out.push(s2);
  out.push(...questionnaireReminders(pathway, episode, today));
  return out.sort((a, b) => a.dueOn.localeCompare(b.dueOn));
}

/** How far a reminder is from today in days: negative = overdue. */
export function daysUntil(r: PathwayReminder, today: string): number {
  return daysBetween(today, r.dueOn) ?? 0;
}

/** A follow-up date and note for the patient's single follow-up review: the soonest reminder, never before today. Null with nothing due. */
export function suggestedFollowUp(reminders: readonly PathwayReminder[], today: string): { on: string; note: string } | null {
  if (reminders.length === 0) return null;
  const sorted = [...reminders].sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  const first = sorted[0]!;
  const on = first.dueOn < today ? today : first.dueOn;
  const near = sorted.filter((r) => r.dueOn <= addDays(on, 7)).map((r) => r.label);
  let note = `ACL rehab: ${near.join('; ')}`;
  if (note.length > 200) note = `${note.slice(0, 197)}...`;
  return { on, note };
}
