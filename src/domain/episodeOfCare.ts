/**
 * Episodes of care (one problem, first assessment to discharge) as rules over notes already loaded. A patient normally
 * has one open episode; a new problem after a long gap closes it and opens another, and everything that reads "the
 * latest assessment", "last session" or "goals" must then stop at the open one. Pure.
 */
import { clinicalDateFor } from './assessment/clinicalPicture';
import type { ConsultationNote, PatientModuleEnrollment, UUID, Visit } from './types';

/** Away this long or longer, the therapist is asked whether it is the same problem (owner, 2026-12-24). */
export const RETURN_GAP_DAYS = 90;

type Episode = Pick<PatientModuleEnrollment, 'id' | 'status'>;

/**
 * The notes of the open episode, or of `enrollmentId` when that one is closed (an old note being read). Every note when
 * nothing has been closed or no episode is open. A note with no episode is older than episodes, so it counts as closed.
 */
export function episodeNotes(
  notes: readonly ConsultationNote[],
  episodes: readonly Episode[] | undefined,
  enrollmentId?: UUID | null
): readonly ConsultationNote[] {
  const closed = new Set((episodes ?? []).filter((e) => e.status !== 'active').map((e) => e.id));
  if (closed.size === 0 || !(episodes ?? []).some((e) => e.status === 'active')) return notes;
  if (enrollmentId && closed.has(enrollmentId)) return notes.filter((n) => n.enrollmentId === enrollmentId);
  return notes.filter((n) => n.enrollmentId && !closed.has(n.enrollmentId));
}

const isAssessment = (n: ConsultationNote) => n.noteMode !== 'session';

/** Null once the episode has a completed assessment; otherwise whether one has been started. Pass `episodeNotes`. */
export function missingAssessment(notes: readonly ConsultationNote[]): { started: boolean } | null {
  if (notes.some((n) => isAssessment(n) && n.status === 'completed')) return null;
  return { started: notes.some((n) => isAssessment(n) && n.status === 'draft') };
}

export interface ReturnGap {
  lastSeenOn: string;
  days: number;
}

/**
 * The long break since the episode's last completed note, when there is one to ask about. Visits without a note count as
 * being seen, so a missed note on the day the patient came back still leaves the question for the next one. Null when
 * the episode has no completed note yet (nothing old to carry over) or one dated on or after `date`: this note is then a
 * late one for an episode that has moved on.
 */
export function returnGap(opts: {
  /** The open episode's notes (`episodeNotes`). */
  notes: readonly ConsultationNote[];
  visits: readonly Pick<Visit, 'visitDate' | 'deleted'>[];
  /** The clinical date (YYYY-MM-DD) of the note being written. */
  date: string;
  exceptNoteId?: UUID;
  visitDates?: ReadonlyMap<string, string>;
  timeZone?: string;
}): ReturnGap | null {
  const { notes, visits, date, exceptNoteId, visitDates, timeZone } = opts;
  const noteDates = notes
    .filter((n) => n.id !== exceptNoteId && n.status === 'completed')
    .map((n) => clinicalDateFor(n, visitDates, timeZone))
    .sort();
  const lastNote = noteDates[noteDates.length - 1];
  if (!lastNote || lastNote >= date) return null;
  const seen = [
    lastNote,
    ...visits.filter((v) => !v.deleted && v.visitDate > lastNote && v.visitDate < date).map((v) => v.visitDate),
    date,
  ].sort();
  for (let i = seen.length - 1; i > 0; i--) {
    const days = Math.round((Date.parse(`${seen[i]}T00:00:00Z`) - Date.parse(`${seen[i - 1]}T00:00:00Z`)) / 86_400_000);
    if (days >= RETURN_GAP_DAYS) return { lastSeenOn: seen[i - 1], days };
  }
  return null;
}
