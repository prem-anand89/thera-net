import { useMediaQuery } from '@/components/useMediaQuery';
import { SessionFmPanel } from './SessionFmPanel';
import { fmTreatmentLine } from '@/domain/fm/fmPrint';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import type { PatientProfileBackTarget } from '@/app/router';
import { useClinic } from '@/app/clinicContext';
import { patientAge } from '@/domain/athleteProfile';
import { Button } from '@/components/Button';
import { ScaleWidget } from '@/components/ScaleWidget';
import { pillAccent, pillAttention, pillPrimary, pillSmAccent, pillSmNeutral, pillSmPrimary } from '@/components/ui';
import { dateInZone } from '@/domain/assessment/clinicalPicture';
import { pinnedMeasures } from '@/domain/assessment/pins';
import { clinicTimezone } from '@/domain/clinicRegion';
import { NewerCopyBanner } from './NewerCopyBanner';
import { formatDateDM } from '@/domain/fiscalYear';
import { addDaysISO } from '@/domain/hep';
import {
  SESSION_HEP_ADHERENCE_OPTIONS,
  SESSION_PROGRESSION_OPTIONS,
  SESSION_RESPONSE_OPTIONS,
  SESSION_SINCE_LAST_OPTIONS,
  type SessionNotePayload,
  type SessionProblem,
} from '@/domain/sessionNote';
import {
  MANUAL_THERAPY_OPTIONS,
  MODALITY_OPTIONS,
  THERAPEUTIC_EXERCISE_OPTIONS,
} from '@/domain/treatmentOptions';
import { HomeProgramNoteLine } from '@/features/hep/HomeProgramNoteLine';
import { toFriendlyMessage } from '@/lib/errors';
import { repos } from '@/services';
import { revealChipCls } from './assessment/AssessmentControls';
import { isAclPathwayEnabled } from '@/domain/sports/aclSwitch';
import { unlockedPacks } from '@/domain/sports/packs';
import { applyMeasures, applyToSession, sessionAsAssessment } from '@/domain/sports/sessionPathway';
import { FollowUpDialog } from '@/features/followUp/FollowUpDialog';
import { ConditionCard } from './assessment/ConditionCard';
import { problemFor, withProblems } from '@/domain/problems';
import { CONTACTED_SURGEON, FLARE_FLAG, isMedicalFlag, safetyActionOptions, safetyAdvice, safetyFlagOptions } from '@/domain/sessionSafety';
import { morningAfterDue, postOpCheckDue } from '@/domain/sports/postOp';
import { exerciseHistory, repeatExercises, type SessionExercise } from '@/domain/sessionExercises';
import { MorningAfter } from './MorningAfter';
import { PathwayExercises } from './PathwayExercises';
import { SessionExercises } from './SessionExercises';
import { SessionProblems } from './SessionProblems';
import { SessionContextCard } from './SessionContextCard';
import { SessionMeasuresCard, type SessionSportsContext } from './SessionMeasuresCard';
import { SessionSportsStrip } from './SessionSportsStrip';
import { SessionProgressReviewCard } from './SessionProgressReviewCard';
import { useSessionNoteEditor, type SessionNoteEditor } from './useSessionNoteEditor';

const MOBILITY_AIDS = [
  ['frame', 'Frame'],
  ['crutches', 'Crutches'],
  ['stick', 'Stick'],
  ['none', 'None'],
] as const;
const STAIR_OPTIONS = [
  ['unable', 'Unable'],
  ['rail', 'With rail'],
  ['step_to', 'Step-to'],
  ['reciprocal', 'Reciprocal'],
] as const;
const CAREGIVER_ED_OPTIONS = ['Exercises', 'Transfers', 'Precautions'] as const;

function paramLabelFor(tx: string): string {
  if ((MANUAL_THERAPY_OPTIONS as readonly string[]).includes(tx)) return 'technique / grade';
  // A clinic's own treatment name ("Exercise Therapy") is read by its words.
  if ((THERAPEUTIC_EXERCISE_OPTIONS as readonly string[]).includes(tx) || /exercis|strength/i.test(tx)) return 'sets × reps · load';
  return 'dose · area · settings';
}

const KNOWN_TREATMENT_OPTIONS = new Set<string>([
  ...MANUAL_THERAPY_OPTIONS,
  ...THERAPEUTIC_EXERCISE_OPTIONS,
  ...MODALITY_OPTIONS,
]);

