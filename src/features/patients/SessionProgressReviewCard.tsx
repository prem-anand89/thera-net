import { problemPainRows, type Problem } from '@/domain/problems';
import type { SessionFollowUp } from '@/domain/assessment/clinicalPicture';
import { Link } from '@tanstack/react-router';
import type { PatientProfileBackTarget } from '@/app/router';
import { Button } from '@/components/Button';
import { chipSelect, chipSelectChevron, pillAttention } from '@/components/ui';
import type { ClinicalPicture } from '@/domain/assessment/clinicalPicture';
import { outcomeLine } from '@/domain/assessment/outcomes';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { pinnedMeasures } from '@/domain/assessment/pins';
import { formatDateDM } from '@/domain/fiscalYear';
import {
  goalCheckinId,
  PROGRESS_ASSESSMENT_OPTIONS,
  PROGRESS_PLAN_OPTIONS,
  type SessionAssessment,
  type SessionGoalCheckin,
  type SessionNotePayload,
  type SessionPlan,
  type SessionPlanOfCare,
} from '@/domain/sessionNote';
import type { ProgressReviewCadence } from '@/domain/types';
import { toneClasses } from './assessment/assessmentColours';
import { CADENCE_OPTIONS, cadenceKey } from './SessionContextCard';

const FREQUENCY_OPTIONS = ['1', '2', '3', '4+'] as const;
const FOCUS_OPTIONS = [
  'Strength',
  'ROM / mobility',
  'Function / return to activity',
  'Pain control',
  'Education / self-management',
] as const;
const DISCHARGE_REASONS = [
  'Goals achieved',
  'Self-managing',
  'Referred on',
  'Discontinued',
  'Other',
] as const;

const IMPRESSION_TONE: Record<string, 'clear' | 'neutral' | 'caution' | 'concern'> = {
  on_track: 'clear',
  slower: 'caution',
  plateaued: 'concern',
  deteriorating: 'concern',
};

function parseFirstNum(s: string | undefined): number | null {
  if (!s) return null;
  const m = /-?\d+(\.\d+)?/.exec(s);
  return m ? Number(m[0]) : null;
}

function signedDiff(todayVal: string | undefined, refVal: string | undefined, unit = ''): string {
  const t = parseFirstNum(todayVal);
  const r = parseFirstNum(refVal);
  if (t === null || r === null) return '—';
  const d = Math.round((t - r) * 10) / 10;
  if (d === 0) return '0';
  return `${d > 0 ? `+${d}` : `−${Math.abs(d)}`}${unit}`;
}

