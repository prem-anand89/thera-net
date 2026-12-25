import { useUnsavedWorkProbe } from '@/lib/unsavedWork';
import { recordedAreas, type RecordedArea } from '@/domain/recordedAreas';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBlocker } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { useWorkspaceScope } from '@/app/useWorkspaceScope';
import { syncFailureHeadline } from '@/domain/syncCopy';
import { db } from '@/lib/db';
import { repos, consultationNoteService } from '@/services';
import { isNoteReopened } from '@/services/consultationNoteService';
import { toFriendlyMessage } from '@/lib/errors';
import { missingAssessment } from '@/domain/noteEntry';
import { visitTreatmentLabels } from '@/domain/treatmentOptions';
import {
  clinicalDateFor,
  clinicalPicture,
  sessionFollowUp,
  type SessionFollowUp,
  dateInZone,
  compareNotesByClinicalDateDesc,
  type ClinicalPicture,
} from '@/domain/assessment/clinicalPicture';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { upcastToV14 } from '@/domain/assessment/upcast';
import { episodeFmVisits, latestEpisodeAssessment, latestEpisodePain } from '@/domain/fm/fmEpisode';
import type { EarlierVisit } from '@/domain/fm/fmGrid';
import { clinicTimezone } from '@/domain/clinicRegion';
import { latestPathwayNote } from '@/domain/assessment/freshAssessment';
import { loadEpisodeNotes, type EpisodeNote } from '@/domain/sports/episode';
import type { PathwayRecord } from '@/domain/sports/pathway';
import {
  emptySessionPayload,
  isProgressReviewPayload,
  SESSION_PAYLOAD_VERSION,
  upcastSessionPayload,
  withoutReviewFields,
  type SessionNotePayload,
  type SessionProblem,
} from '@/domain/sessionNote';
import { daysApart, problemList, startingProblems, withProblems, type Problem } from '@/domain/problems';
import type { SinceLastNote } from './SessionProblems';
import {
  DEFAULT_PROGRESS_CADENCE,
  type Appointment,
  type ConsultationNote,
  type EpisodeCareSetting,
  type Patient,
  type PatientModuleEnrollment,
  type ProgressReviewCadence,
  type Therapist,
} from '@/domain/types';

/** The treatments ticked on the visit, as Intervention labels. A failed read leaves the note blank, never blocks it. */
async function loadVisitTreatments(clinicId: string, visitId: string | null): Promise<string[]> {
  if (!visitId) return [];
  try {
    const ids = (await repos.visits.get(visitId))?.treatmentIds ?? [];
    if (ids.length === 0) return [];
    return visitTreatmentLabels(ids, await repos.treatmentCatalog.list(clinicId, true));
  } catch {
    return [];
  }
}

/** The problems a new note starts with (the last visit's). A failed read starts it with none, never blocks it. */
async function loadStartingProblems(
  clinicId: string,
  patientId: string,
  visitId: string | null,
  zone: string
): Promise<SessionProblem[]> {
  try {
    const [all, visits] = await Promise.all([
      consultationNoteService.listByPatient(clinicId, patientId),
      repos.visits.list({ clinicId, patientId }),
    ]);
    const dates = new Map(visits.map((v) => [v.id, v.visitDate]));
    const date = (visitId && dates.get(visitId)) || dateInZone(new Date(), zone);
    const before = all.filter((n) => clinicalDateFor(n, dates, zone) <= date);
    const lastVisitOn = visits
      .filter((v) => !v.deleted && v.id !== visitId && v.visitDate <= date)
      .reduce((d, v) => (v.visitDate > d ? v.visitDate : d), '');
    return startingProblems(problemList(before, dates, zone), date, lastVisitOn);
  } catch {
    return [];
  }
}

const NO_TREATMENTS: string[] = [];

function withTreatments(payload: SessionNotePayload, treatments: string[]): SessionNotePayload {
  return treatments.length > 0 ? { ...payload, intervention: { ...payload.intervention, treatments } } : payload;
}

export interface UseSessionNoteEditorArgs {
  patientId: string;
  /** The visit this note documents. For the single-visit editor this is the
   *  `visitId` search param; for the batch editor, the queue's current
   *  visit id. */
  visitId: string | null;
  /** Optional appointment id when opened directly from an Arrived appointment. */
  appointmentId?: string | null;
  /** A known note id — set when arriving via the mode-dispatched
   *  `/notes/$noteId` route (single-visit editor only). The batch editor
   *  never passes this; it always resolves per-visit via `getOpenDraft`. */
  noteId?: string;
  /** Fires once when this hook determines the durable note id for the
   *  current visit — either an already-open draft found on init, or the
   *  id from this session's first successful save. Callers that need a
   *  stable per-note URL (the single-visit editor) use this to navigate;
   *  the batch editor uses it to remember which note belongs to which
   *  queued visit, for revisiting via Prev. */
  onNoteIdResolved?: (noteId: string) => void;
  /** Fires after an explicit Save (draft or complete) persists
   *  successfully — never after a background autosave. */
  onSaved: (nextStatus?: 'draft' | 'completed') => void;
}

