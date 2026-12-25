/**
 * One place for two rules the Patient Profile, Workspace and Today all need (Batch 4, owner 2026-11-30):
 *  - `noteSummary`: the one-line "what does this note say" shown on the Notes tab, the rail's Clinical notes card and
 *    under a documented visit row.
 *  - `noteTargetFor` / `headerNoteAction`: which editor a "+ note" opens, and what the header's note button says.
 * Pure: reads notes already loaded. (Claude, 2026-11-30)
 */
import { fmTreatmentLine } from './fm/fmPrint';
import { exerciseNames } from './sessionExercises';
import type { ConsultationNote, UUID, Visit } from './types';
import { ALL_SESSION_ASSESSMENT_OPTIONS, SESSION_PLAN_OPTIONS, upcastSessionPayload } from './sessionNote';
import { upcastToV14 } from './assessment/upcast';
import { problemsLine } from './problems';

const isAssessment = (n: ConsultationNote) => n.noteMode !== 'session';

const labelOf = <T extends string>(options: { value: T; label: string }[], v: T) =>
  options.find((o) => o.value === v)?.label ?? '';

/**
 * One line of what a note says. Assessment: working diagnosis, else presenting problem. Session note: pain, response,
 * plan, then the one-liner, else the first treatments. '' when there is nothing to say (the UI then shows nothing, or
 * "No summary" where a row needs text).
 */
export function noteSummary(note: ConsultationNote): string {
  if (!note.assessmentPayload) return '';
  if (isAssessment(note)) {
    const p = upcastToV14(note.assessmentPayload);
    return (p.impression?.workingDiagnosis ?? '').trim() || (p.chiefComplaint.presentingProblem ?? '').trim();
  }
  const s = upcastSessionPayload(note.assessmentPayload);
  const parts: string[] = [];
  const pain = s.subjective.painNrs ?? note.nrsScore;
  const problems = problemsLine(s.problems);
  if (problems) parts.push(problems);
  else if (typeof pain === 'number') parts.push(`Pain ${pain}/10`);
  const response = labelOf(ALL_SESSION_ASSESSMENT_OPTIONS, s.assessment);
  if (response) parts.push(response.toLowerCase());
  const plan = labelOf(SESSION_PLAN_OPTIONS, s.plan);
  if (plan) parts.push(`plan: ${plan.toLowerCase()}`);
  const trackedChanged = (s.trackedSymptoms ?? [])
    .filter(
      (t) =>
        t.label &&
        t.value !== undefined &&
        t.previousValue !== undefined &&
        t.value !== t.previousValue
    )
    .map(
      (t) =>
        `${t.label} ${t.previousValue} → ${t.value} (${t.measure === 'per-week' ? 'per wk' : '0–10'})`
    );
  if (trackedChanged.length) parts.push(trackedChanged.join(', '));
  const text =
    s.subjective.oneLiner.trim() ||
    [...exerciseNames(s.intervention.exercises), ...s.intervention.treatments].slice(0, 3).join(', ') ||
    fmTreatmentLine(s.fm);
  if (text) parts.push(text);
  return parts.join(' · ');
}

export type NoteTarget = 'assessment' | 'session';

/** Each patient's first visit date (deleted visits ignored). Pass every visit of the patient, not a filtered list. */
export function firstVisitDates(visits: readonly Pick<Visit, 'patientId' | 'visitDate' | 'deleted'>[]): Map<UUID, string> {
  const first = new Map<UUID, string>();
  for (const v of visits) {
    if (v.deleted) continue;
    const known = first.get(v.patientId);
    if (!known || v.visitDate < known) first.set(v.patientId, v.visitDate);
  }
  return first;
}

/** A visit dated after the patient's first one. Two visits on the first day are both "first"; unknown reads as first. */
export function isFollowUpDate(visitDate: string, firstVisitOn: string | null | undefined): boolean {
  return Boolean(firstVisitOn) && visitDate > firstVisitOn!;
}

/**
 * What a generic "+ note" opens: a session note for a follow-up visit, or once the patient has an assessment (completed
 * or an open draft); otherwise (a first visit) the full assessment. Every entry point (visit row, Needs attention,
 * Today, pending-notes sheet) uses this, and its button names the result ("+ Assessment" / "+ Session note").
 */
export function noteTargetFor(notes: readonly ConsultationNote[], followUp = false): NoteTarget {
  return followUp || notes.some((n) => isAssessment(n) && (n.status === 'completed' || n.status === 'draft'))
    ? 'session'
    : 'assessment';
}

/**
 * The note button on the "Visit logged" card. By the visit alone: a follow-up opens a session note, a first visit the
 * full assessment (which reopens a draft started before the visit was logged). An assessment draft already linked to
 * this visit is always continued.
 */
export function savedVisitNoteTarget(followUp: boolean, notes: readonly ConsultationNote[], visitId: UUID): NoteTarget {
  const ownDraft = notes.some((n) => isAssessment(n) && n.status === 'draft' && n.visitId === visitId);
  return followUp && !ownDraft ? 'session' : 'assessment';
}

export type HeaderNoteAction =
  | { kind: 'continue'; noteId: UUID }
  | { kind: 'reassess'; due: boolean }
  | { kind: 'new' };

/**
 * The Patient Profile header's note button. An open assessment draft the viewer may edit (admin, or their own) →
 * "Continue draft". Else a patient with a completed assessment → "Re-assessment" (amber "Start re-assessment" only when
 * `reassessDue`). Else "New assessment". A colleague's draft the viewer can't edit does not turn the button into
 * Continue draft.
 */
export function headerNoteAction(opts: {
  notes: readonly ConsultationNote[];
  isAdmin: boolean;
  myTherapistId: UUID | null | undefined;
  reassessDue: boolean;
}): HeaderNoteAction {
  const draft = opts.notes
    .filter((n) => isAssessment(n) && n.status === 'draft')
    .filter((n) => opts.isAdmin || (opts.myTherapistId != null && n.therapistId === opts.myTherapistId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  if (draft) return { kind: 'continue', noteId: draft.id };
  if (opts.notes.some((n) => isAssessment(n) && n.status === 'completed')) return { kind: 'reassess', due: opts.reassessDue };
  return { kind: 'new' };
}

/** A patient seen within this many days is still coming; older files get no "no assessment yet" reminder. */
export const STILL_COMING_DAYS = 90;

/** Null once the patient has a completed assessment; otherwise whether one has been started. */
export function missingAssessment(notes: readonly ConsultationNote[]): { started: boolean } | null {
  if (notes.some((n) => isAssessment(n) && n.status === 'completed')) return null;
  return { started: notes.some((n) => isAssessment(n) && n.status === 'draft') };
}

/** The amber dot on the Notes tab: an open draft of any kind exists (missing notes are counted in Needs attention). */
export function hasOpenDraft(notes: readonly ConsultationNote[]): boolean {
  return notes.some((n) => n.status === 'draft');
}
