import { useCallback, useMemo, useState } from 'react';
import { Button } from '@/components/Button';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { formatDateDM, formatDateDMY } from '@/domain/fiscalYear';
import { BASE_PHASES, CONFIGS, rtsTargetsTrack } from '@/domain/sports/aclTemplate';
import { canRecordClearance, canUndoClearance, clearanceLevelLabel, clearanceOutcomeLabel, clearedEarly, clearedWithGoalsOpen, recordClearance, undoClearance } from '@/domain/sports/clearance';
import type { SessionNotePayload } from '@/domain/sessionNote';
import type { EpisodeNote } from '@/domain/sports/episode';
import { noteReading, testRowOf, type EntryPlace } from '@/domain/sports/goalEntry';
import { goalCount, goalRows, testsLeft, type TestRef } from '@/domain/sports/goals';
import { goalExercises } from '@/domain/sports/treatmentSets';
import { externalMeasureName, isExternalRow, joinedAtPhase, phasesSeen, joinedOn } from '@/domain/sports/join';
import { applyConfirmation, canMoveOn, moveMadeHere, moveOn, OVERRIDE_REASONS, undoMove } from '@/domain/sports/overrides';
import { earlyStageNote, reactionNote } from '@/domain/sports/pace';
import { DISCHARGE_REASONS, MANUAL_STATUSES, setPathwayStatus, statusLabel, type PathwayRecord } from '@/domain/sports/pathway';
import { clinicDayOf } from '@/domain/sports/readMeasure';
import { canRecordReinjury, recordReinjury, reinjuryLine } from '@/domain/sports/reinjury';
import { daysUntil, pathwayReminders, suggestedFollowUp, type PathwayReminder } from '@/domain/sports/reminders';
import { flexionLimit, isEnded, limitLine, limitName, openLimits, takesLimits, pastFlexionLimit, untilText } from '@/domain/sports/limits';
import { runnerTests, testComplete, type RunnerTest } from '@/domain/sports/runner';
import { libraryEntry } from '@/domain/sports/testLibrary';
import { weeksSinceSurgery } from '@/domain/sports/time';
import type { DischargeReason, Graft, OtherProcedure, PathwayStatus, PhaseNumber } from '@/domain/sports/types';
import { assessmentInputCls } from './AssessmentControls';
import { ClearanceSheet, type ClearanceFields } from './ClearanceSheet';
import { GoalsList } from './GoalsList';
import { LimitsSection } from './LimitsSection';
import { useQuickFold } from './QuickView';
import { RtsTargets } from './RtsTargets';
import { goalChoice, goalPill, goalPillAccent, goalPillPrimary } from './goalStyles';
import { MoveOnBar } from './MoveOnBar';
import { ReinjurySheet, type ReinjuryFields } from './ReinjurySheet';
import { TestDay } from './TestDay';
import { rowHasResult } from './TestRow';
import { TimelineSheet } from './TimelineSheet';
import { usePathwayStatus } from './usePathwayStatus';

const GRAFT: Record<Graft, string> = {
  bptb: 'patellar tendon graft', hamstring: 'hamstring graft', quad_tendon: 'quadriceps tendon graft', allograft: 'donor graft',
};
const PROCEDURE: Record<OtherProcedure, string> = {
  meniscus_repair: 'meniscus repair', mcl: 'MCL', cartilage: 'cartilage procedure', lateral_tenodesis: 'lateral tenodesis',
};

/**
 * The condition card: what the pathway is, where the athlete is in it, the goals of the phase with today's results typed
 * straight into them, and the way on to the next phase. The same card sits in an assessment and in a session note.
 */
