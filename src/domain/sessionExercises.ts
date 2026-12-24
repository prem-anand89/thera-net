/**
 * Exercises done at a session, each with its dose, so a load can be followed from visit to visit. Stored in
 * `intervention.exercises` of the session note (additive). A held or timed exercise keeps its seconds in `hold`: with
 * reps it is a hold per rep, without reps it is the time of each set. Pure.
 */
import { normalizeExerciseName } from './assessment/exerciseName';
import type { AssessmentPayloadV14, ExerciseLineV14 } from './assessment/payload';
import { exerciseLines } from './assessment/treatmentDose';
import type { MorningAfter } from './sports/postOp';
import type { PhaseNumber } from './sports/types';
import type { ConsultationNote } from './types';

export interface SessionExercise extends Omit<ExerciseLineV14, 'home' | 'region'> {
  /** Effort of the last set, 0 to 10 (RPE). */
  effort?: number;
  /** Pain during the exercise, 0 to 10. */
  pain?: number;
  /** Phase of the ACL pathway it was recorded in, so a therapist's usual exercises can be offered phase by phase. */
  phase?: PhaseNumber;
}

/** Stored rows made safe to read: junk is dropped, never carried. */
export function cleanExercises(raw: unknown): SessionExercise[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is SessionExercise => Boolean(x) && typeof x === 'object' && typeof x.name === 'string' && x.name.trim() !== '');
}

export const isTimed = (e: Pick<SessionExercise, 'hold' | 'reps'>): boolean => e.hold !== undefined && e.reps === undefined;

/** "45 s", "5 min", "90 s". */
export function secondsText(s: number): string {
  return s >= 60 && s % 60 === 0 ? `${s / 60} min` : `${s} s`;
}

/** "5 min" or "45 s" to seconds. A bare number keeps the unit the box had, else it is seconds. Null when it is not a time. */
export function parseSeconds(text: string, previous?: number): number | null {
  const m = /^(\d+(?:[.,]\d+)?)\s*([a-z]*)\.?$/i.exec(text.trim());
  if (!m) return null;
  const n = Number(m[1]!.replace(',', '.'));
  const unit = m[2]!.toLowerCase();
  const minutes = unit ? /^m(in(ute)?s?)?$/.test(unit) : previous !== undefined && secondsText(previous).endsWith('min');
  if (unit && !minutes && !/^s(ec(ond)?s?)?$/.test(unit)) return null;
  const s = Math.round(minutes ? n * 60 : n);
  return s > 0 ? s : null;
}

/** "3 × 10, 5 s hold, 40 kg"; "3 × 45 s"; "10 min". '' when nothing was typed. */
export function doseText(e: SessionExercise): string {
  const each = isTimed(e) ? secondsText(e.hold!) : e.reps !== undefined ? String(e.reps) : '';
  const sets = e.sets !== undefined ? String(e.sets) : '';
  const work = sets && each ? (isTimed(e) && e.sets === 1 ? each : `${sets} × ${each}`) : sets ? `${sets} ${e.sets === 1 ? 'set' : 'sets'}` : each && !isTimed(e) ? `${each} reps` : each;
  return [work, e.hold !== undefined && !isTimed(e) ? `${secondsText(e.hold)} hold` : '', e.load?.trim()].filter(Boolean).join(', ');
}

const SIDE_PRINT = { R: ' (R)', L: ' (L)', Both: ' (both)' } as const;

/** One exercise as printed: "Single-leg press (R) 3 × 10, 45 kg, RPE 7/10, pain 1/10". */
export function exercisePrintText(e: SessionExercise): string {
  const detail = [doseText(e), e.effort !== undefined ? `RPE ${e.effort}/10` : '', e.pain !== undefined ? `pain ${e.pain}/10` : ''].filter(Boolean).join(', ');
  return `${e.name.trim()}${e.side ? SIDE_PRINT[e.side] : ''}${detail ? ` ${detail}` : ''}`;
}

/** The exercises of a session for print and the session log; '' when none. */
export function exercisesPrintLine(list: readonly SessionExercise[] | undefined): string {
  return list?.length ? `Exercises: ${list.map(exercisePrintText).join('; ')}` : '';
}

/** Names only, each once, for one-line summaries. */
export function exerciseNames(list: readonly SessionExercise[] | undefined): string[] {
  const seen = new Set<string>();
  return (list ?? []).map((e) => e.name.trim()).filter((n) => {
    const k = normalizeExerciseName(n);
    return seen.has(k) ? false : Boolean(seen.add(k));
  });
}

export interface ExerciseDay {
  /** Clinical date, YYYY-MM-DD. */
  date: string;
  exercises: SessionExercise[];
}

