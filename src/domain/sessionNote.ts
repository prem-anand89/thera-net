/**
 * Per-session SOAP note payload — the "session" NoteMode's shape,
 * distinct from and independent of AssessmentPayloadV14.
 *
 * v1.1 adds optional/additive fields for daily follow-up charting (sinceLast,
 * safety, type-aware measures, per-technique parameters, progression,
 * sessionResponse, nextVisitMemo, home-visit blocks) and periodic progress
 * reviews (noteDepth: 'visit' | 'progress', outcomes, goalCheckins,
 * planOfCare). A payload without a noteDepth reads as a visit note.
 */
import { cleanFm, type FmModuleV1 } from './fm/fmPayload';
import type { OutcomeEntryV14 } from './assessment/outcomes/types';
import { cleanExercises, type SessionExercise } from './sessionExercises';
import type { SinceBand } from './assessment/payload';

export const SESSION_PAYLOAD_VERSION = '1.1' as const;

export type SessionNoteDepth = 'visit' | 'progress';

export type SessionSinceLast = 'improved' | 'unchanged' | 'worse' | 'flare';
export const SESSION_SINCE_LAST_OPTIONS: { value: SessionSinceLast; label: string }[] = [
  { value: 'improved', label: 'Improved' },
  { value: 'unchanged', label: 'Unchanged' },
  { value: 'worse', label: 'Worse' },
  { value: 'flare', label: 'Flare-up' },
];

export type SessionResponse = 'eased' | 'unchanged' | 'aggravated';
export const SESSION_RESPONSE_OPTIONS: { value: SessionResponse; label: string }[] = [
  { value: 'eased', label: 'Eased' },
  { value: 'unchanged', label: 'Unchanged' },
  { value: 'aggravated', label: 'Aggravated' },
];

export type SessionHepAdherence = 'doing' | 'partly' | 'not_doing';
export const SESSION_HEP_ADHERENCE_OPTIONS: { value: SessionHepAdherence; label: string }[] = [
  { value: 'doing', label: 'Adherent' },
  { value: 'partly', label: 'Partial' },
  { value: 'not_doing', label: 'Non-adherent' },
];

export type SessionProgression = 'progressed' | 'maintained' | 'regressed';
export const SESSION_PROGRESSION_OPTIONS: { value: SessionProgression; label: string }[] = [
  { value: 'progressed', label: 'Progressed' },
  { value: 'maintained', label: 'Maintained' },
  { value: 'regressed', label: 'Regressed' },
];

/** v1.0 values + v1.1 progress-review clinical impression values. */
export type SessionAssessment =
  | 'improving'
  | 'unchanged'
  | 'regressed'
  | 'flare'
  | 'on_track'
  | 'slower'
  | 'plateaued'
  | 'deteriorating'
  | '';

export const SESSION_ASSESSMENT_OPTIONS: { value: SessionAssessment; label: string }[] = [
  { value: 'improving', label: 'Improving' },
  { value: 'unchanged', label: 'Unchanged' },
  { value: 'regressed', label: 'Regressed' },
  { value: 'flare', label: 'Flare' },
];

export const PROGRESS_ASSESSMENT_OPTIONS: { value: SessionAssessment; label: string }[] = [
  { value: 'on_track', label: 'On track' },
  { value: 'slower', label: 'Slower than expected' },
  { value: 'plateaued', label: 'Plateaued' },
  { value: 'deteriorating', label: 'Deteriorating' },
];

export const ALL_SESSION_ASSESSMENT_OPTIONS: { value: SessionAssessment; label: string }[] = [
  ...SESSION_ASSESSMENT_OPTIONS,
  ...PROGRESS_ASSESSMENT_OPTIONS,
];

/** v1.0 values + v1.1 progress-review plan-of-care values. */
export type SessionPlan = 'continue' | 'progress' | 'modify' | 'review' | 'discharge' | '';

export const SESSION_PLAN_OPTIONS: { value: SessionPlan; label: string }[] = [
  { value: 'continue', label: 'Continue' },
  { value: 'progress', label: 'Progress' },
  { value: 'modify', label: 'Modify' },
  { value: 'review', label: 'Review' },
  { value: 'discharge', label: 'Discharge' },
];

export const PROGRESS_PLAN_OPTIONS: { value: SessionPlan; label: string }[] = [
  { value: 'continue', label: 'Continue' },
  { value: 'modify', label: 'Modify' },
  { value: 'discharge', label: 'Discharge' },
];

