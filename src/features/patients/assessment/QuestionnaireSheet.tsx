import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/Button';
import {
  scoreQuestionnaire,
  type OutcomeItem,
  type OutcomeScale,
  type OutcomeSection,
  type ScoreResult,
} from '@/domain/assessment/outcomes';
import { askConfirm } from '@/lib/notify';
import { toneClasses } from './assessmentColours';

export interface QuestionnaireSheetProps {
  open: boolean;
  scale: OutcomeScale | null;
  initialAnswers?: Record<string, number | boolean>;
  mode?: 'clinician' | 'patient';
  readOnly?: boolean;
  onSave: (result: {
    answers: Record<string, number | boolean>;
    score: number | undefined;
    subscores: Record<string, number> | undefined;
  }) => void;
  onClose: () => void;
}

const fmt = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function safeScore(scale: OutcomeScale, answers: Record<string, number | boolean>): ScoreResult {
  const res = scoreQuestionnaire(scale, answers);
  if (res) return res;
  const total = scale.items?.length ?? 0;
  const answered = (scale.items ?? []).filter((i) => answers[i.id] !== undefined).length;
  return { score: null, answered, total, complete: false };
}

function answersNeeded(
  scale: OutcomeScale,
  answers: Record<string, number | boolean>,
  res: ScoreResult
): number {
  if (res.complete) return 0;
  const sc = scale.scoring;
  const items = scale.items ?? [];
  if (!sc) return Math.max(0, res.total - res.answered);

  switch (sc.method) {
    case 'sum':
    case 'percentOfMax':
    case 'meanScaled':
      return Math.max(0, sc.minAnswered - res.answered);
    case 'lookup':
      return Math.max(0, res.total - res.answered);
    case 'pooledPercent': {
      let need = 0;
      for (const sec of sc.sections) {
        const ids = items.filter((i) => i.section === sec).map((i) => i.id);
        const got = ids.filter((id) => answers[id] !== undefined).length;
        const minReq = sc.minAnsweredPerSection[sec] ?? ids.length;
        if (got < minReq) need += minReq - got;
      }
      return need;
    }
    case 'weightedSections': {
      let need = 0;
      for (const sec of sc.sections) {
        const ids = items.filter((i) => i.section === sec.id).map((i) => i.id);
        const got = ids.filter((id) => answers[id] !== undefined).length;
        if (got < sec.minAnswered) need += sec.minAnswered - got;
      }
      return need;
    }
    case 'countYes':
      return 0;
    default:
      return Math.max(0, res.total - res.answered);
  }
}

function titleCase(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

const sameAnswers = (a: Record<string, number | boolean>, b: Record<string, number | boolean>): boolean => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => a[k] === b[k]);
};

interface ItemGroup {
  section?: OutcomeSection;
  fallbackTitle?: string;
  items: readonly OutcomeItem[];
}

function groupItems(scale: OutcomeScale): ItemGroup[] {
  const items = scale.items ?? [];
  const hasSections = items.some((i) => Boolean(i.section));
  if (!hasSections) return [{ items }];

  const sectionById = new Map((scale.sections ?? []).map((s) => [s.id, s]));
  const order: string[] = [];
  const buckets = new Map<string, OutcomeItem[]>();
  for (const item of items) {
    const key = item.section ?? '__default__';
    if (!buckets.has(key)) {
      order.push(key);
      buckets.set(key, []);
    }
    buckets.get(key)!.push(item);
  }
  return order.map((key) => {
    const meta = key === '__default__' ? undefined : sectionById.get(key);
    return {
      section: meta,
      fallbackTitle: key === '__default__' ? undefined : (meta?.title ?? titleCase(key)),
      items: buckets.get(key)!,
    };
  });
}

/**
 * Generic outcome-questionnaire sheet: renders any `OutcomeScale` whose items are defined in
 * `src/domain/assessment/outcomes/`. Supports clinician fill-in and "Hand to patient" mode.
 */
