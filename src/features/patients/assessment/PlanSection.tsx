import { useContext, useMemo, useState } from 'react';
import { ClinicContext } from '@/app/clinicContext';
import { Button } from '@/components/Button';
import type {
  AssessmentPayloadV14,
  GoalV14,
  PlanV14,
} from '@/domain/assessment/payload';
import { normalizeExerciseName } from '@/domain/assessment/exerciseName';
import { markedExerciseLines } from '@/domain/assessment/homeExercises';
import { exerciseDetail } from '@/domain/assessment/patientSummary';
import {
  assessmentInputCls,
  assessmentSelectCls,
  Block,
  ChipButton,
  FieldLabel,
  FieldRow,
  InlinePlusToggle,
  noSpinnerCls,
  revealChipCls,
} from './AssessmentControls';
import { handleNumberEnterNav, useUndoRemove } from './AssessmentRefinements';
import { formatDateDM } from '@/domain/fiscalYear';
import { toLocalDateStr } from '@/domain/schedule';
import { clinicToday } from '@/features/hep/useHepData';

const PHASE_OPTIONS = [
  { key: 'Acute' as const, label: 'Acute' },
  { key: 'Subacute' as const, label: 'Subacute' },
  { key: 'Chronic' as const, label: 'Chronic' },
  { key: 'Maintenance' as const, label: 'Maintenance' },
  { key: 'RTS prep' as const, label: 'RTS prep' },
  { key: 'Discharge' as const, label: 'Discharge' },
] as const;

const DISCHARGE_REASON_OPTIONS = [
  { key: 'Goals met' as const, label: 'Goals met', tone: 'clear' as const },
  { key: 'Plateau' as const, label: 'Plateau' },
  { key: 'Self-discharged' as const, label: 'Self-discharged' },
  { key: 'Referred back' as const, label: 'Referred back', tone: 'caution' as const },
] as const;

const FREQ_PRESETS = [1, 2, 3, 5] as const;
const DURATION_PRESETS = [2, 4, 6, 8] as const;

const REVIEW_PRESETS = [
  { label: '+1 wk', days: 7 },
  { label: '+2 wks', days: 14 },
  { label: '+4 wks', days: 28 },
] as const;

const EDUCATION_TOPICS = [
  'Posture',
  'HEP',
  'Pain neuroscience',
  'Ergonomics',
  'Activity modification',
  'Load progression',
] as const;

/** One-tap review pills on goals carried from the last assessment. "Dropped" is stored as 'Discontinued'. */
const GOAL_REVIEW_PILLS = [
  { status: 'Met' as const, label: 'Met', tone: 'clear' as const },
  { status: 'Progressing' as const, label: 'Progressing', tone: 'neutral' as const },
  { status: 'Discontinued' as const, label: 'Dropped', tone: 'caution' as const },
] as const;

const GOAL_TERMS = ['Short-term', 'Long-term'] as const;
const GOAL_STATUSES = ['Active', 'Progressing', 'Met', 'Revised', 'Discontinued'] as const;

const SINCE_TO_PHASE: Readonly<Record<string, NonNullable<PlanV14['phase']>>> = {
  '<1 week': 'Acute',
  '1-4 weeks': 'Acute',
  '1-3 months': 'Subacute',
  '3-6 months': 'Chronic',
  '6+ months': 'Chronic',
  Years: 'Chronic',
};