export interface SessionSafetyCheck {
  ok: boolean;
  flags: string[];
  action?: string;
  note?: string;
}

export interface SessionMeasureEntry {
  findingId?: string;
  /** Sports test library id (e.g. 'acl.hop.single'); present for battery tests recorded in a session. */
  measureId?: string;
  /** Per-leg figures as typed (units in `unit`); `value` stays the headline (the involved-side figure). */
  right?: string;
  left?: string;
  /** Which leg `value` follows on a right / left entry (set when the entry is created or the involved leg is chosen). */
  involved?: 'R' | 'L';
  name: string;
  unit?: string;
  value: string;
  afterValue?: string;
  painful?: boolean;
  carried?: boolean;
  /** Set on a value brought in by "Repeat last values": the day it was really measured (YYYY-MM-DD). Kept when the note is
   *  completed, so it never counts as a new test. Gone once the value is changed or marked as tested again. */
  measuredOn?: string;
}

export interface SessionGoalCheckin {
  /** Stable key from `goalCheckinId` (older check-ins used the goal's description itself). */
  goalId: string;
  /** The goal's wording at the time of the check-in, so a printed review needs no second note. */
  description?: string;
  status: 'on_track' | 'achieved' | 'behind';
}

/** Stable key for a goal check-in: the goal's position in the plan plus a short hash of its wording (the plan has no goal ids). */
export function goalCheckinId(goal: { description: string }, index: number): string {
  let h = 5381;
  for (let i = 0; i < goal.description.length; i++) h = ((h * 33) ^ goal.description.charCodeAt(i)) >>> 0;
  return `goal-${index}-${h.toString(36)}`;
}

export interface SessionPlanOfCare {
  frequencyPerWeek?: '1' | '2' | '3' | '4+';
  focus?: string[];
  note?: string;
  dischargeReason?: string;
}

export interface SessionHomeVisitBlock {
  present?: ('patient' | 'caregiver')[];
  mobilityAid?: 'frame' | 'crutches' | 'stick' | 'none';
  stairs?: 'unable' | 'rail' | 'step_to' | 'reciprocal';
  caregiverEducation?: string[];
  caregiverNote?: string;
}

export interface SessionTrackedSymptom {
  id: string;
  label?: string;
  measure?: '0-10' | 'per-week';
  value?: number;
  /** Previous recorded value at the time this session was saved, so summary/print can show "7 → 4". */
  previousValue?: number;
}

export type SessionProblemOnset = 'Gradual' | 'Sudden' | 'Injury' | 'Surgery';

/** A problem treated in this session (see `domain/problems.ts`). `key` is its body area + side. */
export interface SessionProblem {
  key: string;
  label: string;
  painNrs?: number;
  /** Since the last session, for this problem only. */
  change?: SessionSinceLast;
  settled?: true;
  /** Made the main problem in this note. */
  main?: true;
  /** Key of a problem the therapist links it to; null removes an earlier link; absent = no change. */
  linkedTo?: string | null;
  /** Short start of a new problem. */
  onset?: SessionProblemOnset;
  since?: SinceBand;
}

function cleanProblems(raw: unknown): SessionProblem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is SessionProblem => Boolean(x) && typeof x.key === 'string' && typeof x.label === 'string');
}

