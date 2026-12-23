import { useMemo, useState } from 'react';
import { Button } from '@/components/Button';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { formatDateDM, formatDateDMY } from '@/domain/fiscalYear';
import { BASE_PHASES, CONFIGS } from '@/domain/sports/aclTemplate';
import { isAclPathwayEnabled } from '@/domain/sports/aclSwitch';
import type { EpisodeNote } from '@/domain/sports/episode';
import {
  applyConfirmation, OVERRIDE_REASONS, proceededAnyway, type ConfirmInput, type OverrideKind,
} from '@/domain/sports/overrides';
import { externalMeasureName, isExternalRow, joinedAtPhase, joinedOn } from '@/domain/sports/join';
import { canRecordClearance, clearanceLevelLabel, clearanceOutcomeLabel, recordClearance } from '@/domain/sports/clearance';
import { canCancelPhaseCheck, canStartPhaseCheck, cancelPhaseCheck, checkCanMoveForward, startPhaseCheck } from '@/domain/sports/phaseCheck';
import { DISCHARGE_REASONS, MANUAL_STATUSES, setPathwayStatus } from '@/domain/sports/pathway';
import { phaseSummaryLine } from '@/domain/sports/pathwayStatus';
import { canRecordReinjury, recordReinjury, reinjuryLine } from '@/domain/sports/reinjury';
import { daysUntil, pathwayReminders, suggestedFollowUp, type PathwayReminder } from '@/domain/sports/reminders';
import { weeksSinceSurgery } from '@/domain/sports/time';
import type { DischargeReason, Graft, PathwayStatus, PhaseNumber } from '@/domain/sports/types';
import { assessmentInputCls } from './AssessmentControls';
import { ClearanceSheet, type ClearanceFields } from './ClearanceSheet';
import { ReinjurySheet, type ReinjuryFields } from './ReinjurySheet';
import { TimelineSheet } from './TimelineSheet';
import { usePathwayStatus } from './usePathwayStatus';

const GRAFT: Record<Graft, string> = {
  bptb: 'patellar tendon graft', hamstring: 'hamstring graft', quad_tendon: 'quadriceps tendon graft', allograft: 'donor graft',
};

const chip = 'inline-flex min-h-11 items-center rounded-full border px-3 text-label font-medium';
const chipOff = `${chip} border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]`;
const chipOn = `${chip} border-[var(--teal-mid)] bg-[var(--teal-mist)] text-[var(--teal-strong)]`;
const actionBtn = 'inline-flex min-h-11 items-center rounded-lg border border-[var(--teal)] px-3 text-label font-semibold text-[var(--teal-strong)] disabled:opacity-50';

type Asking =
  | { kind: 'step_back' }
  | { kind: 'proceed_anyway' }
  | { kind: 'manual_tick'; gateId: string; label: string };

