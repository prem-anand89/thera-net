import type {
  ConsultationNote,
  ConsultationNoteStatus,
  PatientModuleEnrollment,
  UUID,
} from '@/domain/types';
import type { Repos } from '@/repositories/types';
import type { CoreAssessmentPayload } from '@/domain/coreAssessment';
import { computeDerivedFields } from '@/domain/coreAssessment';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { computeDerivedFieldsV14 } from '@/domain/assessment/catalogs';
import { chiefComplaintSentence } from '@/domain/assessment/sentences/chiefComplaint';
import type { SessionNotePayload } from '@/domain/sessionNote';
import { computeSessionDerivedFields } from '@/domain/sessionNote';

// Core Assessment reuses the existing 'consultation_notes' module rather than
// introducing a new module key — see docs/CORE-ASSESSMENT-PORT-PLAN.md §3.
const CONSULTATION_NOTES_MODULE: PatientModuleEnrollment['moduleType'] = 'consultation_notes';

/** Caller identity for permission checks in `reopen` (matches RLS: author or clinic admin). */
export interface ReopenCaller {
  isAdmin: boolean;
  therapistId?: UUID | null;
}

export interface SaveNoteOptions {
  /** Explicitly closes a reopened completed note by writing `reopenedAt: null`. */
  finishEditing?: boolean;
}

/** True only when a completed note is currently reopened for editing. Older rows lacking `reopenedAt` read as locked. */
export function isNoteReopened(
  note: Pick<ConsultationNote, 'status' | 'reopenedAt'> | null | undefined
): boolean {
  return Boolean(note && note.status === 'completed' && note.reopenedAt);
}

/**
 * Core Assessment note read/write, keyed off the patient's active
 * enrollment (episode of care) rather than a freestanding draft — see
 * docs/CORE-ASSESSMENT-PORT-PLAN.md.
 */
