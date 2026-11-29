import { useUnsavedWorkProbe } from '@/lib/unsavedWork';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useBlocker } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { useWorkspaceScope } from '@/app/useWorkspaceScope';
import { syncFailureHeadline } from '@/domain/syncCopy';
import { db } from '@/lib/db';
import { repos, consultationNoteService } from '@/services';
import { toFriendlyMessage } from '@/lib/errors';
import {
  emptySessionPayload,
  upcastSessionPayload,
  type SessionNotePayload,
} from '@/domain/sessionNote';
import type { Patient, Therapist } from '@/domain/types';

export interface UseSessionNoteEditorArgs {
  patientId: string;
  /** The visit this note documents. For the single-visit editor this is the
   *  `visitId` search param; for the batch editor, the queue's current
   *  visit id. */
  visitId: string | null;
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
  onSaved: () => void;
}

export interface SessionNoteEditor {
  ready: boolean;
  patient: Patient | undefined;
  therapists: Therapist[] | undefined;
  canViewClinicalNotes: boolean;
  therapistId: string;
  setTherapistId: (id: string) => void;
  payload: SessionNotePayload;
  update: <K extends keyof SessionNotePayload>(key: K, value: SessionNotePayload[K]) => void;
  status: 'draft' | 'completed';
  readOnly: boolean;
  readOnlyReason: 'completed' | 'colleague' | 'unlinked' | null;
  readOnlyBanner: string | null;
  canChangeTherapist: boolean;
  canStartOwnDraft: boolean;
  startOwnDraft: () => Promise<void>;
  /** The date of the visit this note documents, for starting a home program on that day. */
  visitDate: string | null;
  busy: boolean;
  error: string | null;
  setError: (e: string | null) => void;
  saveIndicator: 'saved' | 'saving' | 'unsaved' | 'failed';
  syncError: string | null;
  save: (nextStatus: 'draft' | 'completed') => Promise<void>;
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
  noteId,
  onNoteIdResolved,
  onSaved,
}: UseSessionNoteEditorArgs): SessionNoteEditor {
  const clinic = useClinic();
  const { canViewClinicalNotes } = usePermissions();
  const { isAdmin, myTherapistId, isUnlinkedTherapist } = useWorkspaceScope();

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

  const [therapistId, setTherapistIdState] = useState('');
  const [enrollmentId, setEnrollmentId] = useState<string | null>(null);
  const [payload, setPayload] = useState<SessionNotePayload>(emptySessionPayload(''));
  const [status, setStatus] = useState<'draft' | 'completed'>('draft');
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

  const setTherapistId = useCallback(
    (id: string) => {
      if (!isAdmin) return;
      userEditedTherapistRef.current = true;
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

  // Same "don't clobber an in-progress edit" guard NoteEditorPage uses:
  // once this exact note has been hydrated once, a later live-query
  // emission (a sync pull, the same note open elsewhere) must not
  // re-overwrite unsaved local edits.
  const hydratedNoteIdRef = useRef<string | null>(null);

  // Dedupes onNoteIdResolved so it fires exactly once per note id, not on
  // every autosave tick once a note already has one.
  const notifiedNoteIdRef = useRef<string | null>(noteId ?? null);
  const notifyNoteId = useCallback(
    (id: string) => {
      if (notifiedNoteIdRef.current === id) return;
      notifiedNoteIdRef.current = id;
      onNoteIdResolved?.(id);
    },
    [onNoteIdResolved]
  );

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
            payload: latestPayloadRef.current,
            therapistId: myTherapistId,
          });
        }
      }
      return;
    }
    if (linkedVisit) {
      setTherapistIdState(linkedVisit.therapistId);
      if (!userEditedTherapistRef.current) {
        savedSnapshotRef.current = JSON.stringify({
          payload: latestPayloadRef.current,
          therapistId: linkedVisit.therapistId,
        });
      }
    } else if (!linkedVisitId && therapists && therapists.length > 0) {
      const mine =
        myTherapistId && therapists.some((t) => t.id === myTherapistId) ? myTherapistId : null;
      const chosen = mine ?? therapists[0].id;
      setTherapistIdState(chosen);
      if (!userEditedTherapistRef.current) {
        savedSnapshotRef.current = JSON.stringify({
          payload: latestPayloadRef.current,
          therapistId: chosen,
        });
      }
    }
  }, [therapistId, persistedNoteId, existingNote, linkedVisit, linkedVisitId, therapists, isAdmin, myTherapistId]);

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

  const syncError: string | null = failedOutbox?.error
    ? failedOutbox.errorCode === '42501' || /42501|row-level security/i.test(failedOutbox.error)
      ? `This note belongs to ${ownerName}. Only they or an admin can save changes.`
      : toFriendlyMessage({ message: failedOutbox.error, code: failedOutbox.errorCode }) ||
        syncFailureHeadline(['consultation_notes'])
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
      const fresh = emptySessionPayload(enrollment.id);
      setPayload(fresh);
      savedSnapshotRef.current = JSON.stringify({
        payload: fresh,
        therapistId: !isAdmin ? (myTherapistId ?? '') : latestTherapistIdRef.current,
      });
      setReady(true);
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [noteId, existingNote, clinic.id, patientId, visitId, notifyNoteId, isAdmin, myTherapistId]);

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
    setEnrollmentId(enrollment.id);
    const fresh = emptySessionPayload(enrollment.id);
    setPayload(fresh);
    savedSnapshotRef.current = JSON.stringify({ payload: fresh, therapistId: myTherapistId });
    isDirtyRef.current = false;
    setSaveIndicator('saved');
    setReady(true);
  }, [clinic.id, patientId, myTherapistId]);

  const persistDraft = useCallback(
    async (options: { nextStatus: 'draft' | 'completed'; explicit: boolean }) => {
      const { nextStatus, explicit } = options;
      if (readOnly || !enrollmentId || !therapistId) return false;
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
            enrollmentId,
            authorizedSessionCount: null,
          },
          payload,
          nextStatus
        );
        setPersistedNoteId(saved.id);
        hydratedNoteIdRef.current = saved.id;
        savedSnapshotRef.current = JSON.stringify({ payload, therapistId });
        isDirtyRef.current = false;
        setSaveIndicator('saved');
        notifyNoteId(saved.id);
        if (explicit) {
          onSaved();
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
      payload,
      persistedNoteId,
      existingNote?.id,
      existingNote?.visitId,
      clinic.id,
      patientId,
      visitId,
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

  const save = useCallback(
    async (nextStatus: 'draft' | 'completed') => {
      await persistDraft({ nextStatus, explicit: true });
    },
    [persistDraft]
  );

  function update<K extends keyof SessionNotePayload>(key: K, value: SessionNotePayload[K]) {
    setPayload((p) => ({ ...p, [key]: value }));
  }

  return {
    ready,
    patient,
    therapists,
    canViewClinicalNotes,
    therapistId,
    setTherapistId,
    payload,
    update,
    status,
    readOnly,
    readOnlyReason,
    readOnlyBanner,
    canChangeTherapist,
    canStartOwnDraft,
    startOwnDraft,
    /** The date of the visit this note documents (for starting a home program on that day). */
    visitDate: linkedVisit?.visitDate ?? null,
    busy,
    error,
    setError,
    saveIndicator: effectiveSaveIndicator,
    syncError,
    save,
  };
}
