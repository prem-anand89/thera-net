import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBlocker } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { useWorkspaceScope } from '@/app/useWorkspaceScope';
import { clinicTimezone } from '@/domain/clinicRegion';
import { clinicalDateFor, stampedDate } from '@/domain/assessment/clinicalPicture';
import { episodeFmVisits } from '@/domain/fm/fmEpisode';
import type { EarlierVisit } from '@/domain/fm/fmGrid';
import { computeDerivedFieldsV14, emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { usualTreatments, type TreatmentCategory } from '@/domain/assessment/treatmentCatalog';
import { sameAthleteProfile } from '@/domain/athleteProfile';
import { unlockedPacks } from '@/domain/sports/packs';
import { upcastToV14 } from '@/domain/assessment/upcast';
import { attendingSourceLabel, defaultAttendingTherapist, type AttendingSource } from '@/domain/assessment/attendingTherapist';
import { safetyHistory, type SafetyHistory } from '@/domain/assessment/safetyHistory';
import { buildFreshAssessment, isBefore, latestCompletedAssessment, latestPathwayNote } from '@/domain/assessment/freshAssessment';
import type { Appointment, ConsultationNote, Patient, Therapist } from '@/domain/types';
import { syncFailureHeadline } from '@/domain/syncCopy';
import { db } from '@/lib/db';
import { toFriendlyMessage } from '@/lib/errors';
import { askConfirm, notify } from '@/lib/notify';
import { NEWER_COPY_TOAST, NewerCopyError, useNewerCopy } from '../useNewerCopy';
import { useUnsavedWorkProbe } from '@/lib/unsavedWork';
import { clinicToday } from '@/features/hep/useHepData';
import { consultationNoteService, repos } from '@/services';
import { isNoteReopened } from '@/services/consultationNoteService';
import { loadEpisodeNotes, type EpisodeNote } from '@/domain/sports/episode';

const LOADING = Symbol('loading');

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
  /** `/notes/$noteId` names a note that is not on this device (yet) or belongs to another patient: nothing is shown or saved. */
  notFound: boolean;
  /** This draft had no treatment episode and joined the current one when it was saved. */
  episodeLinked?: boolean;
  /** The copy of this note that arrived from another device while it was open here; saving waits until one is chosen. */
  newerCopy?: ConsultationNote | null;
  keepMine?: () => void;
  patient: Patient | undefined;
  therapists: Therapist[] | undefined;
  canViewClinicalNotes: boolean;
  canPrintNotes: boolean;
  therapistId: string;
  setTherapistId: (id: string) => void;
  /** The signed-in person's name, for what they record themselves (the consent tick). */
  myName?: string;
  /** Why the attending therapist has its current value, or '' once a person has chosen / for older notes. */
  therapistSourceLabel: string;
  noteMode: 'initial' | 'followup';
  payload: AssessmentPayloadV14;
  previous: AssessmentPayloadV14 | null;
  /** Clinical date (YYYY-MM-DD) of the previous assessment; null when there is none. */
  previousDate: string | null;
  /** The last answer to each medical precaution in the patient's other completed assessments. */
  lastSafety: SafetyHistory;
  /** Earlier FM visits of this episode (assessments and session notes), by clinical date; read, never copied. */
  earlierFmVisits: EarlierVisit[];
  /** This note's clinical date (YYYY-MM-DD), for the PV grid's "Today" heading. */
  fmVisitDate: string;
  /** The date is the note's own stamp and can be corrected: no visit is linked and the note is open for editing. */
  canSetAssessmentDate?: boolean;
  setAssessmentDate?: (date: string) => void;
  /** Other completed notes of this enrollment (the open note excluded), oldest first: "last", healthy baseline and weights for the battery. */
  episodeBatteryNotes: EpisodeNote[];
  canCollectPayment: boolean;
  canUseExercises: boolean;
  /** The appointment this note came from, while it has no visit logged; null otherwise. */
  unvisitedAppointment: Appointment | null;
  usual: Record<TreatmentCategory, string[]> | null;
  setPayload: React.Dispatch<React.SetStateAction<AssessmentPayloadV14>>;
  updatePayload: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  status: 'draft' | 'completed';
  reopened: boolean;
  canReopen: boolean;
  /** `usePermissions().fmLocked`: FM shows only when this note already holds it. */
  fmLocked?: boolean;
  reopen: () => Promise<boolean>;
  finishEditing: (options?: { skipRedFlagConfirm?: boolean }) => Promise<boolean>;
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
  const { canViewClinicalNotes, canPrintNotes, canCollectPayment, canUseExercises, fmLocked } = usePermissions();
  const { isAdmin, myTherapistId, myName, isUnlinkedTherapist } = useWorkspaceScope();
  const confirmingRedFlagsRef = useRef(false);

  const patient = useLiveQuery(() => repos.patients.get(patientId), [patientId]);
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id), [clinic.id]);
  // The answer carries its id: when a new note takes its id, the previous answer (no note) stands until the next one
  // arrives, and must not read as "not found".
  const existingRaw = useLiveQuery(
    async () => ({ id: noteId, note: noteId ? await repos.consultationNotes.get(noteId) : undefined }),
    [noteId],
    LOADING
  );
  const noteLoading = Boolean(noteId) && (existingRaw === LOADING || existingRaw.id !== noteId);
  const foundNote = existingRaw === LOADING || existingRaw.id !== noteId ? undefined : existingRaw.note;
  // A note that belongs to another patient than the URL's is treated as not found: never shown, never re-assigned.
  const existingNote = foundNote && foundNote.patientId === patientId ? foundNote : undefined;
  const notFound = Boolean(noteId) && !noteLoading && !existingNote;
  const { newer: newerCopy, markOwn, forget: forgetCopies, guard, keepMine: keepMineCopy } = useNewerCopy(existingNote, Boolean(existingNote));

  const linkedVisitId = existingNote?.visitId ?? visitId ?? null;
  const linkedVisit = useLiveQuery(
    () => (linkedVisitId ? repos.visits.get(linkedVisitId) : undefined),
    [linkedVisitId]
  );
  // The appointment this note was started from, when no visit is logged for it yet: the post-Complete banner offers
  // "Complete visit & payment" for it (the same visit-logging flow as the appointment's Complete visit).
  const noteAppointmentId = existingNote?.appointmentId ?? appointmentId ?? null;
  const noteAppointment = useLiveQuery(async () => {
    if (!noteAppointmentId) return null;
    const all = await repos.appointments.listByClinic(clinic.id);
    return all.find((x) => x.id === noteAppointmentId) ?? null;
  }, [noteAppointmentId, clinic.id]);
  const unvisitedAppointment = noteAppointment && !noteAppointment.visitId ? noteAppointment : null;

  // The patient's most recent visit's therapist: the fallback attending therapist for an admin with no visit link.
  const lastVisitTherapistId = useLiveQuery(
    async () => {
      const list = await repos.visits.list({ clinicId: clinic.id, patientId });
      return [...list].sort((a, b) => b.visitDate.localeCompare(a.visitDate))[0]?.therapistId ?? null;
    },
    [clinic.id, patientId]
  );

  // The episode's earlier notes for the FM grid (read from them, never copied).
  const episodeNotes = useLiveQuery(
    () => (repos.consultationNotes.listByPatient ? repos.consultationNotes.listByPatient(clinic.id, patientId) : Promise.resolve([] as ConsultationNote[])),
    [clinic.id, patientId]
  );
  const episodeVisits = useLiveQuery(
    () => (repos.visits.list ? repos.visits.list({ clinicId: clinic.id, patientId }) : Promise.resolve([])),
    [clinic.id, patientId]
  );

  const [therapistId, setTherapistIdState] = useState('');
  const [therapistSource, setTherapistSource] = useState<AttendingSource | null>(null);
  const [noteMode, setNoteMode] = useState<'initial' | 'followup'>('initial');
  const [enrollmentId, setEnrollmentId] = useState<string | null>(null);
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => emptyPayloadV14());
  const [previous, setPrevious] = useState<AssessmentPayloadV14 | null>(null);
  const [previousDate, setPreviousDate] = useState<string | null>(null);
  const [lastSafety, setLastSafety] = useState<SafetyHistory>({});
  const [usual, setUsual] = useState<Record<TreatmentCategory, string[]> | null>(null);
  const [status, setStatus] = useState<'draft' | 'completed'>('draft');
  const [reopenedAt, setReopenedAt] = useState<string | null>(null);
  const [editedAfterCompletionAt, setEditedAfterCompletionAt] = useState<string | null>(null);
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
  // The note id for this editing session, allocated once before the first save so overlapping saves never make two notes.
  const noteIdRef = useRef<string | undefined>(noteId);
  const saveChainRef = useRef<Promise<unknown>>(Promise.resolve());
  const [saveTick, setSaveTick] = useState(0);
  const episodeRef = useRef<string | null>(null);
  // The patient's notes and visit dates as they were when this note opened, to look "last time" up again if its date changes.
  const priorRef = useRef<{ notes: ConsultationNote[]; visitDates: Map<string, string> }>({ notes: [], visitDates: new Map() });
  const [episodeLinked, setEpisodeLinked] = useState(false);
  const userEditedTherapistRef = useRef(false);
  const latestPayloadRef = useRef(payload);
  latestPayloadRef.current = payload;
  const latestTherapistIdRef = useRef(therapistId);
  latestTherapistIdRef.current = therapistId;
  // What an untouched new note starts from. The starting payload and the picked therapist load in either order, so each
  // is kept here for the other's "nothing changed yet" snapshot; otherwise just opening a note autosaves an empty draft.
  const startPayloadRef = useRef<AssessmentPayloadV14 | null>(null);
  const pickedTherapistRef = useRef('');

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
    if (noteAppointmentId && noteAppointment === undefined) return; // wait for the appointment to load
    const picked = defaultAttendingTherapist({
      isAdmin,
      myTherapistId,
      linkedVisitTherapistId: linkedVisit?.therapistId,
      lastVisitTherapistId,
      appointmentTherapistId: noteAppointment?.therapistId ?? null,
      activeTherapistIds: therapists.filter((t) => t.active !== false).map((t) => t.id),
    });
    if (!picked) return; // nobody sensible: the editor asks, and saving waits for a choice
    setTherapistIdState(picked.therapistId);
    setTherapistSource(picked.source);
    pickedTherapistRef.current = picked.therapistId;
    if (!userEditedTherapistRef.current) {
      savedSnapshotRef.current = JSON.stringify({
        payload: startPayloadRef.current ?? latestPayloadRef.current,
        therapistId: picked.therapistId,
      });
    }
  }, [therapists, therapistId, persistedNoteId, existingNote, linkedVisitId, linkedVisit, myTherapistId, isAdmin, lastVisitTherapistId, noteAppointmentId, noteAppointment]);

  const ownerName =
    therapists?.find((t) => t.id === therapistId)?.name ?? 'another therapist';

  const reopened = isNoteReopened({ status, reopenedAt });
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
  const canReopen =
    status === 'completed' &&
    !reopened &&
    Boolean(persistedNoteId) &&
    (isAdmin || (Boolean(myTherapistId) && Boolean(therapistId) && therapistId === myTherapistId));
  const readOnlyBanner =
    readOnlyReason === 'colleague' && myTherapistId !== undefined
      ? `Written by ${ownerName} — only they or an admin can edit`
      : readOnlyReason === 'unlinked'
        ? "Your login isn't linked to a therapist profile — ask an admin to link it"
        : null;
  const canChangeTherapist = isAdmin && !readOnly;
  const canStartOwnDraft = !noteId && readOnlyReason === 'colleague' && Boolean(myTherapistId);

  const currentSnapshot = JSON.stringify({ payload, therapistId });
  const isDirty = ready && !readOnly && currentSnapshot !== savedSnapshotRef.current;
  const isEmpty =
    !persistedNoteId &&
    JSON.stringify({ ...payload, clinicalDate: undefined }) === JSON.stringify(emptyPayloadV14(enrollmentId ?? '', noteMode));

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
    } else {
      setSaveIndicator((prev) => (prev === 'unsaved' ? 'saved' : prev));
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

  // All the patient's notes with their visits' dates: the clinical order needs both.
  const loadPrior = useCallback(async () => {
    const [notes, visits] = await Promise.all([
      repos.consultationNotes.listByPatient(clinic.id, patientId),
      repos.visits.list ? repos.visits.list({ clinicId: clinic.id, patientId }) : Promise.resolve([]),
    ]);
    const visitDates = new Map<string, string>();
    for (const v of visits ?? []) if (v.id && v.visitDate) visitDates.set(v.id, v.visitDate);
    priorRef.current = { notes, visitDates };
    return priorRef.current;
  }, [clinic.id, patientId]);

  // The day of a note being started: its visit's date, or today.
  const startingDate = useCallback(async () => {
    const visit = visitId ? await repos.visits.get(visitId) : undefined;
    return visit?.visitDate || clinicToday({ timezone: clinic.timezone });
  }, [visitId, clinic.timezone]);

  // Loads a stored note into the editor (shared by opening by id, resuming an open draft and "Start my own").
  const hydrateFromNote = useCallback(
    async (note: ConsultationNote, isCancelled: () => boolean): Promise<boolean> => {
      const { notes: priorAll, visitDates } = await loadPrior();
      if (isCancelled()) return false;
      const timeZone = clinicTimezone({ timezone: clinic.timezone });
      const date = clinicalDateFor(note, visitDates, timeZone);
      const completed = note.status === 'completed';
      // "Last time" is always before this note: an October assessment never compares with December's.
      const before = { date, ...(completed ? { updatedAt: note.updatedAt } : {}) };
      const latestPrior = latestCompletedAssessment(priorAll, { exceptId: note.id, visitDates, timeZone, before });
      hydratedNoteIdRef.current = note.id;
      noteIdRef.current = note.id;
      markOwn(note);
      episodeRef.current = note.enrollmentId;
      setEnrollmentId(note.enrollmentId);
      const mode = note.noteMode === 'followup' ? 'followup' : 'initial';
      setNoteMode(mode);
      setStatus(note.status === 'completed' ? 'completed' : 'draft');
      setReopenedAt(note.reopenedAt ?? null);
      setEditedAfterCompletionAt(note.editedAfterCompletionAt ?? null);
      setTherapistIdState(note.therapistId);
      setPersistedNoteId(note.id);
      setPrevious(latestPrior?.assessmentPayload ? upcastToV14(latestPrior.assessmentPayload) : null);
      setPreviousDate(latestPrior?.assessmentPayload ? clinicalDateFor(latestPrior, visitDates, timeZone) : null);
      // An open draft shows every known precaution, also one learned since it was started.
      const safetyNotes = completed ? priorAll.filter((n) => isBefore(n, before, visitDates, timeZone)) : priorAll;
      setLastSafety(safetyHistory(safetyNotes, { exceptId: note.id, visitDates, timeZone }));
      const loaded = note.assessmentPayload
        ? upcastToV14(note.assessmentPayload)
        : emptyPayloadV14(note.enrollmentId ?? '', mode);
      // An older note with no visit gets the date it shows now, so the next save no longer moves it.
      const stored = note.visitId || stampedDate(note) ? loaded : { ...loaded, clinicalDate: date };
      // An open draft asks red flags for every region; a completed note keeps the rule it was completed with.
      const hydrated: AssessmentPayloadV14 =
        note.status === 'completed' ? stored : { ...stored, screening: { ...stored.screening, redFlagScope: 'all' } };
      setPayload(hydrated);
      savedSnapshotRef.current = JSON.stringify({ payload: hydrated, therapistId: note.therapistId });
      setLastSavedAt(note.updatedAt ?? null);
      setSaveIndicator('saved');
      setReady(true);
      return true;
    },
    [clinic.timezone, loadPrior, markOwn]
  );

  // The open assessment draft to resume. A non-admin gets their OWN newest open draft when they have one (never a
  // colleague's that happens to be newer); otherwise (and for an admin) the newest open draft of anyone.
  const findOpenDraft = useCallback(async (): Promise<ConsultationNote | undefined> => {
    if (!isAdmin && myTherapistId) {
      const all = await repos.consultationNotes.listByPatient(clinic.id, patientId);
      const mine = all
        .filter(
          (n) =>
            n.status === 'draft' &&
            (n.noteMode ?? 'initial') !== 'session' &&
            n.therapistId === myTherapistId
        )
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
      if (mine) return mine;
    }
    return repos.consultationNotes.getOpenDraft(clinic.id, patientId, ['initial', 'followup']);
  }, [clinic.id, patientId, isAdmin, myTherapistId]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      if (noteId) {
        if (hydratedNoteIdRef.current === noteId) return;
        if (!existingNote) return; // still loading, or not found: nothing is written
        await hydrateFromNote(existingNote, () => cancelled);
        return;
      }

      const openDraft = startedOwnRef.current ? undefined : await findOpenDraft();
      if (cancelled) return;
      if (openDraft) {
        // Already loaded (this effect re-runs when the therapist / admin flags resolve late): never reload over typing.
        if (hydratedNoteIdRef.current === openDraft.id) return;
        if (!(await hydrateFromNote(openDraft, () => cancelled))) return;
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
      episodeRef.current = enrollment.id;
      setEnrollmentId(enrollment.id);
      setNoteMode(mode);

      // Carry forward History only from the patient's latest signed assessment.
      // Red flags are NEVER carried forward (plan section 0 / spec rule 3).
      const { notes: priorAll, visitDates } = await loadPrior();
      const clinicalDate = await startingDate();
      const timeZone = clinicTimezone({ timezone: clinic.timezone });
      const latestSigned = latestCompletedAssessment(priorAll, { visitDates, timeZone, before: { date: clinicalDate } });
      const safety = safetyHistory(priorAll, { visitDates, timeZone });

      const { payload: fresh, previous: prevPayload, previousDate: prevDate } = buildFreshAssessment({
        enrollmentId: enrollment.id,
        mode,
        latestSigned,
        latestSignedOn: latestSigned && clinicalDateFor(latestSigned, visitDates, timeZone),
        clinicalDate,
        pathwayFrom: latestPathwayNote(priorAll, enrollment.id),
        today: clinicToday({ timezone: clinic.timezone }),
        safety,
      });
      if (cancelled) return;
      setLastSafety(safety);
      setPrevious(prevPayload);
      setPreviousDate(prevDate);
      setPayload(fresh);
      startPayloadRef.current = fresh;
      savedSnapshotRef.current = JSON.stringify({
        payload: fresh,
        therapistId: !isAdmin ? (myTherapistId ?? '') : latestTherapistIdRef.current || pickedTherapistRef.current,
      });
      setLastSavedAt(null);
      setSaveIndicator('saved');
      setReady(true);
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [noteId, existingNote, clinic.id, clinic.timezone, patientId, notifyNoteId, isAdmin, myTherapistId, hydrateFromNote, findOpenDraft, loadPrior, startingDate]);

  const startOwnDraft = useCallback(async () => {
    if (!myTherapistId) return;
    startedOwnRef.current = true;
    forgetCopies();
    hydratedNoteIdRef.current = null;
    noteIdRef.current = undefined;
    notifiedNoteIdRef.current = null;
    userEditedTherapistRef.current = false;
    setReady(false);
    setError(null);
    setPersistedNoteId(undefined);
    setStatus('draft');
    setReopenedAt(null);
    setEditedAfterCompletionAt(null);
    setTherapistIdState(myTherapistId);

    // Reopen the viewer's own open draft when they already have one rather than creating a second.
    const all = await repos.consultationNotes.listByPatient(clinic.id, patientId);
    const own = all
      .filter(
        (n) => n.status === 'draft' && (n.noteMode ?? 'initial') !== 'session' && n.therapistId === myTherapistId
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    if (own && (await hydrateFromNote(own, () => false))) {
      isDirtyRef.current = false;
      notifyNoteId(own.id);
      return;
    }

    const enrollment = await consultationNoteService.getOrCreateActiveEnrollment(
      clinic.id,
      patientId
    );
    const mode = await consultationNoteService.heavyModeFor(enrollment.id);
    const { notes: priorAll, visitDates } = await loadPrior();
    const clinicalDate = await startingDate();
    const timeZone = clinicTimezone({ timezone: clinic.timezone });
    const latestSigned = latestCompletedAssessment(priorAll, { visitDates, timeZone, before: { date: clinicalDate } });
    const safety = safetyHistory(priorAll, { visitDates, timeZone });
    const { payload: fresh, previous: prevPayload, previousDate: prevDate } = buildFreshAssessment({
      enrollmentId: enrollment.id,
      mode,
      latestSigned,
      latestSignedOn: latestSigned && clinicalDateFor(latestSigned, visitDates, timeZone),
      clinicalDate,
      pathwayFrom: latestPathwayNote(priorAll, enrollment.id),
      today: clinicToday({ timezone: clinic.timezone }),
      safety,
    });
    setLastSafety(safety);
    episodeRef.current = enrollment.id;
    setEnrollmentId(enrollment.id);
    setNoteMode(mode);
    setPrevious(prevPayload);
    setPreviousDate(prevDate);
    setPayload(fresh);
    savedSnapshotRef.current = JSON.stringify({ payload: fresh, therapistId: myTherapistId });
    isDirtyRef.current = false;
    setLastSavedAt(null);
    setSaveIndicator('saved');
    setReady(true);
  }, [clinic.id, clinic.timezone, patientId, myTherapistId, hydrateFromNote, notifyNoteId, loadPrior, startingDate, forgetCopies]);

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
      finishEditing?: boolean;
    }) => {
      const { nextStatus, explicit, skipRedFlagConfirm, stay, finishEditing } = options;
      if (readOnly || !ready || notFound) return false;
      if (!therapistId) {
        if (explicit) setError('Choose the attending therapist before saving.');
        return false;
      }

      // A completed (reopened) note NEVER reverts to 'draft' on autosave or Save now.
      const effectiveStatus: 'draft' | 'completed' = status === 'completed' ? 'completed' : nextStatus;
      const isFinishing = effectiveStatus === 'completed' && (status !== 'completed' || Boolean(finishEditing));

      if (explicit && isFinishing) {
        const hasRegion = Boolean(payload.chiefComplaint.anatomicalRegion || payload.chiefComplaint.complaintAreas?.length);
        const hasSystemic = Boolean(payload.chiefComplaint.systemicSymptoms?.length);
        // A check-up note has no presenting problem by design.
        if (!payload.checkup && !hasRegion && !hasSystemic) {
          setError('Select a complaint area (or a systemic complaint) before completing.');
          return false;
        }
        if (derived.redFlagCount > 0 && !skipRedFlagConfirm) {
          if (confirmingRedFlagsRef.current) return false;
          confirmingRedFlagsRef.current = true;
          const proceed = await askConfirm({
            title: finishEditing ? 'Finish editing assessment with red flags?' : 'Complete assessment with red flags?',
            message: `This assessment has ${derived.redFlagCount} red flag${derived.redFlagCount > 1 ? 's' : ''} marked Yes in Safety.`,
            confirmLabel: finishEditing ? 'Finish editing' : 'Complete assessment',
          }).finally(() => {
            confirmingRedFlagsRef.current = false;
          });
          if (!proceed) return false;
        }
      }

      if (explicit) setBusy(true);
      else setSaveIndicator('saving');
      setError(null);

      // On completion, keep a copy of the athlete profile in the note (the live one stays on the patient).
      const liveProfile = patient?.athleteProfile ?? null;
      const addSnapshot =
        isFinishing &&
        liveProfile !== null &&
        !sameAthleteProfile(liveProfile, payload.athleteSnapshot) &&
        unlockedPacks(payload, patient, previous).some((pk) => pk.id === 'sport');
      const payloadToSave: AssessmentPayloadV14 = addSnapshot ? { ...payload, athleteSnapshot: liveProfile } : payload;
      const sentSnapshot = JSON.stringify({ payload: payloadToSave, therapistId });
      try {
        // One save at a time: a second call (autosave + Complete) waits for the first, then saves with the same id.
        const previousSave = saveChainRef.current;
        const run = (async () => {
          await previousSave.catch(() => undefined);
          const id = noteIdRef.current ?? persistedNoteId ?? existingNote?.id ?? crypto.randomUUID();
          noteIdRef.current = id;
          // A draft with no episode joins the current one. A completed note keeps none: the server never lets its episode change.
          if (!episodeRef.current && status !== 'completed') {
            const current = await consultationNoteService.getOrCreateActiveEnrollment(clinic.id, patientId);
            episodeRef.current = current.id;
            setEnrollmentId(current.id);
            setEpisodeLinked(true);
          }
          // Notes are saved whole: never over a copy that came from another device and was not seen here.
          guard(await repos.consultationNotes.get(id));
          markOwn({
            assessmentPayload: payloadToSave as unknown as Record<string, unknown>,
            status: effectiveStatus,
            therapistId,
          });
          return consultationNoteService.saveAssessmentV14(
            {
              id,
              clinicId: clinic.id,
              patientId,
              therapistId,
              visitId: existingNote?.visitId ?? visitId ?? null,
              appointmentId: existingNote?.appointmentId ?? appointmentId ?? null,
              enrollmentId: episodeRef.current,
              noteMode,
              authorizedSessionCount: null,
              reopenedAt,
              editedAfterCompletionAt,
            },
            payloadToSave,
            effectiveStatus,
            finishEditing ? { finishEditing: true } : undefined
          );
        })();
        saveChainRef.current = run;
        const saved = await run;
        setPersistedNoteId(saved.id);
        hydratedNoteIdRef.current = saved.id;
        savedSnapshotRef.current = sentSnapshot;
        // Edits typed while this save was in flight are not saved yet: stay dirty and let autosave go again.
        const latestWithSnapshot = addSnapshot
          ? { ...latestPayloadRef.current, athleteSnapshot: payloadToSave.athleteSnapshot }
          : latestPayloadRef.current;
        if (addSnapshot) setPayload((prev) => ({ ...prev, athleteSnapshot: payloadToSave.athleteSnapshot }));
        const stillDirty =
          JSON.stringify({ payload: latestWithSnapshot, therapistId: latestTherapistIdRef.current }) !== sentSnapshot;
        isDirtyRef.current = stillDirty;
        setStatus(effectiveStatus);
        setReopenedAt(saved.reopenedAt ?? null);
        setEditedAfterCompletionAt(saved.editedAfterCompletionAt ?? null);
        setLastSavedAt(saved.updatedAt || new Date().toISOString());
        setSaveIndicator(stillDirty ? 'unsaved' : 'saved');
        if (stillDirty) setSaveTick((t) => t + 1);
        notifyNoteId(saved.id);
        if (explicit && !stay && (status !== 'completed' || Boolean(finishEditing))) {
          onSaved(effectiveStatus);
        }
        return true;
      } catch (e) {
        if (e instanceof NewerCopyError) {
          setSaveIndicator('unsaved');
          if (explicit) notify.info(NEWER_COPY_TOAST);
        } else if (explicit) setError(toFriendlyMessage(e));
        else setSaveIndicator('unsaved');
        return false;
      } finally {
        if (explicit) setBusy(false);
      }
    },
    [
      readOnly,
      notFound,
      ready,
      therapistId,
      status,
      reopenedAt,
      editedAfterCompletionAt,
      payload,
      patient,
      previous,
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
      guard,
      markOwn,
    ]
  );

  useEffect(() => {
    if (!ready || readOnly || !therapistId) return;
    if (!isDirtyRef.current) return;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(() => {
      void persistDraft({ nextStatus: status === 'completed' ? 'completed' : 'draft', explicit: false });
    }, 2500);
    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, [payload, ready, readOnly, therapistId, status, persistDraft, saveTick]);

  // Save straight away when the app is backgrounded or the page is closed: iPadOS can drop a hidden tab before the
  // 2.5 s autosave fires, and it does not reliably show the leave-page warning.
  const flushRef = useRef<() => void>(() => undefined);
  flushRef.current = () => {
    // A Save or Complete already under way has this content; a draft save queued behind Complete would undo it.
    if (busy) return;
    if (!ready || readOnly || !therapistId || !isDirtyRef.current) return;
    void persistDraft({ nextStatus: status === 'completed' ? 'completed' : 'draft', explicit: false });
  };
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushRef.current();
    };
    const onPageHide = () => flushRef.current();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  const updatePayload = useCallback(
    (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => {
      setPayload((prev) => updater(prev));
    },
    []
  );

  // The therapist corrects the day (a note written up late). "Last time" is looked up again for the new day.
  const setAssessmentDate = useCallback(
    (date: string) => {
      // A half-typed year ("0202-…") is not a date yet.
      if (!/^20\d{2}-\d{2}-\d{2}$/.test(date) || date > clinicToday({ timezone: clinic.timezone })) return;
      const { notes, visitDates } = priorRef.current;
      const timeZone = clinicTimezone({ timezone: clinic.timezone });
      const last = latestCompletedAssessment(notes, { exceptId: noteIdRef.current, visitDates, timeZone, before: { date } });
      setPayload((prev) => ({ ...prev, clinicalDate: date }));
      setPrevious(last?.assessmentPayload ? upcastToV14(last.assessmentPayload) : null);
      setPreviousDate(last?.assessmentPayload ? clinicalDateFor(last, visitDates, timeZone) : null);
    },
    [clinic.timezone]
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

  const keepMine = useCallback(() => {
    keepMineCopy();
    // Autosave stood aside while the question was open.
    setSaveTick((t) => t + 1);
  }, [keepMineCopy]);

  const reopen = useCallback(async (): Promise<boolean> => {
    if (!canReopen || !persistedNoteId) return false;
    setBusy(true);
    setError(null);
    try {
      const updated = await consultationNoteService.reopen(persistedNoteId, {
        isAdmin,
        therapistId: myTherapistId,
      });
      setReopenedAt(updated.reopenedAt ?? null);
      setEditedAfterCompletionAt(updated.editedAfterCompletionAt ?? null);
      setLastSavedAt(updated.updatedAt || new Date().toISOString());
      return true;
    } catch (e) {
      setError(toFriendlyMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, [canReopen, persistedNoteId, isAdmin, myTherapistId]);

  const finishEditing = useCallback(
    async (options?: { skipRedFlagConfirm?: boolean }): Promise<boolean> =>
      persistDraft({
        nextStatus: 'completed',
        explicit: true,
        finishEditing: true,
        skipRedFlagConfirm: options?.skipRedFlagConfirm,
      }),
    [persistDraft]
  );

  const { earlierFmVisits, fmVisitDate } = useMemo(() => {
    const zone = clinicTimezone(clinic ?? {});
    const visitDates = new Map<string, string>();
    for (const v of episodeVisits ?? []) if (v.id && v.visitDate) visitDates.set(v.id, v.visitDate);
    const date = linkedVisit?.visitDate ??
      (existingNote?.visitId ? visitDates.get(existingNote.visitId) : undefined) ??
      (payload.clinicalDate || (existingNote ? clinicalDateFor(existingNote, visitDates, zone) : clinicToday(clinic ?? {})));
    const visits = episodeFmVisits(episodeNotes ?? [], {
      enrollmentId,
      exceptId: persistedNoteId,
      before: { date, updatedAt: existingNote?.updatedAt ?? '\uffff', kind: 'assessment' },
      visitDates,
      zone,
    });
    return { earlierFmVisits: visits, fmVisitDate: date };
  }, [episodeNotes, episodeVisits, enrollmentId, persistedNoteId, existingNote, linkedVisit, clinic, payload.clinicalDate]);

  const pathway = payload.pathway;
  const episodeBatteryNotes = useMemo(() => {
    if (!enrollmentId) return [];
    const visitDates = new Map<string, string>();
    for (const v of episodeVisits ?? []) if (v.id && v.visitDate) visitDates.set(v.id, v.visitDate);
    const exceptId = persistedNoteId ?? existingNote?.id;
    // Only notes before this one (same rule as the session editor): a note dated later must not feed "last" or the baseline.
    const updatedAt = existingNote?.updatedAt ?? '\uffff';
    return loadEpisodeNotes(episodeNotes ?? [], enrollmentId, { visitDates, timezone: clinicTimezone(clinic), pathway }).filter(
      (e) => e.note.id !== exceptId && (e.date < fmVisitDate || (e.date === fmVisitDate && e.note.updatedAt < updatedAt)),
    );
  }, [episodeNotes, episodeVisits, enrollmentId, persistedNoteId, existingNote, fmVisitDate, clinic, pathway]);

  return {
    ready,
    episodeLinked,
    newerCopy,
    keepMine,
    notFound,
    patient,
    therapists,
    canViewClinicalNotes,
    canPrintNotes,
    therapistId,
    myName,
    setTherapistId,
    therapistSourceLabel: attendingSourceLabel(therapistSource),
    noteMode,
    payload,
    previous,
    previousDate,
    lastSafety,
    earlierFmVisits,
    fmVisitDate,
    canSetAssessmentDate: ready && !readOnly && !linkedVisitId,
    setAssessmentDate,
    episodeBatteryNotes,
    canCollectPayment,
    canUseExercises,
    unvisitedAppointment: unvisitedAppointment && !linkedVisitId ? unvisitedAppointment : null,
    usual,
    setPayload,
    updatePayload,
    status,
    reopened,
    canReopen,
    fmLocked,
    reopen,
    finishEditing,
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