export interface SessionNoteEditor {
  ready: boolean;
  patient: Patient | undefined;
  therapists: Therapist[] | undefined;
  canViewClinicalNotes: boolean;
  canPrintNotes: boolean;
  canUseExercises: boolean;
  therapistId: string;
  setTherapistId: (id: string) => void;
  payload: SessionNotePayload;
  update: <K extends keyof SessionNotePayload>(key: K, value: SessionNotePayload[K]) => void;
  setPayload: React.Dispatch<React.SetStateAction<SessionNotePayload>>;
  persistedNoteId: string | undefined;
  enrollmentId: string | null;
  enrollment: PatientModuleEnrollment | undefined;
  careSetting: EpisodeCareSetting;
  progressEvery: ProgressReviewCadence;
  updateEnrollmentSettings: (patch: {
    careSetting?: EpisodeCareSetting;
    progressEvery?: ProgressReviewCadence;
  }) => Promise<boolean>;
  notes: ConsultationNote[];
  picture: ClinicalPicture | null;
  /** Last session, pain trend and review reminder from the notes before this one; needs no assessment. */
  followUp: SessionFollowUp;
  /** The patient's problems as they stood before this note. */
  problems: Problem[];
  /** Areas known from unfinished notes and visit conditions but not in `problems`, and the latest condition's own words. */
  recordedAreas: RecordedArea[];
  conditionOnFile: string;
  /** When the patient was last seen, and the visits logged since the last note. */
  sinceLastNote: SinceLastNote | null;
  /** The patient has no completed assessment (null = it has one, or notes are loading). */
  assessmentMissing: { started: boolean } | null;
  latestAssessment: AssessmentPayloadV14 | null;
  /** FM across this episode: earlier visits (assessments and sessions, by clinical date) and the latest FM assessment's plan. */
  /** `usePermissions().fmLocked`: FM cannot be started on this plan. */
  fmLocked?: boolean;
  fmEpisode: {
    earlier: EarlierVisit[];
    assessment: AssessmentPayloadV14 | null;
    assessmentDate?: string;
    assessmentDraft?: boolean;
    clinicalDate: string;
    /** The last pain score recorded earlier in the episode, for FM Re-check's "pain before". */
    lastPain?: { value: number; date: string };
  };
  previousSession: { note: ConsultationNote; payload: SessionNotePayload; clinicalDate: string } | null;
  previousReview: { note: ConsultationNote; payload: SessionNotePayload; clinicalDate: string } | null;
  /** Completed notes of this episode (assessments and sessions) that came before this note, oldest first (sports readings). */
  earlierEpisode: EpisodeNote[];
  /** The ACL pathway as it stood before this visit (from an assessment or an earlier session); null when there is none. */
  inheritedPathway: PathwayRecord | null;
  visitNumber: number;
  status: 'draft' | 'completed';
  reopened: boolean;
  canReopen: boolean;
  reopen: () => Promise<boolean>;
  finishEditing: (overridePayload?: SessionNotePayload) => Promise<boolean>;
  justCompleted: boolean;
  setJustCompleted: (v: boolean) => void;
  readOnly: boolean;
  readOnlyReason: 'completed' | 'colleague' | 'unlinked' | null;
  readOnlyBanner: string | null;
  canChangeTherapist: boolean;
  canStartOwnDraft: boolean;
  startOwnDraft: () => Promise<void>;
  /** The date of the visit this note documents, for starting a home program on that day. */
  visitDate: string | null;
  linkedVisitId: string | null;
  /** The linked visit's ticked treatments: a new note starts with them, shown as "From this visit". */
  visitTreatments: string[];
  completeVisitAppointment: Appointment | null;
  busy: boolean;
  error: string | null;
  setError: (e: string | null) => void;
  saveIndicator: 'saved' | 'saving' | 'unsaved' | 'failed';
  syncError: string | null;
  save: (nextStatus: 'draft' | 'completed', overridePayload?: SessionNotePayload) => Promise<void>;
  flushDraft: () => Promise<boolean>;
}

/**
 * All the state/effects/persistence behind the light per-session SOAP
 * editor, extracted out of SessionNoteEditorPage.tsx so both the
 * single-visit route and the batch (Save & Next) flow mount the same
 * logic instead of two copies of it — see Billing & Notes Rebuild Phase 3
 * plan. Callers own routing/navigation entirely via `onNoteIdResolved`/
 * `onSaved`; this hook never calls `navigate` itself.
 */