export function QuestionnaireSheet({
  open,
  scale,
  initialAnswers,
  mode = 'clinician',
  readOnly = false,
  onSave,
  onClose,
}: QuestionnaireSheetProps) {
  const [answers, setAnswers] = useState<Record<string, number | boolean>>({});
  const [viewMode, setViewMode] = useState<'clinician' | 'patient'>(mode);

  useEffect(() => {
    if (!open || !scale) return;
    setAnswers({ ...(initialAnswers ?? {}) });
    setViewMode(mode);
  }, [open, scale, initialAnswers, mode]);

  // Closing with new or changed answers asks first: a patient may have just answered twenty questions.
  const askingRef = useRef(false);
  const requestClose = useCallback(async () => {
    if (askingRef.current) return;
    if (!readOnly && !sameAnswers(answers, initialAnswers ?? {})) {
      askingRef.current = true;
      const discard = await askConfirm({
        title: 'Close without saving the answers?',
        message: 'The answers given here have not been saved. They are lost if you close.',
        confirmLabel: 'Close without saving',
        cancelLabel: 'Keep answering',
        destructive: true,
      }).finally(() => {
        askingRef.current = false;
      });
      if (!discard) return;
    }
    onClose();
  }, [answers, initialAnswers, readOnly, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      // While the question is up, Escape answers it.
      if (e.key !== 'Escape' || askingRef.current) return;
      e.preventDefault();
      if (viewMode === 'patient') setViewMode('clinician');
      else void requestClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, viewMode, requestClose]);

  const scoreRes = useMemo(
    () =>
      scale ? safeScore(scale, answers) : { score: null, answered: 0, total: 0, complete: false },
    [scale, answers]
  );
  const groups = useMemo(() => (scale ? groupItems(scale) : []), [scale]);

  if (!open || !scale) return null;

  const isPatient = viewMode === 'patient';
  const needCount = answersNeeded(scale, answers, scoreRes);
  const subscoreEntries = scoreRes.subscores ? Object.entries(scoreRes.subscores) : [];

  function setAnswer(itemId: string, val: number | boolean) {
    if (readOnly) return;
    setAnswers((prev) => {
      const next = { ...prev };
      if (next[itemId] === val) delete next[itemId];
      else next[itemId] = val;
      return next;
    });
  }

  function noneApply() {
    if (readOnly || !scale) return;
    setAnswers(Object.fromEntries((scale.items ?? []).map((i) => [i.id, false])));
  }

  function handleSave() {
    onSave({
      answers,
      score: scoreRes.score !== null ? scoreRes.score : undefined,
      subscores: scoreRes.subscores,
    });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={scale.name}
      data-testid="questionnaire-sheet"
      data-mode={viewMode}
      className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/45 tab:items-center tab:p-4"
    >
      {/* Backdrop click closes only in clinician mode so patients don't exit accidentally */}
      <div
        className="absolute inset-0"
        onClick={() => {
          if (!isPatient) void requestClose();
        }}
      />

      <div className="relative z-10 flex h-full w-full flex-col bg-[var(--surface)] tab:h-auto tab:max-h-[90dvh] tab:max-w-2xl tab:rounded-2xl tab:border tab:border-[var(--border)] tab:shadow-xl">
        {/* Sticky header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3 tab:px-6">
          <div className="min-w-0">
            <h2 className="font-display truncate text-base font-semibold text-[var(--ink)]">
              {scale.name}
            </h2>
            {!isPatient && (
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs">
                <span
                  data-testid="sheet-progress"
                  className="font-num tabular-nums text-[var(--muted)]"
                >
                  {scoreRes.answered} / {scoreRes.total}
                </span>
                {scoreRes.complete && scoreRes.score !== null && (
                  <span
                    data-testid="sheet-live-score"
                    className="font-num font-semibold tabular-nums text-[var(--teal-strong)]"
                  >
                    Score: {fmt(scoreRes.score)}
                    {scale.unit}
                    {subscoreEntries.length > 0 && (
                      <span className="ml-1.5 font-normal text-[var(--muted)]">
                        (
                        {subscoreEntries
                          .map(([k, v]) => `${titleCase(k)} ${fmt(v)}${scale.unit}`)
                          .join(' · ')}
                        )
                      </span>
                    )}
                  </span>
                )}
              </div>
            )}
          </div>

          {!isPatient && (
            <div className="flex shrink-0 items-center gap-1.5">
              {!readOnly && (
                <Button
                  type="button"
                  data-testid="sheet-hand-to-patient-btn"
                  onClick={() => setViewMode('patient')}
                  className="min-h-9 rounded-lg border border-[var(--teal)] bg-[var(--teal-mist)] px-2.5 py-1 text-xs font-semibold text-[var(--teal-strong)] hover:bg-[var(--teal-light)]"
                >
                  Hand to patient
                </Button>
              )}
              <Button
                type="button"
                aria-label="Close questionnaire"
                onClick={() => void requestClose()}
                className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]"
              >
                ✕
              </Button>
            </div>
          )}
        </div>

        {/* Scrollable body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 tab:px-6">
          {scale.prompt && (
            <p className="mb-4 text-sm leading-relaxed text-[var(--muted)]">{scale.prompt}</p>
          )}

          <div className="space-y-6">
            {groups.map((group, gIdx) => {
              const sectionTitle = group.section?.title ?? group.fallbackTitle;
              return (
                <div
                  key={group.section?.id ?? sectionTitle ?? gIdx}
                  data-testid={
                    group.section?.id || sectionTitle
                      ? `sheet-section-${(group.section?.id ?? sectionTitle ?? '').toLowerCase()}`
                      : undefined
                  }
                  className="space-y-4"
                >
                  {sectionTitle && (
                    <div className="border-b border-[var(--teal)]/30 pb-1.5">
                      <h3 className="font-display text-sm font-semibold text-[var(--teal-strong)]">
                        {sectionTitle}
                      </h3>
                      {group.section?.prompt && (
                        <p className="mt-0.5 text-xs text-[var(--muted)]">{group.section.prompt}</p>
                      )}
                    </div>
                  )}

                  <div className="divide-y divide-[var(--border)]/60">
                    {group.items.map((item, iIdx) => {
                      const curVal = answers[item.id];
                      const choiceOptions =
                        item.options ??
                        (scale.answer?.kind === 'choice' ? scale.answer.options : undefined);

                      return (
                        <div
                          key={item.id}
                          data-testid={`sheet-item-${item.id}`}
                          className="space-y-2 py-3 first:pt-0 last:pb-0"
                        >
                          <div className="text-sm font-medium leading-snug text-[var(--ink)]">
                            <span className="font-num mr-1.5 text-xs tabular-nums text-[var(--muted)]">
                              {iIdx + 1}.
                            </span>
                            {item.text}
                          </div>

                          {choiceOptions ? (
                            <div
                              role="group"
                              aria-label={item.text}
                              className="flex flex-col gap-1.5 tab:flex-row tab:flex-wrap"
                            >
                              {choiceOptions.map((opt) => {
                                const selected = curVal === opt.value;
                                return (
                                  <Button
                                    key={opt.value}
                                    type="button"
                                    disabled={readOnly}
                                    aria-pressed={selected}
                                    onClick={() => setAnswer(item.id, opt.value)}
                                    className={`min-h-11 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors disabled:opacity-50 tab:min-h-11 tab:text-center ${toneClasses(
                                      'neutral',
                                      selected
                                    )}`}
                                  >
                                    {opt.label}
                                  </Button>
                                );
                              })}
                            </div>
                          ) : scale.answer?.kind === 'range' ? (
                            (() => {
                              const { min, max } = scale.answer;
                              const minLbl = group.section?.minLabel ?? scale.answer.minLabel;
                              const maxLbl = group.section?.maxLabel ?? scale.answer.maxLabel;
                              const count = max - min + 1;
                              return (
                                <div className="space-y-1">
                                  <div
                                    role="group"
                                    aria-label={item.text}
                                    className="grid grid-cols-11 gap-1 tab:flex tab:flex-wrap"
                                  >
                                    {Array.from({ length: count }, (_, idx) => {
                                      const n = min + idx;
                                      const selected = curVal === n;
                                      return (
                                        <Button
                                          key={n}
                                          type="button"
                                          disabled={readOnly}
                                          aria-pressed={selected}
                                          onClick={() => setAnswer(item.id, n)}
                                          className={`font-num min-h-11 w-full rounded-md border text-xs font-semibold tabular-nums transition-colors disabled:opacity-50 tab:h-9 tab:min-h-0 tab:w-9 ${toneClasses(
                                            'neutral',
                                            selected
                                          )}`}
                                        >
                                          {n}
                                        </Button>
                                      );
                                    })}
                                  </div>
                                  <div className="flex items-center justify-between gap-2 text-hint text-[var(--muted)]">
                                    <span>
                                      {min} = {minLbl}
                                    </span>
                                    <span className="text-right">
                                      {max} = {maxLbl}
                                    </span>
                                  </div>
                                </div>
                              );
                            })()
                          ) : scale.answer?.kind === 'yesno' ? (
                            <div
                              role="group"
                              aria-label={item.text}
                              className="flex items-center gap-2"
                            >
                              {(
                                [
                                  [true, 'Yes'],
                                  [false, 'No'],
                                ] as const
                              ).map(([boolVal, lbl]) => {
                                const selected = curVal === boolVal;
                                return (
                                  <Button
                                    key={lbl}
                                    type="button"
                                    disabled={readOnly}
                                    aria-pressed={selected}
                                    onClick={() => setAnswer(item.id, boolVal)}
                                    className={`min-h-11 min-w-24 rounded-lg border px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50 ${toneClasses(
                                      'neutral',
                                      selected
                                    )}`}
                                  >
                                    {lbl}
                                  </Button>
                                );
                              })}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {scale.scoring?.method === 'countYes' && !scoreRes.complete && !readOnly && (
            <Button
              type="button"
              data-testid="sheet-none-apply-btn"
              onClick={noneApply}
              className="mt-4 min-h-11 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:border-[var(--teal)]"
            >
              None of these apply
            </Button>
          )}

          {/* Source & copyright credit */}
          <div
            data-testid="sheet-source"
            className="mt-6 border-t border-[var(--border)]/60 pt-3 text-hint leading-relaxed text-[var(--muted)]"
          >
            <div>Source: {scale.source}</div>
            {scale.copyright && <div className="mt-0.5">{scale.copyright}</div>}
          </div>

          {/* Patient-mode Done button at the bottom of the form */}
          {isPatient && (
            <div className="mt-6 flex justify-center pb-4">
              <Button
                type="button"
                data-testid="sheet-patient-done-btn"
                onClick={() => setViewMode('clinician')}
                className="min-h-12 w-full max-w-xs rounded-xl bg-[var(--teal)] px-6 text-base font-semibold text-white hover:bg-[var(--teal-strong)]"
              >
                Done
              </Button>
            </div>
          )}
        </div>

        {/* Footer (clinician mode) */}
        {!isPatient && (
          <div className="shrink-0 space-y-2 border-t border-[var(--border)] bg-[var(--surface)] px-4 py-3 tab:rounded-b-2xl tab:px-6">
            {scale.scoring?.method === 'countYes' && !scoreRes.complete && (
              <p
                role="status"
                data-testid="sheet-needs-tick"
                className="rounded-lg border border-[var(--border)] bg-[var(--paper)] px-3 py-1.5 text-xs text-[var(--muted)]"
              >
                No score yet: tick a statement, or choose &ldquo;None of these apply&rdquo;
              </p>
            )}
            {!scoreRes.complete && needCount > 0 && (
              <p
                role="status"
                data-testid="sheet-needs-more"
                className="rounded-lg border border-[var(--border)] bg-[var(--paper)] px-3 py-1.5 text-xs text-[var(--muted)]"
              >
                Needs {needCount} more answer{needCount === 1 ? '' : 's'} for a score
              </p>
            )}
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                onClick={() => void requestClose()}
                className="min-h-10 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-medium text-[var(--ink)] hover:border-[var(--teal)]"
              >
                Cancel
              </Button>
              {!readOnly && (
                <Button
                  type="button"
                  data-testid="sheet-save-btn"
                  onClick={handleSave}
                  className="min-h-10 rounded-lg bg-[var(--teal)] px-5 text-xs font-semibold text-white hover:bg-[var(--teal-strong)]"
                >
                  Save
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