export function ConditionCard({
  payload, onChange, readOnly, place = 'assessment', inherited, session, onAttachPathway, episode = [], today, by, followUpOn, onSuggestFollowUp, onOpenReport, onOpenLimits, onExercises, ageYears = null,
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  /** Where results are saved: the assessment's own cards, or a session note's test rows. */
  place?: EntryPlace;
  /** Session note: the pathway as it stood before this visit, so a move made in it is not offered for undo here. */
  inherited?: PathwayRecord | null;
  /** Session note: today's own answers (the morning after, flare-up, pain), which the stand-in payload does not hold. */
  session?: SessionNotePayload;
  onAttachPathway?: () => void;
  episode?: readonly EpisodeNote[];
  /** The note's clinic date (YYYY-MM-DD). */
  today: string;
  /** Who is confirming (the attending therapist's name). */
  by: string;
  /** The patient's current follow-up date, if one is set (YYYY-MM-DD). */
  followUpOn?: string | null;
  /** Opens the follow-up dialog with a suggested date and note; the physio still taps Save. */
  onSuggestFollowUp?: (s: { on: string; note: string }) => void;
  /** Opens the phase report; offered only on a completed note (reports are built from completed notes). */
  onOpenReport?: () => void;
  /** Assessment: the limits are typed in Safety; the card lists them and goes there. */
  onOpenLimits?: () => void;
  /** Session note: opens the exercises for a goal. */
  onExercises?: (gateId: string) => void;
  /** Under 20 gets a stronger note about returning early. */
  ageYears?: number | null;
}) {
  const status = usePathwayStatus(payload, episode, today);
  const [steppingBack, setSteppingBack] = useState(false);
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  // "Left before clearance" is held here until a reason is picked; nothing is saved without one.
  const [leavingPending, setLeavingPending] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [testDay, setTestDay] = useState<{ queue: RunnerTest[]; startAt?: string } | null>(null);
  const closeTestDay = useCallback(() => setTestDay(null), []);
  const [showTimeline, setShowTimeline] = useState(false);
  const [showClearance, setShowClearance] = useState(false);
  const [showReinjury, setShowReinjury] = useState(false);
  const pathway = payload.pathway;
  // On a first visit the goals wait behind one tap: History and Objective come first, and what is measured there counts here.
  const goalsFold = useQuickFold(place !== 'assessment' || episode.length > 0);
  // The open note joins the episode (as for the gates), so a questionnaire filled or a hop test typed today
  // clears its reminder and shows on the timeline.
  const withLive = useMemo<EpisodeNote[]>(
    () => [...episode, { note: { id: 'live', updatedAt: today, assessmentPayload: payload as unknown as Record<string, unknown> }, date: today }],
    [episode, payload, today]
  );
  // Not on a signed note: it cannot see what later notes did, so its "due" lines would be stale.
  const due = useMemo(
    () => (pathway && !readOnly ? pathwayReminders({ pathway, episode: withLive, today }) : []),
    [pathway, readOnly, withLive, today]
  );
  const reaction = useMemo(
    () => (pathway && !readOnly ? reactionNote({ pathway, episode, payload: payload as unknown as Record<string, unknown>, session, today }) : null),
    [pathway, readOnly, episode, payload, session, today]
  );
  if (!pathway) return null;

  const config = CONFIGS[pathway.kind];
  const gates = status.gates;
  const since = weeksSinceSurgery(pathway.surgeryDate, today);
  const phases = BASE_PHASES.filter((p) => !(p.phase === 0 && pathway.kind === 'nonop'));
  const side = pathway.side === 'R' ? 'Right' : 'Left';
  // Pre-op ends when surgery has happened (by the date), not by a status.
  const surgeryDone = Boolean(since && since.weeks >= 0);
  const minPhase: PhaseNumber = pathway.kind === 'nonop' ? 1 : 0;
  const nextName = BASE_PHASES[pathway.phase + 1]?.name ?? '';
  const count = gates ? goalCount(gates) : { met: 0, total: 0, all: false };
  const rows = gates ? goalRows(gates) : [];
  // The other places that hold this pathway: what they already have was not done in this note and is not undone in it.
  const elsewhere = [...episode.map((e) => e.note), ...(inherited ? [{ assessmentPayload: { pathway: inherited } as Record<string, unknown> }] : [])];
  const moved = moveMadeHere(pathway, elsewhere);
  const canTakeBack = !readOnly && canUndoClearance(pathway, elsewhere);
  // One move per note: the goals of the new phase are for the visits to come.
  const canMove = Boolean(gates) && !readOnly && !moved && canMoveOn(pathway) && (pathway.phase > 0 || surgeryDone);
  const closed = pathway.status === 'discharged' || pathway.status === 'referred_back' || pathway.status === 'cleared';

  const rowToday = (t: TestRef) => testRowOf(payload, place, t.measureId, t.fatigued);
  const finished = (t: TestRef) => testComplete(rowToday(t), libraryEntry(t.measureId)!, pathway.side);
  const todo = gates && !readOnly && !closed ? testsLeft(gates, (t) => (finished(t) ? 'done' : rowHasResult(rowToday(t)) ? 'begun' : 'none')) : { queue: [], left: 0 };
  const testDayBegun = rows.some((r) => r.input.kind === 'tests' && r.input.tests.some((t) => rowHasResult(rowToday(t))));

  function openTestDay(tests?: TestRef[]) {
    const extra = runnerTests((tests ?? []).filter((t) => !todo.queue.some((q) => q.measureId === t.measureId && q.fatigued === t.fatigued)));
    const queue = runnerTests([...todo.queue, ...extra]);
    const first = tests?.find((t) => !finished(t)) ?? tests?.[0] ?? queue.find((t) => rowHasResult(rowToday(t)) && !finished(t)) ?? queue[0];
    setTestDay({ queue, ...(first ? { startAt: `${first.measureId}|${first.fatigued ? 'f' : 'r'}` } : {}) });
  }

  /** Checks a change against what is on screen (to show the error), then applies it to the latest pathway, so a change that landed in between is never overwritten. */
  function change(apply: (p: PathwayRecord) => { ok: true; pathway: PathwayRecord } | { ok: false; error: string }): string | null {
    const check = apply(pathway!);
    if (!check.ok) return check.error;
    onChange((prev) => {
      if (!prev.pathway) return prev;
      const r = apply(prev.pathway);
      return r.ok ? { ...prev, pathway: r.pathway } : prev;
    });
    return null;
  }
  const stamp = () => ({ results: gates?.results ?? [], by, at: new Date().toISOString(), onDate: today });

  function move(reason?: { reasonCode: string; note?: string }): string | null {
    const full = { ...stamp(), ...reason };
    return change((p) => moveOn(p, full));
  }

  function stepBack() {
    const full = { ...stamp(), kind: 'step_back' as const, reasonCode: code, note };
    const err = change((p) => applyConfirmation(p, full));
    setError(err ?? '');
    if (!err) { setSteppingBack(false); setCode(''); setNote(''); }
  }

  /** Saves the return-to-sport decision; returns the error to show, or null when saved. */
  function saveClearance(f: ClearanceFields): string | null {
    const full = { ...f, ...stamp() };
    // "Not yet" on a clearance made in this note takes the clearance back first.
    const err = change((p) => recordClearance(f.outcome === 'not_yet' ? undoClearance(p, elsewhere) : p, full));
    if (!err) setShowClearance(false);
    return err;
  }

  /** Saves a re-injury; returns the error to show, or null when saved. */
  function saveReinjury(f: ReinjuryFields): string | null {
    const full = { ...f, ...stamp() };
    const err = change((p) => recordReinjury(p, full));
    if (!err) setShowReinjury(false);
    return err;
  }

  const applyStatus = (s: PathwayStatus, reason?: DischargeReason) => void change((p) => setPathwayStatus(p, s, today, reason));

  function changeStatus(s: PathwayStatus) {
    if (s === 'discharged' && pathway?.status !== 'discharged') { setLeavingPending(true); return; }
    setLeavingPending(false);
    applyStatus(s);
  }

  function pickLeaving(reason: DischargeReason) {
    setLeavingPending(false);
    applyStatus('discharged', reason);
  }

  const confirmedOn = (phase: PhaseNumber) => pathway.events?.filter((e) => e.type === 'phase_confirmed' && e.phase === phase).at(-1)?.date;
  const joinedAt = joinedAtPhase(pathway);
  const seen = phasesSeen(pathway, elsewhere.flatMap((n) => (n.assessmentPayload as { pathway?: PathwayRecord } | null | undefined)?.pathway ?? []));
  const reinjured = reinjuryLine(pathway);
  const joinDate = joinedOn(pathway);
  const outside = (payload.objective.tests ?? []).filter(isExternalRow);
  const sideText = (e: { value?: number; trials?: number[] } | undefined) => e?.value ?? e?.trials?.[0] ?? '–';

  /** Remove the n-th outside result (the Battery never shows them, so this is the only place to correct one). */
  function removeOutside(n: number) {
    onChange((prev) => {
      let seen = -1;
      const tests = (prev.objective.tests ?? []).filter((r) => !(isExternalRow(r) && ++seen === n));
      const objective = { ...prev.objective };
      if (tests.length) objective.tests = tests;
      else delete objective.tests;
      return { ...prev, objective };
    });
  }

  // The goal stays on the list with its limit beside it, so nobody works towards the angle before it is allowed.
  const flexLimit = closed ? undefined : flexionLimit(pathway, today);
  const limitTags = flexLimit ? { flexion: `${limitName(flexLimit)} ${untilText(flexLimit)}` } : undefined;
  const flexToday = flexLimit ? noteReading(payload, 'knee.flex.rom') : null;
  const pastLimit = flexToday && pastFlexionLimit(pathway, (pathway.side === 'R' ? flexToday.right : flexToday.left)?.value, today);
  const limitsNow = openLimits(pathway);
  const showLimits = pathway.phase >= 1 || surgeryDone || openLimits(pathway).length > 0;
  // In the last phase these are the goals themselves.
  const targets = gates && !closed && pathway.phase >= 1 && pathway.phase <= 3 ? rtsTargetsTrack(gates.ctx, pathway.phase, pathway.limits) : [];

  const phaseName = BASE_PHASES[pathway.phase]!.name;
  const movedDay = moved ? clinicDayOf(moved.at) : '';
  const stillOpen = moved?.reasonCode ? moved.gates.filter((g) => g.status !== 'met').length : 0;

  /** The same bar under the goals and at the end of a test day. */
  function bar(inTestDay: boolean) {
    if (!gates || (closed && pathway!.status !== 'cleared')) return null;
    const decide = !readOnly && canRecordClearance(pathway);
    const startTests = !inTestDay && todo.queue.length > 0;
    if (!moved && !canMove && !decide && !startTests && !reaction && count.total === 0) return null;
    return (
      <MoveOnBar
        count={pathway!.status === 'cleared' ? { met: 0, total: 0, all: false } : count}
        preOp={pathway!.phase === 0}
        nextName={nextName}
        {...(canMove ? { onMove: move, early: earlyStageNote(pathway!, (pathway!.phase + 1) as PhaseNumber, today) } : {})}
        reaction={reaction}
        {...(moved ? {
          moved: {
            text: `Moved on to ${BASE_PHASES[moved.toPhase ?? pathway!.phase]!.name}${movedDay === today ? ' today' : ' in this note'}.`,
            ...(moved.reasonCode ? { why: `${moved.reasonCode === 'other' ? moved.reason : OVERRIDE_REASONS.move_anyway.find((c) => c.code === moved.reasonCode)?.label}. ${stillOpen} goal${stillOpen === 1 ? '' : 's'} to keep working on.` } : {}),
            ...(readOnly ? {} : { onUndo: () => void change((p) => ({ ok: true, pathway: undoMove(p) })) }),
          },
        } : {})}
      >
        {startTests && (
          <Button type="button" data-testid="open-test-day" className={count.all ? goalPill : goalPillAccent} onClick={() => openTestDay()}>
            {testDayBegun ? 'Continue' : 'Start'} test day ({todo.left} left)
          </Button>
        )}
        {decide && (
          <Button type="button" data-testid="open-clearance" className={count.all && pathway!.status !== 'cleared' ? goalPillPrimary : goalPill} onClick={() => setShowClearance(true)}>
            {pathway!.status === 'cleared' ? 'Edit clearance' : 'Record decision'}
          </Button>
        )}
        {canTakeBack && (
          <Button type="button" data-testid="undo-clearance" className={goalPill} onClick={() => void change((p) => ({ ok: true, pathway: undoClearance(p, elsewhere) }))}>
            Undo clearance
          </Button>
        )}
      </MoveOnBar>
    );
  }

  return (
    <section data-testid="condition-card" className="mb-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-[var(--ink)]">{config.label} · {side} knee
            {pathway.status !== 'active' && <span data-testid="status-chip" className="ml-2 inline-flex rounded-full bg-[var(--slate-light)] px-2 py-0.5 align-middle text-caption font-medium text-[var(--slate)]">{statusLabel(pathway.status)}</span>}
          </h2>
          <p className="text-sm text-[var(--muted)]">
            {[
              pathway.surgeryDate ? `surgery ${pathway.surgeryDate.length === 10 ? formatDateDMY(pathway.surgeryDate) : pathway.surgeryDate}` : null,
              pathway.graft ? GRAFT[pathway.graft] : null,
              ...(pathway.procedures ?? []).map((x) => PROCEDURE[x]),
              pathway.surgeon || null,
            ].filter(Boolean).join(' · ') || 'No surgery details yet'}
          </p>
        </div>
        {since && (
          <div className="shrink-0 text-right" data-testid="condition-weeks">
            <div className="text-2xl font-bold leading-none text-[var(--ink)]">{since.weeks < 0 ? `${-since.weeks} wk to go` : `${since.approximate ? '~' : ''}${since.weeks} wk`}</div>
            <div className="text-caption text-[var(--muted)]">{since.weeks < 0 ? 'until surgery' : 'since surgery'}</div>
          </div>
        )}
      </div>

      <ol aria-label="Pathway phases" className="mt-3 flex items-start gap-1 overflow-x-auto">
        {phases.map((p) => {
          const past = p.phase < pathway.phase;
          const done = past && seen.has(p.phase);
          const current = p.phase === pathway.phase;
          const when = confirmedOn(p.phase);
          const sub = current
            ? count.total > 0 ? `${count.met} of ${count.total} ${p.phase === 0 ? 'targets' : 'goals'}` : p.typical
            : done ? (p.phase === 0 ? 'baseline saved' : when ? `done · ${formatDateDM(when)}` : 'done') : past ? 'not seen here' : p.typical;
          return (
            <li key={p.phase} data-testid={`phase-step-${p.phase}`} aria-current={current ? 'step' : undefined} className="flex min-w-[88px] flex-1 flex-col items-center gap-1 text-center">
              <span
                className={`flex h-8 w-8 items-center justify-center rounded-full border-2 text-label font-bold ${
                  done ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white'
                  : current ? 'border-[var(--teal-mid)] bg-[var(--surface)] text-[var(--teal-strong)] ring-2 ring-[var(--teal-mist)]'
                  : 'border-[var(--border)] text-[var(--muted)]'}`}
              >
                {done ? '✓' : past ? '–' : p.phase === 0 ? '·' : p.phase}
              </span>
              <span className={`text-caption font-semibold ${current ? 'text-[var(--teal-strong)]' : 'text-[var(--ink)]'}`}>{p.name}</span>
              <span className="text-caption text-[var(--muted)]">{sub}</span>
            </li>
          );
        })}
      </ol>

      {joinedAt !== undefined && (
        <p data-testid="condition-joined" className="mt-2 text-sm text-[var(--muted)]">
          Joined at {BASE_PHASES[joinedAt]!.name}{joinDate ? ` on ${formatDateDMY(joinDate)}` : ''}. Earlier phases were not seen at this clinic.
        </p>
      )}
      {outside.length > 0 && (
        <div data-testid="condition-outside" className="mt-2">
          <p className="text-sm font-semibold text-[var(--ink)]">Outside results</p>
          <ul className="mt-1 space-y-1">
            {outside.map((r, i) => (
              <li key={`${r.measureId}-${r.date ?? ''}-${i}`} className="flex min-h-11 items-center justify-between gap-2 text-sm text-[var(--ink)]">
                <span>
                  {externalMeasureName(r.measureId)}{r.date ? ` · ${formatDateDMY(r.date)}` : ''} · R {sideText(r.right)} · L {sideText(r.left)}{r.unit ? ` ${r.unit}` : ''} · external
                </span>
                {!readOnly && (
                  <Button type="button" aria-label={`Remove outside ${externalMeasureName(r.measureId)} result`} className={goalPill} onClick={() => removeOutside(i)}>
                    Remove
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {pathway.clearance && (
        <p data-testid="clearance-line" className="mt-2 text-sm text-[var(--ink)]">
          <span className="font-semibold">Return to sport: {clearanceOutcomeLabel(pathway.clearance.outcome)}</span>
          {pathway.clearance.level ? ` · ${clearanceLevelLabel(pathway.clearance.level).toLowerCase()}` : ''}
          {pathway.clearance.limits ? ` · limits: ${pathway.clearance.limits}` : ''}
          {clearedWithGoalsOpen(pathway.clearance) ? ` · ${clearedWithGoalsOpen(pathway.clearance)}` : ''}
          {clearedEarly(pathway.clearance) ? ` · ${clearedEarly(pathway.clearance)}` : ''}
          {pathway.clearance.note ? ` · ${pathway.clearance.note}` : ''}
          {pathway.clearance.reviewOn ? ` · ${pathway.clearance.outcome === 'not_yet' ? 'test again' : 'review'} ${formatDateDM(pathway.clearance.reviewOn)}` : ''}
          <span className="text-[var(--muted)]"> · {pathway.clearance.by}, {formatDateDMY(pathway.clearance.date)}</span>
        </p>
      )}
      {reinjured && <p data-testid="reinjury-line" className="mt-2 text-sm font-semibold text-[var(--ink)]">{reinjured}</p>}
      {(pathway.previousClearances ?? []).map((c) => (
        <p key={c.at} data-testid="previous-clearance" className="mt-1 text-sm text-[var(--muted)]">
          Earlier decision: {clearanceOutcomeLabel(c.outcome)}
          {c.level ? ` · ${clearanceLevelLabel(c.level).toLowerCase()}` : ''}
          {c.limits ? ` · limits: ${c.limits}` : ''}
          {` · ${c.by}, ${formatDateDMY(c.date)} · closed ${formatDateDMY(c.closedOn)} (${c.closedReason})`}
        </p>
      ))}
      {(pathway.previousPathways ?? []).map((p) => (
        <p key={p.attachedAt} data-testid="previous-pathway" className="mt-1 text-sm text-[var(--muted)]">
          Earlier pathway: {CONFIGS[p.kind].label} · {p.side === 'R' ? 'Right' : 'Left'} knee
          {p.surgeryDate ? ` · surgery ${p.surgeryDate.length === 10 ? formatDateDMY(p.surgeryDate) : p.surgeryDate}` : ''} · ended in {BASE_PHASES[p.phase]!.name}
        </p>
      ))}
      {showReinjury && !readOnly && (
        <ReinjurySheet pathway={pathway} today={today} onSubmit={saveReinjury} onClose={() => setShowReinjury(false)} />
      )}
      {showClearance && !readOnly && gates && (
        <ClearanceSheet
          {...(pathway.clearance ? { existing: pathway.clearance } : {})}
          goals={{ met: count.met, total: count.total }}
          canTakeBack={canTakeBack}
          pathway={{ ...pathway, injuryDate: pathway.injuryDate ?? payload.chiefComplaint.injuryDate }}
          ageYears={ageYears}
          today={today}
          onSubmit={saveClearance}
          onClose={() => setShowClearance(false)}
        />
      )}
      {due.length > 0 && (
        <DueLines due={due} today={today} followUpOn={followUpOn} onSuggestFollowUp={onSuggestFollowUp} />
      )}
      {showLimits && !onOpenLimits && <LimitsSection pathway={pathway} today={today} readOnly={readOnly} onChange={change} />}
      {showLimits && onOpenLimits && (limitsNow.length > 0 || (!readOnly && takesLimits(pathway))) && (
        <p data-testid="limits-line" className={`mt-2 flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm ${limitsNow.some((l) => isEnded(l, today)) ? 'bg-[var(--amber-light)]' : 'bg-[var(--teal-mist)]'}`}>
          <span className="text-[var(--ink)]"><b className="font-semibold">Limits now:</b> {limitsNow.map((l) => limitLine(l, today)).join(' · ') || 'none'}</span>
          {!readOnly && <Button type="button" className={goalPill} onClick={onOpenLimits}>{limitsNow.length ? 'Change in Safety' : 'Add in Safety'}</Button>}
        </p>
      )}
      {rows.length > 0 && !(closed && pathway.phase === 5) && (
        <div className="mt-3">
          <h3 className="mb-1.5 text-base font-semibold text-[var(--ink)]">{pathway.phase === 0 ? 'Targets before surgery' : `Goals for ${phaseName}`}</h3>
          {goalsFold.folded && !readOnly ? (
            <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--muted)]">
              <span>{rows.map((r) => r.label).slice(0, 3).join(', ')}{rows.length > 3 ? ` and ${rows.length - 3} more` : ''}. Range, swelling and strength measured in Objective count here.</span>
              <Button type="button" data-testid="show-goals" className={goalPill} onClick={goalsFold.open}>Show the goals</Button>
            </div>
          ) : (
            <GoalsList rows={rows} payload={payload} onChange={onChange} place={place} involved={pathway.side} today={today} readOnly={readOnly || closed} onTest={openTestDay} limitTags={limitTags} limitPast={pastLimit ? { flexion: pastLimit } : undefined} onExercises={onExercises} exercisesFor={(id) => goalExercises(id, pathway.phase).length > 0} />
          )}
        </div>
      )}
      {bar(false)}
      {targets.length > 0 && <RtsTargets targets={targets} />}
      {testDay && gates && !readOnly && (
        <TestDay
          queue={testDay.queue}
          {...(testDay.startAt ? { startAt: testDay.startAt } : {})}
          payload={payload}
          onChange={onChange}
          place={place}
          gates={gates}
          pathway={pathway}
          onClose={closeTestDay}
          results={
            <>
              <GoalsList rows={rows} payload={payload} onChange={onChange} place={place} involved={pathway.side} today={today} readOnly />
              {bar(true)}
            </>
          }
        />
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {onOpenReport && <Button type="button" data-testid="open-report" onClick={onOpenReport} className={goalPill}>Report</Button>}
        <Button type="button" data-testid="open-timeline" onClick={() => setShowTimeline(true)} className={goalPill}>Timeline</Button>
        {!readOnly && <Button type="button" data-testid="open-more" aria-expanded={showMore} onClick={() => setShowMore((v) => !v)} className={goalPill}>More</Button>}
      </div>
      {showTimeline && (
        <TimelineSheet
          pathway={pathway}
          episode={withLive}
          today={today}
          readOnly={readOnly}
          onChangePathway={(next) => onChange((prev) => (prev.pathway ? { ...prev, pathway: { ...prev.pathway, milestones: next.milestones ?? [] } } : prev))}
          onClose={() => setShowTimeline(false)}
        />
      )}

      {showMore && !readOnly && (
        <div data-testid="more-actions" className="mt-2 flex flex-wrap items-center gap-2">
          {onAttachPathway && <Button type="button" data-testid="edit-details" className={goalPill} onClick={onAttachPathway}>Edit details</Button>}
          {gates && pathway.phase > minPhase && pathway.status !== 'cleared' && (
            <Button type="button" data-testid="step-back" aria-expanded={steppingBack} className={goalPill} onClick={() => { setSteppingBack((v) => !v); setCode(''); setNote(''); setError(''); }}>Go back a phase</Button>
          )}
          {canRecordReinjury(pathway) && (
            <Button type="button" data-testid="open-reinjury" className={goalPill} onClick={() => setShowReinjury(true)}>Record re-injury</Button>
          )}
        <label className="flex items-center gap-2 text-sm text-[var(--muted)]">
          Status
          <select
            aria-label="Pathway status"
            data-testid="pathway-status"
            disabled={readOnly || pathway.status === 'cleared'}
            className={`${assessmentInputCls} min-h-11 w-auto`}
            value={leavingPending ? 'discharged' : pathway.status}
            onChange={(e) => changeStatus(e.target.value as PathwayStatus)}
          >
            {(pathway.phase === 0 || pathway.status === 'planned_surgery') && pathway.kind !== 'nonop' && <option value="planned_surgery">Planned surgery</option>}
            {pathway.status === 'cleared' && <option value="cleared">Cleared</option>}
            {pathway.status === 'reinjury' && <option value="reinjury">Re-injury</option>}
            {MANUAL_STATUSES.map((s) => <option key={s.status} value={s.status}>{s.label}</option>)}
          </select>
        </label>
        {(pathway.status === 'discharged' || leavingPending) && (
          <select
            aria-label="Why they left"
            data-testid="discharge-reason"
            disabled={readOnly}
            className={`${assessmentInputCls} min-h-11 w-auto`}
            value={leavingPending ? '' : pathway.dischargeReason ?? ''}
            onChange={(e) => pickLeaving(e.target.value as DischargeReason)}
          >
            <option value="">Why they left…</option>
            {DISCHARGE_REASONS.map((d) => <option key={d.reason} value={d.reason}>{d.label}</option>)}
          </select>
        )}
        </div>
      )}
      {steppingBack && !readOnly && (
        <div data-testid="step-back-panel" className="mt-2 space-y-2 rounded-xl border border-[var(--border)] bg-[var(--paper)] px-4 py-3">
          <p className="text-sm font-semibold text-[var(--ink)]">Why go back to {BASE_PHASES[pathway.phase - 1]?.name}?</p>
          <div role="group" aria-label="Reason" className="flex flex-wrap gap-2">
            {OVERRIDE_REASONS.step_back.map((c) => (
              <Button key={c.code} type="button" aria-pressed={code === c.code} className={goalChoice(code === c.code)} onClick={() => setCode(c.code)}>{c.label}</Button>
            ))}
          </div>
          <input aria-label="Note" placeholder={code === 'other' ? 'Say why (needed)' : 'Note (optional)'} className={`${assessmentInputCls} !min-h-11`} value={note} onChange={(e) => setNote(e.target.value)} />
          {error && <p role="alert" className="text-sm text-[var(--rust-text)]">{error}</p>}
          <div className="flex gap-2">
            <Button type="button" data-testid="step-back-confirm" className={goalPillPrimary} onClick={stepBack}>Go back</Button>
            <Button type="button" className={goalPill} onClick={() => setSteppingBack(false)}>Cancel</Button>
          </div>
        </div>
      )}
    </section>
  );
}

const SOON_DAYS = 7;

/** What is due on the pathway, as amber lines, with a one-tap way to set the patient's follow-up for the soonest one. */
function DueLines({ due, today, followUpOn, onSuggestFollowUp }: {
  due: PathwayReminder[];
  today: string;
  followUpOn?: string | null;
  onSuggestFollowUp?: (s: { on: string; note: string }) => void;
}) {
  const suggestion = suggestedFollowUp(due, today);
  // A follow-up already set on or before the suggested date covers it; never offer to push it later.
  const covered = Boolean(suggestion && followUpOn && followUpOn >= today && followUpOn <= suggestion.on);
  // Amber only for what is overdue or due within a week; later items are listed quietly as what comes next.
  const soon = (r: PathwayReminder) => daysUntil(r, today) <= SOON_DAYS;
  const anySoon = due.some(soon);
  return (
    <div data-testid="condition-due" className={`mt-2 space-y-1 rounded-lg px-3 py-2 text-sm ${anySoon ? 'bg-[var(--amber-light)]' : 'bg-[var(--teal-mist)]'}`}>
      {due.map((r) => {
        const n = daysUntil(r, today);
        const when = n < 0 ? `${-n} day${n === -1 ? '' : 's'} overdue` : n === 0 ? 'today' : `in ${n} day${n === 1 ? '' : 's'}`;
        return (
          <p key={`${r.kind}-${r.label}`} data-soon={soon(r) ? 'true' : undefined} className={soon(r) ? 'text-[var(--amber-strong)]' : 'text-[var(--muted)]'}>
            {soon(r) ? r.label : `Next: ${r.label.replace(/ due\b/, '')}`} · {when} ({formatDateDMY(r.dueOn)})
          </p>
        );
      })}
      {suggestion && covered && <p className="text-[var(--muted)]">Follow-up already set for {formatDateDMY(followUpOn!)}.</p>}
      {suggestion && !covered && onSuggestFollowUp && (
        <Button type="button" data-testid="suggest-follow-up" onClick={() => onSuggestFollowUp(suggestion)} className={goalPillAccent}>
          Set follow-up for {formatDateDMY(suggestion.on)}
        </Button>
      )}
    </div>
  );
}