export interface SessionNotePayload {
  version: '1.1';
  /** Self-tag, independent of the outer ConsultationNote.noteMode column. */
  kind: 'session';
  enrollmentId: string;
  /** 'visit' for routine follow-ups, 'progress' when progress review is on. */
  noteDepth?: SessionNoteDepth;
  subjective: {
    painNrs: number | null;
    oneLiner: string;
  };
  /** Problems treated today. While any is set, `painNrs` and `sinceLast` are derived from them (`withProblems`). */
  problems?: SessionProblem[];
  sinceLast?: SessionSinceLast | null;
  /** Tracked symptom check-ins recorded under "Since last session" (C10). */
  trackedSymptoms?: SessionTrackedSymptom[];
  hepAdherence?: SessionHepAdherence | null;
  /** ACL pathway: how the knee was the morning after the last visit. */
  morningAfter?: import('./sports/postOp').MorningAfter;
  safety?: SessionSafetyCheck | null;
  objective: string;
  measures?: SessionMeasureEntry[];
  intervention: {
    treatments: string[];
    params?: Record<string, string>;
    /** Exercises done today with their doses (ACL pathway patients); see sessionExercises.ts. */
    exercises?: SessionExercise[];
    note?: string;
    progression?: SessionProgression | null;
  };
  sessionResponse?: SessionResponse | null;
  assessment: SessionAssessment;
  plan: SessionPlan;
  nextVisitMemo?: string | null;
  /** Today's FM points and Mo/Ve (the same shape as the assessment's `modules.fm`); present only for an FM patient. */
  fm?: FmModuleV1;
  outcomes?: OutcomeEntryV14[];
  goalCheckins?: SessionGoalCheckin[];
  planOfCare?: SessionPlanOfCare;
  home?: SessionHomeVisitBlock;
  /** Body weight today (kg), sports context only; feeds the per-kg values of this note and later ones within 30 days. */
  weightKg?: number;
  /** Sports participation at this visit (sports context only; asked fresh each note). */
  participation?: import('./sports/participation').ParticipationStatus;
  /** Sports tests and goal checks done at this visit (same rows as the assessment's `objective.tests`). */
  tests?: import('./sports/types').TestRow[];
  /** The injured leg those tests are compared on, kept with them so the note prints right on its own (front desk holds no assessment). */
  testsInvolvedSide?: import('./sports/types').Side;
  /** The ACL pathway, only when this visit changed it (moved on, went back, recorded a decision); see sessionPathway.ts. */
  pathway?: import('./sports/pathway').PathwayRecord;
}

export function emptySessionPayload(enrollmentId: string): SessionNotePayload {
  return {
    version: SESSION_PAYLOAD_VERSION,
    kind: 'session',
    enrollmentId,
    noteDepth: 'visit',
    subjective: { painNrs: null, oneLiner: '' },
    objective: '',
    intervention: { treatments: [] },
    assessment: '',
    plan: '',
  };
}

/**
 * Fills a partial stored payload to the current shape (read-time, not backfill). A payload with no `noteDepth` reads
 * as a visit note. Version 1.0 session notes no longer exist (the last test ones were deleted 2026-12-02).
 */
export function upcastSessionPayload(stored: Record<string, unknown>): SessionNotePayload {
  const enrollmentId = typeof stored.enrollmentId === 'string' ? stored.enrollmentId : '';
  const base = emptySessionPayload(enrollmentId);
  const rawSubj =
    stored.subjective && typeof stored.subjective === 'object'
      ? (stored.subjective as Record<string, unknown>)
      : {};
  const rawInt =
    stored.intervention && typeof stored.intervention === 'object'
      ? (stored.intervention as Record<string, unknown>)
      : {};
  const noteDepth: SessionNoteDepth = stored.noteDepth === 'progress' ? 'progress' : 'visit';

  const merged: SessionNotePayload = {
    ...base,
    ...(stored as Partial<SessionNotePayload>),
    version: SESSION_PAYLOAD_VERSION,
    kind: 'session',
    noteDepth,
    subjective: {
      ...base.subjective,
      ...(rawSubj as Partial<SessionNotePayload['subjective']>),
    },
    intervention: {
      ...base.intervention,
      ...(rawInt as Partial<SessionNotePayload['intervention']>),
    },
  };
  const problems = cleanProblems(stored.problems);
  if (problems.length) merged.problems = problems;
  else delete merged.problems;
  const exercises = cleanExercises(rawInt.exercises);
  if (exercises.length) merged.intervention.exercises = exercises;
  else delete merged.intervention.exercises;
  // FM data is read through the FM cleaner (junk is dropped, never carried).
  const fm = cleanFm(stored.fm);
  if (fm) merged.fm = fm;
  else delete merged.fm;
  return noteDepth === 'progress' ? merged : withoutReviewFields(merged);
}

/** True for a periodic progress review: a session note with the review switched on. */
export function isProgressReviewPayload(p: Pick<SessionNotePayload, 'noteDepth'>): boolean {
  return p.noteDepth === 'progress';
}

/**
 * Drops the fields only a progress review owns. A visit-depth note (the review was removed) must not print, summarise
 * or feed the clinical picture with stale review content left from before it was removed.
 */
export function withoutReviewFields(p: SessionNotePayload): SessionNotePayload {
  const { goalCheckins: _g, planOfCare: _c, outcomes: _o, ...rest } = p;
  void _g;
  void _c;
  void _o;
  return { ...rest, assessment: '', plan: '' };
}

/** A session note has no PSFS and no red-flag screening columns — only nrsScore. */
export function computeSessionDerivedFields(payload: SessionNotePayload): {
  nrsScore: number | null;
} {
  return { nrsScore: payload.subjective.painNrs };
}