function groupForOptions(
  label: string,
  options: readonly string[],
  selected: readonly string[],
  carriedSet: ReadonlySet<string>,
  expanded: boolean,
  readOnly: boolean,
  onToggleExpand: () => void,
  onToggleTx: (tx: string) => void
) {
  const base = expanded ? options : options.slice(0, 4);
  const visible = expanded
    ? base
    : [...base, ...options.slice(4).filter((tx) => selected.includes(tx))];
  const hasMore = !expanded && options.length > visible.length;
  return (
    <div key={label}>
      <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">{label}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        {visible.map((tx) => {
          const active = selected.includes(tx);
          const isCarried = active && carriedSet.has(tx);
          return (
            <Button
              key={tx}
              type="button"
              disabled={readOnly}
              aria-pressed={active}
              onClick={() => onToggleTx(tx)}
              className={`min-h-8 rounded-full border px-3 text-xs font-medium transition-colors ${
                isCarried
                  ? 'border-dashed border-[var(--teal)] bg-[var(--teal-mist)] text-[var(--teal-strong)]'
                  : active
                    ? 'border-[var(--teal)] bg-[var(--teal)] font-semibold text-white'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
              }`}
            >
              {tx}
              {isCarried && <span className="ml-1 text-[10px] uppercase opacity-75">carried</span>}
            </Button>
          );
        })}
        {hasMore && (
          <Button type="button" className={revealChipCls} onClick={onToggleExpand}>
            + more
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * Props of the presentational form. It never mounts `useSessionNoteEditor` itself: the single-note page owns one
 * editor (its sticky header needs the same state), and the batch flow gets one from `SessionNoteEditorBody` below.
 * Mounting the hook twice would run two inits (two `getOrCreateActiveEnrollment` calls can create two episodes).
 */
export interface SessionNoteEditorViewProps {
  patientId: string;
  editor: SessionNoteEditor;
  backTo?: PatientProfileBackTarget;
  batchMode?: boolean;
  contextOpen?: boolean;
  primaryActionLabel?: string;
  secondaryActionLabel?: string;
  /** Extra buttons in the save bar. A function gets the editor, so a button that leaves the note can save it first. */
  extraActions?: ReactNode | ((editor: Pick<SessionNoteEditor, 'flushDraft' | 'busy'>) => ReactNode);
  /** Loads the note again as it is stored now, dropping what is on screen (a newer copy came from another device). */
  onOpenNewerCopy?: () => void;
}

/**
 * Batch-flow entry: owns its own editor instance (keyed per visit by SessionNoteBatchPage) and renders the form.
 */
export function SessionNoteEditorBody(props: SessionNoteEditorBodyProps) {
  const [copy, setCopy] = useState(0);
  return <SessionNoteEditorOwn key={copy} {...props} onOpenNewerCopy={() => setCopy((c) => c + 1)} />;
}

type SessionNoteEditorBodyProps = Omit<SessionNoteEditorViewProps, 'editor'> & {
  visitId: string | null;
  appointmentId?: string | null;
  noteId?: string;
  onNoteIdResolved?: (noteId: string) => void;
  onSaved: (nextStatus?: 'draft' | 'completed') => void;
};

function SessionNoteEditorOwn({
  visitId,
  appointmentId = null,
  noteId,
  onNoteIdResolved,
  onSaved,
  ...viewProps
}: SessionNoteEditorBodyProps) {
  const editor = useSessionNoteEditor({
    patientId: viewProps.patientId,
    visitId,
    appointmentId,
    noteId,
    onNoteIdResolved,
    onSaved,
  });
  return <SessionNoteEditorView {...viewProps} editor={editor} />;
}

/**
 * The SOAP form + Context card + save bar for one session note, shared by the single-visit route
 * (SessionNoteEditorPage) and the batch flow (SessionNoteBatchPage).
 */
export function SessionNoteEditorView({
  patientId,
  editor,
  backTo,
  batchMode = false,
  contextOpen = false,
  primaryActionLabel = 'Complete',
  secondaryActionLabel = 'Save draft',
  extraActions,
  onOpenNewerCopy,
}: SessionNoteEditorViewProps) {
  const clinic = useClinic();
  const isPhoneWidth = useMediaQuery('(max-width: 743px)');
  const isTabletWidth = useMediaQuery('(max-width: 999px)');
  const [showPainScale, setShowPainScale] = useState(false);
  const [showCustomTx, setShowCustomTx] = useState(false);
  const [customTxInput, setCustomTxInput] = useState('');
  const [showProgResp, setShowProgResp] = useState(false);
  /** The full treatment lists: null = open only while nothing is ticked (a visit normally brings its own treatments). */
  const [txLists, setTxLists] = useState<boolean | null>(null);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set());
  /** The exercise picker: null = closed, '' = open, a goal's id = open at that goal. */
  const [pickAt, setPickAt] = useState<string | null>(null);
  const [carriedTx, setCarriedTx] = useState<Set<string>>(() => new Set());
  const [checklistMissing, setChecklistMissing] = useState<string[] | null>(null);
  const [followUpFeedback, setFollowUpFeedback] = useState<string | null>(null);

  const [followUpSuggestion, setFollowUpSuggestion] = useState<{ on: string; note: string } | null>(null);
  const navigate = useNavigate();

  const { ready, patient, therapists, canViewClinicalNotes, therapistId, payload, inheritedPathway } = editor;
  // The same condition card as the assessment, working on a stand-in built from this session (sessionPathway.ts).
  const complaintInjury = editor.latestAssessment?.chiefComplaint.injuryDate;
  const pathwayPayload = useMemo(
    () => sessionAsAssessment(payload, inheritedPathway, complaintInjury),
    [payload, inheritedPathway, complaintInjury]
  );
  // Pain starts collapsed across every lens, but opens automatically if a score is already recorded.
  const painScaleOpen = showPainScale || payload.subjective.painNrs !== null;
  const progRespOpen =
    showProgResp || Boolean(payload.intervention.progression) || Boolean(payload.sessionResponse);
  // The visit's own treatments get a group at the top; ones named like a standard pill light up that pill instead.
  // Tapping one off keeps the pill, so it can be put back. A read-only note shows only what was recorded.
  const fromVisit = editor.visitTreatments.filter(
    (tx) =>
      !KNOWN_TREATMENT_OPTIONS.has(tx) && (!editor.readOnly || payload.intervention.treatments.includes(tx))
  );
  const customTreatments = payload.intervention.treatments.filter(
    (tx) => !KNOWN_TREATMENT_OPTIONS.has(tx) && !fromVisit.includes(tx)
  );

  // Complete is at the bottom and its confirmation, with the next steps, at the top: bring it into view.
  useEffect(() => {
    if (editor.justCompleted && !batchMode) window.scrollTo?.(0, 0);
  }, [editor.justCompleted, batchMode]);

  if (canViewClinicalNotes && editor.notFound) {
    return (
      <div className="mx-auto max-w-2xl space-y-3 p-6 text-sm" data-testid="session-not-found">
        <p className="text-[var(--muted)]">This note was not found or has not synced to this device yet.</p>
        <Link
          to="/patients/$patientId"
          params={{ patientId }}
          search={backTo ? { from: backTo } : undefined}
          className="text-[var(--teal)] hover:underline"
        >
          Back to the patient
        </Link>
      </div>
    );
  }

  if (!ready || patient === undefined) return null;

  if (!canViewClinicalNotes) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-[var(--muted)]">Clinical notes are managed by clinical staff.</p>
        <Link
          to="/patients/$patientId"
          params={{ patientId }}
          search={backTo ? { from: backTo } : undefined}
          className="text-sm text-[var(--teal)] hover:underline"
        >
          ← Back to patient
        </Link>
      </div>
    );
  }

  const {
    readOnly,
    readOnlyReason,
    readOnlyBanner,
    canChangeTherapist,
    canStartOwnDraft,
    startOwnDraft,
    busy,
    error,
    setError,
    saveIndicator,
    syncError,
    save,
    update,
    setTherapistId,
    careSetting,
    progressEvery,
    updateEnrollmentSettings,
    picture,
    latestAssessment,
    previousSession,
    followUp,
    problems,
    sinceLastNote,
    assessmentMissing,
    previousReview,
    justCompleted,
    setJustCompleted,
    reopened,
    canReopen,
    reopen,
    finishEditing,
    completeVisitAppointment,
    canPrintNotes,
    canUseExercises,
    enrollmentId,
  } = editor;

  const isProgressReview = payload.noteDepth === 'progress';
  /** A review compares with something: with no note or assessment before this one, suggest the assessment instead. */
  const nothingToCompare = !followUp.lastSession && !latestAssessment;
  const isHomeVisit = careSetting === 'home';
  // With a problem picked, pain and change are asked per problem and the note-wide questions step aside.
  const treated = payload.problems ?? [];
  const pins = latestAssessment ? pinnedMeasures(latestAssessment) : [];
  const safety = payload.safety ?? null;
  const kneeSore = payload.morningAfter === 'sore';
  const noteDate = editor.visitDate ?? editor.fmEpisode.clinicalDate;
  // Sports tests in the Objective card: the patient has a pathway, or (sports switched on) a sport pack.
  const pathway = pathwayPayload?.pathway;
  const exercises = payload.intervention.exercises ?? [];
  // The exercise list: a patient on the ACL pathway, or a note that already holds one.
  const listsExercises = exercises.length > 0 || (!!pathway && !readOnly);
  const setExercises = (next: SessionExercise[]) => update('intervention', { ...payload.intervention, exercises: next.length ? next : undefined });
  const pastExercises = listsExercises ? exerciseHistory(editor.earlierEpisode) : [];
  const sportsOn =
    !!pathway ||
    (isAclPathwayEnabled() &&
      !!latestAssessment &&
      unlockedPacks(latestAssessment, patient ?? null).some((p) => p.id === 'sport'));
  const complaintSide = latestAssessment?.chiefComplaint.side;
  const sports: SessionSportsContext | undefined = sportsOn
    ? {
        involved: pathway?.side ?? (complaintSide === 'Right' ? 'R' : complaintSide === 'Left' ? 'L' : null),
        episode: editor.earlierEpisode,
        date: noteDate,
      }
    : undefined;
  const safetyOpen = safety !== null && !safety.ok;
  const postOp = postOpCheckDue(pathway, noteDate);
  const knee = problemFor('knee', pathway?.side === 'L' ? 'Left' : 'Right');
  const kneeKey = treated.find((x) => x.key === knee.key || x.key === 'knee:Bilateral')?.key;
  const asksMorningAfter = Boolean(payload.morningAfter) || (!readOnly && morningAfterDue(pathway, sinceLastNote?.daysAgo));
  const morningAfter = (inRow: boolean) => (
    <MorningAfter
      {...(inRow ? {} : { knee: knee.label })}
      lastVisitOn={sinceLastNote?.seenOn}
      value={payload.morningAfter}
      readOnly={readOnly}
      onChange={handleMorningAfter}
    />
  );
  const backSearch = backTo ? { from: backTo } : undefined;
  const assessmentSearch = {
    ...(editor.linkedVisitId ? { visitId: editor.linkedVisitId } : {}),
    ...(backTo ? { from: backTo } : {}),
  };
  const todayIso = dateInZone(new Date(), clinicTimezone(clinic));

  const txOpen = !readOnly && (txLists ?? (payload.intervention.treatments.length === 0 && !listsExercises));
  const pickedStandard = payload.intervention.treatments.filter((tx) => KNOWN_TREATMENT_OPTIONS.has(tx));

  function toggleTx(tx: string) {
    if (txOpen) setTxLists(true); // the first pick must not fold the lists away
    const current = payload.intervention.treatments;
    const exists = current.includes(tx);
    const next = exists ? current.filter((x) => x !== tx) : [...current, tx];
    const nextParams = { ...(payload.intervention.params ?? {}) };
    if (exists) delete nextParams[tx];
    setCarriedTx((prev) => {
      const copy = new Set(prev);
      copy.delete(tx);
      return copy;
    });
    update('intervention', { ...payload.intervention, treatments: next, params: nextParams });
  }

  function addCustomTx() {
    const label = customTxInput.trim();
    if (!label) return;
    if (!payload.intervention.treatments.includes(label)) {
      update('intervention', {
        ...payload.intervention,
        treatments: [...payload.intervention.treatments, label],
      });
    }
    setCustomTxInput('');
    setShowCustomTx(false);
  }

  /** Adds what the last session did without touching what is already entered today: treatments are unioned, a parameter
   *  or note typed today wins over the carried one. */
  function repeatLastIntervention() {
    if (!previousSession) return;
    const prevInt = previousSession.payload.intervention;
    const have = new Set(payload.intervention.treatments);
    const added = prevInt.treatments.filter((tx) => !have.has(tx));
    setCarriedTx((prev) => new Set([...prev, ...added]));
    const nextNote =
      payload.intervention.note?.trim()
        ? payload.intervention.note
        : prevInt.note?.trim()
          ? prevInt.note
          : payload.intervention.note;
    const params = { ...(payload.intervention.params ?? {}) };
    for (const [tx, val] of Object.entries(prevInt.params ?? {})) {
      if (!params[tx]?.trim()) params[tx] = val;
    }
    update('intervention', {
      ...payload.intervention,
      treatments: [...payload.intervention.treatments, ...added],
      params,
      ...(prevInt.exercises?.length ? { exercises: repeatExercises(exercises, [{ date: previousSession.clinicalDate, exercises: prevInt.exercises }]).map((e) => (pathway && e.phase === undefined ? { ...e, phase: pathway.phase } : e)) } : {}),
      ...(nextNote !== undefined ? { note: nextNote } : {}),
    });
  }

  function handleSinceLast(val: NonNullable<SessionNotePayload['sinceLast']>) {
    const active = payload.sinceLast === val;
    const next = active ? null : val;
    update('sinceLast', next);
    syncFlare(payload.sinceLast === 'flare' || kneeSore, next === 'flare' || kneeSore);
  }

  function handleMorningAfter(next: SessionNotePayload['morningAfter']) {
    update('morningAfter', next);
    const flare = payload.sinceLast === 'flare';
    syncFlare(flare || kneeSore, flare || next === 'sore');
  }

  /** The soreness / flare concern follows the answers that mean it: "Flare-up", and a knee still sore the morning after. */
  function syncFlare(had: boolean, has: boolean) {
    if (has && !had) flagFlare();
    else if (had && !has) unflagFlare();
  }

  function flagFlare() {
    const currentFlags = safety?.flags ?? [];
    const flags = currentFlags.includes(FLARE_FLAG) ? currentFlags : [...currentFlags, FLARE_FLAG];
    update('safety', { ok: false, flags, action: safety?.action, note: safety?.note });
  }

  /** "Flare-up" corrected: its flag goes too, unless an action or detail was recorded. With no flag left the safety
   *  screen is unanswered again (never "No concerns"), so Complete still asks for it. */
  function unflagFlare() {
    if (!safety || safety.ok || safety.action || safety.note?.trim() || !safety.flags.includes(FLARE_FLAG)) return;
    const flags = safety.flags.filter((f) => f !== FLARE_FLAG);
    update('safety', flags.length ? { ...safety, flags } : null);
  }

  function handleProblems(next: SessionProblem[]) {
    editor.setPayload((p) => withProblems(p, next));
    syncFlare(
      treated.some((x) => x.change === 'flare') || kneeSore,
      next.some((x) => x.change === 'flare') || kneeSore,
    );
  }

  /** Tapping a focus chip adds it; tapping it again takes it out. */
  const memoParts = (payload.nextVisitMemo ?? '').split(';').map((x) => x.trim()).filter(Boolean);
  function toggleFocus(chip: string) {
    update('nextVisitMemo', (memoParts.includes(chip) ? memoParts.filter((x) => x !== chip) : [...memoParts, chip]).join('; '));
  }

  function handleCompleteClick() {
    const missing: string[] = [];
    const hasIntervention =
      payload.intervention.treatments.length > 0 ||
      exercises.length > 0 ||
      Boolean(payload.intervention.note?.trim()) ||
      Boolean(fmTreatmentLine(payload.fm));
    if (!hasIntervention) missing.push('Intervention');
    if (safety === null) missing.push('Safety screen');
    if (isProgressReview) {
      if (!payload.assessment) missing.push('Clinical impression');
      if (!payload.plan) missing.push('Plan of care');
    }
    if (missing.length > 0) {
      setChecklistMissing(missing);
      return;
    }
    void confirmAndComplete();
  }

  const inProgressSaveStatus: 'draft' | 'completed' = reopened ? 'completed' : 'draft';

  async function confirmAndComplete() {
    setChecklistMissing(null);
    // Clear carried markers on measures synchronously before persisting so the completed note never keeps carried: true (a repeated value keeps the day it was measured).
    const hasCarriedMeasures = Boolean(payload.measures?.some((m) => m.carried));
    const cleanedPayload = hasCarriedMeasures
      ? {
          ...payload,
          measures: payload.measures?.map((m) => ({
            ...m,
            carried: false,
            // Repeated before the date was kept: the note before this one is the latest it can be from.
            ...(m.carried && !m.measuredOn && (previousSession?.clinicalDate ?? picture?.asOf)
              ? { measuredOn: previousSession?.clinicalDate ?? picture?.asOf }
              : {}),
          })),
        }
      : undefined;
    setCarriedTx(new Set());
    if (reopened) {
      await finishEditing(cleanedPayload);
    } else {
      await save('completed', cleanedPayload);
    }
  }

  async function scheduleNextFollowUp(days: number, label: string) {
    if (!patient) return;
    const iso = addDaysISO(todayIso, days);
    try {
      await repos.patients.put({ ...patient, followUpOn: iso, updatedAt: new Date().toISOString() });
      setFollowUpFeedback(`Follow-up set for ${formatDateDM(iso)} (${label})`);
    } catch (e) {
      setError(`Could not update follow-up date: ${toFriendlyMessage(e)}`);
    }
  }

  const contextEl = !batchMode ? (
    <SessionContextCard
      patientId={patientId}
      backTo={backTo}
      visitId={editor.linkedVisitId}
      picture={picture}
      painTrend={followUp.painTrend}
      problems={problems}
      assessmentStarted={Boolean(assessmentMissing?.started)}
      safetyAssessment={editor.safetyAssessment}
      pathway={pathway ?? null}
      onDate={noteDate}
      previousSession={previousSession}
      careSetting={careSetting}
      progressEvery={progressEvery}
      visitDate={editor.visitDate}
      readOnly={readOnly}
      onChangeCareSetting={(c) => void updateEnrollmentSettings({ careSetting: c })}
      onChangeProgressEvery={(pe) => void updateEnrollmentSettings({ progressEvery: pe })}
    />
  ) : null;

  return (
    <div className="mx-auto max-w-5xl px-3 py-4 tab:px-5">
      <div
        className={`grid grid-cols-1 gap-4 ${
          !batchMode && contextOpen ? 'desktop:grid-cols-[minmax(0,1fr)_296px]' : 'desktop:max-w-3xl desktop:mx-auto'
        }`}
      >
        <div className="min-w-0 space-y-3">
          {/* Phone / tablet collapsible Context drawer */}
          {!batchMode && contextOpen && <div className="desktop:hidden">{contextEl}</div>}

          {/* Batch-mode therapist selector (single-visit puts it in header ⋯) */}
          {batchMode && (
            <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-3">
              <label className="block text-xs font-medium text-[var(--muted)]">
                Attending therapist
                <select
                  aria-label="Attending therapist"
                  className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm text-[var(--ink)]"
                  value={therapistId}
                  disabled={!canChangeTherapist}
                  onChange={(e) => setTherapistId(e.target.value)}
                >
                  {(therapists ?? []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {editor.episodeLinked && (
            <p role="status" data-testid="episode-linked" className="text-sm text-[var(--muted)]">
              This note had no treatment episode, so it is now part of the current one.
            </p>
          )}

          {editor.newerCopy && onOpenNewerCopy && (
            <NewerCopyBanner
              newer={editor.newerCopy}
              hasChanges={editor.isDirty}
              zone={clinicTimezone(clinic)}
              onOpen={onOpenNewerCopy}
              onKeepMine={() => editor.keepMine?.()}
            />
          )}

          {error && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--rust)]/40 bg-[var(--rust-light)] px-3.5 py-2 text-sm text-[var(--rust-text)]">
              <span>{error}</span>
              <Button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
                ✕
              </Button>
            </div>
          )}

          {saveIndicator === 'failed' && (
            <div
              role="alert"
              data-testid="session-sync-failed-banner"
              className="rounded-xl border border-[var(--rust)]/40 bg-[var(--rust-light)] px-3.5 py-2 text-sm text-[var(--rust-text)]"
            >
              <strong>Not synced — your changes are only on this device.</strong>
              {syncError ? ` ${syncError}` : ''}
            </div>
          )}

          {reopened && (
            <div
              role="status"
              data-testid="session-reopened-bar"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--amber)]/35 bg-[var(--amber-light)]/70 px-3.5 py-2 text-xs text-[var(--amber-strong)]"
            >
              <span>Editing a completed note. Changes save as you go.</span>
              <Button
                type="button"
                data-testid="session-reopened-finish-btn"
                disabled={busy}
                onClick={handleCompleteClick}
                className={pillSmPrimary}
              >
                Finish editing
              </Button>
            </div>
          )}

          {justCompleted && !reopened && !batchMode && (
            <div
              role="status"
              data-testid="session-completed-banner"
              className="relative space-y-2 rounded-xl border border-[var(--teal)]/40 bg-[var(--teal-mist)] py-2.5 pl-3.5 pr-12 text-sm text-[var(--ink)]"
            >
              <p>
                <span className="font-semibold text-[var(--teal-strong)]">Session note completed.</span>
                {assessmentMissing && (
                  <span className="text-xs">
                    {' '}
                    {assessmentMissing.started ? 'The initial assessment is not finished.' : 'No initial assessment yet.'}
                  </span>
                )}
              </p>
              <span className="flex flex-wrap items-center gap-2">
                {completeVisitAppointment && (
                  <Link
                    to="/visits/new"
                    search={{
                      appointmentId: completeVisitAppointment.id,
                      prefillName: completeVisitAppointment.patientName,
                      prefillPhone: completeVisitAppointment.patientPhone,
                      ...(completeVisitAppointment.patientId
                        ? { patientId: completeVisitAppointment.patientId }
                        : {}),
                      from: '/workspace',
                    }}
                    className={pillSmPrimary}
                  >
                    Complete visit &amp; payment
                  </Link>
                )}
                {assessmentMissing && (
                  <Link
                    to="/patients/$patientId/notes/new"
                    params={{ patientId }}
                    search={assessmentSearch}
                    className={completeVisitAppointment ? pillSmAccent : pillSmPrimary}
                  >
                    {assessmentMissing.started ? 'Continue assessment' : 'Start assessment'}
                  </Link>
                )}
                <Link
                  to="/workspace"
                  className={completeVisitAppointment || assessmentMissing ? pillSmAccent : pillSmPrimary}
                >
                  Back to Today
                </Link>
                {canUseExercises && (
                  <Link
                    to="/patients/$patientId"
                    params={{ patientId }}
                    search={{ view: 'home-program' }}
                    className={pillSmNeutral}
                  >
                    Home program
                  </Link>
                )}
                {canPrintNotes && enrollmentId && (
                  <Link
                    to="/patients/$patientId/session-log/$enrollmentId"
                    params={{ patientId, enrollmentId }}
                    search={backTo ? { from: backTo } : undefined}
                    className={pillSmNeutral}
                  >
                    Print
                  </Link>
                )}
              </span>
              <Button
                type="button"
                aria-label="Dismiss"
                onClick={() => setJustCompleted(false)}
                className="absolute right-0 top-0 inline-flex h-11 w-11 items-center justify-center text-base text-[var(--muted)] hover:text-[var(--ink)]"
              >
                ×
              </Button>
            </div>
          )}

          {readOnlyReason === 'completed' && !justCompleted && (
            <div
              role="status"
              data-testid="session-completed-lock-notice"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--paper)] px-3.5 py-2 text-xs text-[var(--muted)]"
            >
              <span>This note is completed and locked.</span>
              {canReopen && (
                <Button
                  type="button"
                  data-testid="session-body-reopen-btn"
                  disabled={busy}
                  onClick={() => void reopen()}
                  className={pillSmPrimary}
                >
                  Edit
                </Button>
              )}
            </div>
          )}

          {readOnlyBanner && (
            <div
              role="status"
              data-testid="session-readonly-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--paper)] px-3.5 py-2 text-xs text-[var(--ink)]"
            >
              <span>{readOnlyBanner}</span>
              {canStartOwnDraft && (
                <Button type="button" className={pillPrimary} onClick={() => void startOwnDraft()}>
                  Start my own session note
                </Button>
              )}
            </div>
          )}

          {/* Non-sticky top strips: Planned focus, Progress review due, Re-assessment due */}
          {!batchMode && followUp.lastSession?.nextVisitMemo && (
            <div
              data-testid="planned-focus-banner"
              className="rounded-xl border border-[var(--teal-light)] border-l-4 border-l-[var(--teal)] bg-[var(--teal-mist)] px-3.5 py-2.5 text-sm text-[var(--ink)]"
            >
              <span className="mr-2 text-[11px] font-bold uppercase tracking-wider text-[var(--teal-strong)]">
                Planned focus ({formatDateDM(followUp.lastSession.date)})
              </span>
              <span>“{followUp.lastSession.nextVisitMemo}”</span>
            </div>
          )}

          {!batchMode && !readOnly && followUp.progressReviewDue.due && !isProgressReview && !nothingToCompare && (
            <div
              data-testid="progress-review-due-bar"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--amber)]/35 bg-[var(--amber-light)] px-3.5 py-2 text-xs text-[var(--amber-strong)]"
            >
              <span>
                <strong>Progress review due</strong> — {followUp.progressReviewDue.visitsSince} visits
                {followUp.progressReviewDue.noneYet ? ', none done yet' : ' since the last one'}
              </span>
              <Button
                type="button"
                className={pillAttention}
                onClick={() => update('noteDepth', 'progress')}
              >
                Add to this session
              </Button>
            </div>
          )}

          {!batchMode && !readOnly && followUp.progressReviewDue.due && !isProgressReview && nothingToCompare && assessmentMissing && (
            <div
              data-testid="assessment-suggested-bar"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs text-[var(--ink)]"
            >
              <span>
                {assessmentMissing.started ? 'The initial assessment is not finished.' : 'No initial assessment yet.'} It gives progress
                reviews something to compare with.
              </span>
              <Link to="/patients/$patientId/notes/new" params={{ patientId }} search={assessmentSearch} className={pillSmAccent}>
                {assessmentMissing.started ? 'Continue assessment' : 'Start assessment'}
              </Link>
            </div>
          )}

          {!batchMode && picture?.reassessDue && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--amber)]/35 bg-[var(--amber-light)]/70 px-3.5 py-2 text-xs text-[var(--amber-strong)]">
              <span>Re-assessment due</span>
              <Link
                to="/patients/$patientId/notes/new"
                params={{ patientId }}
                search={backSearch}
                className={pillAttention}
              >
                Start re-assessment
              </Link>
            </div>
          )}

          {/* S — SUBJECTIVE */}
          <section
            aria-label="S — Subjective"
            className="overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--surface)]"
          >
            <div className="flex items-center gap-2 border-b border-[var(--teal-light)] bg-[var(--teal-mist)] px-4 py-2.5">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--teal)] text-[11px] font-bold text-white">
                S
              </span>
              <h2 className="text-sm font-semibold text-[var(--ink)]">Subjective</h2>
            </div>

            <div className="space-y-3.5 p-4">
              <SessionProblems
                list={problems}
                value={treated}
                recorded={editor.recordedAreas}
                conditionOnFile={editor.conditionOnFile}
                sinceLastNote={batchMode ? null : sinceLastNote}
                readOnly={readOnly}
                inRow={(key) => (asksMorningAfter && key === kneeKey ? morningAfter(true) : null)}
                onChange={handleProblems}
              />
              {asksMorningAfter && !kneeKey && morningAfter(false)}

              {/* #1: How are they doing? + Subjective note right at the top */}
              <div className="space-y-2">
                {treated.length === 0 && (
                  <>
                    <span className="block text-xs font-semibold text-[var(--ink)]">
                      How are they doing? <span className="font-normal text-[var(--muted)]">(since last session)</span>
                    </span>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Change since last session">
                      {SESSION_SINCE_LAST_OPTIONS.map((opt) => {
                        const active = payload.sinceLast === opt.value;
                        return (
                          <Button
                            key={opt.value}
                            type="button"
                            disabled={readOnly}
                            aria-pressed={active}
                            onClick={() => handleSinceLast(opt.value)}
                            className={`min-h-9 rounded-full border px-3 text-xs font-medium ${
                              active
                                ? opt.value === 'flare' || opt.value === 'worse'
                                  ? 'border-[var(--amber)] bg-[var(--amber)] font-semibold text-white'
                                  : 'border-[var(--teal)] bg-[var(--teal)] font-semibold text-white'
                                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
                            }`}
                          >
                            {opt.label}
                          </Button>
                        );
                      })}
                    </div>
                  </>
                )}
                <input
                  type="text"
                  aria-label="Subjective note"
                  disabled={readOnly}
                  value={payload.subjective.oneLiner}
                  onChange={(e) =>
                    update('subjective', { ...payload.subjective, oneLiner: e.target.value })
                  }
                  placeholder="Subjective note — what changed? (symptoms, stiffness, function, sleep, tolerance…)"
                  className="w-full max-w-[75ch] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)]"
                />
              </div>

              {/* Tracked symptoms from the latest assessment (C10) */}
              {((picture?.trackedSymptoms?.length ?? 0) > 0 ||
                (payload.trackedSymptoms?.length ?? 0) > 0) && (() => {
                const defs = picture?.trackedSymptoms ?? [];
                const recorded = payload.trackedSymptoms ?? [];
                const items = defs.length
                  ? defs
                  : recorded
                      .filter((r) => r.label)
                      .map((r) => ({
                        id: r.id,
                        label: r.label!,
                        measure: r.measure ?? ('0-10' as const),
                        lastValue: r.previousValue,
                        lastDate: undefined as string | undefined,
                      }));
                if (!items.length) return null;
                return (
                  <div
                    data-testid="session-tracked-symptoms"
                    className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--paper)]/50 p-3"
                  >
                    <span className="block text-xs font-semibold text-[var(--ink)]">
                      Tracked symptoms
                    </span>
                    <div className="space-y-2">
                      {items.map((item) => {
                        const cur = recorded.find((r) => r.id === item.id);
                        const todayVal = cur?.value;
                        // This visit's own saved snapshot wins, so a completed or older note keeps its true previous → value trend.
                        const prevVal = cur?.previousValue ?? item.lastValue;
                        const unit = item.measure === 'per-week' ? '/wk' : '(0–10)';
                        const trend =
                          typeof todayVal === 'number' && typeof prevVal === 'number'
                            ? `${prevVal} → ${todayVal}`
                            : null;
                        return (
                          <div
                            key={item.id}
                            data-testid="session-tracked-symptom-row"
                            className="flex flex-wrap items-center gap-2 text-xs"
                          >
                            <span className="min-w-0 flex-1 font-medium text-[var(--ink)]">
                              {item.label}
                            </span>
                            {typeof prevVal === 'number' && (
                              <span
                                data-testid="session-tracked-last"
                                className="font-num text-[var(--muted)] tabular-nums"
                              >
                                Last: {prevVal} {unit}
                                {item.lastDate ? ` · ${formatDateDM(item.lastDate)}` : ''}
                              </span>
                            )}
                            <input
                              type="number"
                              min={0}
                              max={item.measure === '0-10' ? 10 : undefined}
                              aria-label={`${item.label} today`}
                              placeholder={item.measure === '0-10' ? '0–10' : 'count'}
                              disabled={readOnly}
                              value={todayVal ?? ''}
                              onChange={(e) => {
                                const raw = e.target.value.trim();
                                const n = raw === '' ? undefined : Number(raw);
                                const val =
                                  n !== undefined && Number.isFinite(n) && n >= 0
                                    ? item.measure === '0-10'
                                      ? Math.min(10, Math.round(n))
                                      : Math.round(n)
                                    : undefined;
                                const others = recorded.filter((r) => r.id !== item.id);
                                const next =
                                  val === undefined
                                    ? others
                                    : [
                                        ...others,
                                        {
                                          id: item.id,
                                          label: item.label,
                                          measure: item.measure,
                                          value: val,
                                          ...(typeof prevVal === 'number'
                                            ? { previousValue: prevVal }
                                            : {}),
                                        },
                                      ];
                                update('trackedSymptoms', next.length ? next : undefined);
                              }}
                              className="font-num w-16 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs tabular-nums"
                            />
                            {trend && (
                              <span
                                data-testid="session-tracked-trend"
                                className={`font-num font-semibold tabular-nums ${
                                  todayVal! < prevVal!
                                    ? 'text-[var(--moss-strong)]'
                                    : todayVal! > prevVal!
                                      ? 'text-[var(--rust)]'
                                      : 'text-[var(--muted)]'
                                }`}
                              >
                                {trend}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Collapsed Pain (0–10) by default across every lens */}
              {treated.length === 0 && <div>
                {!painScaleOpen && !readOnly ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      className={revealChipCls}
                      onClick={() => setShowPainScale(true)}
                    >
                      + Pain (0–10)
                    </Button>
                    {typeof followUp.lastSession?.painNrs === 'number' && (
                      <span className="font-num rounded-full bg-[var(--paper)] px-2 py-0.5 text-[11px] text-[var(--muted)]">
                        Last: {followUp.lastSession.painNrs}/10
                      </span>
                    )}
                  </div>
                ) : painScaleOpen ? (
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--paper)]/60 p-3">
                    <div className="mb-1.5 flex items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--ink)]">Pain (NRS 0–10)</span>
                      <div className="flex items-center gap-2">
                        {typeof followUp.lastSession?.painNrs === 'number' && (
                          <span className="font-num rounded-full bg-[var(--surface)] px-2 py-0.5 text-[11px] text-[var(--muted)]">
                            Last: {followUp.lastSession.painNrs}/10
                          </span>
                        )}
                        {!readOnly && payload.subjective.painNrs === null && (
                          <Button
                            type="button"
                            className="text-[11px] font-medium text-[var(--muted)] hover:text-[var(--ink)]"
                            onClick={() => setShowPainScale(false)}
                          >
                            Hide
                          </Button>
                        )}
                      </div>
                    </div>
                    <ScaleWidget
                      variant="nrs"
                      value={payload.subjective.painNrs}
                      onChange={(n) => update('subjective', { ...payload.subjective, painNrs: n })}
                      endpoints={['No pain', 'Worst imaginable']}
                      disabled={readOnly}
                    />
                  </div>
                ) : null}
              </div>}

              {canUseExercises && (
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">HEP adherence</span>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="HEP adherence">
                    {SESSION_HEP_ADHERENCE_OPTIONS.map((opt) => {
                      const active = payload.hepAdherence === opt.value;
                      return (
                        <Button
                          key={opt.value}
                          type="button"
                          disabled={readOnly}
                          aria-pressed={active}
                          onClick={() => update('hepAdherence', active ? null : opt.value)}
                          className={`min-h-8 rounded-full border px-3 text-xs font-medium ${
                            active
                              ? 'border-[var(--teal)] bg-[var(--teal)] font-semibold text-white'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
                          }`}
                        >
                          {opt.label}
                        </Button>
                      );
                    })}
                  </div>
                </div>
              )}

              {isHomeVisit && (
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">Present at visit</span>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['patient', 'Patient'],
                        ['caregiver', 'Caregiver'],
                      ] as const
                    ).map(([val, label]) => {
                      const present = payload.home?.present ?? [];
                      const active = present.includes(val);
                      return (
                        <Button
                          key={val}
                          type="button"
                          disabled={readOnly}
                          aria-pressed={active}
                          onClick={() =>
                            update('home', {
                              ...payload.home,
                              present: active ? present.filter((x) => x !== val) : [...present, val],
                            })
                          }
                          className={`min-h-8 rounded-full border px-3 text-xs font-medium ${
                            active
                              ? 'border-[var(--teal)] bg-[var(--teal)] text-white'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                          }`}
                        >
                          {label}
                        </Button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Safety screen */}
              <div className="space-y-2 border-t border-dashed border-[var(--border)] pt-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--ink)]">{postOp ? 'Safety and post-op check' : 'Safety screen'}</span>
                  <span className="text-[11px] text-[var(--muted)]">Repeated every session</span>
                </div>
                {postOp && !readOnly && (
                  <p className="text-xs text-[var(--muted)]">
                    Ask about calf pain or swelling, the wound, fever, a stiffer knee, and locking or giving way.
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    disabled={readOnly}
                    aria-pressed={safety?.ok === true}
                    onClick={() => update('safety', { ok: true, flags: [] })}
                    className={`min-h-10 rounded-full border px-4 text-xs font-semibold ${
                      safety?.ok === true
                        ? 'border-[var(--moss)] bg-[var(--moss)] text-white'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--moss)]'
                    }`}
                  >
                    ✓ No concerns
                  </Button>
                  <Button
                    type="button"
                    disabled={readOnly}
                    aria-pressed={safetyOpen}
                    onClick={() =>
                      update('safety', {
                        ok: false,
                        flags: safety?.flags ?? [],
                        action: safety?.action,
                        note: safety?.note,
                      })
                    }
                    className={`min-h-10 rounded-full border px-4 text-xs font-semibold ${
                      safetyOpen
                        ? 'border-[var(--amber)] bg-[var(--amber)] text-white'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--amber)]'
                    }`}
                  >
                    ⚠ Flag a concern
                  </Button>
                </div>

                {safetyOpen && (
                  <div className="space-y-2.5 rounded-lg border border-[var(--border)] bg-[var(--paper)]/70 p-3 text-xs">
                    <div className="flex flex-wrap gap-1.5">
                      {safetyFlagOptions({ home: isHomeVisit, postOp, recorded: safety.flags }).map((flag) => {
                        const active = safety.flags.includes(flag);
                        const isRed = isMedicalFlag(flag);
                        return (
                          <Button
                            key={flag}
                            type="button"
                            disabled={readOnly}
                            aria-pressed={active}
                            onClick={() => {
                              const nextFlags = active
                                ? safety.flags.filter((f) => f !== flag)
                                : [...safety.flags, flag];
                              update('safety', { ...safety, ok: false, flags: nextFlags });
                            }}
                            className={`min-h-8 rounded-full border px-2.5 font-medium ${
                              active
                                ? isRed
                                  ? 'border-[var(--rust)] bg-[var(--rust)] text-white'
                                  : 'border-[var(--amber)] bg-[var(--amber)] text-white'
                                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                            }`}
                          >
                            {flag}
                          </Button>
                        );
                      })}
                    </div>
                    {safetyAdvice(safety.flags, postOp).map((line) => (
                      <p key={line} data-testid="safety-advice" className="rounded-lg bg-[var(--rust-light)] px-3 py-2 font-medium text-[var(--rust-text)]">
                        {line}
                      </p>
                    ))}
                    <div>
                      <span className="mb-1 block font-medium text-[var(--muted)]">Action taken</span>
                      <div className="flex flex-wrap gap-1.5">
                        {safetyActionOptions({ postOp, recorded: safety.action }).map((act) => {
                          const active = safety.action === act;
                          return (
                            <Button
                              key={act}
                              type="button"
                              disabled={readOnly}
                              aria-pressed={active}
                              onClick={() =>
                                update('safety', { ...safety, ok: false, action: active ? undefined : act })
                              }
                              className={`min-h-8 rounded-full border px-2.5 font-medium ${
                                active
                                  ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white'
                                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                              }`}
                            >
                              {act === CONTACTED_SURGEON ? 'Contacted the surgeon' : act}
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                    <input
                      type="text"
                      disabled={readOnly}
                      value={safety.note ?? ''}
                      onChange={(e) => update('safety', { ...safety, ok: false, note: e.target.value })}
                      placeholder="Details of concern and action…"
                      className="w-full max-w-[75ch] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--ink)]"
                    />
                  </div>
                )}
              </div>
            </div>
          </section>

          {pathwayPayload && (
            <ConditionCard
              place="session"
              payload={pathwayPayload}
              inherited={inheritedPathway}
              session={payload}
              onChange={(u) => editor.setPayload((s) => applyToSession(s, inheritedPathway, u))}
              readOnly={readOnly}
              episode={editor.earlierEpisode}
              today={noteDate}
              by={therapists?.find((t) => t.id === therapistId)?.name ?? 'Therapist'}
              followUpOn={patient?.followUpOn ?? null}
              onSuggestFollowUp={setFollowUpSuggestion}
              ageYears={patientAge(patient, noteDate)}
              onExercises={setPickAt}
              onOpenReport={
                editor.persistedNoteId && readOnly && editor.status === 'completed' && !batchMode && canPrintNotes
                  ? () =>
                      void navigate({
                        to: '/patients/$patientId/notes/$noteId/acl-report',
                        params: { patientId, noteId: editor.persistedNoteId! },
                        search: backTo ? { from: backTo } : {},
                      })
                  : undefined
              }
            />
          )}
          {followUpSuggestion && (
            <FollowUpDialog
              open
              patientId={patientId}
              defaultTherapistId={therapistId}
              initial={followUpSuggestion}
              onClose={() => setFollowUpSuggestion(null)}
            />
          )}

          {sports && (
            <SessionSportsStrip
              weightKg={payload.weightKg}
              participation={payload.participation}
              readOnly={readOnly}
              onWeight={(kg) => editor.setPayload(({ weightKg: _w, ...rest }) => (kg !== undefined ? { ...rest, weightKg: kg } : rest))}
              onParticipation={(st) =>
                editor.setPayload(({ participation: _p, ...rest }) => (st !== undefined ? { ...rest, participation: st } : rest))
              }
            />
          )}

          {/* O — OBJECTIVE */}
          <SessionMeasuresCard
            pins={pins}
            previousMeasures={previousSession?.payload.measures}
            previousDate={previousSession?.clinicalDate}
            assessmentDate={picture?.asOf}
            measures={payload.measures ?? []}
            objectiveText={payload.objective}
            outcomes={payload.outcomes ?? []}
            baselineOutcomes={latestAssessment?.outcomes}
            assessmentRegion={latestAssessment?.chiefComplaint.anatomicalRegion ?? ''}
            assessmentSide={complaintSide === 'Right' ? 'R' : complaintSide === 'Left' ? 'L' : null}
            isProgressReview={isProgressReview}
            readOnly={readOnly}
            sports={sports}
            onChangeMeasures={(m) => editor.setPayload((s) => applyMeasures(s, m))}
            onChangeObjective={(o) => update('objective', o)}
            onChangeOutcomes={(oc) => update('outcomes', oc)}
          />

          {/* A — PROGRESS REVIEW (right below O when enabled for this session) */}
          {isProgressReview && (
            <SessionProgressReviewCard
              patientId={patientId}
              backTo={backTo}
              picture={picture}
              latestAssessment={latestAssessment}
              previousReview={previousReview}
              followUp={followUp}
              problems={problems}
              payload={payload}
              progressEvery={progressEvery}
              readOnly={readOnly}
              onChangeAssessment={(a) => update('assessment', a)}
              onChangePlan={(pl) => update('plan', pl)}
              onChangeGoalCheckins={(gc) => update('goalCheckins', gc)}
              onChangePlanOfCare={(poc) => update('planOfCare', poc)}
              onChangeProgressEvery={(pe) => void updateEnrollmentSettings({ progressEvery: pe })}
              onRemoveReview={() => update('noteDepth', 'visit')}
            />
          )}

          {/* I — INTERVENTION */}
          <section
            aria-label="I — Intervention"
            className="overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--surface)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--teal-light)] bg-[var(--teal-mist)] px-4 py-2.5">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--teal)] text-[11px] font-bold text-white">
                  I
                </span>
                <h2 className="text-sm font-semibold text-[var(--ink)]">Intervention</h2>
              </div>
              {previousSession &&
                (previousSession.payload.intervention.treatments.length > 0 ||
                  Boolean(previousSession.payload.intervention.exercises?.length) ||
                  Boolean(previousSession.payload.intervention.note?.trim())) &&
                !readOnly && (
                  <Button type="button" className={pillAccent} onClick={repeatLastIntervention}>
                    Repeat last session
                  </Button>
                )}
            </div>

            <div className="space-y-3 p-4">
              {listsExercises && (
                <>
                  {pathwayPayload?.pathway && !readOnly ? (
                    <PathwayExercises
                      payload={pathwayPayload}
                      episode={editor.earlierEpisode}
                      today={noteDate}
                      clinicId={clinic.id}
                      therapistId={therapistId}
                      value={exercises}
                      history={pastExercises}
                      morningAfter={payload.morningAfter}
                      session={payload}
                      flare={Boolean(safety?.flags.includes(FLARE_FLAG))}
                      pickAt={pickAt}
                      onPick={setPickAt}
                      onChange={setExercises}
                    />
                  ) : <SessionExercises
                    clinicId={clinic.id}
                    value={exercises}
                    history={pastExercises}
                    injured={pathway?.side ?? null}
                    morningAfter={payload.morningAfter}
                    readOnly={readOnly}
                    onChange={setExercises}
                  />}
                  {!readOnly && <h3 className="pt-1 text-sm font-semibold text-[var(--ink)]">Other treatment</h3>}
                </>
              )}
              {fromVisit.length > 0 &&
                groupForOptions(
                  'From this visit',
                  fromVisit,
                  payload.intervention.treatments,
                  carriedTx,
                  true,
                  readOnly,
                  () => undefined,
                  toggleTx
                )}
              {!txOpen &&
                pickedStandard.length > 0 &&
                groupForOptions(
                  fromVisit.length > 0 ? 'Also today' : 'Treatments',
                  pickedStandard,
                  payload.intervention.treatments,
                  carriedTx,
                  true,
                  readOnly,
                  () => undefined,
                  toggleTx
                )}
              {txOpen && (
                [
                  ['Manual therapy', MANUAL_THERAPY_OPTIONS],
                  ['Therapeutic exercise', THERAPEUTIC_EXERCISE_OPTIONS],
                  ['Modalities', MODALITY_OPTIONS],
                ] as const
              ).filter(([label, opts]) =>
                // The exercise list above replaces these names, unless one is already ticked.
                !(listsExercises && label === 'Therapeutic exercise') || opts.some((o) => payload.intervention.treatments.includes(o))
              ).map(([label, opts]) =>
                groupForOptions(
                  label,
                  opts,
                  payload.intervention.treatments,
                  carriedTx,
                  expandedGroups.has(label),
                  readOnly,
                  () =>
                    setExpandedGroups((prev) => {
                      const next = new Set(prev);
                      next.add(label);
                      return next;
                    }),
                  toggleTx
                )
              )}

              {/* Custom techniques + "+ Other" */}
              {(customTreatments.length > 0 || txOpen) && (
                <div>
                  {customTreatments.length > 0 && (
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
                      Other techniques
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {customTreatments.map((tx) => {
                      const isCarried = carriedTx.has(tx);
                      return (
                        <Button
                          key={tx}
                          type="button"
                          disabled={readOnly}
                          aria-pressed={true}
                          onClick={() => toggleTx(tx)}
                          className={`min-h-8 rounded-full border px-3 text-xs font-medium transition-colors ${
                            isCarried
                              ? 'border-dashed border-[var(--teal)] bg-[var(--teal-mist)] text-[var(--teal-strong)]'
                              : 'border-[var(--teal)] bg-[var(--teal)] font-semibold text-white'
                          }`}
                        >
                          {tx}
                          {isCarried && <span className="ml-1 text-[10px] uppercase opacity-75">carried</span>}
                        </Button>
                      );
                    })}
                    {txOpen && !showCustomTx && (
                      <Button
                        type="button"
                        className={revealChipCls}
                        onClick={() => setShowCustomTx(true)}
                      >
                        + Other
                      </Button>
                    )}
                  </div>
                  {txOpen && showCustomTx && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <input
                        type="text"
                        aria-label="Custom technique"
                        value={customTxInput}
                        onChange={(e) => setCustomTxInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addCustomTx();
                          }
                        }}
                        placeholder="e.g., Mulligan MWM, CST, PNF, Vestibular…"
                        className="min-w-[12rem] flex-1 max-w-[24rem] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                      />
                      <Button type="button" className={pillSmAccent} onClick={addCustomTx}>
                        Add
                      </Button>
                      <Button
                        type="button"
                        className="text-xs text-[var(--muted)] hover:text-[var(--ink)]"
                        onClick={() => {
                          setShowCustomTx(false);
                          setCustomTxInput('');
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {!txOpen && !readOnly && (
                <Button type="button" aria-expanded={false} className={revealChipCls} onClick={() => setTxLists(true)}>
                  + Add treatment
                </Button>
              )}

              {/* Per-technique parameters */}
              {payload.intervention.treatments.length > 0 && (
                <div className="space-y-1.5 rounded-lg border border-[var(--border)] bg-[var(--paper)]/60 p-3">
                  {payload.intervention.treatments.map((tx) => {
                    const label = paramLabelFor(tx);
                    const prevVal = previousSession?.payload.intervention.params?.[tx];
                    return (
                      <label key={tx} className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="min-w-[8.5rem] font-medium text-[var(--ink)]">
                          {tx}
                        </span>
                        <input
                          type="text"
                          disabled={readOnly}
                          value={payload.intervention.params?.[tx] ?? ''}
                          placeholder={prevVal ? `Last: ${prevVal}` : label}
                          onChange={(e) =>
                            update('intervention', {
                              ...payload.intervention,
                              params: { ...(payload.intervention.params ?? {}), [tx]: e.target.value },
                            })
                          }
                          className="min-w-[10rem] flex-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs text-[var(--ink)]"
                        />
                      </label>
                    );
                  })}
                </div>
              )}

              {/* Free-text intervention note (works standalone or alongside pills) */}
              <div>
                <input
                  type="text"
                  aria-label="Intervention note"
                  disabled={readOnly}
                  value={payload.intervention.note ?? ''}
                  onChange={(e) =>
                    update('intervention', { ...payload.intervention, note: e.target.value })
                  }
                  placeholder="Intervention note / parameters (sets, reps, response, or anything not in pills)…"
                  className="w-full max-w-[75ch] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)]"
                />
              </div>

              {/* Fascial Manipulation: + FM / Continue FM opens the module; the log lists segments treated by date. */}
              <SessionFmPanel
                earlier={editor.fmEpisode.earlier}
                assessment={editor.fmEpisode.assessment}
                assessmentDate={editor.fmEpisode.assessmentDate}
                assessmentDraft={editor.fmEpisode.assessmentDraft}
                fm={payload.fm}
                onFmChange={(next) => update('fm', next)}
                locked={editor.fmLocked}
                readOnly={readOnly}
                density={isPhoneWidth ? 'phone' : isTabletWidth ? 'tablet' : 'desktop'}
                today={editor.fmEpisode.clinicalDate}
                sessionResponse={payload.sessionResponse}
                onSessionResponse={(r) => update('sessionResponse', r)}
                painToday={payload.subjective.painNrs}
                lastPain={editor.fmEpisode.lastPain}
                sinceLast={payload.sinceLast}
                onSinceLast={(v) => {
                  if (v !== payload.sinceLast) handleSinceLast(v ?? payload.sinceLast!);
                }}
              />

              {/* Compact optional Progression / Response */}
              {!progRespOpen && !readOnly ? (
                <div>
                  <Button
                    type="button"
                    className={revealChipCls}
                    onClick={() => setShowProgResp(true)}
                  >
                    + Progression / response
                  </Button>
                </div>
              ) : progRespOpen ? (
                <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--paper)]/60 p-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="min-w-[5.25rem] text-xs font-semibold text-[var(--muted)]">
                      Progression
                    </span>
                    {SESSION_PROGRESSION_OPTIONS.map((opt) => {
                      const active = payload.intervention.progression === opt.value;
                      return (
                        <Button
                          key={opt.value}
                          type="button"
                          disabled={readOnly}
                          aria-pressed={active}
                          onClick={() =>
                            update('intervention', {
                              ...payload.intervention,
                              progression: active ? null : opt.value,
                            })
                          }
                          className={`min-h-8 rounded-full border px-3 text-xs font-medium ${
                            active
                              ? 'border-[var(--teal)] bg-[var(--teal)] text-white'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                          }`}
                        >
                          {opt.label}
                        </Button>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="min-w-[5.25rem] text-xs font-semibold text-[var(--muted)]">
                      Response
                    </span>
                    {SESSION_RESPONSE_OPTIONS.map((opt) => {
                      const active = payload.sessionResponse === opt.value;
                      return (
                        <Button
                          key={opt.value}
                          type="button"
                          disabled={readOnly}
                          aria-pressed={active}
                          onClick={() => update('sessionResponse', active ? null : opt.value)}
                          className={`min-h-8 rounded-full border px-3 text-xs font-medium ${
                            active
                              ? 'border-[var(--teal)] bg-[var(--teal)] text-white'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                          }`}
                        >
                          {opt.label}
                        </Button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {/* Home-visit extras */}
              {isHomeVisit && (
                <div className="space-y-2.5 rounded-lg border border-[var(--border)] bg-[var(--paper)]/60 p-3 text-xs">
                  <div>
                    <span className="mb-1 block font-semibold text-[var(--ink)]">
                      Mobility aid
                      {previousSession?.payload.home?.mobilityAid &&
                        payload.home?.mobilityAid &&
                        previousSession.payload.home.mobilityAid !== payload.home.mobilityAid && (
                          <span className="ml-2 font-normal text-[var(--teal-strong)]">
                            ↓ from {previousSession.payload.home.mobilityAid}
                          </span>
                        )}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {MOBILITY_AIDS.map(([val, label]) => {
                        const active = payload.home?.mobilityAid === val;
                        return (
                          <Button
                            key={val}
                            type="button"
                            disabled={readOnly}
                            aria-pressed={active}
                            onClick={() =>
                              update('home', { ...payload.home, mobilityAid: active ? undefined : val })
                            }
                            className={`min-h-8 rounded-full border px-2.5 font-medium ${
                              active
                                ? 'border-[var(--teal)] bg-[var(--teal)] text-white'
                                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                            }`}
                          >
                            {label}
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <span className="mb-1 block font-semibold text-[var(--ink)]">Stair negotiation</span>
                    <div className="flex flex-wrap gap-1.5">
                      {STAIR_OPTIONS.map(([val, label]) => {
                        const active = payload.home?.stairs === val;
                        return (
                          <Button
                            key={val}
                            type="button"
                            disabled={readOnly}
                            aria-pressed={active}
                            onClick={() =>
                              update('home', { ...payload.home, stairs: active ? undefined : val })
                            }
                            className={`min-h-8 rounded-full border px-2.5 font-medium ${
                              active
                                ? 'border-[var(--teal)] bg-[var(--teal)] text-white'
                                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                            }`}
                          >
                            {label}
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <span className="mb-1 block font-semibold text-[var(--ink)]">Caregiver education</span>
                    <div className="flex flex-wrap gap-1.5">
                      {CAREGIVER_ED_OPTIONS.map((opt) => {
                        const list = payload.home?.caregiverEducation ?? [];
                        const active = list.includes(opt);
                        return (
                          <Button
                            key={opt}
                            type="button"
                            disabled={readOnly}
                            aria-pressed={active}
                            onClick={() =>
                              update('home', {
                                ...payload.home,
                                caregiverEducation: active
                                  ? list.filter((x) => x !== opt)
                                  : [...list, opt],
                              })
                            }
                            className={`min-h-8 rounded-full border px-2.5 font-medium ${
                              active
                                ? 'border-[var(--teal)] bg-[var(--teal)] text-white'
                                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                            }`}
                          >
                            {opt}
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              <div className="border-t border-dashed border-[var(--border)] pt-2.5">
                <HomeProgramNoteLine patientId={patientId} startDate={editor.visitDate} />
              </div>
            </div>
          </section>

          {/* P — PLAN */}
          <section
            aria-label="P — Plan"
            className="overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--surface)]"
          >
            <div className="flex items-center gap-2 border-b border-[var(--teal-light)] bg-[var(--teal-mist)] px-4 py-2.5">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--teal)] text-[11px] font-bold text-white">
                P
              </span>
              <h2 className="text-sm font-semibold text-[var(--ink)]">Plan</h2>
            </div>

            <div className="space-y-3 p-4">
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  Focus for next session
                </span>
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {['Re-measure key signs', 'Progress load', 'Review goals'].map((chip) => (
                    <Button
                      key={chip}
                      type="button"
                      disabled={readOnly}
                      aria-pressed={memoParts.includes(chip)}
                      className={revealChipCls}
                      onClick={() => toggleFocus(chip)}
                    >
                      {memoParts.includes(chip) ? '✓' : '+'} {chip}
                    </Button>
                  ))}
                </div>
                <input
                  type="text"
                  disabled={readOnly}
                  value={payload.nextVisitMemo ?? ''}
                  onChange={(e) => update('nextVisitMemo', e.target.value)}
                  placeholder="Handover note for next session…"
                  className="w-full max-w-[75ch] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)]"
                />
              </div>

              {!batchMode && (
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                    Follow-up date <span className="font-normal text-[var(--muted)]">(a reminder, does not book a visit)</span>
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        [2, 'In 2 days'],
                        [7, 'Next week'],
                        [14, '2 weeks'],
                      ] as const
                    ).map(([days, label]) => (
                      <Button
                        key={days}
                        type="button"
                        disabled={readOnly}
                        className="min-h-8 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--ink)] hover:border-[var(--teal)]"
                        onClick={() => void scheduleNextFollowUp(days, label)}
                      >
                        {label}
                      </Button>
                    ))}
                    <input
                      type="date"
                      aria-label="Pick follow-up date"
                      disabled={readOnly}
                      value={patient.followUpOn ?? ''}
                      onChange={async (e) => {
                        const nextDate = e.target.value;
                        if (nextDate && patient) {
                          try {
                            await repos.patients.put({
                              ...patient,
                              followUpOn: nextDate,
                              updatedAt: new Date().toISOString(),
                            });
                            setFollowUpFeedback(`Follow-up set for ${formatDateDM(nextDate)}`);
                          } catch (err) {
                            setError(`Could not update follow-up date: ${toFriendlyMessage(err)}`);
                          }
                        }
                      }}
                      className="min-h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-xs text-[var(--ink)]"
                    />
                  </div>
                  {followUpFeedback && (
                    <p className="mt-1 text-xs text-[var(--teal-strong)]">{followUpFeedback}</p>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Soft checklist & sticky bottom bar */}
          {!readOnly && (
            <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-[5] rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-3 shadow-sm sm:bottom-2">
              {checklistMissing && checklistMissing.length > 0 && (
                <div
                  role="status"
                  className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--amber-strong)]"
                >
                  <span>Not answered yet: {checklistMissing.join(' · ')} (optional)</span>
                  <Button type="button" className={pillSmPrimary} onClick={() => void confirmAndComplete()}>
                    {reopened ? 'Finish editing anyway' : 'Complete anyway'}
                  </Button>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <span
                  data-testid="session-save-status"
                  title={syncError ?? undefined}
                  className={`mr-auto min-w-0 flex-1 basis-16 text-xs ${
                    saveIndicator === 'failed'
                      ? 'font-semibold text-[var(--rust)]'
                      : saveIndicator === 'unsaved'
                        ? 'font-medium text-[var(--amber-strong)]'
                        : 'text-[var(--muted)]'
                  }`}
                >
                  {saveIndicator === 'failed'
                    ? 'Not synced'
                    : saveIndicator === 'saving'
                      ? 'Saving…'
                      : saveIndicator === 'unsaved'
                        ? 'Unsaved changes'
                        : 'Saved'}
                </span>
                {typeof extraActions === 'function' ? extraActions(editor) : extraActions}
                <Button
                  type="button"
                  className="btn-secondary"
                  disabled={busy}
                  onClick={() => void save(inProgressSaveStatus)}
                >
                  {reopened ? 'Save now' : secondaryActionLabel}
                </Button>
                <Button
                  type="button"
                  data-testid="session-complete-btn"
                  className="btn-primary"
                  disabled={busy}
                  onClick={handleCompleteClick}
                >
                  {reopened ? 'Finish editing' : primaryActionLabel}
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Desktop slim Context card */}
        {!batchMode && contextOpen && <div className="hidden desktop:block desktop:sticky desktop:self-start desktop:top-[calc(var(--app-header-h,3.5rem)+4rem)]">{contextEl}</div>}
      </div>
    </div>
  );
}