export function useSessionNoteEditor({
  patientId,
  visitId,
  appointmentId = null,
  noteId,
  onNoteIdResolved,
  onSaved,
}: UseSessionNoteEditorArgs): SessionNoteEditor {
  const clinic = useClinic();
  const { canViewClinicalNotes, canCollectPayment, canPrintNotes, canUseExercises, fmLocked } = usePermissions();
  const { isAdmin, myTherapistId, isUnlinkedTherapist } = useWorkspaceScope();

  const patient = useLiveQuery(() => repos.patients.get(patientId), [patientId]);
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id), [clinic.id]);
  const existingNote = useLiveQuery(
    () => (noteId ? repos.consultationNotes.get(noteId) : Promise.resolve(undefined)),
    [noteId]
  );
  const allNotes = useLiveQuery(
    () =>
      consultationNoteService?.listByPatient
        ? consultationNoteService.listByPatient(clinic.id, patientId)
        : Promise.resolve([] as ConsultationNote[]),
    [clinic.id, patientId]
  );

  const linkedVisitId = existingNote?.visitId ?? visitId ?? null;
  const zone = clinicTimezone(clinic);
  const linkedVisit = useLiveQuery(
    () => (linkedVisitId ? repos.visits.get(linkedVisitId) : undefined),
    [linkedVisitId]
  );
  const linkedAppointment = useLiveQuery(
    async () => {
      if (!appointmentId || !repos.appointments?.listByClinic) return undefined;
      const list = await repos.appointments.listByClinic(clinic.id);
      return list.find((a) => a.id === appointmentId);
    },
    [appointmentId, clinic.id]
  );

  const [therapistId, setTherapistIdState] = useState('');
  const [enrollmentId, setEnrollmentId] = useState<string | null>(null);
  const enrollment = useLiveQuery(
    () =>
      enrollmentId && repos.patientModuleEnrollments?.get
        ? repos.patientModuleEnrollments.get(enrollmentId)
        : Promise.resolve(undefined),
    [enrollmentId]
  );
  const [payload, setPayload] = useState<SessionNotePayload>(emptySessionPayload(''));
  const [status, setStatus] = useState<'draft' | 'completed'>('draft');
  const [reopenedAt, setReopenedAt] = useState<string | null>(null);
  const [editedAfterCompletionAt, setEditedAfterCompletionAt] = useState<string | null>(null);
  const [justCompleted, setJustCompleted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [persistedNoteId, setPersistedNoteId] = useState<string | undefined>(noteId);
  const [saveIndicator, setSaveIndicator] = useState<'saved' | 'saving' | 'unsaved'>('saved');
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autosavingRef = useRef(false);
  const startedOwnRef = useRef(false);
  const userEditedTherapistRef = useRef(false);
  const latestPayloadRef = useRef(payload);
  latestPayloadRef.current = payload;
  const latestTherapistIdRef = useRef(therapistId);
  latestTherapistIdRef.current = therapistId;
  // What an untouched new note starts from. The starting payload and the picked therapist load in either order, so each
  // is kept here for the other's "nothing changed yet" snapshot; otherwise just opening a note autosaves an empty draft.
  const startPayloadRef = useRef<SessionNotePayload | null>(null);
  const pickedTherapistRef = useRef('');

  const setTherapistId = useCallback(
    (id: string) => {
      if (!isAdmin) return;
      userEditedTherapistRef.current = true;
      setTherapistIdState(id);
    },
    [isAdmin]
  );

  // A failed push of the note OR of its episode (patient_module_enrollments: the care setting / review cadence columns)
  // must show as "Not synced"; the episode's failure used to be invisible and retried forever.
  const failedOutbox = useLiveQuery(
    async () =>
      persistedNoteId || enrollmentId
        ? db.outbox
            .filter(
              (e) =>
                Boolean(e.error) &&
                ((e.table === 'consultation_notes' && e.rowId === persistedNoteId) ||
                  (e.table === 'patient_module_enrollments' && e.rowId === enrollmentId))
            )
            .first()
        : undefined,
    [persistedNoteId, enrollmentId]
  );

  // Same "don't clobber an in-progress edit" guard NoteEditorPage uses:
  // once this exact note has been hydrated once, a later live-query
  // emission (a sync pull, the same note open elsewhere) must not
  // re-overwrite unsaved local edits.
  const hydratedNoteIdRef = useRef<string | null>(null);

  // Dedupes onNoteIdResolved so it fires exactly once per note id, not on
  // every autosave tick once a note already has one. Stored in refs so
  // inline callbacks from SessionNoteEditorPage never re-trigger init().
  const onNoteIdResolvedRef = useRef(onNoteIdResolved);
  onNoteIdResolvedRef.current = onNoteIdResolved;
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;
  const notifiedNoteIdRef = useRef<string | null>(noteId ?? null);
  const notifyNoteId = useCallback((id: string) => {
    if (notifiedNoteIdRef.current === id) return;
    notifiedNoteIdRef.current = id;
    onNoteIdResolvedRef.current?.(id);
  }, []);

  const savedSnapshotRef = useRef<string>(
    JSON.stringify({ payload: emptySessionPayload(''), therapistId: '' })
  );
  const isDirtyRef = useRef(false);
  useUnsavedWorkProbe(() => isDirtyRef.current);

  useEffect(() => {
    if (therapistId || persistedNoteId || existingNote) return;
    if (!isAdmin) {
      if (myTherapistId) {
        setTherapistIdState(myTherapistId);
        if (!userEditedTherapistRef.current) {
          savedSnapshotRef.current = JSON.stringify({
            payload: startPayloadRef.current ?? latestPayloadRef.current,
            therapistId: myTherapistId,
          });
        }
      }
      return;
    }
    if (linkedVisit) {
      setTherapistIdState(linkedVisit.therapistId);
      pickedTherapistRef.current = linkedVisit.therapistId;
      if (!userEditedTherapistRef.current) {
        savedSnapshotRef.current = JSON.stringify({
          payload: startPayloadRef.current ?? latestPayloadRef.current,
          therapistId: linkedVisit.therapistId,
        });
      }
    } else if (!linkedVisitId && therapists && therapists.length > 0) {
      const mine =
        myTherapistId && therapists.some((t) => t.id === myTherapistId) ? myTherapistId : null;
      const chosen = mine ?? therapists[0].id;
      setTherapistIdState(chosen);
      pickedTherapistRef.current = chosen;
      if (!userEditedTherapistRef.current) {
        savedSnapshotRef.current = JSON.stringify({
          payload: startPayloadRef.current ?? latestPayloadRef.current,
          therapistId: chosen,
        });
      }
    }
  }, [therapistId, persistedNoteId, existingNote, linkedVisit, linkedVisitId, therapists, isAdmin, myTherapistId]);

  const ownerName =
    therapists?.find((t) => t.id === therapistId)?.name ?? 'another therapist';

  const reopened = status === 'completed' && isNoteReopened({ status, reopenedAt });
  const canReopen =
    status === 'completed' &&
    !reopened &&
    Boolean(persistedNoteId) &&
    (isAdmin || (Boolean(myTherapistId) && therapistId === myTherapistId));

  const readOnlyReason: 'completed' | 'colleague' | 'unlinked' | null =
    status === 'completed' && !reopened
      ? 'completed'
      : !isAdmin && isUnlinkedTherapist
        ? 'unlinked'
        : !isAdmin &&
            Boolean(persistedNoteId) &&
            Boolean(therapistId) &&
            therapistId !== myTherapistId
          ? 'colleague'
          : null;

  const readOnly = readOnlyReason !== null;
  const readOnlyBanner =
    readOnlyReason === 'colleague' && myTherapistId !== undefined
      ? `Written by ${ownerName} — only they or an admin can edit`
      : readOnlyReason === 'unlinked'
        ? "Your login isn't linked to a therapist profile — ask an admin to link it"
        : null;
  const canChangeTherapist = isAdmin && !readOnly;
  const canStartOwnDraft = !noteId && readOnlyReason === 'colleague' && Boolean(myTherapistId);

  const syncError: string | null = failedOutbox?.error
    ? failedOutbox.table === 'consultation_notes' &&
      (failedOutbox.errorCode === '42501' || /42501|row-level security/i.test(failedOutbox.error))
      ? `This note belongs to ${ownerName}. Only they or an admin can save changes.`
      : toFriendlyMessage({ message: failedOutbox.error, code: failedOutbox.errorCode }) ||
        syncFailureHeadline([failedOutbox.table])
    : null;

  const effectiveSaveIndicator: 'saved' | 'saving' | 'unsaved' | 'failed' = failedOutbox?.error
    ? 'failed'
    : saveIndicator;

  const currentSnapshot = JSON.stringify({ payload, therapistId });
  const isDirty = ready && !readOnly && currentSnapshot !== savedSnapshotRef.current;

  useEffect(() => {
    isDirtyRef.current = isDirty;
    if (isDirty) {
      setSaveIndicator((prev) => (prev === 'saving' ? prev : 'unsaved'));
    } else {
      setSaveIndicator((prev) => (prev === 'unsaved' ? 'saved' : prev));
    }
  }, [isDirty]);

  useBlocker({
    shouldBlockFn: () => {
      if (!isDirtyRef.current) return false;
      return !confirm('You have unsaved changes on this note. Leave without saving?');
    },
    enableBeforeUnload: () => isDirtyRef.current,
  });

  useEffect(() => {
    let cancelled = false;
    async function init() {
      if (noteId) {
        if (hydratedNoteIdRef.current === noteId) return;
        if (!existingNote) return; // still resolving
        hydratedNoteIdRef.current = noteId;
        setEnrollmentId(existingNote.enrollmentId);
        setStatus(existingNote.status === 'completed' ? 'completed' : 'draft');
        setReopenedAt(existingNote.reopenedAt ?? null);
        setEditedAfterCompletionAt(existingNote.editedAfterCompletionAt ?? null);
        setTherapistIdState(existingNote.therapistId);
        setPersistedNoteId(existingNote.id);
        const hydrated = existingNote.assessmentPayload
          ? upcastSessionPayload(existingNote.assessmentPayload)
          : emptySessionPayload(existingNote.enrollmentId ?? '');
        setPayload(hydrated);
        savedSnapshotRef.current = JSON.stringify({
          payload: hydrated,
          therapistId: existingNote.therapistId,
        });
        setSaveIndicator('saved');
        setReady(true);
        return;
      }
      const openDraft = startedOwnRef.current
        ? undefined
        : await repos.consultationNotes.getOpenDraft(
            clinic.id,
            patientId,
            ['session'],
            visitId ?? null
          );
      if (openDraft) {
        if (cancelled) return;
        hydratedNoteIdRef.current = openDraft.id;
        setEnrollmentId(openDraft.enrollmentId);
        setStatus(openDraft.status === 'completed' ? 'completed' : 'draft');
        setReopenedAt(openDraft.reopenedAt ?? null);
        setEditedAfterCompletionAt(openDraft.editedAfterCompletionAt ?? null);
        setTherapistIdState(openDraft.therapistId);
        setPersistedNoteId(openDraft.id);
        const hydrated = openDraft.assessmentPayload
          ? upcastSessionPayload(openDraft.assessmentPayload)
          : emptySessionPayload(openDraft.enrollmentId ?? '');
        setPayload(hydrated);
        savedSnapshotRef.current = JSON.stringify({
          payload: hydrated,
          therapistId: openDraft.therapistId,
        });
        setSaveIndicator('saved');
        setReady(true);
        if (isAdmin || openDraft.therapistId === myTherapistId) {
          notifyNoteId(openDraft.id);
        }
        return;
      }
      const enrollment = await consultationNoteService.getOrCreateActiveEnrollment(
        clinic.id,
        patientId
      );
      if (cancelled) return;
      setEnrollmentId(enrollment.id);
      const [treatments, problems] = await Promise.all([
        loadVisitTreatments(clinic.id, visitId),
        loadStartingProblems(clinic.id, patientId, visitId, zone),
      ]);
      const fresh = withProblems(withTreatments(emptySessionPayload(enrollment.id), treatments), problems);
      if (cancelled) return;
      setPayload(fresh);
      startPayloadRef.current = fresh;
      savedSnapshotRef.current = JSON.stringify({
        payload: fresh,
        therapistId: !isAdmin ? (myTherapistId ?? '') : latestTherapistIdRef.current || pickedTherapistRef.current,
      });
      setReady(true);
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [noteId, existingNote, clinic.id, patientId, visitId, notifyNoteId, isAdmin, myTherapistId, zone]);

  const startOwnDraft = useCallback(async () => {
    if (!myTherapistId) return;
    startedOwnRef.current = true;
    hydratedNoteIdRef.current = null;
    notifiedNoteIdRef.current = null;
    userEditedTherapistRef.current = false;
    setReady(false);
    setError(null);
    setPersistedNoteId(undefined);
    setStatus('draft');
    setReopenedAt(null);
    setEditedAfterCompletionAt(null);
    setTherapistIdState(myTherapistId);

    const enrollment = await consultationNoteService.getOrCreateActiveEnrollment(
      clinic.id,
      patientId
    );
    setEnrollmentId(enrollment.id);
    const [treatments, problems] = await Promise.all([
      loadVisitTreatments(clinic.id, visitId),
      loadStartingProblems(clinic.id, patientId, visitId, zone),
    ]);
    const fresh = withProblems(withTreatments(emptySessionPayload(enrollment.id), treatments), problems);
    setPayload(fresh);
    savedSnapshotRef.current = JSON.stringify({ payload: fresh, therapistId: myTherapistId });
    isDirtyRef.current = false;
    setSaveIndicator('saved');
    setReady(true);
  }, [clinic.id, patientId, visitId, myTherapistId, zone]);

  const persistDraft = useCallback(
    async (options: {
      nextStatus: 'draft' | 'completed';
      explicit: boolean;
      overridePayload?: SessionNotePayload;
      finishEditing?: boolean;
    }) => {
      const { nextStatus, explicit, overridePayload, finishEditing } = options;
      if (readOnly || !enrollmentId || !therapistId) return false;
      // A completed (including reopened) note must never be downgraded back to a draft.
      const effectiveStatus: 'draft' | 'completed' =
        status === 'completed' ? 'completed' : nextStatus;
      const effectivePayload = overridePayload ?? payload;
      // What is stored: always the current payload version, and no stale
      // review fields on a note whose progress review was removed. The editor state itself stays as typed.
      const toStore: SessionNotePayload = {
        ...(effectivePayload.noteDepth === 'progress' ? effectivePayload : withoutReviewFields(effectivePayload)),
        version: SESSION_PAYLOAD_VERSION,
      };
      if (overridePayload) {
        setPayload(overridePayload);
      }
      if (explicit) {
        setBusy(true);
      } else {
        autosavingRef.current = true;
        setSaveIndicator('saving');
      }
      setError(null);
      try {
        const saved = await consultationNoteService.saveSessionNote(
          {
            id: persistedNoteId ?? existingNote?.id,
            clinicId: clinic.id,
            patientId,
            therapistId,
            visitId: existingNote?.visitId ?? visitId ?? null,
            appointmentId: existingNote?.appointmentId ?? appointmentId ?? null,
            enrollmentId,
            authorizedSessionCount: null,
            reopenedAt,
            editedAfterCompletionAt,
          },
          toStore,
          effectiveStatus,
          finishEditing ? { finishEditing: true } : undefined
        );
        setPersistedNoteId(saved.id);
        hydratedNoteIdRef.current = saved.id;
        savedSnapshotRef.current = JSON.stringify({ payload: effectivePayload, therapistId });
        isDirtyRef.current = false;
        setSaveIndicator('saved');
        setStatus(effectiveStatus);
        setReopenedAt(saved.reopenedAt ?? null);
        setEditedAfterCompletionAt(saved.editedAfterCompletionAt ?? null);
        const isCompletionEvent =
          (status !== 'completed' && effectiveStatus === 'completed') || Boolean(finishEditing);
        if (isCompletionEvent) {
          setJustCompleted(true);
        }
        notifyNoteId(saved.id);
        if (explicit && (status !== 'completed' || Boolean(finishEditing))) {
          onSavedRef.current(effectiveStatus);
        }
        return true;
      } catch (e) {
        if (explicit) {
          setError(toFriendlyMessage(e));
        } else {
          setSaveIndicator('unsaved');
        }
        return false;
      } finally {
        if (explicit) {
          setBusy(false);
        } else {
          autosavingRef.current = false;
        }
      }
    },
    [
      readOnly,
      enrollmentId,
      therapistId,
      status,
      reopenedAt,
      editedAfterCompletionAt,
      payload,
      persistedNoteId,
      existingNote?.id,
      existingNote?.visitId,
      clinic.id,
      patientId,
      visitId,
      appointmentId,
      existingNote?.appointmentId,
      notifyNoteId,
    ]
  );

  useEffect(() => {
    if (!ready || readOnly || !enrollmentId || !therapistId) return;
    if (!isDirtyRef.current) return;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(() => {
      void persistDraft({ nextStatus: status === 'completed' ? 'completed' : 'draft', explicit: false });
    }, 2500);
    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, [payload, ready, readOnly, enrollmentId, therapistId, status, persistDraft]);

  const save = useCallback(
    async (nextStatus: 'draft' | 'completed', overridePayload?: SessionNotePayload) => {
      await persistDraft({ nextStatus, explicit: true, overridePayload });
    },
    [persistDraft]
  );

  const flushDraft = useCallback(async () => {
    if (readOnly || !isDirtyRef.current) return true;
    return persistDraft({ nextStatus: status === 'completed' ? 'completed' : 'draft', explicit: false });
  }, [readOnly, status, persistDraft]);

  const reopen = useCallback(async (): Promise<boolean> => {
    if (!canReopen || !persistedNoteId) return false;
    setBusy(true);
    setError(null);
    setJustCompleted(false);
    try {
      const updated = await consultationNoteService.reopen(persistedNoteId, {
        isAdmin,
        therapistId: myTherapistId,
      });
      setReopenedAt(updated.reopenedAt ?? null);
      setEditedAfterCompletionAt(updated.editedAfterCompletionAt ?? null);
      return true;
    } catch (e) {
      setError(toFriendlyMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, [canReopen, persistedNoteId, isAdmin, myTherapistId]);

  const finishEditing = useCallback(
    async (overridePayload?: SessionNotePayload): Promise<boolean> =>
      persistDraft({
        nextStatus: 'completed',
        explicit: true,
        overridePayload,
        finishEditing: true,
      }),
    [persistDraft]
  );

  const careSetting: EpisodeCareSetting = enrollment?.careSetting ?? 'clinic';
  const progressEvery: ProgressReviewCadence = enrollment?.progressEvery ?? DEFAULT_PROGRESS_CADENCE;

  const updateEnrollmentSettings = useCallback(
    async (patch: { careSetting?: EpisodeCareSetting; progressEvery?: ProgressReviewCadence }) => {
      if (!enrollment || !repos.patientModuleEnrollments?.put) return false;
      setError(null);
      try {
        await repos.patientModuleEnrollments.put({
          ...enrollment,
          ...patch,
          updatedAt: new Date().toISOString(),
        });
        return true;
      } catch (e) {
        setError(`Could not save episode settings: ${toFriendlyMessage(e)}`);
        return false;
      }
    },
    [enrollment]
  );

  const patientVisits = useLiveQuery(
    () =>
      repos.visits?.list
        ? repos.visits.list({ clinicId: clinic.id, patientId })
        : Promise.resolve([]),
    [clinic.id, patientId]
  );
  const visitDates = useMemo(() => {
    const map = new Map<string, string>();
    for (const v of patientVisits ?? []) {
      if (v.id && v.visitDate) map.set(v.id, v.visitDate);
    }
    return map;
  }, [patientVisits]);

  const visitDays = useMemo(
    () => (patientVisits ?? []).filter((v) => !v.deleted).map((v) => v.visitDate),
    [patientVisits]
  );

  const notes = useMemo(() => allNotes ?? [], [allNotes]);
  const todayIso = dateInZone(new Date(), zone);
  const picture = useMemo(
    () => (notes.length > 0 ? clinicalPicture(notes, todayIso, progressEvery, visitDates, zone, visitDays) : null),
    [notes, todayIso, progressEvery, visitDates, zone, visitDays]
  );
  const assessmentMissing = useMemo(
    () => (allNotes === undefined ? null : missingAssessment(notes)),
    [allNotes, notes]
  );

  const latestAssessment = useMemo(() => {
    const completedAssess = notes
      .filter((n) => n.status === 'completed' && n.noteMode !== 'session' && n.assessmentPayload)
      .slice()
      .sort((a, b) => compareNotesByClinicalDateDesc(a, b, visitDates, zone))[0];
    return completedAssess?.assessmentPayload ? upcastToV14(completedAssess.assessmentPayload) : null;
  }, [notes, visitDates, zone]);

  // Where THIS note sits on the clinical timeline: its visit's date, else (a saved note) its own clinical date, else
  // today in the clinic's zone. A brand-new note sorts after everything dated the same day.
  const thisNote = notes.find((n) => n.id === persistedNoteId) ?? existingNote;
  const currentClinicalDate =
    linkedVisit?.visitDate ?? (thisNote ? clinicalDateFor(thisNote, visitDates, zone) : todayIso);
  const currentUpdatedAt = thisNote?.updatedAt ?? '\uffff';

  // The sessions "last session / last values / visit number" are read from: this episode's completed session notes that
  // came strictly BEFORE this note (a retrospective or batch note must not read a later session as its "last").
  const completedSessions = useMemo(
    () =>
      notes
        .filter((n) => {
          if (n.status !== 'completed' || n.noteMode !== 'session' || !n.assessmentPayload) return false;
          if (n.id === persistedNoteId) return false;
          if (enrollmentId && n.enrollmentId !== enrollmentId) return false;
          const d = clinicalDateFor(n, visitDates, zone);
          return d < currentClinicalDate || (d === currentClinicalDate && n.updatedAt < currentUpdatedAt);
        })
        .slice()
        .sort((a, b) => compareNotesByClinicalDateDesc(a, b, visitDates, zone)),
    [notes, persistedNoteId, enrollmentId, visitDates, zone, currentClinicalDate, currentUpdatedAt]
  );

  // The notes up to this one, never this note itself or a later one; and the visits before this note's own.
  const notesBefore = useMemo(
    () =>
      notes.filter((n) => {
        if (n.id === persistedNoteId) return false;
        const d = clinicalDateFor(n, visitDates, zone);
        return d < currentClinicalDate || (d === currentClinicalDate && n.updatedAt < currentUpdatedAt);
      }),
    [notes, persistedNoteId, currentClinicalDate, currentUpdatedAt, visitDates, zone]
  );
  const visitsBefore = useMemo(
    () => (patientVisits ?? []).filter((v) => !v.deleted && v.id !== linkedVisitId && v.visitDate <= currentClinicalDate),
    [patientVisits, linkedVisitId, currentClinicalDate]
  );
  const followUp = useMemo(
    () =>
      sessionFollowUp(
        notesBefore,
        currentClinicalDate,
        progressEvery,
        visitDates,
        zone,
        visitsBefore.map((v) => v.visitDate)
      ),
    [notesBefore, visitsBefore, currentClinicalDate, progressEvery, visitDates, zone]
  );
  const problems = useMemo(() => problemList(notesBefore, visitDates, zone), [notesBefore, visitDates, zone]);
  const conditions = useMemo(
    () => [
      { text: linkedVisit?.condition, earlier: false },
      ...[...visitsBefore]
        .sort((a, b) => b.visitDate.localeCompare(a.visitDate))
        .map((v) => ({ text: v.condition, earlier: true })),
      { text: patient?.primaryCondition, earlier: visitsBefore.length > 0 },
    ],
    [linkedVisit, visitsBefore, patient]
  );
  const known = useMemo(
    () =>
      recordedAreas({
        drafts: notes.filter((n) => n.status === 'draft' && n.id !== persistedNoteId),
        conditions,
        seenBefore: visitsBefore.length > 0,
        known: problems.map((p) => p.key),
      }),
    [notes, persistedNoteId, conditions, visitsBefore, problems]
  );
  const conditionOnFile = conditions.find((c) => c.text?.trim())?.text?.trim() ?? '';
  const catalog = useLiveQuery(
    // A failed read only leaves the treatment names out of "visits since the last note".
    async () => {
      try {
        return await repos.treatmentCatalog.list(clinic.id, true);
      } catch {
        return [];
      }
    },
    [clinic.id]
  );
  const sinceLastNote = useMemo((): SinceLastNote | null => {
    const later = (a: string, b: string) => (a > b ? a : b);
    const noteOn = notesBefore
      .filter((n) => n.status === 'completed')
      .reduce((d, n) => later(d, clinicalDateFor(n, visitDates, zone)), '');
    const seenOn = visitsBefore.reduce((d, v) => later(d, v.visitDate), noteOn);
    if (!seenOn) return null;
    const without = visitsBefore.filter((v) => v.visitDate > noteOn);
    return {
      ...(noteOn ? { noteOn } : {}),
      seenOn,
      daysAgo: daysApart(seenOn, currentClinicalDate),
      visits: without.length,
      treatments: visitTreatmentLabels([...new Set(without.flatMap((v) => v.treatmentIds ?? []))], catalog ?? []),
    };
  }, [notesBefore, visitsBefore, visitDates, zone, currentClinicalDate, catalog]);

  const previousSession = useMemo(() => {
    const prev = completedSessions[0];
    return prev?.assessmentPayload
      ? {
          note: prev,
          payload: upcastSessionPayload(prev.assessmentPayload),
          clinicalDate: clinicalDateFor(prev, visitDates, zone),
        }
      : null;
  }, [completedSessions, visitDates, zone]);

  const previousReview = useMemo(() => {
    const prev = completedSessions.find((n) => isProgressReviewPayload(upcastSessionPayload(n.assessmentPayload!)));
    return prev?.assessmentPayload
      ? {
          note: prev,
          payload: upcastSessionPayload(prev.assessmentPayload),
          clinicalDate: clinicalDateFor(prev, visitDates, zone),
        }
      : null;
  }, [completedSessions, visitDates, zone]);

  const inheritedPathway = useMemo(() => {
    const before = notes.filter((n) => {
      const d = clinicalDateFor(n, visitDates, zone);
      return d < currentClinicalDate || (d === currentClinicalDate && n.updatedAt < currentUpdatedAt);
    });
    const from = latestPathwayNote(before, enrollmentId, persistedNoteId);
    return (from?.assessmentPayload?.pathway as PathwayRecord | undefined) ?? null;
  }, [notes, enrollmentId, visitDates, zone, persistedNoteId, currentClinicalDate, currentUpdatedAt]);

  const earlierEpisode = useMemo(
    () =>
      enrollmentId
        ? loadEpisodeNotes(notes, enrollmentId, { visitDates, timezone: zone, pathway: inheritedPathway }).filter(
            (e) =>
              e.note.id !== persistedNoteId &&
              (e.date < currentClinicalDate || (e.date === currentClinicalDate && e.note.updatedAt < currentUpdatedAt))
          )
        : [],
    [notes, enrollmentId, visitDates, zone, persistedNoteId, currentClinicalDate, currentUpdatedAt, inheritedPathway]
  );

  // Which visit of the patient's this is, by visit date: most visits have no note, so counting notes would call a
  // tenth visit "Visit 1". Only a note with no visit falls back to counting the episode's notes.
  const visitNumber = linkedVisit
    ? (patientVisits ?? []).filter((v) => !v.deleted && v.visitDate < linkedVisit.visitDate).length + 1
    : completedSessions.length + 1;

  // FM across the episode (read from the earlier notes, never copied). The assessment feeds the FM module's complaint
  // and history; it is the episode's latest assessment, whether or not it holds FM.
  const fmEpisode = useMemo(() => {
    const opts = {
      enrollmentId,
      exceptId: persistedNoteId,
      before: { date: currentClinicalDate, updatedAt: currentUpdatedAt, kind: 'session' as const },
      visitDates,
      zone,
    };
    const assessmentNote = latestEpisodeAssessment(notes, opts);
    return {
      earlier: episodeFmVisits(notes, opts),
      assessmentDate: assessmentNote ? clinicalDateFor(assessmentNote, visitDates, zone) : undefined,
      assessmentDraft: notes.some(
        (n) =>
          n.noteMode !== 'session' &&
          n.status === 'draft' &&
          (!enrollmentId || !n.enrollmentId || n.enrollmentId === enrollmentId)
      ),
      assessment: assessmentNote?.assessmentPayload ? upcastToV14(assessmentNote.assessmentPayload) : null,
      clinicalDate: currentClinicalDate,
      lastPain: latestEpisodePain(notes, opts),
    };
  }, [notes, enrollmentId, persistedNoteId, currentClinicalDate, currentUpdatedAt, visitDates, zone]);

  const visitTreatments =
    useLiveQuery(() => loadVisitTreatments(clinic.id, linkedVisitId), [clinic.id, linkedVisitId]) ?? NO_TREATMENTS;

  const completeVisitAppointment =
    canCollectPayment && linkedAppointment && !linkedAppointment.visitId && !linkedVisitId
      ? linkedAppointment
      : null;

  function update<K extends keyof SessionNotePayload>(key: K, value: SessionNotePayload[K]) {
    setPayload((p) => ({ ...p, [key]: value }));
  }

  return {
    ready,
    patient,
    therapists,
    canViewClinicalNotes,
    canPrintNotes: Boolean(canPrintNotes),
    canUseExercises: Boolean(canUseExercises),
    therapistId,
    setTherapistId,
    payload,
    update,
    setPayload,
    persistedNoteId,
    enrollmentId,
    enrollment,
    careSetting,
    progressEvery,
    updateEnrollmentSettings,
    notes,
    picture,
    followUp,
    problems,
    recordedAreas: known,
    conditionOnFile,
    sinceLastNote,
    assessmentMissing,
    latestAssessment,
    fmEpisode,
    fmLocked,
    previousSession,
    previousReview,
    earlierEpisode,
    inheritedPathway,
    visitNumber,
    status,
    reopened,
    canReopen,
    reopen,
    finishEditing,
    justCompleted,
    setJustCompleted,
    readOnly,
    readOnlyReason,
    readOnlyBanner,
    canChangeTherapist,
    canStartOwnDraft,
    startOwnDraft,
    /** The date of the visit this note documents, for starting a home program on that day. */
    visitDate: linkedVisit?.visitDate ?? null,
    /** The visit this note documents, so an assessment started from here is linked to it too. */
    linkedVisitId,
    visitTreatments,
    completeVisitAppointment,
    busy,
    error,
    setError,
    saveIndicator: effectiveSaveIndicator,
    syncError,
    save,
    flushDraft,
  };
}
