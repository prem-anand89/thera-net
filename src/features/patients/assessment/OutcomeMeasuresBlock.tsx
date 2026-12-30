import { useState } from 'react';
import { Button } from '@/components/Button';
import {
  getOutcomeScale,
  otherScales,
  outcomeLine,
  suggestedScales,
  type OutcomeEntryV14,
  type OutcomeScale,
} from '@/domain/assessment/outcomes';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { askConfirm } from '@/lib/notify';
import { toneClasses } from './assessmentColours';
import {
  assessmentInputCls,
  assessmentSelectCls,
  Block,
  FieldRow,
  noSpinnerCls,
  REVEAL_HIGHLIGHT_CLS,
  REVEAL_SCROLL_MT,
  revealChipSmCls,
  useRevealFocus,
} from './AssessmentControls';
import { useUndoRemove } from './AssessmentRefinements';
import { QuestionnaireSheet } from './QuestionnaireSheet';

const GROC_VALUES = [-7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7] as const;
const PSFS_MAX_ROWS = 5;

const TAIL_TONE_CLS: Record<'clear' | 'concern' | 'neutral', string> = {
  clear: 'font-medium text-[var(--moss-strong)]',
  concern: 'font-medium text-[var(--rust)]',
  neutral: 'text-[var(--muted)]',
};

export interface OutcomeMeasuresBlockProps {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  /** Optional override for tests (unverified scales like LEFS/SPADI stay hidden in production). */
  includeUnverified?: boolean;
}

function grocTone(v: number): 'clear' | 'concern' | 'neutral' {
  if (v >= 3) return 'clear';
  if (v <= -3) return 'concern';
  return 'neutral';
}

function fmtSigned(v: number): string {
  return v > 0 ? `+${v}` : v < 0 ? `−${Math.abs(v)}` : '0';
}

/**
 * "Function & outcomes" block inside Chief complaint (right after Pain, and also shown in the
 * carried re-assessment summary view). Renders inline PSFS, inline GROC, and generic questionnaire
 * rows backed by `src/domain/assessment/outcomes/`.
 */
