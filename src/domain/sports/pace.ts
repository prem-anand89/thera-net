/**
 * Two amber notes for the therapist, never a block and never shown to the athlete (owner, 2026-12-29):
 * a stage started well before its usual time after ACL surgery, and a knee that reacts within two weeks of moving on.
 * Both are derived; nothing is stored. Pure.
 */
import { FLARE_FLAG } from '../sessionSafety';
import type { SessionNotePayload } from '../sessionNote';
import { BASE_PHASES } from './aclTemplate';
import type { EpisodeNote } from './episode';
import type { PathwayRecord } from './pathway';
import { clinicDayOf, readMeasures } from './readMeasure';
import { addDays, daysBetween, weeksSinceSurgery } from './time';
import type { PhaseNumber } from './types';

/** About a quarter ahead of the usual week: a stage started before `before` is earlier than usual. */
export const EARLY_STAGE: Partial<Record<PhaseNumber, { before: number; usual: number }>> = {
  2: { before: 2, usual: 3 },
  3: { before: 10, usual: 13 },
  4: { before: 30, usual: 39 },
};

/** "Running and landing usually starts around week 13. This is week 8."; null when it is not early or cannot be told. */
export function earlyStageNote(p: Pick<PathwayRecord, 'kind' | 'surgeryDate'>, next: PhaseNumber, today: string): string | null {
  const stage = EARLY_STAGE[next];
  const since = p.kind === 'nonop' ? null : weeksSinceSurgery(p.surgeryDate, today);
  if (!stage || !since || since.weeks < 0 || since.weeks >= stage.before) return null;
  return `${BASE_PHASES[next]!.name} usually starts around week ${stage.usual}. This is ${since.approximate ? 'about ' : ''}week ${since.weeks}.`;
}

/** A reaction this many days after moving on is linked to the move. */
export const REACTION_DAYS = 14;
/** Pain up by this much, out of 10. */
export const PAIN_UP = 2;
/** A reading older than this before the move says nothing about the knee at the move. */
const BASELINE_DAYS = 42;

/** The last step forward that still stands. Starting rehab after surgery is not one: a knee swells after surgery. */
function lastStepForward(p: PathwayRecord): { date: string; name: string | null } | null {
  if (!['active', 'paused', 'cleared'].includes(p.status)) return null;
  const last = (p.confirmations ?? []).filter((c) => c.kind === 'step_back' || c.kind === 'reinjury' || c.toPhase !== undefined).at(-1);
  const to = last?.toPhase;
  if (!last || to === undefined || to <= 1 || (last.kind !== 'phase_change' && last.kind !== 'clearance')) return null;
  const type = last.kind === 'clearance' ? 'clearance' : 'phase_confirmed';
  const date = (p.events ?? []).filter((e) => e.type === type && e.phase === to).at(-1)?.date ?? clinicDayOf(last.at);
  return { date, name: last.kind === 'clearance' ? null : BASE_PHASES[to]!.name };
}

type SessionAnswers = Partial<Pick<SessionNotePayload, 'problems' | 'subjective' | 'sinceLast' | 'morningAfter' | 'safety'>>;

const kneeProblem = (s: SessionAnswers, side: PathwayRecord['side']) =>
  s.problems?.find((x) => x.key === `knee:${side === 'R' ? 'Right' : 'Left'}` || x.key === 'knee:Bilateral');

function painIn(note: EpisodeNote, side: PathwayRecord['side']): number | undefined {
  const typed = readMeasures(note.note, 'knee.pain', { date: note.date }).find((r) => r.value !== undefined)?.value;
  if (typed !== undefined) return typed;
  const p = note.note.assessmentPayload as (SessionAnswers & { kind?: unknown }) | null;
  if (p?.kind !== 'session') return undefined;
  // One score for the visit is the knee's only when no other problem is listed.
  return p.problems?.length ? kneeProblem(p, side)?.painNrs : p.subjective?.painNrs ?? undefined;
}

const swellingIn = (note: EpisodeNote): number | undefined =>
  readMeasures(note.note, 'knee.effusion', { date: note.date }).find((r) => r.value !== undefined)?.value;

/** What rose today: above the knee at the move by `by`, and above the visit before, so a warning already seen stays quiet. */
function rose(read: (n: EpisodeNote) => number | undefined, by: number, i: { before: readonly EpisodeNote[]; since: readonly EpisodeNote[]; live: EpisodeNote }) {
  const last = (list: readonly EpisodeNote[]) => list.map(read).filter((v): v is number => v !== undefined).at(-1);
  const now = read(i.live);
  const from = last(i.before);
  if (now === undefined || from === undefined || now - from < by) return null;
  const seen = last(i.since);
  return seen === undefined || now > seen ? { from, now } : null;
}

export interface ReactionInput {
  pathway: PathwayRecord;
  /** The other notes of the episode, oldest first. */
  episode: readonly EpisodeNote[];
  /** The open note's payload: an assessment, or a session as the condition card sees it. */
  payload: Record<string, unknown>;
  /** Session note: today's own answers (the morning after, flare-up, pain per problem). */
  session?: SessionNotePayload;
  today: string;
}

/**
 * "Knee swelling has gone up since moving to Running and landing 6 days ago. Hold the load, step back, or carry on."
 * Reads only what this note says, against the knee as it was at the move; null when nothing has reacted.
 */
export function reactionNote({ pathway, episode, payload, session, today }: ReactionInput): string | null {
  const step = lastStepForward(pathway);
  const ago = step ? daysBetween(step.date, today) : null;
  if (!step || ago === null || ago < 1 || ago > REACTION_DAYS) return null;
  const mine = session ? { ...payload, kind: 'session', problems: session.problems, subjective: session.subjective } : payload;
  const live: EpisodeNote = { note: { id: 'live', updatedAt: today, assessmentPayload: mine }, date: today };
  const from = addDays(step.date, -BASELINE_DAYS);
  const notes = {
    live,
    before: episode.filter((e) => e.date <= step.date && e.date >= from),
    since: episode.filter((e) => e.date > step.date && e.date <= today),
  };

  const why: string[] = [];
  if (rose(swellingIn, 0.5, notes)) why.push('knee swelling has gone up');
  const pain = rose((n) => painIn(n, pathway.side), PAIN_UP, notes);
  if (pain) why.push(`pain has gone up from ${pain.from} to ${pain.now}`);
  if (session) {
    const sore = session.morningAfter === 'sore';
    const flares = session.problems?.length ? session.problems.some((x) => x.change === 'flare') : session.sinceLast === 'flare';
    // The safety concern is ticked by itself for a sore knee or any problem's flare-up; alone, it is the therapist's word.
    const kneeFlare = session.problems?.length ? kneeProblem(session, pathway.side)?.change === 'flare' : flares;
    if (sore) why.push('the knee has stayed sore the next morning');
    if (kneeFlare || (!sore && !flares && session.safety?.flags?.includes(FLARE_FLAG))) why.push('the knee has flared up');
  }
  if (!why.length) return null;
  const list = why.length > 1 ? `${why.slice(0, -1).join(', ')} and ${why.at(-1)}` : why[0]!;
  const since = `${step.name ? `moving to ${step.name}` : 'being cleared'} ${ago === 1 ? 'yesterday' : `${ago} days ago`}`;
  return `${list.charAt(0).toUpperCase()}${list.slice(1)} since ${since}. Hold the load, step back, or carry on.`;
}
