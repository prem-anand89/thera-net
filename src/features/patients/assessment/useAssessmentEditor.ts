import { useCallback, useEffect, useRef, useState } from 'react';
import { useBlocker } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { useWorkspaceScope } from '@/app/useWorkspaceScope';
import { clinicTimezone } from '@/domain/clinicRegion';
import { computeDerivedFieldsV14, emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { usualTreatments, type TreatmentCategory } from '@/domain/assessment/treatmentCatalog';
import { upcastToV14 } from '@/domain/assessment/upcast';
import { attendingSourceLabel, defaultAttendingTherapist, type AttendingSource } from '@/domain/assessment/attendingTherapist';
import { carryChiefComplaint, hasCarriableComplaint } from '@/domain/assessment/carryForward';
import { carryOutcomes } from '@/domain/assessment/outcomes';
import type { Appointment, Patient, Therapist } from '@/domain/types';
import { syncFailureHeadline } from '@/domain/syncCopy';
import { db } from '@/lib/db';
import { toFriendlyMessage } from '@/lib/errors';
import { askConfirm } from '@/lib/notify';
import { useUnsavedWorkProbe } from '@/lib/unsavedWork';
import { clinicToday } from '@/features/hep/useHepData';
import { consultationNoteService, repos } from '@/services';

export type AssessmentSectionKey =
  'chiefComplaint' | 'history' | 'safety' | 'objective' | 'impression' | 'intervention' | 'plan';

export interface UseAssessmentEditorArgs {
  patientId: string;
  noteId?: string;
  visitId: string | null;
  appointmentId: string | null;
  onNoteIdResolved?: (id: string) => void;
  /** Called after an explicit save that should leave the editor, with the status that was saved. */
  onSaved: (savedStatus: 'draft' | 'completed') => void;
}

export interface AssessmentEditorState {
  ready: boolean;
  patient: Patient | undefined;
  therapists: Therapist[] | undefined;
  canViewClinicalNotes: boolean;
  canPrintNotes: boolean;
  therapistId: string;
  setTherapistId: (id: string) => void;
  /** Why the attending therapist has its current value, or '' once a person has chosen / for older notes. */
  therapistSourceLabel: string;
  noteMode: 'initial' | 'followup';
  payload: AssessmentPayloadV14;
  previous: AssessmentPayloadV14 | null;
  /** Date (YYYY-MM-DD) the previous assessment was last saved; null when there is none. */
  previousDate: string | null;
  canCollectPayment: boolean;
  canUseExercises: boolean;
  /** The appointment this note came from, while it has no visit logged; null otherwise. */
  unvisitedAppointment: Appointment | null;
  usual: Record<TreatmentCategory, string[]> | null;
  setPayload: React.Dispatch<React.SetStateAction<AssessmentPayloadV14>>;
  updatePayload: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  status: 'draft' | 'completed';
  readOnly: boolean;
  readOnlyReason: 'completed' | 'colleague' | 'unlinked' | null;
  readOnlyBanner: string | null;
  canChangeTherapist: boolean;
  canStartOwnDraft: boolean;
  startOwnDraft: () => Promise<void>;
  persistedNoteId: string | undefined;
  visitDate: string | null;
  today: string;
  clinicTimezone?: string;
  lastSavedAt?: string | null;
  busy: boolean;
  error: string | null;
  setError: (e: string | null) => void;
  saveIndicator: 'saved' | 'saving' | 'unsaved' | 'failed';
  syncError: string | null;
  isDirty: boolean;
  isEmpty: boolean;
  bypassNextBlock: () => void;
  save: (
    nextStatus: 'draft' | 'completed',
    options?: { skipRedFlagConfirm?: boolean; stay?: boolean }
  ) => Promise<boolean>;
}

/**
 * State, Dexie hydration, carry-forward (history only — never red flags),
 * debounced autosave, unsaved-changes guard, and explicit save/complete for
 * the v1.4 Assessment editor.
 */
export function useAssessmentEditor({
  patientId,
  noteId,
  visitId,
  appointmentId,
  onNoteIdResolved,
  onSaved,
}: UseAssessmentEditorArgs): AssessmentEditorState {
  const clinic = useClinic();
  const { canViewClinicalNotes, canPrintNotes, canCollectPayment, canUseExercises } = usePermissions();
  const { isAdmin, myTherapistId, isUnlinkedTherapist } = useWorkspaceScope();
  const confirmingRedFlagsRef = useRef(false);

  const patient = useLiveQuery(() => repos.patients.get(patientId), [patientId]);
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id), [clinic.id]);
  const existingNote = useLiveQuery(
    () => (noteId ? repos.consultationNotes.get(noteId) : Promise.resolve(undefined)),
    [noteId]
  );

  const linkedVisitId = existingNote?.visitId ?? visitId ?? null;
  const linkedVisit = useLiveQuery(
    () => (linkedVisitId ? repos.visits.get(linkedVisitId) : undefined),
    [linkedVisitId]
  );
  // The appointment this note was started from, when no visit is logged for it yet: the post-Complete banner offers
  // "Complete visit & payment" for it (the same visit-logging flow as the appointment's Complete visit).
  const noteAppointmentId = existingNote?.appointmentId ?? appointmentId ?? null;
  const unvisitedAppointment = useLiveQuery(async () => {
    if (!noteAppointmentId) return null;
    const all = await repos.appointments.listByClinic(clinic.id);
    const a = all.find((x) => x.id === noteAppointmentId);
    return a && !a.visitId ? a : null;
  }, [noteAppointmentId, clinic.id]);

  // The patient's most recent visit's therapist: the fallback attending therapist for an admin with no visit link.
  const lastVisitTherapistId = useLiveQuery(
    async () => {
      const list = await repos.visits.list({ clinicId: clinic.id, patientId });
      return [...list].sort((a, b) => b.visitDate.localeCompare(a.visitDate))[0]?.therapistId ?? null;
    },
    [clinic.id, patientId]
  );

  const [therapistId, setTherapistIdState] = useState('');
  const [therapistSource, setTherapistSource] = useState<AttendingSource | null>(null);
  const [noteMode, setNoteMode] = useState<'initial' | 'followup'>('initial');
  const [enrollmentId, setEnrollmentId] = useState<string | null>(null);
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => emptyPayloadV14());
  const [previous, setPrevious] = useState<AssessmentPayloadV14 | null>(null);
  const [previousDate, setPreviousDate] = useState<string | null>(null);
  const [usual, setUsual] = useState<Record<TreatmentCategory, string[]> | null>(null);
  const [status, setStatus] = useState<'draft' | 'completed'>('draft');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [persistedNoteId, setPersistedNoteId] = useState<string | undefined>(noteId);
  const [saveIndicator, setSaveIndicator] = useState<'saved' | 'saving' | 'unsaved'>('saved');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hydratedNoteIdRef = useRef<string | null>(null);
  const notifiedNoteIdRef = useRef<string | null>(noteId ?? null);
  const startedOwnRef = useRef(false);
  const userEditedTherapistRef = useRef(false);
  const latestPayloadRef = useRef(payload);
  latestPayloadRef.current = payload;
  const latestTherapistIdRef = useRef(therapistId);
  latestTherapistIdRef.current = therapistId;

  const setTherapistId = useCallback(
    (id: string) => {
      if (!isAdmin) return;
      userEditedTherapistRef.current = true;
      setTherapistSource(null);
      setTherapistIdState(id);
    },
    [isAdmin]
  );

  const failedOutbox = useLiveQuery(
    async () =>
      persistedNoteId
        ? db.outbox
            .filter(
              (e) =>
                e.table === 'consultation_notes' &&
                e.rowId === persistedNoteId &&
                Boolean(e.error)
            )
            .first()
        : undefined,
    [persistedNoteId]
  );

  const notifyNoteId = useCallback(
    (id: string) => {
      if (notifiedNoteIdRef.current === id) return;
      notifiedNoteIdRef.current = id;
      onNoteIdResolved?.(id);
    },
    [onNoteIdResolved]
  );

  useEffect(() => {
    if (noteId) setPersistedNoteId(noteId);
  }, [noteId]);

  const savedSnapshotRef = useRef<string>(
    JSON.stringify({ payload: emptyPayloadV14(), therapistId: '' })
  );
  const isDirtyRef = useRef(false);
  const skipNextBlockRef = useRef(false);
  useUnsavedWorkProbe(() => isDirtyRef.current);

  useEffect(() => {
    if (therapistId || persistedNoteId || existingNote) return;
    if (linkedVisitId && !linkedVisit) return; // wait for the visit to load
    if (!therapists || lastVisitTherapistId === undefined) return;
    const picked = defaultAttendingTherapist({
      isAdmin,
      myTherapistId,
      linkedVisitTherapistId: linkedVisit?.therapistId,
      lastVisitTherapistId,
      activeTherapistIds: therapists.filter((t) => t.active !== false).map((t) => t.id),
    });
    if (!picked) return; // nobody sensible: the editor asks, and saving waits for a choice
    setTherapistIdState(picked.therapistId);
    setTherapistSource(picked.source);
    if (!userEditedTherapistRef.current) {
      savedSnapshotRef.current = JSON.stringify({
        payload: latestPayloadRef.current,
        therapistId: picked.therapistId,
      });
    }
  }, [therapists, therapistId, persistedNoteId, existingNote, linkedVisitId, linkedVisit, myTherapistId, isAdmin, lastVisitTherapistId]);

  const ownerName =
    therapists?.find((t) => t.id === therapistId)?.name ?? 'another therapist';

  const readOnlyReason: 'completed' | 'colleague' | 'unlinked' | null =
    status === 'completed'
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

  const payloadJson = JSON.stringify(payload);
  const currentSnapshot = JSON.stringify({ payload, therapistId });
  const isDirty = ready && !readOnly && currentSnapshot !== savedSnapshotRef.current;
  const isEmpty =
    !persistedNoteId &&
    payloadJson === JSON.stringify(emptyPayloadV14(enrollmentId ?? '', noteMode));

  const syncError: string | null = failedOutbox?.error
    ? failedOutbox.errorCode === '42501' || /42501|row-level security/i.test(failedOutbox.error)
      ? `This note belongs to ${ownerName}. Only they or an admin can save changes.`
      : toFriendlyMessage({ message: failedOutbox.error, code: failedOutbox.errorCode }) ||
        syncFailureHeadline(['consultation_notes'])
    : null;

  const effectiveSaveIndicator: 'saved' | 'saving' | 'unsaved' | 'failed' = failedOutbox?.error
    ? 'failed'
    : saveIndicator;

  useEffect(() => {
    isDirtyRef.current = isDirty;
    if (isDirty) {
      setSaveIndicator((prev) => (prev === 'saving' ? prev : 'unsaved'));
    }
  }, [isDirty]);

  const bypassNextBlock = useCallback(() => {
    skipNextBlockRef.current = true;
  }, []);

  useBlocker({
    shouldBlockFn: () => {
      if (skipNextBlockRef.current) {
        skipNextBlockRef.current = false;
        return false;
      }
      if (!isDirtyRef.current) return false;
      return !confirm('You have unsaved changes on this assessment. Leave without saving?');
    },
    enableBeforeUnload: () => isDirtyRef.current,
  });

  useEffect(() => {
    let cancelled = false;
    async function init() {
      const latestCompletedOtherThan = (
        notes: Awaited<ReturnType<typeof repos.consultationNotes.listByPatient>>,
        currentId?: string
      ) =>
        [...notes]
          .filter(
            (n) =>
              n.id !== currentId &&
              n.status === 'completed' &&
              n.noteMode !== 'session' &&
              n.assessmentPayload
          )
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];

      if (noteId) {
        if (hydratedNoteIdRef.current === noteId) return;
        if (!existingNote) return;
        const priorAll = await repos.consultationNotes.listByPatient(clinic.id, patientId);
        if (cancelled) return;
        const latestPrior = latestCompletedOtherThan(priorAll, existingNote.id);
        hydratedNoteIdRef.current = noteId;
        setEnrollmentId(existingNote.enrollmentId);
        const mode = existingNote.noteMode === 'followup' ? 'followup' : 'initial';
        setNoteMode(mode);
        setStatus(existingNote.status === 'completed' ? 'completed' : 'draft');
        setTherapistIdState(existingNote.therapistId);
        setPersistedNoteId(existingNote.id);
        setPrevious(
          latestPrior?.assessmentPayload ? upcastToV14(latestPrior.assessmentPayload) : null
        );
        setPreviousDate(latestPrior?.assessmentPayload ? latestPrior.updatedAt.slice(0, 10) : null);
        const hydrated = existingNote.assessmentPayload
          ? upcastToV14(existingNote.assessmentPayload)
          : emptyPayloadV14(existingNote.enrollmentId ?? '', mode);
        setPayload(hydrated);
        savedSnapshotRef.current = JSON.stringify({
          payload: hydrated,
          therapistId: existingNote.therapistId,
        });
        setLastSavedAt(existingNote.updatedAt ?? null);
        setSaveIndicator('saved');
        setReady(true);
        return;
      }

      const openDraft = startedOwnRef.current
        ? undefined
        : await repos.consultationNotes.getOpenDraft(clinic.id, patientId, [
            'initial',
            'followup',
          ]);
      if (openDraft) {
        const priorAll = await repos.consultationNotes.listByPatient(clinic.id, patientId);
        if (cancelled) return;
        const latestPrior = latestCompletedOtherThan(priorAll, openDraft.id);
        hydratedNoteIdRef.current = openDraft.id;
        setEnrollmentId(openDraft.enrollmentId);
        const mode = openDraft.noteMode === 'followup' ? 'followup' : 'initial';
        setNoteMode(mode);
        setStatus(openDraft.status === 'completed' ? 'completed' : 'draft');
        setTherapistIdState(openDraft.therapistId);
        setPersistedNoteId(openDraft.id);
        setPrevious(
          latestPrior?.assessmentPayload ? upcastToV14(latestPrior.assessmentPayload) : null
        );
        setPreviousDate(latestPrior?.assessmentPayload ? latestPrior.updatedAt.slice(0, 10) : null);
        const hydrated = openDraft.assessmentPayload
          ? upcastToV14(openDraft.assessmentPayload)
          : emptyPayloadV14(openDraft.enrollmentId ?? '', mode);
        setPayload(hydrated);
        savedSnapshotRef.current = JSON.stringify({
          payload: hydrated,
          therapistId: openDraft.therapistId,
        });
        setLastSavedAt(openDraft.updatedAt ?? null);
        setSaveIndicator('saved');
        setReady(true);
        // Only promote URL to /notes/$noteId when the user can edit this draft (so a non-admin
        // landing on a colleague's draft stays on /notes/new and can click "Start my own assessment").
        if (isAdmin || openDraft.therapistId === myTherapistId) {
          notifyNoteId(openDraft.id);
        }
        return;
      }

      const enrollment = await consultationNoteService.getOrCreateActiveEnrollment(
        clinic.id,
        patientId
      );
      const mode = await consultationNoteService.heavyModeFor(enrollment.id);
      if (cancelled) return;
      setEnrollmentId(enrollment.id);
      setNoteMode(mode);

      // Carry forward History only from the patient's latest signed assessment.
      // Red flags are NEVER carried forward (plan section 0 / spec rule 3).
      const priorAll = await repos.consultationNotes.listByPatient(clinic.id, patientId);
      const latestSigned = latestCompletedOtherThan(priorAll);

      const fresh = emptyPayloadV14(enrollment.id, mode);
      const prevPayload = latestSigned?.assessmentPayload
        ? upcastToV14(latestSigned.assessmentPayload)
        : null;
      if (latestSigned && prevPayload) {
        const hasHistory = Boolean(
          prevPayload.history.surgeries?.length ||
          prevPayload.history.traumas?.length ||
          prevPayload.history.previousPainHistory?.length ||
          prevPayload.history.medicalConditions?.length ||
          prevPayload.history.medications?.trim() ||
          prevPayload.history.allergies?.trim() ||
          prevPayload.history.family?.length
        );
        if (hasHistory) {
          fresh.history = prevPayload.history;
          fresh.historyCarried = {
            from: latestSigned.updatedAt.slice(0, 10),
            confirmed: false,
          };
        }
        // Re-assessment: last time's outcome measures come back empty with "last" beside them (outcome plan, 2026-11-28).
        if (mode === 'followup') {
          const carried = carryOutcomes(prevPayload.outcomes);
          if (carried.length) fresh.outcomes = carried;
        }
        // Re-assessment: start from last time's complaint (pain now and course asked fresh; owner, 2026-11-27).
        if (mode === 'followup' && hasCarriableComplaint(prevPayload.chiefComplaint)) {
          fresh.chiefComplaint = carryChiefComplaint(prevPayload.chiefComplaint);
          fresh.chiefComplaintCarried = {
            from: latestSigned.updatedAt.slice(0, 10),
            confirmed: false,
          };
        }
      }
      if (cancelled) return;
      setPrevious(prevPayload);
      setPreviousDate(prevPayload && latestSigned ? latestSigned.updatedAt.slice(0, 10) : null);
      setPayload(fresh);
      savedSnapshotRef.current = JSON.stringify({
        payload: fresh,
        therapistId: !isAdmin ? (myTherapistId ?? '') : latestTherapistIdRef.current,
      });
      setLastSavedAt(null);
      setSaveIndicator('saved');
      setReady(true);
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [noteId, existingNote, clinic.id, patientId, notifyNoteId, isAdmin, myTherapistId]);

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
    setTherapistIdState(myTherapistId);

    const enrollment = await consultationNoteService.getOrCreateActiveEnrollment(
      clinic.id,
      patientId
    );
    const mode = await consultationNoteService.heavyModeFor(enrollment.id);
    const priorAll = await repos.consultationNotes.listByPatient(clinic.id, patientId);
    const latestSigned = [...priorAll]
      .filter((n) => n.status === 'completed' && n.noteMode !== 'session' && n.assessmentPayload)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];

    const fresh = emptyPayloadV14(enrollment.id, mode);
    const prevPayload = latestSigned?.assessmentPayload
      ? upcastToV14(latestSigned.assessmentPayload)
      : null;
    if (latestSigned && prevPayload) {
      const hasHistory = Boolean(
        prevPayload.history.surgeries?.length ||
        prevPayload.history.traumas?.length ||
        prevPayload.history.previousPainHistory?.length ||
        prevPayload.history.medicalConditions?.length ||
        prevPayload.history.medications?.trim() ||
        prevPayload.history.allergies?.trim() ||
        prevPayload.history.family?.length
      );
      if (hasHistory) {
        fresh.history = prevPayload.history;
        fresh.historyCarried = { from: latestSigned.updatedAt.slice(0, 10), confirmed: false };
      }
      if (mode === 'followup') {
        const carried = carryOutcomes(prevPayload.outcomes);
        if (carried.length) fresh.outcomes = carried;
      }
      if (mode === 'followup' && hasCarriableComplaint(prevPayload.chiefComplaint)) {
        fresh.chiefComplaint = carryChiefComplaint(prevPayload.chiefComplaint);
        fresh.chiefComplaintCarried = {
          from: latestSigned.updatedAt.slice(0, 10),
          confirmed: false,
        };
      }
    }
    setEnrollmentId(enrollment.id);
    setNoteMode(mode);
    setPrevious(prevPayload);
    setPreviousDate(prevPayload && latestSigned ? latestSigned.updatedAt.slice(0, 10) : null);
    setPayload(fresh);
    savedSnapshotRef.current = JSON.stringify({ payload: fresh, therapistId: myTherapistId });
    isDirtyRef.current = false;
    setLastSavedAt(null);
    setSaveIndicator('saved');
    setReady(true);
  }, [clinic.id, patientId, myTherapistId]);

  useEffect(() => {
    if (!therapistId) {
      setUsual(null);
      return;
    }
    let cancelled = false;
    async function loadUsual() {
      const notes = await repos.consultationNotes.listByClinic(clinic.id);
      if (cancelled) return;
      const payloads = notes
        .filter(
          (n) =>
            n.therapistId === therapistId &&
            n.id !== persistedNoteId &&
            n.id !== noteId &&
            n.noteMode !== 'session' &&
            Boolean(n.assessmentPayload)
        )
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((n) => upcastToV14(n.assessmentPayload!));
      setUsual(usualTreatments(payloads));
    }
    // "Your usual" is a convenience: if the notes can't be read, the rows fall back to the defaults.
    loadUsual().catch(() => {
      if (!cancelled) setUsual(null);
    });
    return () => {
      cancelled = true;
    };
  }, [clinic.id, therapistId, persistedNoteId, noteId]);

  const derived = computeDerivedFieldsV14(payload);

  const persistDraft = useCallback(
    async (options: {
      nextStatus: 'draft' | 'completed';
      explicit: boolean;
      skipRedFlagConfirm?: boolean;
      stay?: boolean;
    }) => {
      const { nextStatus, explicit, skipRedFlagConfirm, stay } = options;
      if (readOnly || !enrollmentId) return false;
      if (!therapistId) {
        if (explicit) setError('Choose the attending therapist before saving.');
        return false;
      }

      if (explicit && nextStatus === 'completed') {
        const hasRegion = Boolean(payload.chiefComplaint.anatomicalRegion);
        const hasSystemic = Boolean(payload.chiefComplaint.systemicSymptoms?.length);
        if (!hasRegion && !hasSystemic) {
          setError('Select an anatomical region (or a systemic complaint) before completing.');
          return false;
        }
        if (derived.redFlagCount > 0 && !skipRedFlagConfirm) {
          if (confirmingRedFlagsRef.current) return false;
          confirmingRedFlagsRef.current = true;
          const proceed = await askConfirm({
            title: 'Complete assessment with red flags?',
            message: `This assessment has ${derived.redFlagCount} red flag${derived.redFlagCount > 1 ? 's' : ''} marked Yes in Safety.`,
            confirmLabel: 'Complete assessment',
          }).finally(() => {
            confirmingRedFlagsRef.current = false;
          });
          if (!proceed) return false;
        }
      }

      if (explicit) setBusy(true);
      else setSaveIndicator('saving');
      setError(null);

      try {
        const saved = await consultationNoteService.saveAssessmentV14(
          {
            id: persistedNoteId ?? existingNote?.id,
            clinicId: clinic.id,
            patientId,
            therapistId,
            visitId: existingNote?.visitId ?? visitId ?? null,
            appointmentId: existingNote?.appointmentId ?? appointmentId ?? null,
            enrollmentId,
            noteMode,
            authorizedSessionCount: null,
          },
          payload,
          nextStatus
        );
        setPersistedNoteId(saved.id);
        hydratedNoteIdRef.current = saved.id;
        savedSnapshotRef.current = JSON.stringify({ payload, therapistId });
        isDirtyRef.current = false;
        setStatus(nextStatus);
        setLastSavedAt(saved.updatedAt || new Date().toISOString());
        setSaveIndicator('saved');
        notifyNoteId(saved.id);
        if (explicit && !stay) onSaved(nextStatus);
        return true;
      } catch (e) {
        if (explicit) setError(toFriendlyMessage(e));
        else setSaveIndicator('unsaved');
        return false;
      } finally {
        if (explicit) setBusy(false);
      }
    },
    [
      readOnly,
      enrollmentId,
      therapistId,
      payload,
      derived.redFlagCount,
      persistedNoteId,
      existingNote?.id,
      existingNote?.visitId,
      existingNote?.appointmentId,
      clinic.id,
      patientId,
      visitId,
      appointmentId,
      noteMode,
      notifyNoteId,
      onSaved,
    ]
  );

  useEffect(() => {
    if (!ready || readOnly || !enrollmentId || !therapistId) return;
    if (!isDirtyRef.current) return;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(() => {
      void persistDraft({ nextStatus: 'draft', explicit: false });
    }, 2500);
    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, [payload, ready, readOnly, enrollmentId, therapistId, persistDraft]);

  const updatePayload = useCallback(
    (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => {
      setPayload((prev) => updater(prev));
    },
    []
  );

  const save = useCallback(
    async (
      nextStatus: 'draft' | 'completed',
      options?: { skipRedFlagConfirm?: boolean; stay?: boolean }
    ): Promise<boolean> =>
      persistDraft({
        nextStatus,
        explicit: true,
        skipRedFlagConfirm: options?.skipRedFlagConfirm,
        stay: options?.stay,
      }),
    [persistDraft]
  );

  return {
    ready,
    patient,
    therapists,
    canViewClinicalNotes,
    canPrintNotes,
    therapistId,
    setTherapistId,
    therapistSourceLabel: attendingSourceLabel(therapistSource),
    noteMode,
    payload,
    previous,
    previousDate,
    canCollectPayment,
    canUseExercises,
    unvisitedAppointment: unvisitedAppointment && !linkedVisitId ? unvisitedAppointment : null,
    usual,
    setPayload,
    updatePayload,
    status,
    readOnly,
    readOnlyReason,
    readOnlyBanner,
    canChangeTherapist,
    canStartOwnDraft,
    startOwnDraft,
    persistedNoteId,
    visitDate: linkedVisit?.visitDate ?? null,
    today: clinicToday(clinic ?? {}),
    clinicTimezone: clinicTimezone(clinic ?? {}),
    lastSavedAt,
    busy,
    error,
    setError,
    saveIndicator: effectiveSaveIndicator,
    syncError,
    isDirty,
    isEmpty,
    bypassNextBlock,
    save,
  };
}