export function SessionProgressReviewCard({
  patientId,
  backTo,
  picture,
  latestAssessment,
  previousReview,
  followUp,
  problems,
  payload,
  progressEvery,
  readOnly,
  onChangeAssessment,
  onChangePlan,
  onChangeGoalCheckins,
  onChangePlanOfCare,
  onChangeProgressEvery,
  onRemoveReview,
}: {
  patientId: string;
  backTo?: PatientProfileBackTarget;
  picture: ClinicalPicture | null;
  latestAssessment: AssessmentPayloadV14 | null;
  previousReview: { payload: SessionNotePayload } | null;
  /** Read from the notes alone: `picture` is null until the patient has a completed assessment. */
  followUp: SessionFollowUp;
  problems: readonly Problem[];
  payload: SessionNotePayload;
  progressEvery: ProgressReviewCadence;
  readOnly: boolean;
  onChangeAssessment: (v: SessionAssessment) => void;
  onChangePlan: (v: SessionPlan) => void;
  onChangeGoalCheckins: (v: SessionGoalCheckin[]) => void;
  onChangePlanOfCare: (v: SessionPlanOfCare) => void;
  onChangeProgressEvery: (v: ProgressReviewCadence) => void;
  onRemoveReview: () => void;
}) {
  const backSearch = backTo ? { from: backTo } : undefined;
  const dueInfo = picture?.progressReviewDue ?? followUp.progressReviewDue;
  const painTrend = picture?.painTrend ?? followUp.painTrend;
  const todayPainStr =
    typeof payload.subjective.painNrs === 'number' ? `${payload.subjective.painNrs}/10` : undefined;
  const assessPain = latestAssessment?.chiefComplaint.painProfile?.nrs?.current;
  const firstPain = latestAssessment ? assessPain : painTrend[0];
  const lastPain = (picture?.lastSession ?? followUp.lastSession)?.painNrs;
  const outOfTen = (n: number | null | undefined) => (typeof n === 'number' ? `${n}/10` : '—');
  // One row per problem once the notes name them: the single score is only the highest, so it can hide a change.
  const byProblem = problemPainRows(problems, payload.problems ?? [], picture?.asOf);
  const painRows = byProblem.length
    ? byProblem.map((r) => ({ key: r.key, label: `${r.label} pain`, first: outOfTen(r.first), last: outOfTen(r.last), today: outOfTen(r.today) }))
    : [{ key: 'pain', label: 'Pain (NRS)', first: outOfTen(firstPain), last: outOfTen(lastPain), today: todayPainStr ?? '—' }];

  const measureById = new Map((payload.measures ?? []).map((m) => [m.findingId ?? m.name, m]));
  const prevReviewMeasures = new Map(
    (previousReview?.payload.measures ?? []).map((m) => [m.findingId ?? m.name, m.value])
  );
  const todayOutcomesById = new Map(
    (payload.outcomes ?? []).map((o) => [o.id, outcomeLine(o)?.head ?? ''])
  );
  const prevReviewOutcomes = new Map(
    (previousReview?.payload.outcomes ?? []).map((o) => [o.id, outcomeLine(o)?.head ?? ''])
  );
  // Baseline = the assessment's own recorded values. `picture.pins` carries the LATEST SESSION's value (it is the
  // "current" picture), so it cannot be labelled Baseline.
  const baselinePins = latestAssessment ? pinnedMeasures(latestAssessment) : [];
  // Every active goal of the assessment's plan, keyed by position + wording (the plan has no goal ids).
  const activeGoals = (latestAssessment?.plan?.goals ?? [])
    .map((g, index) => ({ g, index }))
    .filter(
      ({ g }) => g.description.trim() && (g.status === 'Active' || g.status === 'Progressing')
    );
  const baselineOutcomes = (latestAssessment?.outcomes ?? [])
    .map((entry) => {
      const line = outcomeLine(entry);
      return line ? { scale: entry.id, label: line.short, value: line.head } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const prevImpression = previousReview?.payload.assessment;
  const prevImpressionLabel = PROGRESS_ASSESSMENT_OPTIONS.find((o) => o.value === prevImpression)?.label;
  const showReassessSuggestion =
    payload.assessment === 'plateaued' || payload.assessment === 'deteriorating';
  const prevAlsoStalled = prevImpression === 'plateaued' || prevImpression === 'deteriorating';

  const goalCheckinMap = new Map((payload.goalCheckins ?? []).map((g) => [g.goalId, g.status]));
  const planOfCare = payload.planOfCare ?? {};

  return (
    <section
      aria-label="A — Progress review"
      data-testid="progress-review-card"
      className="overflow-hidden rounded-[10px] border border-[var(--teal)]/40 bg-[var(--surface)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--teal-light)] bg-[var(--teal-mist)] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--teal)] text-[11px] font-bold text-white">
            A
          </span>
          <h2 className="text-sm font-semibold text-[var(--ink)]">Progress review</h2>
        </div>
        {!readOnly && (
          <Button
            type="button"
            onClick={onRemoveReview}
            className="text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)]"
          >
            Remove from this session
          </Button>
        )}
      </div>

      <div className="space-y-4 p-4">
        {/* 1. Review evidence */}
        <div className="rounded-lg border border-[var(--border)] bg-[var(--paper)]/70 p-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
            Review evidence
          </p>
          {dueInfo && (
            <p className="mt-1 text-xs text-[var(--ink)]">
              <strong className="font-num">
                {dueInfo.visitsSince} {dueInfo.visitsSince === 1 ? 'visit' : 'visits'}
              </strong>
              {dueInfo.noneYet ? (
                ', no review yet'
              ) : (
                <>
                  {' '}
                  · <strong className="font-num">{dueInfo.daysSince} days</strong> since last review
                </>
              )}
              {painTrend.length >= 2 && (
                <span className="ml-2 text-[var(--muted)]">
                  · Pain trend: <span className="font-num text-[var(--ink)]">{painTrend.join(' → ')}</span>
                </span>
              )}
            </p>
          )}
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] text-left text-[11px] text-[var(--muted)]">
                  <th className="py-1 pr-2 font-medium">Measure</th>
                  <th className="py-1 pr-2 font-medium">Baseline</th>
                  <th className="py-1 pr-2 font-medium">Last</th>
                  <th className="py-1 pr-2 font-medium">Today</th>
                  <th className="py-1 font-medium">Δ baseline</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]/60">
                {painRows.map((r) => (
                  <tr key={r.key}>
                    <td className="py-1.5 pr-2 font-medium text-[var(--ink)]">{r.label}</td>
                    <td className="font-num py-1.5 pr-2 text-[var(--muted)]">{r.first}</td>
                    <td className="font-num py-1.5 pr-2 text-[var(--muted)]">{r.last}</td>
                    <td className="font-num py-1.5 pr-2 font-semibold text-[var(--ink)]">{r.today}</td>
                    <td className="font-num py-1.5 text-[var(--ink)]">{signedDiff(r.today, r.first)}</td>
                  </tr>
                ))}
                {baselinePins.map((pin) => {
                  const todayVal = measureById.get(pin.id)?.value;
                  const lastVal = prevReviewMeasures.get(pin.id) ?? pin.value;
                  const unit = pin.kind === 'rom' ? '°' : '';
                  return (
                    <tr key={pin.id}>
                      <td className="py-1.5 pr-2 font-medium text-[var(--ink)]">{pin.name}</td>
                      <td className="font-num py-1.5 pr-2 text-[var(--muted)]">{pin.value || '—'}</td>
                      <td className="font-num py-1.5 pr-2 text-[var(--muted)]">{lastVal || '—'}</td>
                      <td className="font-num py-1.5 pr-2 font-semibold text-[var(--ink)]">{todayVal || '—'}</td>
                      <td className="font-num py-1.5 text-[var(--ink)]">
                        {todayVal ? signedDiff(todayVal, pin.value, unit) : `${signedDiff(lastVal, pin.value, unit)} (last)`}
                      </td>
                    </tr>
                  );
                })}
                {baselineOutcomes.map((o) => {
                  const todayVal = todayOutcomesById.get(o.scale);
                  return (
                    <tr key={o.scale}>
                      <td className="py-1.5 pr-2 font-medium text-[var(--ink)]">{o.label}</td>
                      <td className="font-num py-1.5 pr-2 text-[var(--muted)]">{o.value}</td>
                      <td className="font-num py-1.5 pr-2 text-[var(--muted)]">{prevReviewOutcomes.get(o.scale) || o.value}</td>
                      <td className="font-num py-1.5 pr-2 font-semibold text-[var(--ink)]">{todayVal || '—'}</td>
                      <td className="font-num py-1.5 text-[var(--ink)]">
                        {signedDiff(todayVal, o.value)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* 2. Goal status */}
        {activeGoals.length > 0 && (
          <div>
            <p className="mb-1.5 text-xs font-semibold text-[var(--ink)]">Goal status</p>
            <div className="space-y-2">
              {activeGoals.map(({ g, index }) => {
                const goalKey = goalCheckinId(g, index);
                // Check-ins saved before ids existed were keyed by the goal's wording.
                const status = goalCheckinMap.get(goalKey) ?? goalCheckinMap.get(g.description);
                return (
                  <div
                    key={goalKey}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-medium text-[var(--ink)]">{g.description}</span>
                      {g.targetDate && (
                        <span className="ml-1.5 text-[var(--muted)]">by {formatDateDM(g.targetDate)}</span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {(
                        [
                          ['on_track', 'On track'],
                          ['achieved', 'Achieved'],
                          ['behind', 'Behind'],
                        ] as const
                      ).map(([val, label]) => {
                        const active = status === val;
                        return (
                          <Button
                            key={val}
                            type="button"
                            disabled={readOnly}
                            aria-pressed={active}
                            onClick={() => {
                              const next = (payload.goalCheckins ?? []).filter(
                                (c) => c.goalId !== goalKey && c.goalId !== g.description
                              );
                              if (!active) next.push({ goalId: goalKey, description: g.description, status: val });
                              onChangeGoalCheckins(next);
                            }}
                            className={`min-h-8 rounded-full border px-2.5 text-xs font-medium ${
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
                );
              })}
            </div>
          </div>
        )}

        {/* 3. Clinical impression */}
        <div>
          <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--ink)]">Clinical impression</span>
            {prevImpressionLabel && (
              <span className="text-[11px] text-[var(--muted)]">Last review: {prevImpressionLabel}</span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Clinical impression">
            {PROGRESS_ASSESSMENT_OPTIONS.map((opt) => {
              const active = payload.assessment === opt.value;
              const tone = IMPRESSION_TONE[opt.value] ?? 'neutral';
              return (
                <Button
                  key={opt.value}
                  type="button"
                  disabled={readOnly}
                  aria-pressed={active}
                  onClick={() => onChangeAssessment(active ? '' : opt.value)}
                  className={
                    active
                      ? `min-h-9 rounded-full border px-3 text-xs font-semibold ${toneClasses(tone, true)}`
                      : 'min-h-9 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--ink)] hover:border-[var(--teal)]'
                  }
                >
                  {opt.label}
                </Button>
              );
            })}
          </div>
          {showReassessSuggestion && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--amber)]/35 bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--amber-strong)]">
              <span>
                {prevAlsoStalled
                  ? `${PROGRESS_ASSESSMENT_OPTIONS.find((o) => o.value === payload.assessment)?.label} at the last review too — re-assessment recommended.`
                  : 'Consider a full re-assessment to update the plan.'}
              </span>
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
        </div>

        {/* 4. Plan of care */}
        <div className="space-y-2.5">
          <span className="block text-xs font-semibold text-[var(--ink)]">Plan of care</span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Plan of care">
            {PROGRESS_PLAN_OPTIONS.map((opt) => {
              const active = payload.plan === opt.value;
              return (
                <Button
                  key={opt.value}
                  type="button"
                  disabled={readOnly}
                  aria-pressed={active}
                  onClick={() => onChangePlan(active ? '' : opt.value)}
                  className={`min-h-9 rounded-full border px-3 text-xs font-semibold ${
                    active
                      ? 'border-[var(--teal)] bg-[var(--teal)] text-white'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
                  }`}
                >
                  {opt.label}
                </Button>
              );
            })}
          </div>

          {payload.plan === 'modify' && (
            <div className="space-y-2.5 rounded-lg border border-[var(--border)] bg-[var(--paper)]/60 p-3 text-xs">
              <div>
                <span className="mb-1 block font-medium text-[var(--muted)]">Frequency</span>
                <div className="flex flex-wrap gap-1.5">
                  {FREQUENCY_OPTIONS.map((freq) => {
                    const active = planOfCare.frequencyPerWeek === freq;
                    return (
                      <Button
                        key={freq}
                        type="button"
                        disabled={readOnly}
                        aria-pressed={active}
                        onClick={() =>
                          onChangePlanOfCare({ ...planOfCare, frequencyPerWeek: active ? undefined : freq })
                        }
                        className={`min-h-8 rounded-full border px-2.5 font-medium ${
                          active
                            ? 'border-[var(--teal)] bg-[var(--teal)] text-white'
                            : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                        }`}
                      >
                        {freq}× / week
                      </Button>
                    );
                  })}
                </div>
              </div>
              <div>
                <span className="mb-1 block font-medium text-[var(--muted)]">Focus</span>
                <div className="flex flex-wrap gap-1.5">
                  {FOCUS_OPTIONS.map((f) => {
                    const current = planOfCare.focus ?? [];
                    const active = current.includes(f);
                    return (
                      <Button
                        key={f}
                        type="button"
                        disabled={readOnly}
                        aria-pressed={active}
                        onClick={() =>
                          onChangePlanOfCare({
                            ...planOfCare,
                            focus: active ? current.filter((x) => x !== f) : [...current, f],
                          })
                        }
                        className={`min-h-8 rounded-full border px-2.5 font-medium ${
                          active
                            ? 'border-[var(--teal)] bg-[var(--teal)] text-white'
                            : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                        }`}
                      >
                        {f}
                      </Button>
                    );
                  })}
                </div>
              </div>
              <input
                type="text"
                disabled={readOnly}
                value={planOfCare.note ?? ''}
                onChange={(e) => onChangePlanOfCare({ ...planOfCare, note: e.target.value })}
                placeholder="Modification notes (optional)…"
                className="w-full max-w-[75ch] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--ink)]"
              />
            </div>
          )}

          {payload.plan === 'discharge' && (
            <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--paper)]/60 p-3 text-xs">
              <span className="block font-medium text-[var(--muted)]">Discharge reason</span>
              <div className="flex flex-wrap gap-1.5">
                {DISCHARGE_REASONS.map((r) => {
                  const active = planOfCare.dischargeReason === r;
                  return (
                    <Button
                      key={r}
                      type="button"
                      disabled={readOnly}
                      aria-pressed={active}
                      onClick={() =>
                        onChangePlanOfCare({ ...planOfCare, dischargeReason: active ? undefined : r })
                      }
                      className={`min-h-8 rounded-full border px-2.5 font-medium ${
                        active
                          ? 'border-[var(--teal)] bg-[var(--teal)] text-white'
                          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                      }`}
                    >
                      {r}
                    </Button>
                  );
                })}
              </div>
              <p className="text-[11px] text-[var(--muted)]">
                Record the final outcome scores in Objective above.
              </p>
            </div>
          )}
        </div>

        {/* 5. Next progress review */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5 text-xs">
          <span className="font-medium text-[var(--muted)]">Next progress review</span>
          <select
            aria-label="Next progress review cadence"
            disabled={readOnly}
            className={chipSelect}
            style={chipSelectChevron}
            value={cadenceKey(progressEvery)}
            onChange={(e) => {
              const found = CADENCE_OPTIONS.find((o) => o.value === e.target.value);
              if (found) onChangeProgressEvery(found.cadence);
            }}
          >
            {CADENCE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </div>
    </section>
  );
}
