import { useState } from 'react';
import { Button } from '@/components/Button';
import { pillAccent, pillSmDanger } from '@/components/ui';
import type { OutcomeEntryV14 } from '@/domain/assessment/outcomes';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14, RegionKey } from '@/domain/assessment/payload';
import type { PinnedMeasure } from '@/domain/assessment/pins';
import type { SessionMeasureEntry } from '@/domain/sessionNote';
import { revealChipCls } from './assessment/AssessmentControls';
import { AssessmentUndoProvider } from './assessment/AssessmentRefinements';
import { OutcomeMeasuresBlock } from './assessment/OutcomeMeasuresBlock';

function parseFirstNumber(val: string | undefined): number | null {
  if (!val) return null;
  const m = /-?\d+(\.\d+)?/.exec(val);
  return m ? Number(m[0]) : null;
}

function formatDelta(current: string, last: string, unit?: string): string | null {
  const c = parseFirstNumber(current);
  const l = parseFirstNumber(last);
  if (c === null || l === null) return null;
  const diff = Math.round((c - l) * 10) / 10;
  if (diff === 0) return 'Same';
  const sign = diff > 0 ? `+${diff}` : `−${Math.abs(diff)}`;
  return `${sign}${unit ?? ''}`;
}

function inferUnit(pin: PinnedMeasure): string {
  if (pin.kind === 'rom') return pin.value.includes('cm') ? ' cm' : '°';
  if (pin.kind === 'mmt') {
    if (pin.value.includes('kg')) return ' kg';
    if (pin.value.includes('N')) return ' N';
    return '/5';
  }
  return '';
}

const FUNC_CHIPS = ['Poor', 'Fair', 'Good'] as const;
const MMT_CHIPS = ['0', '1', '2', '3', '4', '5'] as const;