/** Every earlier note of the episode that recorded exercises, newest first. An assessment counts with its Intervention. */
export function exerciseHistory(notes: readonly { note: Pick<ConsultationNote, 'assessmentPayload' | 'updatedAt'> & { noteMode?: ConsultationNote['noteMode'] }; date: string }[]): ExerciseDay[] {
  return [...notes]
    .sort((a, b) => b.date.localeCompare(a.date) || b.note.updatedAt.localeCompare(a.note.updatedAt))
    .map(({ note, date }) => ({ date, exercises: note.noteMode === 'session' ? fromSession(note.assessmentPayload) : fromAssessment(note.assessmentPayload) }))
    .filter((d) => d.exercises.length > 0);
}

function fromSession(payload: unknown): SessionExercise[] {
  return cleanExercises((payload as { intervention?: { exercises?: unknown } } | null)?.intervention?.exercises);
}

function fromAssessment(payload: unknown): SessionExercise[] {
  const doses = (payload as Partial<AssessmentPayloadV14> | null)?.treatment?.interventionDosage;
  if (!Array.isArray(doses)) return [];
  return cleanExercises(
    doses.filter((d) => d.category === 'Therapeutic exercise').flatMap((d) => exerciseLines(d).map(({ home: _h, region: _r, ...line }) => {
      void _h;
      void _r;
      return { ...line, ...(line.side ?? d.side ? { side: line.side ?? d.side } : {}) };
    })),
  );
}

const sameExercise = (a: SessionExercise, b: SessionExercise): boolean =>
  normalizeExerciseName(a.name) === normalizeExerciseName(b.name) && (a.side ?? '') === (b.side ?? '');

/** When this exercise was last done and how: the same side first, else the same exercise with the side left open on one of them. */
export function lastTime(e: SessionExercise, history: readonly ExerciseDay[]): { date: string; exercise: SessionExercise } | null {
  const named = (x: SessionExercise) => normalizeExerciseName(x.name) === normalizeExerciseName(e.name);
  for (const match of [(x: SessionExercise) => sameExercise(x, e), (x: SessionExercise) => named(x) && (!x.side || !e.side)]) {
    for (const day of history) {
      const exercise = day.exercises.find(match);
      if (exercise) return { date: day.date, exercise };
    }
  }
  return null;
}

/** What was done last time and is not on today's list yet. */
export function notYetRepeated(today: readonly SessionExercise[], history: readonly ExerciseDay[]): SessionExercise[] {
  return (history[0]?.exercises ?? []).filter((e) => !today.some((t) => sameExercise(t, e)));
}

/** The exercise to do again: effort, pain and phase belong to the day they were recorded, so they are left behind. */
export function sameAgain({ effort: _e, pain: _p, phase: _ph, ...rest }: SessionExercise): SessionExercise {
  void _e;
  void _p;
  void _ph;
  return rest;
}

/** Adds last time's exercises with their doses. */
export function repeatExercises(today: readonly SessionExercise[], history: readonly ExerciseDay[]): SessionExercise[] {
  return [...today, ...notYetRepeated(today, history).map(sameAgain)];
}

/** Effort at or below this last time, with a knee that was fine the morning after, leaves room for more load. */
export const PROGRESS_EFFORT = 7;

/**
 * A hint, never a rule. It goes once the load is changed, and is not given at all when the knee is swollen or flared up
 * today, or a limit covers the exercise (`held`).
 */
export function roomToProgress(today: SessionExercise, last: SessionExercise | undefined, morningAfter: MorningAfter | undefined, held = false): boolean {
  if (held || !last || morningAfter !== 'fine' || last.effort === undefined || last.effort > PROGRESS_EFFORT || (last.pain ?? 0) > 2) return false;
  const load = last.load?.trim();
  return Boolean(load) && (today.load ?? '').trim() === load;
}

/** A single-leg exercise is done on the injured leg; for any other the side is left to the therapist. */
export function startingSide(name: string, injured: 'R' | 'L' | null | undefined): { side?: 'R' | 'L' } {
  return injured && /^(single|one)[\s-]*leg/i.test(name.trim()) ? { side: injured } : {};
}

export interface UsualExercise extends Pick<SessionExercise, 'name' | 'sets' | 'reps' | 'hold'> {
  /** Visits it was recorded at. */
  times: number;
}

/**
 * What a therapist usually does in a phase, from their own session notes: most used first, with the sets and reps of the
 * last time. No load: that belonged to another patient.
 */
export function usualExercises(notes: readonly { updatedAt: string; assessmentPayload: unknown }[], phase: PhaseNumber, max = 8): UsualExercise[] {
  const found = new Map<string, UsualExercise>();
  for (const n of [...notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
    const seen = new Set<string>();
    for (const e of fromSession(n.assessmentPayload)) {
      const k = normalizeExerciseName(e.name);
      if (e.phase !== phase || seen.has(k)) continue;
      seen.add(k);
      const had = found.get(k);
      if (had) had.times += 1;
      else found.set(k, {
        name: e.name.trim(), times: 1,
        ...(e.sets !== undefined ? { sets: e.sets } : {}), ...(e.reps !== undefined ? { reps: e.reps } : {}), ...(e.hold !== undefined ? { hold: e.hold } : {}),
      });
    }
  }
  return [...found.values()].sort((a, b) => b.times - a.times).slice(0, max);
}
