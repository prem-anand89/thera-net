/**
 * "N notes pending" (Workspace → Needs you): the unfinished clinical notes of one signed-in therapist. Pure; reads
 * notes and visits already loaded. (Claude, 2026-11-30)
 *  - `drafts`: my open drafts, any age, newest first.
 *  - `visits`: visits where I am the primary therapist, still `clinicalStatus: 'pending'`, dated within the last
 *    `windowDays` days counting today (so 7 means today and the 6 days before), newest first. `target` is the editor a
 *    "+ note" opens for that patient (`noteTargetFor`: that patient's notes, and whether the visit is a follow-up).
 *  Both visit lists hold only the visits the clinic wants a reminder for (`noteDue`, from `noteReminders.ts`).
 *  - `olderCount`: my pending visits older than the window (the sheet's "+N older → Ledger" footer).
 * An admin who is not a therapist (no `myTherapistId`) has nothing here.
 */
import type { ConsultationNote, Visit, UUID } from './types';
import { isFollowUpDate, noteTargetFor, headerNoteAction, type NoteTarget } from './noteEntry';

export interface PendingDraft {
  noteId: UUID;
  patientId: UUID;
  noteMode: 'assessment' | 'session';
  updatedAt: string;
}

export interface PendingVisit {
  visitId: UUID;
  patientId: UUID;
  visitDate: string;
  target: NoteTarget;
}

export interface PendingNotes {
  drafts: PendingDraft[];
  visits: PendingVisit[];
  olderCount: number;
  total: number;
}

/** First date (yyyy-mm-dd) inside a window of `windowDays` days ending `today`, today counted as day one. */
function windowStart(today: string, windowDays: number): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (windowDays - 1));
  return d.toISOString().slice(0, 10);
}

export function pendingNotesFor(opts: {
  notes: readonly ConsultationNote[];
  visits: readonly Visit[];
  myTherapistId: UUID | null | undefined;
  today: string;
  windowDays?: number;
  /** Each patient's first visit date, clinic-wide (`useFirstVisitDates`); `visits` is only one therapist's. */
  firstVisitOn?: ReadonlyMap<UUID, string>;
  /** Visits that need a note (`useNoteReminders`). Omitted = every pending visit. */
  noteDue?: ReadonlySet<UUID>;
}): PendingNotes {
  const { notes, visits, myTherapistId, today, windowDays = 7, firstVisitOn, noteDue } = opts;
  if (!myTherapistId) return { drafts: [], visits: [], olderCount: 0, total: 0 };

  const drafts: PendingDraft[] = notes
    .filter((n) => n.status === 'draft' && n.therapistId === myTherapistId)
    .map((n) => ({
      noteId: n.id,
      patientId: n.patientId,
      noteMode: n.noteMode === 'session' ? ('session' as const) : ('assessment' as const),
      updatedAt: n.updatedAt,
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const notesByPatient = new Map<UUID, ConsultationNote[]>();
  for (const n of notes) {
    const list = notesByPatient.get(n.patientId);
    if (list) list.push(n);
    else notesByPatient.set(n.patientId, [n]);
  }

  const start = windowStart(today, windowDays);
  // A draft already attached to a still-pending visit is listed once, as the draft (not again as a visit to start).
  const draftVisitIds = new Set(
    notes
      .filter((n) => n.status === 'draft' && n.therapistId === myTherapistId && n.visitId)
      .map((n) => n.visitId as UUID)
  );
  // My assessment draft with no visit of its own is the first visit's note in the making: list the draft, not both.
  const draftForFirstVisit = new Set(
    notes
      .filter((n) => n.status === 'draft' && n.therapistId === myTherapistId && !n.visitId && n.noteMode !== 'session')
      .map((n) => n.patientId)
  );
  const mine = visits.filter(
    (v) =>
      !v.deleted &&
      v.therapistId === myTherapistId &&
      v.clinicalStatus === 'pending' &&
      !draftVisitIds.has(v.id) &&
      !(draftForFirstVisit.has(v.patientId) && firstVisitOn?.get(v.patientId) === v.visitDate) &&
      (!noteDue || noteDue.has(v.id))
  );
  const inWindow = mine.filter((v) => v.visitDate >= start && v.visitDate <= today);
  const olderCount = mine.filter((v) => v.visitDate < start).length;
  const pendingVisits: PendingVisit[] = inWindow
    .map((v) => ({
      visitId: v.id,
      patientId: v.patientId,
      visitDate: v.visitDate,
      target: noteTargetFor(notesByPatient.get(v.patientId) ?? [], isFollowUpDate(v.visitDate, firstVisitOn?.get(v.patientId))),
    }))
    .sort((a, b) => b.visitDate.localeCompare(a.visitDate));

  return { drafts, visits: pendingVisits, olderCount, total: drafts.length + pendingVisits.length };
}

/**
 * The note button on an arrived appointment (Today list and the appointment panel): continue the viewer's open
 * assessment draft, else the editor `noteTargetFor` names. Reuses the Patient Profile header's draft rule.
 */
export type ArrivedNoteAction = { kind: 'continue'; noteId: UUID } | { kind: NoteTarget };

export function arrivedNoteAction(opts: {
  notes: readonly ConsultationNote[];
  isAdmin: boolean;
  myTherapistId: UUID | null | undefined;
  /** The patient has a visit before today. */
  followUp?: boolean;
}): ArrivedNoteAction {
  const header = headerNoteAction({ ...opts, reassessDue: false });
  if (header.kind === 'continue') return { kind: 'continue', noteId: header.noteId };
  return { kind: noteTargetFor(opts.notes, opts.followUp) };
}

/** What the Today list / appointment panel need to name the arrived-appointment note button; omit it to hide the button. */
export interface ArrivedNoteContext {
  notesFor: (patientId: UUID) => readonly ConsultationNote[];
  /** Whether the patient has a visit before today. */
  isFollowUp?: (patientId: UUID) => boolean;
  isAdmin: boolean;
  myTherapistId: UUID | null | undefined;
}