export function createConsultationNoteService(repos: Repos) {
  /**
   * Initial vs. follow-up for the HEAVY editor only — tightened to require
   * a *completed* heavy note, not just "any note exists" (the old, looser
   * check). An abandoned draft no longer counts as "the episode has
   * started" — a therapist who starts an Initial, abandons it as a draft,
   * and starts fresh gets 'initial' again, not 'followup'. Deliberate
   * behavior change, forward-only (never touches already-saved notes'
   * stored noteMode) — see Billing & Notes Rebuild Phase 2 plan.
   * Defined as a closure, not an object method, for consistency with the
   * rest of this file's private helpers.
   */
  async function heavyModeFor(enrollmentId: UUID): Promise<'initial' | 'followup'> {
    const notes = await repos.consultationNotes.listByEnrollment(enrollmentId);
    const hasCompletedHeavy = notes.some(
      (n) => n.status === 'completed' && (n.noteMode === 'initial' || n.noteMode === 'followup')
    );
    return hasCompletedHeavy ? 'followup' : 'initial';
  }

  return {
    get: (id: UUID) => repos.consultationNotes.get(id),
    listByPatient: (clinicId: UUID, patientId: UUID) =>
      repos.consultationNotes.listByPatient(clinicId, patientId),

    /**
     * The enrollment (episode of care) a new Core Assessment note should
     * attach to: the active one if it exists, otherwise a freshly created
     * one. The first note written against a freshly created enrollment is
     * Initial; every later note in the same enrollment is Follow-up (see
     * heavyModeFor below).
     */
    async getOrCreateActiveEnrollment(
      clinicId: UUID,
      patientId: UUID
    ): Promise<PatientModuleEnrollment> {
      const existing = await repos.patientModuleEnrollments.getActive(
        clinicId,
        patientId,
        CONSULTATION_NOTES_MODULE
      );
      if (existing) return existing;
      const enrollment: PatientModuleEnrollment = {
        id: crypto.randomUUID(),
        clinicId,
        patientId,
        moduleType: CONSULTATION_NOTES_MODULE,
        status: 'active',
        enrolledAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await repos.patientModuleEnrollments.put(enrollment);
      return enrollment;
    },

    /**
     * The patient came back with a new problem: closes the open episode and opens another, so the next assessment is an
     * Initial one and session notes stop reading the old problem's findings. Nothing written before is changed.
     */
    async startNewEpisode(clinicId: UUID, patientId: UUID): Promise<PatientModuleEnrollment> {
      const now = new Date().toISOString();
      const open = (
        await repos.patientModuleEnrollments.listByPatient(clinicId, patientId, CONSULTATION_NOTES_MODULE)
      ).filter((e) => e.status === 'active');
      for (const e of open) {
        await repos.patientModuleEnrollments.put({ ...e, status: 'completed', updatedAt: now });
      }
      const next: PatientModuleEnrollment = {
        id: crypto.randomUUID(),
        clinicId,
        patientId,
        moduleType: CONSULTATION_NOTES_MODULE,
        status: 'active',
        enrolledAt: now,
        updatedAt: now,
        ...(open[0]?.careSetting ? { careSetting: open[0].careSetting } : {}),
      };
      await repos.patientModuleEnrollments.put(next);
      return next;
    },

    heavyModeFor,

    /**
     * Notes written before the visit existed (started from an appointment or
     * walk-in) get the visit once it's logged. A completed one also clears
     * the visit's "needs a note" flag, same as saving it against the visit.
     */
    async linkAppointmentNotesToVisit(
      clinicId: UUID,
      patientId: UUID,
      appointmentId: UUID,
      visitId: UUID
    ): Promise<number> {
      const notes = (await repos.consultationNotes.listByPatient(clinicId, patientId)).filter(
        (n) => n.appointmentId === appointmentId && !n.visitId
      );
      for (const note of notes) {
        await repos.consultationNotes.put({ ...note, visitId, updatedAt: new Date().toISOString() });
        if (note.status === 'completed') {
          const visit = await repos.visits.get(visitId);
          if (visit) {
            await repos.visits.put({
              ...visit,
              clinicalStatus: 'documented',
              consultationNoteId: note.id,
              updatedAt: new Date().toISOString(),
            });
          }
        }
      }
      return notes.length;
    },

    /**
     * Reopens a completed note for editing without changing its status (stays `'completed'`).
     * Refuses drafts/archived notes and callers who are neither the note's author nor a clinic admin.
     */
    async reopen(noteId: UUID, caller: ReopenCaller): Promise<ConsultationNote> {
      const existing = await repos.consultationNotes.get(noteId);
      if (!existing) {
        throw new Error('Clinical note not found.');
      }
      if (existing.status !== 'completed') {
        throw new Error('Only completed notes can be reopened.');
      }
      const isOwnTherapist = Boolean(caller.therapistId) && caller.therapistId === existing.therapistId;
      if (!caller.isAdmin && !isOwnTherapist) {
        throw new Error('Only the note’s author or a clinic admin can reopen a completed note.');
      }
      const now = new Date().toISOString();
      const updated: ConsultationNote = {
        ...existing,
        reopenedAt: now,
        updatedAt: now,
      };
      await repos.consultationNotes.put(updated);
      return updated;
    },

    /** Payload-aware save for a Core Assessment note — draft or completed. */
    async saveAssessment(
      note: {
        id?: UUID;
        clinicId: UUID;
        patientId: UUID;
        therapistId: UUID;
        visitId: UUID | null;
        /** Walk-in / appointment the note was started from before a visit existed. */
        appointmentId?: UUID | null;
        enrollmentId: UUID;
        noteMode: 'initial' | 'followup';
        authorizedSessionCount: number | null;
        reopenedAt?: string | null;
        editedAfterCompletionAt?: string | null;
      },
      payload: CoreAssessmentPayload,
      status: ConsultationNoteStatus,
      options?: SaveNoteOptions
    ): Promise<ConsultationNote> {
      const existing = note.id ? await repos.consultationNotes.get(note.id) : undefined;
      const reopenedAt = options?.finishEditing
        ? null
        : note.reopenedAt !== undefined
          ? note.reopenedAt
          : (existing?.reopenedAt ?? null);
      const editedAfterCompletionAt =
        note.editedAfterCompletionAt !== undefined
          ? note.editedAfterCompletionAt
          : (existing?.editedAfterCompletionAt ?? null);
      const derived = computeDerivedFields(payload);
      const full: ConsultationNote = {
        id: note.id ?? crypto.randomUUID(),
        clinicId: note.clinicId,
        patientId: note.patientId,
        therapistId: note.therapistId,
        visitId: note.visitId,
        appointmentId: note.appointmentId ?? null,
        enrollmentId: note.enrollmentId,
        authorizedSessionCount: note.authorizedSessionCount,
        notesText: payload.freeNotes || null,
        assessmentPayload: payload as unknown as Record<string, unknown>,
        noteMode: note.noteMode,
        nrsScore: derived.nrsScore,
        psfsMean: derived.psfsMean,
        redFlagCount: derived.redFlagCount,
        status,
        reopenedAt,
        editedAfterCompletionAt,
        updatedAt: new Date().toISOString(),
      };
      await repos.consultationNotes.put(full);

      // Closes the loop with the "needs a note" signal visitService.create
      // opens: a note completed against a visit clears that visit's pending
      // flag. A draft save deliberately does not — the note isn't finished
      // yet, so the visit should keep prompting until it is.
      if (status === 'completed' && full.visitId) {
        const visit = await repos.visits.get(full.visitId);
        if (visit) {
          await repos.visits.put({
            ...visit,
            clinicalStatus: 'documented',
            consultationNoteId: full.id,
            updatedAt: new Date().toISOString(),
          });
        }
      }

      return full;
    },

    /**
     * Payload-aware save for the v1.4 Assessment editor (P3) — sibling to
     * `saveAssessment` so the legacy v1.3 save path stays completely untouched.
     */
    async saveAssessmentV14(
      note: {
        id?: UUID;
        clinicId: UUID;
        patientId: UUID;
        therapistId: UUID;
        visitId: UUID | null;
        appointmentId?: UUID | null;
        enrollmentId: UUID;
        noteMode: 'initial' | 'followup';
        authorizedSessionCount: number | null;
        reopenedAt?: string | null;
        editedAfterCompletionAt?: string | null;
      },
      payload: AssessmentPayloadV14,
      status: ConsultationNoteStatus,
      options?: SaveNoteOptions
    ): Promise<ConsultationNote> {
      const existing = note.id ? await repos.consultationNotes.get(note.id) : undefined;
      const reopenedAt = options?.finishEditing
        ? null
        : note.reopenedAt !== undefined
          ? note.reopenedAt
          : (existing?.reopenedAt ?? null);
      const editedAfterCompletionAt =
        note.editedAfterCompletionAt !== undefined
          ? note.editedAfterCompletionAt
          : (existing?.editedAfterCompletionAt ?? null);
      const derived = computeDerivedFieldsV14(payload);
      const summary =
        payload.chiefComplaint.presentingProblem?.trim() ||
        chiefComplaintSentence(payload, 'fold') ||
        null;
      const full: ConsultationNote = {
        id: note.id ?? crypto.randomUUID(),
        clinicId: note.clinicId,
        patientId: note.patientId,
        therapistId: note.therapistId,
        visitId: note.visitId,
        appointmentId: note.appointmentId ?? null,
        enrollmentId: note.enrollmentId,
        authorizedSessionCount: note.authorizedSessionCount,
        notesText: summary,
        assessmentPayload: payload as unknown as Record<string, unknown>,
        noteMode: note.noteMode,
        nrsScore: derived.nrsScore,
        psfsMean: derived.psfsMean,
        redFlagCount: derived.redFlagCount,
        status,
        reopenedAt,
        editedAfterCompletionAt,
        updatedAt: new Date().toISOString(),
      };
      await repos.consultationNotes.put(full);

      if (status === 'completed' && full.visitId) {
        const visit = await repos.visits.get(full.visitId);
        if (visit) {
          await repos.visits.put({
            ...visit,
            clinicalStatus: 'documented',
            consultationNoteId: full.id,
            updatedAt: new Date().toISOString(),
          });
        }
      }

      return full;
    },

    /**
     * Payload-aware save for a light session (SOAP) note — draft or
     * completed. A sibling to saveAssessment, not a replacement: it
     * duplicates saveAssessment's ~12-line visit-status-clearing tail
     * rather than extracting a shared helper, so saveAssessment's own body
     * stays completely untouched — see Billing & Notes Rebuild Phase 2 plan
     * for why that trade was made deliberately (a shared-tail extraction
     * would mean editing saveAssessment to call it).
     */
    async saveSessionNote(
      note: {
        id?: UUID;
        clinicId: UUID;
        patientId: UUID;
        therapistId: UUID;
        visitId: UUID | null;
        /** Arrived appointment / walk-in the note was started from before a visit existed (same as the assessment saves). */
        appointmentId?: UUID | null;
        enrollmentId: UUID;
        authorizedSessionCount: number | null;
        reopenedAt?: string | null;
        editedAfterCompletionAt?: string | null;
      },
      payload: SessionNotePayload,
      status: ConsultationNoteStatus,
      options?: SaveNoteOptions
    ): Promise<ConsultationNote> {
      const existing = note.id ? await repos.consultationNotes.get(note.id) : undefined;
      const reopenedAt = options?.finishEditing
        ? null
        : note.reopenedAt !== undefined
          ? note.reopenedAt
          : (existing?.reopenedAt ?? null);
      const editedAfterCompletionAt =
        note.editedAfterCompletionAt !== undefined
          ? note.editedAfterCompletionAt
          : (existing?.editedAfterCompletionAt ?? null);
      const derived = computeSessionDerivedFields(payload);
      const full: ConsultationNote = {
        id: note.id ?? crypto.randomUUID(),
        clinicId: note.clinicId,
        patientId: note.patientId,
        therapistId: note.therapistId,
        visitId: note.visitId,
        appointmentId: note.appointmentId ?? null,
        enrollmentId: note.enrollmentId,
        authorizedSessionCount: note.authorizedSessionCount,
        notesText: payload.subjective.oneLiner || null,
        assessmentPayload: payload as unknown as Record<string, unknown>,
        noteMode: 'session',
        nrsScore: derived.nrsScore,
        // No PSFS, no red-flag screening in a session note by design (C4).
        // redFlagCount is `not null` at the DB layer — write 0 literally,
        // never omit it or leave it null.
        psfsMean: null,
        redFlagCount: 0,
        status,
        reopenedAt,
        editedAfterCompletionAt,
        updatedAt: new Date().toISOString(),
      };
      await repos.consultationNotes.put(full);

      // Duplicated from saveAssessment on purpose — see doc comment above.
      if (status === 'completed' && full.visitId) {
        const visit = await repos.visits.get(full.visitId);
        if (visit) {
          await repos.visits.put({
            ...visit,
            clinicalStatus: 'documented',
            consultationNoteId: full.id,
            updatedAt: new Date().toISOString(),
          });
        }
      }

      return full;
    },
  };
}
