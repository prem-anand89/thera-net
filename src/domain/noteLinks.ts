import type { ConsultationNote, UUID } from '@/domain/types';

/** Join consultation notes to visits for list UIs. A visit-linked note wins
 *  — this lookup stays mode-blind, since a visit has at most one note
 *  regardless of kind, no ambiguity there.
 *
 *  When the visit would open an assessment (`needsAssessment`: still pending and the
 *  patient's first visit) and has no linked note, the patientDraft fallback surfaces an open draft with no visit yet (v1: one
 *  draft per patient) so "+ Note" becomes "Edit" instead of starting a
 *  second note. That fallback is heavy-only: a light session note always
 *  carries a visitId (see SessionNoteEditorPage), so it can never
 *  legitimately be "a draft with no visit yet" — without this filter, an
 *  open session draft for a *different* visit could surface here as if it
 *  belonged to this one. A follow-up visit never gets it, nor does a draft that
 *  belongs to another visit: either would hide that visit's own "+ Session note"
 *  behind someone else's draft (one old draft used to show on every visit). */
export function noteForVisit(
  notes: readonly ConsultationNote[],
  visitId: UUID,
  patientId: UUID,
  needsAssessment: boolean
): Pick<ConsultationNote, 'id' | 'status'> | null {
  const linked = notes.find((n) => n.visitId === visitId);
  if (linked) return { id: linked.id, status: linked.status };
  if (!needsAssessment) return null;
  const patientDraft = notes.find(
    (n) =>
      n.patientId === patientId &&
      n.status === 'draft' &&
      !n.visitId &&
      (n.noteMode == null || n.noteMode === 'initial' || n.noteMode === 'followup')
  );
  return patientDraft ? { id: patientDraft.id, status: patientDraft.status } : null;
}