export function OutcomeMeasuresBlock({
  payload,
  onChange,
  readOnly,
  includeUnverified,
}: OutcomeMeasuresBlockProps) {
  const notifyRemove = useUndoRemove();
  const { reveal, isHighlighted } = useRevealFocus();
  const [activeSheetId, setActiveSheetId] = useState<string | null>(null);
  const [totalOpenIds, setTotalOpenIds] = useState<Set<string>>(() => new Set());
  const [totalDrafts, setTotalDrafts] = useState<Record<string, string>>({});
  const [totalErrors, setTotalErrors] = useState<Record<string, string>>({});

  const followUp = payload.noteMode === 'followup';
  const outcomes = payload.outcomes ?? [];
  if (readOnly && outcomes.length === 0) return null;
  const scaleOpts = includeUnverified !== undefined ? { includeUnverified } : {};
  const suggested = suggestedScales(payload, { ...scaleOpts, followUp });
  const others = otherScales(payload, scaleOpts);

  function updateOutcomes(updater: (prev: OutcomeEntryV14[]) => OutcomeEntryV14[]) {
    onChange((prev) => {
      const next = updater(prev.outcomes ?? []);
      if (next.length === 0) {
        const copy = { ...prev };
        delete copy.outcomes;
        return copy;
      }
      return { ...prev, outcomes: next };
    });
  }

  function upsertEntry(id: string, patcher: (cur: OutcomeEntryV14) => OutcomeEntryV14) {
    updateOutcomes((prev) => {
      const idx = prev.findIndex((e) => e.id === id);
      if (idx < 0) return [...prev, patcher({ id })];
      const copy = [...prev];
      copy[idx] = patcher(copy[idx]);
      return copy;
    });
  }

  function addScale(scale: OutcomeScale) {
    if (readOnly) return;
    if (outcomes.some((e) => e.id === scale.id)) return;
    let initial: OutcomeEntryV14;
    if (scale.kind === 'psfs') {
      const seen = new Set<string>();
      const seeded: { activity: string }[] = [];
      for (const act of limitedActivities) {
        const key = act.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        seeded.push({ activity: act });
        if (seeded.length >= PSFS_MAX_ROWS) break;
      }
      initial = { id: scale.id, psfs: seeded.length ? seeded : [{ activity: '' }] };
    } else {
      initial = { id: scale.id };
    }
    updateOutcomes((prev) => [...prev, initial]);
    reveal(`outcome-row-${scale.id}`, { focusFirst: true });
  }

  function removeEntry(scaleId: string, label: string) {
    const removedIdx = outcomes.findIndex((e) => e.id === scaleId);
    if (removedIdx < 0) return;
    const removed = outcomes[removedIdx];
    updateOutcomes((prev) => prev.filter((e) => e.id !== scaleId));
    setTotalOpenIds((prev) => {
      const next = new Set(prev);
      next.delete(scaleId);
      return next;
    });
    notifyRemove(label, () => {
      updateOutcomes((prev) => {
        if (prev.some((e) => e.id === removed.id)) return prev;
        const copy = [...prev];
        copy.splice(Math.min(removedIdx, copy.length), 0, removed);
        return copy;
      });
    });
  }

  function openTotalInput(scale: OutcomeScale, entry: OutcomeEntryV14) {
    setTotalOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(scale.id)) next.delete(scale.id);
      else next.add(scale.id);
      return next;
    });
    setTotalDrafts((prev) => ({
      ...prev,
      [scale.id]: entry.score !== undefined ? String(entry.score) : '',
    }));
    setTotalErrors((prev) => {
      const copy = { ...prev };
      delete copy[scale.id];
      return copy;
    });
  }

  async function commitTotal(scale: OutcomeScale) {
    const raw = (totalDrafts[scale.id] ?? '').trim();
    if (!raw) {
      setTotalErrors((prev) => ({
        ...prev,
        [scale.id]: `Enter a number (${scale.min}–${scale.max}).`,
      }));
      return;
    }
    const n = Number(raw);
    if (!Number.isFinite(n) || n < scale.min || n > scale.max) {
      setTotalErrors((prev) => ({
        ...prev,
        [scale.id]: `Score must be between ${scale.min} and ${scale.max}.`,
      }));
      return;
    }
    // One score per scale: a typed total replaces the answers, so ask before clearing them.
    const filled = Object.keys(outcomes.find((e) => e.id === scale.id)?.answers ?? {}).length;
    if (filled > 0) {
      const ok = await askConfirm({
        title: `Use ${n} as the ${scale.short} total?`,
        message: `This clears the ${filled} answer${filled === 1 ? '' : 's'} already filled in.`,
        confirmLabel: 'Use this total',
      });
      if (!ok) return;
    }
    upsertEntry(scale.id, (cur) => {
      const { answers: _a, subscores: _s, ...rest } = cur;
      void _a;
      void _s;
      return { ...rest, score: n, entered: 'total' };
    });
    setTotalOpenIds((prev) => {
      const next = new Set(prev);
      next.delete(scale.id);
      return next;
    });
    setTotalErrors((prev) => {
      const copy = { ...prev };
      delete copy[scale.id];
      return copy;
    });
  }

  const activeSheetScale = activeSheetId ? (getOutcomeScale(activeSheetId) ?? null) : null;
  const activeSheetEntry = activeSheetId ? outcomes.find((e) => e.id === activeSheetId) : undefined;

  const limitedActivities = (payload.chiefComplaint.limitedActivities ?? [])
    .map((x) => x.trim())
    .filter(Boolean);

  return (
    <div id="cc-block-outcomes">
      <Block title="Function & outcomes" testId="cc-block-outcomes">
        {/* Recorded / carried outcome rows */}
        {outcomes.length > 0 && (
          <div className="divide-y divide-[var(--border)]/60">
            {outcomes.map((entry) => {
              const scale = getOutcomeScale(entry.id);
              if (!scale) return null;
              const line = outcomeLine(entry);

              /* ---- PSFS inline card ---- */
              if (scale.kind === 'psfs') {
                const rows = entry.psfs?.length ? entry.psfs : [{ activity: '' }];
                const existingLower = new Set(
                  rows.map((r) => r.activity.trim().toLowerCase()).filter(Boolean)
                );
                const importable = limitedActivities.filter(
                  (act) => !existingLower.has(act.toLowerCase())
                );

                const setPsfsRows = (
                  nextRows: { activity: string; score?: number; last?: number }[]
                ) => {
                  upsertEntry(scale.id, (cur) => ({
                    ...cur,
                    psfs: nextRows.slice(0, PSFS_MAX_ROWS),
                  }));
                };

                const importFromLimited = () => {
                  if (readOnly || importable.length === 0) return;
                  const seeded = rows.filter(
                    (r) => r.activity.trim() !== '' || r.score !== undefined || r.last !== undefined
                  );
                  for (const act of importable) {
                    if (seeded.length >= PSFS_MAX_ROWS) break;
                    seeded.push({ activity: act });
                  }
                  setPsfsRows(seeded.length ? seeded : [{ activity: '' }]);
                };

                return (
                  <div
                    key={scale.id}
                    data-testid="outcome-row-psfs"
                    className={`space-y-2.5 py-3 first:pt-0 last:pb-0 ${REVEAL_SCROLL_MT} ${isHighlighted('outcome-row-psfs') ? REVEAL_HIGHLIGHT_CLS : ''}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="text-label font-semibold text-[var(--ink)]">
                          {line ? line.head : scale.short}
                        </span>
                        {line?.tail ? (
                          <span
                            data-testid="outcome-tail-psfs"
                            data-tone={line.tone}
                            className={`text-xs ${TAIL_TONE_CLS[line.tone]}`}
                          >
                            · {line.tail}
                          </span>
                        ) : !line ? (
                          <span className="text-xs text-[var(--muted)]">
                            Not scored
                            {entry.last !== undefined ? ` · last ${entry.last.score}` : ''}
                          </span>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {!readOnly && importable.length > 0 && rows.length <= PSFS_MAX_ROWS && (
                          <Button
                            type="button"
                            onClick={importFromLimited}
                            className={revealChipSmCls}
                          >
                            Use most limited activities
                          </Button>
                        )}
                        {!readOnly && (
                          <Button
                            type="button"
                            aria-label={`Remove ${scale.short}`}
                            onClick={() => removeEntry(scale.id, scale.short)}
                            className="inline-flex min-h-7 min-w-7 items-center justify-center rounded px-1 text-xs text-[var(--muted)] hover:text-[var(--rust)]"
                          >
                            ✕
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2">
                      {rows.map((row, idx) => (
                        <div key={idx} data-testid={`psfs-row-${idx}`} className="space-y-1.5">
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              disabled={readOnly}
                              aria-label={`PSFS activity ${idx + 1}`}
                              placeholder={`Activity ${idx + 1} (e.g. Climbing stairs)`}
                              value={row.activity}
                              onChange={(e) => {
                                const copy = [...rows];
                                copy[idx] = { ...copy[idx], activity: e.target.value };
                                setPsfsRows(copy);
                              }}
                              className={`${assessmentInputCls} max-w-sm !py-1 !text-xs`}
                            />
                            {row.last !== undefined && (
                              <span
                                data-testid={`psfs-last-${idx}`}
                                className="font-num shrink-0 text-xs tabular-nums text-[var(--muted)]"
                              >
                                last: {row.last}
                              </span>
                            )}
                            {!readOnly && rows.length > 1 && (
                              <Button
                                type="button"
                                aria-label={`Remove PSFS activity ${idx + 1}`}
                                onClick={() => {
                                  const copy = rows.filter((_, i) => i !== idx);
                                  setPsfsRows(copy.length ? copy : [{ activity: '' }]);
                                }}
                                className="inline-flex min-h-7 min-w-7 shrink-0 items-center justify-center rounded px-1 text-xs text-[var(--muted)] hover:text-[var(--rust)]"
                              >
                                ✕
                              </Button>
                            )}
                          </div>

                          <div
                            role="group"
                            aria-label={`PSFS rating ${idx + 1}`}
                            className="grid w-full grid-cols-11 gap-1 tab:flex tab:w-auto tab:flex-wrap"
                          >
                            {Array.from({ length: 11 }, (_, n) => {
                              const active = row.score === n;
                              return (
                                <Button
                                  key={n}
                                  type="button"
                                  disabled={readOnly}
                                  aria-pressed={active}
                                  onClick={() => {
                                    const copy = [...rows];
                                    const nextRow = { ...copy[idx] };
                                    if (active) delete nextRow.score;
                                    else nextRow.score = n;
                                    copy[idx] = nextRow;
                                    setPsfsRows(copy);
                                  }}
                                  className={`font-num min-h-11 w-full rounded-md border text-xs font-semibold tabular-nums transition-colors disabled:opacity-50 tab:h-7 tab:min-h-0 tab:w-7 ${toneClasses(
                                    'neutral',
                                    active
                                  )}`}
                                >
                                  {n}
                                </Button>
                              );
                            })}
                          </div>
                        </div>
                      ))}

                      <div className="flex flex-wrap items-center justify-between gap-2 text-hint text-[var(--muted)]">
                        <span>0 = Unable · 10 = Able at pre-injury level</span>
                        {!readOnly && rows.length < PSFS_MAX_ROWS && (
                          <Button
                            type="button"
                            onClick={() => setPsfsRows([...rows, { activity: '' }])}
                            className={revealChipSmCls}
                          >
                            + Add activity
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              }

              /* ---- GROC inline card ---- */
              if (scale.kind === 'groc') {
                const curGroc = entry.groc;
                return (
                  <div
                    key={scale.id}
                    data-testid="outcome-row-groc"
                    className={`space-y-2 py-3 first:pt-0 last:pb-0 ${REVEAL_SCROLL_MT} ${isHighlighted('outcome-row-groc') ? REVEAL_HIGHLIGHT_CLS : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="text-label font-semibold text-[var(--ink)]">
                          {line ? line.head : `${scale.short} — ${scale.name}`}
                        </span>
                        {!line && <span className="text-xs text-[var(--muted)]">Not scored</span>}
                      </div>
                      {!readOnly && (
                        <Button
                          type="button"
                          aria-label={`Remove ${scale.short}`}
                          onClick={() => removeEntry(scale.id, scale.short)}
                          className="inline-flex min-h-7 min-w-7 items-center justify-center rounded px-1 text-xs text-[var(--muted)] hover:text-[var(--rust)]"
                        >
                          ✕
                        </Button>
                      )}
                    </div>

                    <div
                      role="group"
                      aria-label="Global Rating of Change"
                      className="flex flex-wrap gap-1"
                    >
                      {GROC_VALUES.map((v) => {
                        const active = curGroc === v;
                        const tone = grocTone(v);
                        return (
                          <Button
                            key={v}
                            type="button"
                            disabled={readOnly}
                            aria-pressed={active}
                            data-tone={active ? tone : undefined}
                            onClick={() =>
                              upsertEntry(scale.id, (cur) => {
                                const next = { ...cur };
                                if (active) delete next.groc;
                                else next.groc = v;
                                return next;
                              })
                            }
                            className={`font-num min-h-9 min-w-[34px] rounded-md border px-1.5 text-xs font-semibold tabular-nums transition-colors disabled:opacity-50 tab:h-7 tab:min-h-0 tab:min-w-[30px] ${toneClasses(
                              tone,
                              active
                            )}`}
                          >
                            {fmtSigned(v)}
                          </Button>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-hint text-[var(--muted)]">
                      <span>−7 A very great deal worse</span>
                      <span>0 About the same</span>
                      <span className="text-right">+7 A very great deal better</span>
                    </div>
                  </div>
                );
              }

              /* ---- Generic questionnaire row (LEFS, SPADI, future scales) ---- */
              const hasAnswers = Boolean(entry.answers && Object.keys(entry.answers).length > 0);
              const totalOpen = totalOpenIds.has(scale.id);
              const totalErr = totalErrors[scale.id];

              return (
                <div
                  key={scale.id}
                  data-testid={`outcome-row-${scale.id}`}
                  className={`space-y-2 py-2.5 first:pt-0 last:pb-0 ${REVEAL_SCROLL_MT} ${isHighlighted(`outcome-row-${scale.id}`) ? REVEAL_HIGHLIGHT_CLS : ''}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="font-num text-label font-semibold tabular-nums text-[var(--ink)]">
                        {line ? line.head : scale.short}
                      </span>
                      {line?.tail ? (
                        <span
                          data-testid={`outcome-tail-${scale.id}`}
                          data-tone={line.tone}
                          className={`text-xs ${TAIL_TONE_CLS[line.tone]}`}
                        >
                          · {line.tail}
                        </span>
                      ) : !line ? (
                        <span className="text-xs text-[var(--muted)]">
                          Not scored
                          {entry.last !== undefined ? ` · last ${entry.last.score}` : ''}
                        </span>
                      ) : null}
                    </div>

                    {!readOnly && (
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        {scale.items && scale.items.length > 0 && (
                          <Button
                            type="button"
                            onClick={() => setActiveSheetId(scale.id)}
                            className="rounded-lg border border-[var(--teal)] bg-[var(--teal-mist)] px-2.5 py-1 text-xs font-semibold text-[var(--teal-strong)] hover:bg-[var(--teal-light)]"
                          >
                            {hasAnswers ? 'Edit' : 'Fill in'}
                          </Button>
                        )}
                        <Button
                          type="button"
                          aria-expanded={totalOpen}
                          onClick={() => openTotalInput(scale, entry)}
                          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] hover:border-[var(--teal)]"
                        >
                          Enter total
                        </Button>
                        <Button
                          type="button"
                          aria-label={`Remove ${scale.short}`}
                          onClick={() => removeEntry(scale.id, scale.short)}
                          className="inline-flex min-h-7 min-w-7 items-center justify-center rounded px-1 text-xs text-[var(--muted)] hover:text-[var(--rust)]"
                        >
                          ✕
                        </Button>
                      </div>
                    )}
                  </div>

                  {!readOnly && totalOpen && (
                    <div className="flex flex-wrap items-center gap-2 border-l-2 border-[var(--teal)]/45 pl-3 py-0.5">
                      <label
                        htmlFor={`outcome-total-${scale.id}`}
                        className="text-xs font-medium text-[var(--muted)]"
                      >
                        Total ({scale.min}–{scale.max}
                        {scale.unit})
                      </label>
                      <input
                        id={`outcome-total-${scale.id}`}
                        type="number"
                        min={scale.min}
                        max={scale.max}
                        step="any"
                        aria-label={`${scale.short} total score`}
                        value={totalDrafts[scale.id] ?? ''}
                        onChange={(e) => {
                          setTotalDrafts((prev) => ({ ...prev, [scale.id]: e.target.value }));
                          if (totalErrors[scale.id]) {
                            setTotalErrors((prev) => {
                              const copy = { ...prev };
                              delete copy[scale.id];
                              return copy;
                            });
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void commitTotal(scale);
                          }
                        }}
                        className={`${assessmentInputCls} ${noSpinnerCls} font-num w-24 !py-1 !text-xs tabular-nums`}
                      />
                      <Button
                        type="button"
                        onClick={() => void commitTotal(scale)}
                        className="rounded-lg bg-[var(--teal)] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[var(--teal-strong)]"
                      >
                        Save total
                      </Button>
                      {totalErr && (
                        <span role="alert" className="text-xs font-medium text-[var(--rust)]">
                          {totalErr}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Suggested chips + Other… select */}
        {!readOnly && (suggested.length > 0 || others.length > 0) && (
          <FieldRow label="Add measure">
            <div
              data-testid="outcomes-suggested-bar"
              className="flex flex-wrap items-center gap-1.5"
            >
              {suggested.map((s) => (
                <Button
                  key={s.id}
                  type="button"
                  title={s.name}
                  aria-label={`Add ${s.short} — ${s.name}`}
                  onClick={() => addScale(s)}
                  className={revealChipSmCls}
                >
                  + {s.short}
                </Button>
              ))}
              {others.length > 0 && (
                <select
                  aria-label="Other outcome measure"
                  value=""
                  onChange={(e) => {
                    const chosen = others.find((s) => s.id === e.target.value);
                    if (chosen) addScale(chosen);
                  }}
                  className={`${assessmentSelectCls} w-auto max-w-[9.5rem] !py-1 !text-xs`}
                >
                  <option value="">Other…</option>
                  {others.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.short} — {s.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </FieldRow>
        )}
      </Block>

      <QuestionnaireSheet
        open={Boolean(activeSheetScale)}
        scale={activeSheetScale}
        initialAnswers={activeSheetEntry?.answers}
        readOnly={readOnly}
        onClose={() => setActiveSheetId(null)}
        onSave={({ answers, score, subscores }) => {
          if (!activeSheetScale) return;
          upsertEntry(activeSheetScale.id, (cur) => {
            const next: OutcomeEntryV14 = { ...cur };
            if (Object.keys(answers).length > 0) {
              next.answers = answers;
              next.entered = 'items';
            } else {
              delete next.answers;
              if (next.entered === 'items') delete next.entered;
            }
            if (score !== undefined) next.score = score;
            else delete next.score;
            if (subscores && Object.keys(subscores).length > 0) next.subscores = subscores;
            else delete next.subscores;
            return next;
          });
          setActiveSheetId(null);
        }}
      />
    </div>
  );
}