function addDaysFromDate(baseDate: string | null | undefined, days: number): string {
  const m = baseDate ? /^(\d{4})-(\d{2})-(\d{2})/.exec(baseDate) : null;
  if (m) {
    const utc = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
    return utc.toISOString().slice(0, 10);
  }
  const dt = new Date();
  dt.setDate(dt.getDate() + days);
  return new Date(dt.getTime() - dt.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function goalHasDetail(g: GoalV14): boolean {
  return Boolean(
    g.linkedPriority?.trim() ||
    g.measureBaseline?.trim() ||
    g.target?.trim() ||
    g.targetDate?.trim() ||
    g.term === 'Long-term' ||
    g.status !== 'Active' ||
    g.reason?.trim()
  );
}

function newEmptyGoal(description = ''): GoalV14 {
  return { description, term: 'Short-term', status: 'Active' };
}

/**
 * The "Other" number box beside a row of preset chips (visits per week, weeks). It shows a value only when that value is
 * NOT one of the presets (a selected preset is already shown by its chip, so repeating it here read as a second value),
 * and keeps what is being typed while the box has focus so "12" can be typed even though "1" is a preset.
 */
function OtherNumber({
  id,
  ariaLabel,
  presets,
  value,
  min,
  max,
  disabled,
  onCommit,
}: {
  id: string;
  ariaLabel: string;
  presets: readonly number[];
  value: number | undefined;
  min: number;
  max: number;
  disabled: boolean;
  onCommit: (n: number | undefined) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value === undefined || presets.includes(value) ? '' : String(value));
  return (
    <input
      id={id}
      type="number"
      min={min}
      max={max}
      inputMode="numeric"
      disabled={disabled}
      aria-label={ariaLabel}
      value={shown}
      onChange={(e) => {
        const raw = e.target.value.trim();
        setDraft(raw);
        // Empty clears; otherwise only a whole number inside [min, max] is committed. Anything else (1.5, 0, -2, 99)
        // stays as typed text and leaves the saved value alone until it is valid or the box loses focus.
        if (raw === '') {
          onCommit(undefined);
          return;
        }
        if (!/^\d+$/.test(raw)) return;
        const n = Number(raw);
        if (n >= min && n <= max) onCommit(n);
      }}
      onBlur={() => setDraft(null)}
      placeholder="Other"
      className={`${assessmentInputCls} ${noSpinnerCls} font-num !w-16 !px-2 !py-1 text-center text-xs tabular-nums`}
    />
  );
}

export function PlanSection({
  payload,
  previous,
  visitDate,
  onChange,
  readOnly,
}: {
  payload: AssessmentPayloadV14;
  previous?: AssessmentPayloadV14 | null;
  visitDate?: string | null;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
}) {
  const clinic = useContext(ClinicContext);
  const notifyRemove = useUndoRemove();
  const pl = payload.plan;
  const today = clinic ? clinicToday(clinic) : toLocalDateStr(new Date());
  // Review dates count from the later of the visit date and today: a note written days after the visit must not
  // offer dates that have already passed (owner review, 2026-11-30).
  const reviewBase = visitDate && visitDate > today ? visitDate : today;
  const goals = useMemo(() => pl.goals ?? [], [pl.goals]);
  const reviewPresets = useMemo(() => {
    const base: { label: string; days: number }[] = [...REVIEW_PRESETS];
    const endDays = pl.durationWeeks ? pl.durationWeeks * 7 : 0;
    if (endDays > 0 && !base.some((p) => p.days === endDays))
      base.push({ label: 'End of plan', days: endDays });
    return base;
  }, [pl.durationWeeks]);
  const olderHomeLines = useMemo(() => {
    const marked = markedExerciseLines(payload);
    const ids = new Set(marked.map((l) => l.exerciseId).filter(Boolean) as string[]);
    const names = new Set(marked.map((l) => normalizeExerciseName(l.name)));
    return (payload.hep.exercises ?? []).filter(
      (l) => l.name.trim() && !(l.exerciseId && ids.has(l.exerciseId)) && !names.has(normalizeExerciseName(l.name)),
    );
  }, [payload]);

  const [showGoalDetail, setShowGoalDetail] = useState(
    () => goals.length > 1 || goals.some(goalHasDetail)
  );
  const [goalsCarried, setGoalsCarried] = useState(false);
  const [showCriteria, setShowCriteria] = useState(false);
  const [showEducation, setShowEducation] = useState(false);
  const [showMemo, setShowMemo] = useState(false);

  const hasRedFlagYes = useMemo(
    () => Object.values(payload.screening.redFlags ?? {}).includes('Yes'),
    [payload.screening.redFlags]
  );

  const isDischarge = pl.phase === 'Discharge';
  const goalDetailOpen = readOnly ? goals.length > 1 || goals.some(goalHasDetail) : showGoalDetail;
  const criteriaOpen = showCriteria || Boolean(pl.criteria?.trim()) || hasRedFlagYes || isDischarge;
  const educationOpen = showEducation || Boolean(pl.education?.length);
  const memoOpen = showMemo || Boolean(pl.nextVisitMemo?.trim());

  const prevMemo = previous?.plan.nextVisitMemo?.trim() ?? '';
  const prevGoals = useMemo(
    () => (previous?.plan.goals ?? []).filter((g) => g.description.trim()),
    [previous?.plan.goals]
  );

  const linkedPriorities = useMemo(() => {
    const out: string[] = [];
    for (const act of payload.chiefComplaint.limitedActivities ?? []) {
      const s = act.trim();
      if (s && !out.includes(s)) out.push(s);
    }
    return out;
  }, [payload.chiefComplaint.limitedActivities]);

  // Suggested goal from Most limited activity (read-only chip; nothing stored until tapped)
  const primaryLimited = (payload.chiefComplaint.limitedActivities?.[0] ?? '').trim();
  const suggestedGoalText = useMemo(() => {
    if (!primaryLimited || goals.length > 0) return '';
    const lower = /^[A-Z][a-z]/.test(primaryLimited)
      ? primaryLimited.charAt(0).toLowerCase() + primaryLimited.slice(1)
      : primaryLimited;
    return `Return to ${lower}`;
  }, [primaryLimited, goals.length]);

  // Suggested phase hint (read-only; nothing stored until tapped)
  const suggestedPhase = useMemo(() => {
    if (pl.phase) return undefined;
    if (payload.chiefComplaint.episodePattern === 'Chronic') return 'Chronic' as const;
    return payload.chiefComplaint.since ? SINCE_TO_PHASE[payload.chiefComplaint.since] : undefined;
  }, [pl.phase, payload.chiefComplaint.episodePattern, payload.chiefComplaint.since]);

  // Any edit to the plan's goals (a status pill, a typed word, a removal) counts as reviewing the carried goals.
  const carriedGoalsMark = !readOnly ? payload.planGoalsCarried : undefined;
  function updatePlan(updater: (cur: PlanV14) => PlanV14) {
    onChange((prev) => ({
      ...prev,
      plan: updater(prev.plan),
      ...(prev.planGoalsCarried && !prev.planGoalsCarried.confirmed
        ? { planGoalsCarried: { ...prev.planGoalsCarried, confirmed: true } }
        : {}),
    }));
  }

  function confirmCarriedGoals() {
    onChange((prev) =>
      prev.planGoalsCarried
        ? { ...prev, planGoalsCarried: { ...prev.planGoalsCarried, confirmed: true } }
        : prev
    );
  }

  function handleFastGoalChange(raw: string) {
    updatePlan((cur) => {
      const existing = cur.goals ?? [];
      if (!raw.trim()) {
        if (existing.length === 0) return cur;
        const first = existing[0];
        if (!goalHasDetail(first)) {
          const rest = existing.slice(1);
          return { ...cur, goals: rest.length ? rest : undefined };
        }
        return { ...cur, goals: [{ ...first, description: '' }, ...existing.slice(1)] };
      }
      if (existing.length === 0) {
        return { ...cur, goals: [newEmptyGoal(raw)] };
      }
      return { ...cur, goals: [{ ...existing[0], description: raw }, ...existing.slice(1)] };
    });
  }

  function patchGoal(idx: number, patch: Partial<GoalV14>) {
    updatePlan((cur) => {
      const next = (cur.goals ?? []).map((g, i) => {
        if (i !== idx) return g;
        const merged: GoalV14 = { ...g, ...patch };
        if (!merged.linkedPriority?.trim()) delete merged.linkedPriority;
        if (!merged.measureBaseline?.trim()) delete merged.measureBaseline;
        if (!merged.target?.trim()) delete merged.target;
        if (!merged.targetDate?.trim()) delete merged.targetDate;
        const needsReason = merged.status === 'Revised' || merged.status === 'Discontinued';
        if (!needsReason || !merged.reason?.trim()) delete merged.reason;
        return merged;
      });
      return { ...cur, goals: next.length ? next : undefined };
    });
  }

  function removeGoal(idx: number) {
    const removed = goals[idx];
    updatePlan((cur) => {
      const next = (cur.goals ?? []).filter((_, i) => i !== idx);
      return { ...cur, goals: next.length ? next : undefined };
    });
    if (removed) {
      const label = removed.description.trim() || `Goal ${idx + 1}`;
      notifyRemove(label, () => {
        updatePlan((cur) => {
          const list = [...(cur.goals ?? [])];
          list.splice(Math.min(idx, list.length), 0, removed);
          return { ...cur, goals: list };
        });
      });
    }
  }


  function handleCarryForwardGoals() {
    if (readOnly || prevGoals.length === 0) return;
    const carried: GoalV14[] = prevGoals.map((g) => ({
      description: g.description.trim(),
      term: g.term,
      status: 'Active',
      ...(g.linkedPriority?.trim() ? { linkedPriority: g.linkedPriority.trim() } : {}),
      ...(g.measureBaseline?.trim() ? { measureBaseline: g.measureBaseline.trim() } : {}),
      ...(g.target?.trim() ? { target: g.target.trim() } : {}),
      ...(g.targetDate?.trim() ? { targetDate: g.targetDate.trim() } : {}),
    }));
    const existingKept = goals.filter((g) => g.description.trim() || goalHasDetail(g));
    const startIdx = existingKept.length;
    const addedCount = carried.length;
    const hadDetailOpen = showGoalDetail;

    updatePlan((cur) => {
      const kept = (cur.goals ?? []).filter((g) => g.description.trim() || goalHasDetail(g));
      return { ...cur, goals: [...kept, ...carried] };
    });
    setGoalsCarried(true);
    if (startIdx + addedCount > 1 || carried.some(goalHasDetail)) {
      setShowGoalDetail(true);
    }

    const label = `${addedCount} ${addedCount === 1 ? 'goal' : 'goals'}`;
    notifyRemove(
      label,
      () => {
        updatePlan((cur) => {
          const list = [...(cur.goals ?? [])];
          list.splice(startIdx, addedCount);
          return { ...cur, goals: list.length ? list : undefined };
        });
        setGoalsCarried(false);
        setShowGoalDetail(hadDetailOpen);
      },
      'Carried forward'
    );
  }

  const showOngoingSchedule =
    !isDischarge ||
    pl.frequencyPerWeek !== undefined ||
    pl.durationWeeks !== undefined ||
    Boolean(pl.nextReview);

  return (
    <div onKeyDown={handleNumberEnterNav}>
      {/* 1. Goals */}
      <Block title="Goals" testId="plan-block-goals">
        {/* Last plan's memo on a re-assessment (plain text, no box) */}
        {!readOnly && prevMemo && (
          <div data-testid="plan-previous-memo" className="text-xs text-[var(--ink)]">
            <span className="font-semibold text-[var(--muted)]">Last plan&apos;s memo: </span>
            {prevMemo}
          </div>
        )}

        {/* Goals copied from the last assessment: review each with one tap (confirms the carry). */}
        {carriedGoalsMark && !carriedGoalsMark.confirmed && goals.length > 0 && (
          <div
            data-testid="plan-goals-carried"
            className="flex flex-col gap-2 rounded-lg border border-[var(--teal)]/35 bg-[var(--teal-light)] px-3 py-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[var(--teal-strong)]">
                Goals from last assessment ({formatDateDM(carriedGoalsMark.from)}): review each
              </p>
              <Button
                type="button"
                onClick={confirmCarriedGoals}
                className="min-h-8 rounded-full bg-[var(--teal)] px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-[var(--teal-strong)]"
              >
                Keep all as is
              </Button>
            </div>
            <ul className="flex flex-col gap-1.5">
              {goals.map((g, idx) => (
                <li
                  key={idx}
                  data-testid={`plan-goal-review-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <span className="min-w-0 flex-1 text-xs text-[var(--ink)]">
                    {g.description}
                    {g.targetDate ? ` · by ${formatDateDM(g.targetDate)}` : ''}
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    {GOAL_REVIEW_PILLS.map((pill) => (
                      <ChipButton
                        key={pill.status}
                        selected={g.status === pill.status}
                        tone={pill.tone}
                        onClick={() => patchGoal(idx, { status: pill.status })}
                      >
                        {pill.label}
                      </ChipButton>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Fast Goal 1 box */}
        {!goalDetailOpen && (
          <FieldRow label="Goal" htmlFor="plan-fast-goal">
            <div className="flex flex-col gap-2">
              <input
                id="plan-fast-goal"
                type="text"
                disabled={readOnly}
                value={goals[0]?.description ?? ''}
                onChange={(e) => handleFastGoalChange(e.target.value)}
                placeholder="e.g. Walk 30 minutes without pain"
                className={assessmentInputCls}
              />
              {!readOnly && suggestedGoalText && (
                <div>
                  <ChipButton
                    selected={false}
                    dashed
                    onClick={() => {
                      updatePlan((cur) => ({
                        ...cur,
                        goals: [
                          {
                            ...newEmptyGoal(suggestedGoalText),
                            ...(primaryLimited ? { linkedPriority: primaryLimited } : {}),
                          },
                        ],
                      }));
                    }}
                  >
                    + Goal: {suggestedGoalText}
                  </ChipButton>
                </div>
              )}
              {!readOnly && (
                <div className="flex flex-wrap items-center gap-2">
                  <InlinePlusToggle
                    open={false}
                    label="Goal detail & more goals"
                    count={goals.length > 1 || goals.some(goalHasDetail) ? goals.length : 0}
                    onToggle={() => {
                      if (goals.length === 0) {
                        updatePlan((cur) => ({ ...cur, goals: [newEmptyGoal()] }));
                      }
                      setShowGoalDetail(true);
                    }}
                  />
                  {prevGoals.length > 0 && !goalsCarried && !payload.planGoalsCarried && (
                    <Button
                      type="button"
                      onClick={handleCarryForwardGoals}
                      className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold text-[var(--teal-strong)] transition-colors hover:border-[var(--teal)]"
                    >
                      Carry forward {prevGoals.length} {prevGoals.length === 1 ? 'goal' : 'goals'}
                    </Button>
                  )}
                </div>
              )}
            </div>
          </FieldRow>
        )}

        {/* Stacked goal detail rows (separated by 1px pale line, no goal cards) */}
        {goalDetailOpen && (
          <div className="flex flex-col gap-2.5">
            {!readOnly && (
              <div className="flex flex-wrap items-center gap-2">
                <InlinePlusToggle
                  open
                  label="Goal detail & more goals"
                  count={goals.length > 1 || goals.some(goalHasDetail) ? goals.length : 0}
                  onToggle={() => setShowGoalDetail(false)}
                />
                {prevGoals.length > 0 && !goalsCarried && !payload.planGoalsCarried && (
                  <Button
                    type="button"
                    onClick={handleCarryForwardGoals}
                    className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold text-[var(--teal-strong)] transition-colors hover:border-[var(--teal)]"
                  >
                    Carry forward {prevGoals.length} {prevGoals.length === 1 ? 'goal' : 'goals'}
                  </Button>
                )}
              </div>
            )}

            <div className="divide-y divide-[var(--border)]/55">
              {goals.map((g, idx) => {
                const showReason = g.status === 'Revised' || g.status === 'Discontinued';
                return (
                  <div
                    key={idx}
                    className="flex flex-col gap-2.5 py-2.5 first:pt-0"
                    data-testid={`goal-row-${idx}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                        Goal {idx + 1}
                      </span>
                      {!readOnly && (
                        <Button
                          type="button"
                          aria-label={`Remove goal ${idx + 1}`}
                          onClick={() => removeGoal(idx)}
                          className="rounded-md px-2 py-0.5 text-xs text-[var(--muted)] hover:text-[var(--rust)]"
                        >
                          ✕
                        </Button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 tab:grid-cols-2">
                      <div className="tab:col-span-2">
                        <FieldLabel htmlFor={`goal-desc-${idx}`}>Goal description</FieldLabel>
                        <input
                          id={`goal-desc-${idx}`}
                          type="text"
                          disabled={readOnly}
                          aria-label={`Goal ${idx + 1} description`}
                          value={g.description}
                          onChange={(e) => patchGoal(idx, { description: e.target.value })}
                          placeholder="e.g. Climb a full flight of stairs without pain"
                          className={`${assessmentInputCls} text-xs`}
                        />
                      </div>

                      <div>
                        <FieldLabel htmlFor={`goal-base-${idx}`}>Measure &amp; Baseline</FieldLabel>
                        <input
                          id={`goal-base-${idx}`}
                          type="text"
                          disabled={readOnly}
                          aria-label={`Goal ${idx + 1} baseline`}
                          value={g.measureBaseline ?? ''}
                          onChange={(e) =>
                            patchGoal(idx, { measureBaseline: e.target.value || undefined })
                          }
                          placeholder="e.g. NPRS 5/10"
                          className={`${assessmentInputCls} text-xs`}
                        />
                      </div>

                      <div>
                        <FieldLabel htmlFor={`goal-target-${idx}`}>Target</FieldLabel>
                        <input
                          id={`goal-target-${idx}`}
                          type="text"
                          disabled={readOnly}
                          aria-label={`Goal ${idx + 1} target`}
                          value={g.target ?? ''}
                          onChange={(e) => patchGoal(idx, { target: e.target.value || undefined })}
                          placeholder="e.g. NPRS 2/10"
                          className={`${assessmentInputCls} text-xs`}
                        />
                      </div>

                      <div>
                        <FieldLabel htmlFor={`goal-date-${idx}`}>Target date</FieldLabel>
                        <input
                          id={`goal-date-${idx}`}
                          type="date"
                          disabled={readOnly}
                          aria-label={`Goal ${idx + 1} target date`}
                          value={g.targetDate ?? ''}
                          onChange={(e) =>
                            patchGoal(idx, { targetDate: e.target.value || undefined })
                          }
                          className={`${assessmentInputCls} font-num text-xs tabular-nums`}
                        />
                      </div>

                      <div>
                        <FieldLabel htmlFor={`goal-link-${idx}`}>Linked activity</FieldLabel>
                        <select
                          id={`goal-link-${idx}`}
                          disabled={readOnly}
                          aria-label={`Goal ${idx + 1} linked activity`}
                          value={g.linkedPriority ?? ''}
                          onChange={(e) =>
                            patchGoal(idx, { linkedPriority: e.target.value || undefined })
                          }
                          className={`${assessmentSelectCls} w-full text-xs`}
                        >
                          <option value="">None</option>
                          {linkedPriorities.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <FieldLabel htmlFor={`goal-term-${idx}`}>Term</FieldLabel>
                        <select
                          id={`goal-term-${idx}`}
                          disabled={readOnly}
                          aria-label={`Goal ${idx + 1} term`}
                          value={g.term}
                          onChange={(e) =>
                            patchGoal(idx, { term: e.target.value as GoalV14['term'] })
                          }
                          className={`${assessmentSelectCls} w-full text-xs`}
                        >
                          {GOAL_TERMS.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <FieldLabel htmlFor={`goal-status-${idx}`}>Status</FieldLabel>
                        <select
                          id={`goal-status-${idx}`}
                          disabled={readOnly}
                          aria-label={`Goal ${idx + 1} status`}
                          value={g.status}
                          onChange={(e) =>
                            patchGoal(idx, { status: e.target.value as GoalV14['status'] })
                          }
                          className={`${assessmentSelectCls} w-full text-xs`}
                        >
                          {GOAL_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>

                      {showReason && (
                        <div className="tab:col-span-2">
                          <FieldLabel htmlFor={`goal-reason-${idx}`}>
                            Reason (revised / discontinued)
                          </FieldLabel>
                          <input
                            id={`goal-reason-${idx}`}
                            type="text"
                            disabled={readOnly}
                            aria-label={`Goal ${idx + 1} reason`}
                            value={g.reason ?? ''}
                            onChange={(e) =>
                              patchGoal(idx, { reason: e.target.value || undefined })
                            }
                            placeholder="e.g. Target met early; moved to maintenance"
                            className={`${assessmentInputCls} text-xs`}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {!readOnly && (
              <div>
                <Button
                  type="button"
                  onClick={() =>
                    updatePlan((cur) => ({
                      ...cur,
                      goals: [...(cur.goals ?? []), newEmptyGoal()],
                    }))
                  }
                  className={revealChipCls}
                >
                  + Add goal
                </Button>
              </div>
            )}
          </div>
        )}
      </Block>

      {/* 2. Schedule — each question is a FieldRow */}
      <Block title="Schedule" testId="plan-block-schedule">
        <div>
          <FieldRow
            label={
              <span className="flex flex-col">
                <span>Phase</span>
                {suggestedPhase && (
                  <span className="text-hint font-normal text-[var(--muted)]">
                    suggested: {suggestedPhase} — tap to confirm
                  </span>
                )}
              </span>
            }
          >
            <div
              role="group"
              aria-label="Rehab phase"
              className="flex flex-wrap items-center gap-1.5"
            >
              {PHASE_OPTIONS.map((opt) => (
                <ChipButton
                  key={opt.key}
                  selected={pl.phase === opt.key}
                  disabled={readOnly}
                  onClick={() => {
                    const nextPhase = pl.phase === opt.key ? undefined : opt.key;
                    updatePlan((cur) => ({
                      ...cur,
                      phase: nextPhase,
                      dischargeReason: nextPhase === 'Discharge' ? cur.dischargeReason : undefined,
                    }));
                  }}
                >
                  {opt.label}
                </ChipButton>
              ))}
            </div>
          </FieldRow>

          {isDischarge && (
            <FieldRow label="Reason for discharge">
              <div
                role="group"
                aria-label="Reason for discharge"
                className="flex flex-wrap items-center gap-1.5"
              >
                {DISCHARGE_REASON_OPTIONS.map((opt) => (
                  <ChipButton
                    key={opt.key}
                    selected={pl.dischargeReason === opt.key}
                    disabled={readOnly}
                    tone={'tone' in opt ? opt.tone : 'neutral'}
                    onClick={() =>
                      updatePlan((cur) => ({
                        ...cur,
                        dischargeReason: cur.dischargeReason === opt.key ? undefined : opt.key,
                      }))
                    }
                  >
                    {opt.label}
                  </ChipButton>
                ))}
              </div>
            </FieldRow>
          )}

          {showOngoingSchedule && (
            <>
              <FieldRow label="Visits per week" htmlFor="plan-freq">
                <div className="flex flex-wrap items-center gap-1.5">
                  {FREQ_PRESETS.map((n) => (
                    <ChipButton
                      key={n}
                      selected={pl.frequencyPerWeek === n}
                      disabled={readOnly}
                      onClick={() =>
                        updatePlan((cur) => ({
                          ...cur,
                          frequencyPerWeek: cur.frequencyPerWeek === n ? undefined : n,
                        }))
                      }
                    >
                      {n}×/wk
                    </ChipButton>
                  ))}
                  <OtherNumber
                    id="plan-freq"
                    ariaLabel="Visits per week"
                    presets={FREQ_PRESETS}
                    value={pl.frequencyPerWeek}
                    min={1}
                    max={14}
                    disabled={readOnly}
                    onCommit={(n) => updatePlan((cur) => ({ ...cur, frequencyPerWeek: n }))}
                  />
                </div>
              </FieldRow>

              <FieldRow label="Duration in weeks" htmlFor="plan-duration">
                <div className="flex flex-wrap items-center gap-1.5">
                  {DURATION_PRESETS.map((n) => (
                    <ChipButton
                      key={n}
                      selected={pl.durationWeeks === n}
                      disabled={readOnly}
                      onClick={() =>
                        updatePlan((cur) => ({
                          ...cur,
                          durationWeeks: cur.durationWeeks === n ? undefined : n,
                        }))
                      }
                    >
                      {n} wks
                    </ChipButton>
                  ))}
                  <OtherNumber
                    id="plan-duration"
                    ariaLabel="Duration in weeks"
                    presets={DURATION_PRESETS}
                    value={pl.durationWeeks}
                    min={1}
                    max={104}
                    disabled={readOnly}
                    onCommit={(n) => updatePlan((cur) => ({ ...cur, durationWeeks: n }))}
                  />
                </div>
                {pl.frequencyPerWeek && pl.durationWeeks ? (
                  <p className="mt-1 text-xs text-[var(--muted)]" data-testid="plan-visits-total">
                    ≈ {pl.frequencyPerWeek * pl.durationWeeks} visits over {pl.durationWeeks}{' '}
                    {pl.durationWeeks === 1 ? 'week' : 'weeks'}
                  </p>
                ) : null}
              </FieldRow>

              <FieldRow label="Next review date" htmlFor="plan-next-review">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id="plan-next-review"
                    type="date"
                    disabled={readOnly}
                    aria-label="Next review date"
                    value={pl.nextReview ?? ''}
                    onChange={(e) =>
                      updatePlan((cur) => ({ ...cur, nextReview: e.target.value || undefined }))
                    }
                    className={`${assessmentInputCls} font-num !w-44 text-xs tabular-nums`}
                  />
                  {!readOnly && (
                    <div className="flex flex-wrap gap-1.5">
                      {reviewPresets.map((preset) => {
                        const targetDate = addDaysFromDate(reviewBase, preset.days);
                        return (
                          <ChipButton
                            key={preset.label}
                            selected={pl.nextReview === targetDate}
                            onClick={() =>
                              updatePlan((cur) => ({ ...cur, nextReview: targetDate }))
                            }
                          >
                            {preset.label}
                          </ChipButton>
                        );
                      })}
                    </div>
                  )}
                </div>
                {!readOnly && pl.nextReview && pl.nextReview < today ? (
                  <p
                    className="mt-1 text-xs font-medium text-[var(--amber-strong)]"
                    data-testid="plan-review-passed"
                  >
                    This date has already passed.
                  </p>
                ) : null}
              </FieldRow>
            </>
          )}
        </div>
      </Block>

      {/* 3. Home exercises: now entered on the Intervention exercise lines; only lines saved on an older note show here. */}
      {olderHomeLines.length > 0 && (
        <Block title="Home exercises (older note)" testId="plan-block-hep">
          <ul className="space-y-1 text-sm text-[var(--ink)]" data-testid="older-home-exercises">
            {olderHomeLines.map((l, i) => (
              <li key={`${l.name}-${i}`}>
                <span className="font-medium">{l.name}</span>
                {exerciseDetail(l) ? <span className="text-[var(--muted)]"> — {exerciseDetail(l)}</span> : null}
                {l.cue?.trim() ? <span className="text-[var(--muted)]"> · {l.cue.trim()}</span> : null}
              </li>
            ))}
          </ul>
          <p className="text-xs text-[var(--muted)]">
            Home exercises are now marked on the Intervention exercise lines. These stay on the note and still print.
          </p>
        </Block>
      )}

      {/* 4. More — Criteria & next steps, Education, Next-visit memo, each a FieldRow behind its "+" */}
      <Block title="More" testId="plan-block-more">
        <div>
          {criteriaOpen ? (
            <FieldRow
              label="Criteria & next steps"
              htmlFor="plan-criteria"
              action={
                !readOnly ? (
                  <InlinePlusToggle
                    open
                    label="Criteria & next steps"
                    count={pl.criteria?.trim() ? 1 : 0}
                    onToggle={() => setShowCriteria(false)}
                  />
                ) : undefined
              }
            >
              <textarea
                id="plan-criteria"
                rows={1}
                disabled={readOnly}
                value={pl.criteria ?? ''}
                onChange={(e) =>
                  updatePlan((cur) => ({ ...cur, criteria: e.target.value || undefined }))
                }
                placeholder="e.g. Progress to stairs when walking 30 min with pain ≤2/10"
                className={`${assessmentInputCls} max-w-[75ch] field-sizing-content min-h-[2.375rem] max-h-36 resize-none overflow-y-auto`}
              />
            </FieldRow>
          ) : (
            <FieldRow label="Criteria & next steps">
              {!readOnly ? (
                <InlinePlusToggle
                  open={false}
                  label="Criteria & next steps"
                  count={pl.criteria?.trim() ? 1 : 0}
                  onToggle={() => setShowCriteria(true)}
                />
              ) : (
                <span className="text-xs text-[var(--muted)]">None recorded</span>
              )}
            </FieldRow>
          )}

          {educationOpen ? (
            <FieldRow
              label="Education"
              action={
                !readOnly ? (
                  <InlinePlusToggle
                    open
                    label="Education"
                    count={pl.education?.length ?? 0}
                    onToggle={() => setShowEducation(false)}
                  />
                ) : undefined
              }
            >
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Patient education">
                {EDUCATION_TOPICS.map((topic) => {
                  const active = Boolean(pl.education?.includes(topic));
                  return (
                    <ChipButton
                      key={topic}
                      selected={active}
                      disabled={readOnly}
                      onClick={() =>
                        updatePlan((cur) => {
                          const list = cur.education ?? [];
                          const next = active ? list.filter((t) => t !== topic) : [...list, topic];
                          return { ...cur, education: next.length ? next : undefined };
                        })
                      }
                    >
                      {topic}
                    </ChipButton>
                  );
                })}
              </div>
            </FieldRow>
          ) : (
            <FieldRow label="Education">
              {!readOnly ? (
                <InlinePlusToggle
                  open={false}
                  label="Education"
                  count={pl.education?.length ?? 0}
                  onToggle={() => setShowEducation(true)}
                />
              ) : (
                <span className="text-xs text-[var(--muted)]">None recorded</span>
              )}
            </FieldRow>
          )}

          {memoOpen ? (
            <FieldRow
              label="Next-visit memo"
              htmlFor="plan-next-visit-memo"
              action={
                !readOnly ? (
                  <InlinePlusToggle
                    open
                    label="Next-visit memo"
                    count={pl.nextVisitMemo?.trim() ? 1 : 0}
                    onToggle={() => setShowMemo(false)}
                  />
                ) : undefined
              }
            >
              <input
                id="plan-next-visit-memo"
                type="text"
                disabled={readOnly}
                value={pl.nextVisitMemo ?? ''}
                onChange={(e) =>
                  updatePlan((cur) => ({ ...cur, nextVisitMemo: e.target.value || undefined }))
                }
                placeholder="e.g. Re-check knee flexion ROM and GP feedback"
                className={assessmentInputCls}
              />
            </FieldRow>
          ) : (
            <FieldRow label="Next-visit memo">
              {!readOnly ? (
                <InlinePlusToggle
                  open={false}
                  label="Next-visit memo"
                  count={pl.nextVisitMemo?.trim() ? 1 : 0}
                  onToggle={() => setShowMemo(true)}
                />
              ) : (
                <span className="text-xs text-[var(--muted)]">None recorded</span>
              )}
            </FieldRow>
          )}
        </div>
      </Block>
    </div>
  );
}