/** The condition card (sports spec section 3): what the pathway is, where the athlete is in it, and the physio's confirmations. */
export function ConditionCard({
  payload, onChange, readOnly, onAttachPathway, onPhaseCheckStarted, episode = [], today, by, followUpOn, onSuggestFollowUp, onOpenReport,
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  onAttachPathway?: () => void;
  /** Called after a phase check begins, so the page can open the Objective section (the Battery). */
  onPhaseCheckStarted?: () => void;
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
}) {
  const status = usePathwayStatus(payload, episode, today);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  // "Left before clearance" is held here until a reason is picked; nothing is saved without one.
  const [leavingPending, setLeavingPending] = useState(false);
  const [showTimeline, setShowTimeline] = useState(false);
  const [showClearance, setShowClearance] = useState(false);
  const [showReinjury, setShowReinjury] = useState(false);
  const pathway = payload.pathway;
  // The open note joins the episode (as for the gates), so a phase check started, a questionnaire filled or a hop test
  // typed today clears its reminder and shows on the timeline.
  const withLive = useMemo<EpisodeNote[]>(
    () => [...episode, { note: { id: 'live', updatedAt: today, assessmentPayload: payload as unknown as Record<string, unknown> }, date: today }],
    [episode, payload, today]
  );
  // Not on a signed note: it cannot see what later notes did, so its "due" lines would be stale.
  const due = useMemo(
    () => (pathway && !readOnly ? pathwayReminders({ pathway, episode: withLive, today }) : []),
    [pathway, readOnly, withLive, today]
  );
  if (!isAclPathwayEnabled() || !pathway) return null;

  const config = CONFIGS[pathway.kind];
  const gates = status.gates;
  const line = gates ? phaseSummaryLine(gates) : null;
  const since = weeksSinceSurgery(pathway.surgeryDate, today);
  const phases = BASE_PHASES.filter((p) => !(p.phase === 0 && pathway.kind === 'nonop'));
  const side = pathway.side === 'R' ? 'Right' : 'Left';
  const proceeded = proceededAnyway(pathway);
  const paused = Boolean(gates?.results.some((r) => r.pauses)) && !proceeded;
  // Pre-op ends when surgery has happened (by the date), not by a status. Phase 4 ends with the clearance record
  // (Step 3), never a plain phase move, so there is no advance from 4 here.
  const surgeryDone = Boolean(since && since.weeks >= 0);
  const canAdvance = Boolean(gates) && (pathway.phase === 0 ? surgeryDone : pathway.phase < 4 && gates!.summary.suggestAdvance);
  const minPhase: PhaseNumber = pathway.kind === 'nonop' ? 1 : 0;
  const inCheck = Boolean(payload.phaseCheck);
  const handTickable = gates?.results.filter((r) => r.manualTickAllowed && r.status !== 'met') ?? [];

  function confirm(input: Omit<ConfirmInput, 'results' | 'by' | 'at' | 'onDate'>): boolean {
    if (!pathway || !gates) return false;
    const full: ConfirmInput = { ...input, results: gates.results, by, at: new Date().toISOString(), onDate: today };
    // Check against what is on screen (to show the error), then apply to the latest pathway inside the updater so a
    // change that landed in between (the attach sheet, a merge) is never overwritten.
    const check = applyConfirmation(pathway, full);
    if (!check.ok) { setError(check.error); return false; }
    onChange((prev) => {
      if (!prev.pathway) return prev;
      const r = applyConfirmation(prev.pathway, full);
      return r.ok ? { ...prev, pathway: r.pathway } : prev;
    });
    setError('');
    return true;
  }

  function submitAsk() {
    if (!asking) return;
    const base = { kind: asking.kind, reasonCode: code, note };
    const ok = confirm(asking.kind === 'manual_tick' ? { ...base, kind: 'manual_tick', gateId: asking.gateId } : base);
    if (ok) { setAsking(null); setCode(''); setNote(''); }
  }

  function ask(a: Asking) { setAsking(a); setCode(''); setNote(''); setError(''); }

  /** Saves the return-to-sport decision; returns the error to show, or null when saved. */
  function saveClearance(f: ClearanceFields): string | null {
    if (!pathway || !gates) return 'Nothing to confirm';
    const full = { ...f, results: gates.results, by, at: new Date().toISOString(), onDate: today };
    const check = recordClearance(pathway, full);
    if (!check.ok) return check.error;
    onChange((prev) => {
      if (!prev.pathway) return prev;
      const r = recordClearance(prev.pathway, full);
      return r.ok ? { ...prev, pathway: r.pathway } : prev;
    });
    setShowClearance(false);
    return null;
  }

  /** Saves a re-injury; returns the error to show, or null when saved. */
  function saveReinjury(f: ReinjuryFields): string | null {
    if (!pathway) return 'Nothing to save';
    const full = { ...f, results: gates?.results ?? [], by, at: new Date().toISOString(), onDate: today };
    const check = recordReinjury(pathway, full);
    if (!check.ok) return check.error;
    onChange((prev) => {
      if (!prev.pathway) return prev;
      const r = recordReinjury(prev.pathway, full);
      return r.ok ? { ...prev, pathway: r.pathway } : prev;
    });
    setShowReinjury(false);
    return null;
  }

  function applyStatus(s: PathwayStatus, reason?: DischargeReason) {
    onChange((prev) => {
      if (!prev.pathway) return prev;
      const r = setPathwayStatus(prev.pathway, s, today, reason);
      return r.ok ? { ...prev, pathway: r.pathway } : prev;
    });
  }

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
  const nextPhase = (pathway.phase + 1) as PhaseNumber;
  const joinedAt = joinedAtPhase(pathway);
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

  return (
    <section data-testid="condition-card" className="mb-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-[var(--ink)]">{config.label} · {side} knee</h2>
          <p className="text-sm text-[var(--muted)]">
            {[
              pathway.surgeryDate ? `surgery ${pathway.surgeryDate.length === 10 ? formatDateDMY(pathway.surgeryDate) : pathway.surgeryDate}` : null,
              pathway.graft ? GRAFT[pathway.graft] : null,
              pathway.surgeon || null,
            ].filter(Boolean).join(' · ') || 'No surgery details yet'}
            {!readOnly && onAttachPathway && (
              <>
                {' · '}
                <Button type="button" onClick={onAttachPathway} className="min-h-6 font-semibold text-[var(--teal-strong)] underline">Edit</Button>
              </>
            )}
          </p>
        </div>
        {since && (
          <div className="text-right" data-testid="condition-weeks">
            <div className="text-2xl font-bold leading-none text-[var(--ink)]">{since.weeks < 0 ? `${-since.weeks} wk to go` : `${since.approximate ? '~' : ''}${since.weeks} wk`}</div>
            <div className="text-caption text-[var(--muted)]">{since.weeks < 0 ? 'until surgery' : 'since surgery'}</div>
          </div>
        )}
      </div>

      <ol aria-label="Pathway phases" className="mt-3 flex items-start gap-1 overflow-x-auto">
        {phases.map((p) => {
          const done = p.phase < pathway.phase;
          const current = p.phase === pathway.phase;
          const when = confirmedOn(p.phase);
          const sub = current
            ? line && line.kind === 'gates' ? `${line.metCount} of ${line.blockingCount} gates` : p.typical
            : done ? (joinedAt !== undefined && p.phase < joinedAt ? 'not seen here' : p.phase === 0 ? 'baseline saved' : when ? `done · ${formatDateDM(when)}` : 'done') : p.typical;
          return (
            <li key={p.phase} data-testid={`phase-step-${p.phase}`} aria-current={current ? 'step' : undefined} className="flex min-w-[88px] flex-1 flex-col items-center gap-1 text-center">
              <span
                className={`flex h-8 w-8 items-center justify-center rounded-full border-2 text-label font-bold ${
                  done ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white'
                  : current ? 'border-[var(--teal-mid)] bg-[var(--surface)] text-[var(--teal-strong)] ring-2 ring-[var(--teal-mist)]'
                  : 'border-[var(--border)] text-[var(--muted)]'}`}
              >
                {done ? '✓' : p.phase === 0 ? '·' : p.phase}
              </span>
              <span className={`text-caption font-semibold ${current ? 'text-[var(--teal-strong)]' : 'text-[var(--ink)]'}`}>{p.name}</span>
              <span className="text-caption text-[var(--muted)]">{sub}</span>
            </li>
          );
        })}
      </ol>

      {joinedAt !== undefined && (
        <p data-testid="condition-joined" className="mt-2 text-sm text-[var(--muted)]">
          Joined at phase {joinedAt}{joinDate ? ` on ${formatDateDMY(joinDate)}` : ''}. Earlier phases were not seen at this clinic.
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
                  <Button type="button" aria-label={`Remove outside ${externalMeasureName(r.measureId)} result`} className="min-h-11 px-2 text-[var(--rust)] underline" onClick={() => removeOutside(i)}>
                    Remove
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {line && <p data-testid="condition-summary" className="mt-2 text-sm text-[var(--ink)]">{line.text}</p>}
      {payload.phaseCheck && (
        <p data-testid="phase-check-banner" className="mt-2 rounded-lg bg-[var(--teal-mist)] px-3 py-2 text-sm text-[var(--ink)]">
          <span className="font-semibold">Phase check</span> · started at phase {payload.phaseCheck.phase} on {formatDateDMY(payload.phaseCheck.startedOn)}.{' '}
          {pathway.phase !== payload.phaseCheck.phase
            ? `Now in phase ${pathway.phase}; one phase move per check.`
            : 'A carried Chief complaint and History are marked Still the same; red flags are asked fresh. Confirm the phase here.'}
          {!readOnly && canCancelPhaseCheck(payload) && (
            <>
              {' '}
              <Button type="button" data-testid="cancel-phase-check" className="min-h-11 px-1 font-semibold text-[var(--teal-strong)] underline" onClick={() => onChange((prev) => cancelPhaseCheck(prev))}>
                Cancel check
              </Button>
            </>
          )}
        </p>
      )}
      {pathway.clearance && (
        <p data-testid="clearance-line" className="mt-2 text-sm text-[var(--ink)]">
          <span className="font-semibold">Return to sport: {clearanceOutcomeLabel(pathway.clearance.outcome)}</span>
          {pathway.clearance.level ? ` · ${clearanceLevelLabel(pathway.clearance.level).toLowerCase()}` : ''}
          {pathway.clearance.limits ? ` · limits: ${pathway.clearance.limits}` : ''}
          {pathway.clearance.note ? ` · ${pathway.clearance.note}` : ''}
          {pathway.clearance.reviewOn ? ` · review ${formatDateDM(pathway.clearance.reviewOn)}` : ''}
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
          {p.surgeryDate ? ` · surgery ${p.surgeryDate.length === 10 ? formatDateDMY(p.surgeryDate) : p.surgeryDate}` : ''} · ended at phase {p.phase}
        </p>
      ))}
      {showReinjury && !readOnly && (
        <ReinjurySheet pathway={pathway} today={today} onSubmit={saveReinjury} onClose={() => setShowReinjury(false)} />
      )}
      {showClearance && !readOnly && gates && (
        <ClearanceSheet
          {...(pathway.clearance ? { existing: pathway.clearance } : {})}
          gatesText={line?.text}
          today={today}
          onSubmit={saveClearance}
          onClose={() => setShowClearance(false)}
        />
      )}
      {due.length > 0 && (
        <DueLines due={due} today={today} followUpOn={followUpOn} onSuggestFollowUp={onSuggestFollowUp} />
      )}
      <div className="mt-2 flex flex-wrap gap-x-4">
        {onOpenReport && (
          <Button type="button" data-testid="open-report" onClick={onOpenReport} className="inline-flex min-h-11 items-center text-label font-semibold text-[var(--teal-strong)] underline">
            Phase report (print or PDF)
          </Button>
        )}
        <Button type="button" data-testid="open-timeline" onClick={() => setShowTimeline(true)} className="inline-flex min-h-11 items-center text-label font-semibold text-[var(--teal-strong)] underline">
          Timeline and milestones
        </Button>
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
      {proceeded && <p className="mt-1 text-sm text-[var(--amber-strong)]">Proceeding past a paused hurdle (reason saved).</p>}

      {!readOnly && gates && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {canStartPhaseCheck(payload) && (
            <Button
              type="button"
              data-testid="start-phase-check"
              className={actionBtn}
              onClick={() => { onChange((prev) => startPhaseCheck(prev, today, by)); onPhaseCheckStarted?.(); }}
            >
              Start phase check
            </Button>
          )}
          {checkCanMoveForward(payload) && canAdvance && (
            <Button type="button" data-testid="advance-phase" className={actionBtn} onClick={() => confirm({ kind: 'phase_change' })}>
              {pathway.phase === 0 ? 'Surgery done: move to phase 1' : `All gates met: move to phase ${nextPhase}`}
            </Button>
          )}
          {inCheck && paused && (
            <Button type="button" data-testid="proceed-anyway" className={actionBtn} onClick={() => ask({ kind: 'proceed_anyway' })}>Proceed anyway…</Button>
          )}
          {canRecordClearance(pathway) && (pathway.status === 'cleared' || inCheck) && (
            <Button type="button" data-testid="open-clearance" className={actionBtn} onClick={() => setShowClearance(true)}>
              {pathway.status === 'cleared' ? 'Edit clearance' : 'Record return-to-sport decision'}
            </Button>
          )}
          {pathway.phase > minPhase && pathway.status !== 'cleared' && (
            <Button type="button" data-testid="step-back" className={actionBtn} onClick={() => ask({ kind: 'step_back' })}>Step back a phase…</Button>
          )}
          {canRecordReinjury(pathway) && (
            <Button type="button" data-testid="open-reinjury" className={actionBtn} onClick={() => setShowReinjury(true)}>Record re-injury</Button>
          )}
          {inCheck && handTickable.length > 0 && (
            <select
              aria-label="Count a gate by hand"
              data-testid="tick-gate"
              className={`${assessmentInputCls} min-h-11 w-auto`}
              value=""
              onChange={(e) => {
                const g = handTickable.find((r) => r.gateId === e.target.value);
                if (g) ask({ kind: 'manual_tick', gateId: g.gateId, label: g.label });
              }}
            >
              <option value="">Count a gate by hand…</option>
              {handTickable.map((g) => <option key={g.gateId} value={g.gateId}>{g.label}</option>)}
            </select>
          )}
        </div>
      )}

      {asking && !readOnly && (
        <div data-testid="override-panel" className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--paper)] p-3">
          <p className="mb-2 text-sm font-semibold text-[var(--ink)]">
            {asking.kind === 'step_back' ? `Why step back to phase ${pathway.phase - 1}?`
              : asking.kind === 'proceed_anyway' ? 'Why proceed past the paused hurdle?'
              : `Why count "${asking.label}" as met?`}
          </p>
          <div role="group" aria-label="Reason" className="flex flex-wrap gap-1.5">
            {OVERRIDE_REASONS[asking.kind as OverrideKind].map((c) => (
              <Button key={c.code} type="button" aria-pressed={code === c.code} className={code === c.code ? chipOn : chipOff} onClick={() => setCode(c.code)}>{c.label}</Button>
            ))}
          </div>
          <input
            aria-label="Note"
            placeholder={code === 'other' ? 'Say why (needed)' : 'Note (optional)'}
            className={`${assessmentInputCls} mt-2 min-h-11`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          {error && <p role="alert" className="mt-1 text-sm text-[var(--rust)]">{error}</p>}
          <div className="mt-2 flex gap-2">
            <Button type="button" data-testid="override-confirm" className={actionBtn} onClick={submitAsk}>Confirm</Button>
            <Button type="button" className={chipOff} onClick={() => { setAsking(null); setError(''); }}>Cancel</Button>
          </div>
        </div>
      )}
      {!asking && error && <p role="alert" className="mt-1 text-sm text-[var(--rust)]">{error}</p>}

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-2">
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
        <Button type="button" data-testid="suggest-follow-up" onClick={() => onSuggestFollowUp(suggestion)} className="min-h-11 font-semibold text-[var(--teal-strong)] underline">
          Set follow-up for {formatDateDMY(suggestion.on)}
        </Button>
      )}
    </div>
  );
}