export function SessionMeasuresCard({
  pins,
  previousMeasures,
  measures,
  objectiveText,
  outcomes,
  assessmentRegion,
  isProgressReview,
  readOnly,
  onChangeMeasures,
  onChangeObjective,
  onChangeOutcomes,
}: {
  pins: readonly PinnedMeasure[];
  previousMeasures?: readonly SessionMeasureEntry[];
  measures: readonly SessionMeasureEntry[];
  objectiveText: string;
  outcomes: readonly OutcomeEntryV14[];
  assessmentRegion: RegionKey | '';
  isProgressReview: boolean;
  readOnly: boolean;
  onChangeMeasures: (next: SessionMeasureEntry[]) => void;
  onChangeObjective: (next: string) => void;
  onChangeOutcomes: (next: OutcomeEntryV14[]) => void;
}) {
  const [expanded, setExpanded] = useState(
    () => isProgressReview || measures.length > 0 || objectiveText.trim().length > 0
  );
  const [showExamNote, setShowExamNote] = useState(() => objectiveText.trim().length > 0);
  const [recheckOpen, setRecheckOpen] = useState<Set<string>>(() => {
    const s = new Set<string>();
    for (const m of measures) if (m.afterValue) s.add(m.findingId ?? m.name);
    return s;
  });

  const prevByPin = new Map((previousMeasures ?? []).map((m) => [m.findingId ?? m.name, m]));
  const entryByPin = new Map(measures.map((m) => [m.findingId ?? m.name, m]));
  const isOpen = isProgressReview || expanded;
  const isKneeCase = /knee/i.test(assessmentRegion);

  function upsertMeasure(pin: PinnedMeasure, patch: Partial<SessionMeasureEntry>) {
    const unit = inferUnit(pin);
    const key = pin.id;
    const existing = entryByPin.get(key);
    const updated: SessionMeasureEntry = {
      findingId: pin.id,
      name: pin.name,
      unit: unit.trim() || undefined,
      value: existing?.value ?? '',
      ...existing,
      ...patch,
      carried: patch.carried ?? false,
    };
    const next = measures.filter((m) => (m.findingId ?? m.name) !== key);
    // Blank rows are not stored unless painful/afterValue is present
    if (updated.value.trim() || updated.afterValue?.trim() || updated.painful) {
      next.push(updated);
    }
    onChangeMeasures(next);
  }

  function lastDisplayFor(pin: PinnedMeasure): string {
    return prevByPin.get(pin.id)?.value || pin.value || '—';
  }

  function stepRom(pin: PinnedMeasure, delta: number, isAfter = false) {
    const entry = entryByPin.get(pin.id);
    const last = parseFirstNumber(lastDisplayFor(pin)) ?? 0;
    const currentStr = isAfter ? entry?.afterValue : entry?.value;
    const current = parseFirstNumber(currentStr);
    const nextVal = (current ?? last) + delta;
    const formatted = `${nextVal}°`;
    if (isAfter) {
      upsertMeasure(pin, { afterValue: formatted });
    } else {
      upsertMeasure(pin, { value: formatted });
    }
  }

  function repeatLastValues() {
    const filled: SessionMeasureEntry[] = [];
    for (const pin of pins) {
      const lastVal = prevByPin.get(pin.id)?.value || pin.value;
      if (lastVal) {
        filled.push({
          findingId: pin.id,
          name: pin.name,
          unit: inferUnit(pin).trim() || undefined,
          value: lastVal,
          carried: true,
        });
      }
    }
    onChangeMeasures(filled);
  }

  // Adapter payload for reusing Assessment's OutcomeMeasuresBlock on progress reviews
  const syntheticAssessmentPayload: AssessmentPayloadV14 = {
    ...emptyPayloadV14(),
    chiefComplaint: {
      ...emptyPayloadV14().chiefComplaint,
      anatomicalRegion: assessmentRegion,
    },
    outcomes: [...outcomes],
  };

  return (
    <section
      aria-label="O — Objective"
      className="overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--surface)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--teal-light)] bg-[var(--teal-mist)] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--teal)] text-[11px] font-bold text-white">
            O
          </span>
          <h2 className="text-sm font-semibold text-[var(--ink)]">Objective</h2>
          {isKneeCase && (
            <span className="rounded-full bg-[var(--surface)] px-2 py-0.5 text-[11px] text-[var(--muted)]">
              Knee ROM arc (ext–flex)
            </span>
          )}
        </div>
        {isOpen && pins.length > 0 && !readOnly && (
          <Button type="button" className={pillAccent} onClick={repeatLastValues}>
            Repeat last values
          </Button>
        )}
      </div>

      <div className="space-y-3 p-4">
        {!isOpen ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" className={revealChipCls} onClick={() => setExpanded(true)}>
              + Measure key signs{pins.length > 0 ? ` (${pins.length})` : ''}
            </Button>
            <Button
              type="button"
              className={revealChipCls}
              onClick={() => {
                setExpanded(true);
                setShowExamNote(true);
              }}
            >
              + Add exam note
            </Button>
          </div>
        ) : (
          <>
            {pins.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">
                No pinned measures from assessment yet. Use the exam note below for today&apos;s findings.
              </p>
            ) : (
              <div className="space-y-2.5">
                {pins.map((pin) => {
                  const entry = entryByPin.get(pin.id);
                  const lastStr = lastDisplayFor(pin);
                  const unit = inferUnit(pin);
                  const isDynamometry = pin.kind === 'mmt' && (unit === ' N' || unit === ' kg');
                  const isMmtGrade = pin.kind === 'mmt' && !isDynamometry;
                  const delta = entry?.value ? formatDelta(entry.value, lastStr, unit) : null;
                  const showAfter = recheckOpen.has(pin.id);

                  return (
                    <div
                      key={pin.id}
                      className={`rounded-lg border p-3 ${
                        entry?.carried
                          ? 'border-dashed border-[var(--teal)] bg-[var(--teal-mist)]/50'
                          : 'border-[var(--border)] bg-[var(--paper)]/60'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5 text-sm font-medium text-[var(--ink)]">
                            <span>★ {pin.name}</span>
                            {entry?.carried && (
                              <span className="rounded bg-[var(--teal-light)] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--teal-strong)]">
                                Carried
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[var(--muted)]">
                            Last: <strong className="font-num text-[var(--ink)]">{lastStr}</strong>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {pin.kind === 'rom' && (
                            <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0.5">
                              <Button
                                type="button"
                                disabled={readOnly}
                                aria-label={`Decrease ${pin.name}`}
                                onClick={() => stepRom(pin, -5)}
                                className="h-8 w-8 rounded-md bg-[var(--paper)] text-sm font-bold text-[var(--ink)] hover:bg-[var(--teal-light)]"
                              >
                                −
                              </Button>
                              <input
                                type="text"
                                aria-label={pin.name}
                                disabled={readOnly}
                                value={entry?.value ?? ''}
                                placeholder="—"
                                onChange={(e) => upsertMeasure(pin, { value: e.target.value })}
                                className="font-num w-16 border-0 bg-transparent text-center text-sm font-semibold text-[var(--ink)] focus:outline-none"
                              />
                              <Button
                                type="button"
                                disabled={readOnly}
                                aria-label={`Increase ${pin.name}`}
                                onClick={() => stepRom(pin, 5)}
                                className="h-8 w-8 rounded-md bg-[var(--paper)] text-sm font-bold text-[var(--ink)] hover:bg-[var(--teal-light)]"
                              >
                                +
                              </Button>
                            </div>
                          )}

                          {isDynamometry && (
                            <input
                              type="text"
                              inputMode="numeric"
                              aria-label={pin.name}
                              disabled={readOnly}
                              value={entry?.value ?? ''}
                              placeholder={unit.trim()}
                              onChange={(e) => upsertMeasure(pin, { value: e.target.value })}
                              className="font-num min-h-8 w-24 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-center text-sm font-semibold text-[var(--ink)]"
                            />
                          )}

                          {isMmtGrade && (
                            <div className="flex flex-wrap gap-1" role="group" aria-label={pin.name}>
                              {MMT_CHIPS.map((g) => {
                                const val = `${g}/5`;
                                const active = entry?.value === val;
                                return (
                                  <Button
                                    key={g}
                                    type="button"
                                    disabled={readOnly}
                                    aria-pressed={active}
                                    onClick={() => upsertMeasure(pin, { value: active ? '' : val })}
                                    className={`min-h-8 min-w-8 rounded-full border px-2 text-xs font-semibold ${
                                      active
                                        ? 'border-[var(--teal)] bg-[var(--teal)] text-white'
                                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                                    }`}
                                  >
                                    {g}
                                  </Button>
                                );
                              })}
                            </div>
                          )}

                          {pin.kind === 'func' && (
                            <div className="flex flex-wrap gap-1" role="group" aria-label={pin.name}>
                              {FUNC_CHIPS.map((opt) => {
                                const active = entry?.value === opt;
                                return (
                                  <Button
                                    key={opt}
                                    type="button"
                                    disabled={readOnly}
                                    aria-pressed={active}
                                    onClick={() => upsertMeasure(pin, { value: active ? '' : opt })}
                                    className={`min-h-8 rounded-full border px-2.5 text-xs font-semibold ${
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
                          )}

                          {lastStr !== '—' && !readOnly && (
                            <Button
                              type="button"
                              onClick={() => upsertMeasure(pin, { value: lastStr })}
                              className="min-h-8 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--teal)]"
                            >
                              Same
                            </Button>
                          )}

                          {delta && (
                            <span className="font-num rounded-full bg-[var(--teal-light)] px-2 py-0.5 text-[11px] font-semibold text-[var(--teal-strong)]">
                              {delta}
                            </span>
                          )}

                          <Button
                            type="button"
                            disabled={readOnly}
                            aria-pressed={Boolean(entry?.painful)}
                            onClick={() => upsertMeasure(pin, { painful: !entry?.painful })}
                            className={
                              entry?.painful
                                ? pillSmDanger
                                : 'min-h-8 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--muted)] hover:border-[var(--rust)]'
                            }
                          >
                            Painful
                          </Button>

                          {pin.kind === 'rom' && !readOnly && (
                            <Button
                              type="button"
                              onClick={() =>
                                setRecheckOpen((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(pin.id)) next.delete(pin.id);
                                  else next.add(pin.id);
                                  return next;
                                })
                              }
                              className={revealChipCls}
                            >
                              + Post-treatment
                            </Button>
                          )}
                        </div>
                      </div>

                      {showAfter && pin.kind === 'rom' && (
                        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-dashed border-[var(--border)] pt-2 text-xs">
                          <span className="font-medium text-[var(--muted)]">Post-treatment:</span>
                          <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0.5">
                            <Button
                              type="button"
                              disabled={readOnly}
                              aria-label={`Decrease post-treatment ${pin.name}`}
                              onClick={() => stepRom(pin, -5, true)}
                              className="h-8 w-8 rounded-md bg-[var(--paper)] text-sm font-bold text-[var(--ink)]"
                            >
                              −
                            </Button>
                            <input
                              type="text"
                              aria-label={`${pin.name} post-treatment`}
                              disabled={readOnly}
                              value={entry?.afterValue ?? ''}
                              placeholder="—"
                              onChange={(e) => upsertMeasure(pin, { afterValue: e.target.value })}
                              className="font-num w-16 border-0 bg-transparent text-center text-sm font-semibold text-[var(--ink)] focus:outline-none"
                            />
                            <Button
                              type="button"
                              disabled={readOnly}
                              aria-label={`Increase post-treatment ${pin.name}`}
                              onClick={() => stepRom(pin, 5, true)}
                              className="h-8 w-8 rounded-md bg-[var(--paper)] text-sm font-bold text-[var(--ink)]"
                            >
                              +
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {isProgressReview && (
              <div className="border-t border-[var(--border)] pt-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                  Outcome measures
                </p>
                <AssessmentUndoProvider>
                  <OutcomeMeasuresBlock
                    payload={syntheticAssessmentPayload}
                    readOnly={readOnly}
                    onChange={(updater) => {
                      const nextPayload = updater(syntheticAssessmentPayload);
                      onChangeOutcomes(nextPayload.outcomes ?? []);
                    }}
                  />
                </AssessmentUndoProvider>
              </div>
            )}

            {!showExamNote && !readOnly ? (
              <Button type="button" className={revealChipCls} onClick={() => setShowExamNote(true)}>
                + Add exam note
              </Button>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--muted)]">
                  Examination note (optional)
                </label>
                <textarea
                  rows={2}
                  disabled={readOnly}
                  value={objectiveText}
                  onChange={(e) => onChangeObjective(e.target.value)}
                  placeholder="Findings on examination this session…"
                  className="w-full max-w-[75ch] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)]"
                />
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
