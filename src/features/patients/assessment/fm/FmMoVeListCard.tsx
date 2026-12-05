/**
 * FM Card 3 — MoVe (Movement verification before palpation; redesign 2026-12-04, §C).
 * Only rows the therapist adds appear in the table; Card 1, Objective and last-visit items are 1-tap dashed chips.
 */
import { dmy } from '@/domain/assessment/sentences/secondary';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/Button';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { fmSegmentRows } from '@/domain/fm/fmBridge';
import type { EarlierVisit } from '@/domain/fm/fmGrid';
import {
  addMoVe,
  addMoVes,
  editMoVeIdentity,
  moVeRows,
  moVeSuggestions,
  removeMoVe,
  setMoVe,
  type MoVeSuggestion,
} from '@/domain/fm/fmMoVe';
import { moVeWorkingHypothesis } from '@/domain/fm/fmMoveHypothesis';
import { suggestPlane } from '@/domain/fm/fmMovePlanes';
import { sideLetter } from '@/domain/fm/fmPatterns';
import {
  FM_PLANES,
  FM_SEGMENTS,
  PLANE_LABEL,
  readFm,
  restoreFmKeys,
  withFm,
  type FmModuleV1,
  type FmPlane,
  type FmRowSide,
  type FmSegment,
} from '@/domain/fm/fmPayload';
import { ChipButton } from '../AssessmentControls';
import { useUndoRemove } from '../AssessmentRefinements';
import { FmCardHeader } from './FmCardHeader';
import { ScoreInput } from './ScoreInput';

const SOURCE_LABELS: readonly { source: MoVeSuggestion['source']; label: string }[] = [
  { source: 'card1', label: 'From Card 1:' },
  { source: 'objective', label: 'From Objective:' },
  { source: 'lastVisit', label: 'From last visit:' },
];

const planeLabel = (p: FmPlane) => PLANE_LABEL[p] ?? p;

const QUIET_SEL =
  'h-8 max-tab:h-10 rounded-md border border-transparent bg-transparent px-1 text-label hover:border-[var(--border)] focus:border-[var(--teal)] focus:outline-none disabled:opacity-60';

/** Inline movement name editor: keeps a local draft while typing and commits on blur or Enter. */
function MoVeNameInput({
  value,
  ariaLabel,
  isPhone = false,
  onCommit,
}: {
  value: string;
  ariaLabel: string;
  isPhone?: boolean;
  onCommit: (next: string) => boolean;
}) {
  const [draft, setDraft] = useState(value);
  const cancelledRef = useRef(false);
  useEffect(() => setDraft(value), [value]);

  function commit() {
    const trimmed = draft.trim();
    if (!trimmed || trimmed === value) {
      setDraft(value);
      return;
    }
    if (!onCommit(trimmed)) setDraft(value);
  }

  return (
    <input
      type="text"
      aria-label={ariaLabel}
      value={draft}
      onChange={(e) => {
        cancelledRef.current = false;
        setDraft(e.target.value);
      }}
      onBlur={() => {
        if (cancelledRef.current) {
          cancelledRef.current = false;
          setDraft(value);
          return;
        }
        commit();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          cancelledRef.current = true;
          setDraft(value);
          e.currentTarget.blur();
        }
      }}
      className={`h-8 max-tab:h-10 w-full rounded-md border border-transparent bg-transparent px-1.5 text-label text-[var(--ink)] hover:border-[var(--border)] focus:border-[var(--teal)] focus:bg-[var(--surface)] focus:outline-none ${
        isPhone ? 'min-w-0 font-medium' : 'min-w-[120px] max-w-[260px]'
      }`}
    />
  );
}

export function FmMoVeListCard({
  payload,
  onChange,
  readOnly,
  earlier = [],
  isPhone = false,
  objectiveDate,
}: {
  objectiveDate?: string;
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  /** Passed only on session notes so last-visit MoVe chips appear there. */
  earlier?: readonly EarlierVisit[];
  /** Phone (< tab): stacked block per test so there is no horizontal scrolling at 360px. */
  isPhone?: boolean;
}) {
  const notifyRemove = useUndoRemove();
  const fm = readFm(payload);
  const rows = moVeRows(payload);
  const hypothesis = moVeWorkingHypothesis(rows);
  const suggestions = readOnly ? [] : moVeSuggestions(payload, earlier);
  const card1 = fmSegmentRows(payload);
  const card1Segs = [...new Set(card1.map((r) => r.segment))];
  const segChoices: readonly FmSegment[] = card1Segs.length ? card1Segs : FM_SEGMENTS;

  const [adding, setAdding] = useState(false);
  const addMoveRef = useRef<HTMLInputElement>(null);
  const [editError, setEditError] = useState('');
  const [draft, setDraft] = useState<{ segment: FmSegment; side: '' | FmRowSide; movement: string }>({
    segment: segChoices[0] ?? 'GE',
    side: card1[0]?.side ?? '',
    movement: '',
  });

  useEffect(() => {
    if (adding) addMoveRef.current?.focus();
  }, [adding]);

  const update = (fn: (cur: FmModuleV1 | undefined) => FmModuleV1) =>
    onChange((prev) => withFm(prev, fn(readFm(prev))));

  function submitNewTest() {
    if (!draft.movement.trim()) return;
    update((cur) =>
      addMoVe(cur, {
        segment: draft.segment,
        ...(draft.side ? { side: draft.side as FmRowSide } : {}),
        movement: draft.movement,
      })
    );
    setDraft({ ...draft, movement: '' });
    setAdding(false);
  }

  function applyIdentityEdit(
    oldKey: string,
    patch: { segment?: FmSegment; side?: FmRowSide | null; movement?: string }
  ): boolean {
    const check = editMoVeIdentity(fm, oldKey, patch);
    if (check.blocked === 'duplicate') {
      setEditError('That test is already in the list.');
      return false;
    }
    if (check.blocked === 'empty') return false;
    setEditError('');
    update((cur) => editMoVeIdentity(cur, oldKey, patch).fm);
    return true;
  }

  return (
    <section
      id="fm-card-movelist"
      data-testid="fm-card-movelist"
      className="scroll-mt-[var(--fm-anchor-mt,11rem)] space-y-3"
    >
      <FmCardHeader
        number={3}
        title="MoVe"
        hint="Test the movements you'll re-test after treatment — before palpation"
      />

      {!readOnly && suggestions.length > 0 && (
        <div className="space-y-1.5 text-xs">
          {SOURCE_LABELS.map(({ source, label }) => {
            const list = suggestions.filter((s) => s.source === source);
            if (!list.length) return null;
            return (
              <div key={source} className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-[var(--muted)]">
                  {source === 'objective' && objectiveDate
                    ? `From Objective (${dmy(objectiveDate)}):`
                    : label}
                </span>
                {source === 'lastVisit' && list.length > 1 && (
                  <Button
                    type="button"
                    onClick={() => update((cur) => addMoVes(cur, list))}
                    className="min-h-7 rounded-full border border-dashed border-[var(--teal)] px-2.5 text-xs font-semibold text-[var(--teal)] hover:bg-[var(--teal-light)]"
                  >
                    + Add all {list.length}
                  </Button>
                )}
                {list.map((s) => (
                  <ChipButton
                    key={`${s.segment}|${s.side ?? ''}|${s.movement}`}
                    selected={false}
                    dashed
                    onClick={() => update((cur) => addMoVe(cur, s))}
                  >
                    + {s.movement}
                    {s.side ? ` ${sideLetter(s.side)}` : ''}
                  </ChipButton>
                ))}
              </div>
            );
          })}
        </div>
      )}

      {rows.length === 0 ? (
        <p
          data-testid="fm-movelist-empty"
          className="rounded-lg border border-dashed border-[var(--border)] px-3 py-3 text-xs text-[var(--muted)]"
        >
          No movement tests added yet — tap a suggestion above or add a test below.
        </p>
      ) : isPhone ? (
        <ul
          aria-label="Movement verification tests"
          className="divide-y divide-[var(--border)]/60 rounded-lg border border-[var(--border)] bg-[var(--surface)]"
        >
          {rows.map((r) => {
            const suggested = !r.plane ? suggestPlane(r.segment, r.movement) : undefined;
            return (
              <li
                key={r.key}
                data-testid="fm-movelist-row"
                className="space-y-1.5 px-2.5 py-2"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  {readOnly ? (
                    <span className="text-label">
                      <b className="font-num">{r.segment}</b> {sideLetter(r.side)}
                    </span>
                  ) : (
                    <>
                      <select
                        aria-label={`${r.segment} ${r.movement} segment`}
                        value={r.segment}
                        onChange={(e) =>
                          applyIdentityEdit(r.key, { segment: e.target.value as FmSegment })
                        }
                        className="h-10 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 font-num text-label font-bold text-[var(--ink)] focus:border-[var(--teal)] focus:outline-none"
                      >
                        {FM_SEGMENTS.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label={`${r.segment} ${r.movement} side`}
                        value={r.side ?? ''}
                        onChange={(e) =>
                          applyIdentityEdit(r.key, {
                            side: (e.target.value || null) as FmRowSide | null,
                          })
                        }
                        className="h-10 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 text-label text-[var(--muted)] focus:border-[var(--teal)] focus:outline-none"
                      >
                        <option value="">—</option>
                        <option value="Right">R</option>
                        <option value="Left">L</option>
                        <option value="Bilateral">Both</option>
                      </select>
                    </>
                  )}
                  <select
                    aria-label={`${r.segment} ${r.movement} FM plane`}
                    disabled={readOnly}
                    value={r.plane ?? ''}
                    onChange={(e) =>
                      update((cur) =>
                        setMoVe(cur, r, {
                          plane: (e.target.value || null) as FmPlane | null,
                        })
                      )
                    }
                    className={`h-10 rounded-md border bg-[var(--surface)] px-2 text-xs focus:border-[var(--teal)] focus:outline-none disabled:opacity-60 ${
                      r.plane
                        ? 'border-[var(--border)] font-semibold text-[var(--ink)]'
                        : 'border-dashed border-[var(--border)] text-[var(--muted)]'
                    }`}
                  >
                    <option value="">—</option>
                    {FM_PLANES.map((p) => (
                      <option key={p} value={p}>
                        {planeLabel(p)}
                      </option>
                    ))}
                  </select>
                  {!readOnly && suggested && (
                    <ChipButton
                      selected={false}
                      dashed
                      onClick={() => update((cur) => setMoVe(cur, r, { plane: suggested }))}
                    >
                      Suggest: {planeLabel(suggested)}
                    </ChipButton>
                  )}
                  {!readOnly && (
                    <Button
                      type="button"
                      aria-label={`Remove ${r.segment} ${r.movement}`}
                      onClick={() => {
                        const before = fm;
                        update((cur) => removeMoVe(cur, r.key));
                        notifyRemove(`${r.segment} ${r.movement}`, () =>
                          onChange((prev) =>
                            withFm(prev, restoreFmKeys(readFm(prev), before, ['moVe']))
                          )
                        );
                      }}
                      className="ml-auto min-h-10 min-w-10 text-xs text-[var(--muted)]/75 hover:text-[var(--rust)]"
                    >
                      ✕
                    </Button>
                  )}
                </div>
                <div>
                  {readOnly ? (
                    <span className="block text-label font-medium text-[var(--ink)]">
                      {r.movement}
                    </span>
                  ) : (
                    <MoVeNameInput
                      value={r.movement}
                      ariaLabel={`${r.segment} ${r.movement} name`}
                      isPhone
                      onCommit={(movement) => applyIdentityEdit(r.key, { movement })}
                    />
                  )}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-hint font-semibold text-[var(--muted)]">
                    Pain before
                  </span>
                  <ScoreInput
                    label={`${r.segment} ${r.movement} pre pain`}
                    disabled={readOnly}
                    value={r.pre}
                    bare
                    onValue={(v) => update((cur) => setMoVe(cur, r, { pre: v }))}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="max-w-[720px] overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="w-full min-w-[600px] table-fixed border-collapse text-label">
            <colgroup>
              <col className="w-[136px]" />
              <col />
              <col className="w-[152px]" />
              <col className="w-[140px]" />
              <col className="w-[48px]" />
            </colgroup>
            <thead>
              <tr className="bg-[var(--paper)] text-left text-hint uppercase tracking-wide text-[var(--muted)]">
                {['Segment', 'Movement / test', 'FM plane', 'Pain before (0–10)', ''].map((h, i) => (
                  <th
                    key={i}
                    className="whitespace-nowrap border-b border-[var(--border)] px-2.5 py-1.5 font-semibold"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const suggested = !r.plane ? suggestPlane(r.segment, r.movement) : undefined;
                return (
                  <tr
                    key={r.key}
                    data-testid="fm-movelist-row"
                    className="border-b border-[var(--border)]/60 last:border-b-0"
                  >
                    <td className="whitespace-nowrap px-2.5 py-2">
                      {readOnly ? (
                        <>
                          <b className="font-num">{r.segment}</b> {sideLetter(r.side)}
                        </>
                      ) : (
                        <span className="inline-flex items-center gap-0.5">
                          <select
                            aria-label={`${r.segment} ${r.movement} segment`}
                            value={r.segment}
                            onChange={(e) =>
                              applyIdentityEdit(r.key, { segment: e.target.value as FmSegment })
                            }
                            className={`${QUIET_SEL} font-num font-bold text-[var(--ink)]`}
                          >
                            {FM_SEGMENTS.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                          <select
                            aria-label={`${r.segment} ${r.movement} side`}
                            value={r.side ?? ''}
                            onChange={(e) =>
                              applyIdentityEdit(r.key, {
                                side: (e.target.value || null) as FmRowSide | null,
                              })
                            }
                            className={`${QUIET_SEL} text-xs text-[var(--muted)]`}
                          >
                            <option value="">—</option>
                            <option value="Right">R</option>
                            <option value="Left">L</option>
                            <option value="Bilateral">Both</option>
                          </select>
                        </span>
                      )}
                    </td>
                    <td className="px-2.5 py-2">
                      {readOnly ? (
                        r.movement
                      ) : (
                        <MoVeNameInput
                          value={r.movement}
                          ariaLabel={`${r.segment} ${r.movement} name`}
                          onCommit={(movement) => applyIdentityEdit(r.key, { movement })}
                        />
                      )}
                    </td>
                    <td className="px-2.5 py-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          aria-label={`${r.segment} ${r.movement} FM plane`}
                          disabled={readOnly}
                          value={r.plane ?? ''}
                          onChange={(e) =>
                            update((cur) =>
                              setMoVe(cur, r, {
                                plane: (e.target.value || null) as FmPlane | null,
                              })
                            )
                          }
                          className={`h-8 max-tab:h-10 rounded-md border bg-transparent px-1.5 text-xs hover:border-[var(--border)] focus:border-[var(--teal)] focus:outline-none disabled:opacity-60 ${r.plane ? 'border-transparent font-semibold text-[var(--ink)]' : 'border-dashed border-[var(--border)] text-[var(--muted)]'}`}
                        >
                          <option value="">—</option>
                          {FM_PLANES.map((p) => (
                            <option key={p} value={p}>
                              {planeLabel(p)}
                            </option>
                          ))}
                        </select>
                        {!readOnly && suggested && (
                          <ChipButton
                            selected={false}
                            dashed
                            onClick={() => update((cur) => setMoVe(cur, r, { plane: suggested }))}
                          >
                            Suggest: {planeLabel(suggested)}
                          </ChipButton>
                        )}
                      </div>
                    </td>
                    <td className="px-2.5 py-2">
                      <ScoreInput
                        label={`${r.segment} ${r.movement} pre pain`}
                        disabled={readOnly}
                        value={r.pre}
                        onValue={(v) => update((cur) => setMoVe(cur, r, { pre: v }))}
                      />
                    </td>
                    <td className="px-1">
                      {!readOnly && (
                        <Button
                          type="button"
                          aria-label={`Remove ${r.segment} ${r.movement}`}
                          onClick={() => {
                            const before = fm;
                            update((cur) => removeMoVe(cur, r.key));
                            notifyRemove(`${r.segment} ${r.movement}`, () =>
                              onChange((prev) =>
                                withFm(prev, restoreFmKeys(readFm(prev), before, ['moVe']))
                              )
                            );
                          }}
                          className="min-h-8 min-w-8 text-xs text-[var(--muted)]/75 hover:text-[var(--rust)]"
                        >
                          ✕
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {hypothesis && (
        <p
          data-testid="fm-move-hypothesis"
          className="flex max-w-[720px] flex-wrap items-center gap-x-1.5 gap-y-1 rounded-lg border border-[var(--teal)]/20 bg-[var(--teal-mist)] px-3 py-1.5 text-xs text-[var(--ink)]"
        >
          <strong className="font-semibold text-[var(--teal-strong)]">Working hypothesis</strong>
          <span aria-hidden="true" className="text-[var(--muted)]">
            ·
          </span>
          <span>{hypothesis.leads.join(' and ')}</span>
          <span aria-hidden="true" className="text-[var(--muted)]">
            ·
          </span>
          <span className="text-[var(--muted)]">Palpate first</span>
          {hypothesis.palpateFirst.map((tok, i) => (
            <span key={tok} className="inline-flex items-center">
              <span className="font-num rounded-full border border-[var(--teal)] bg-[var(--surface)] px-2 py-0.5 text-hint font-bold text-[var(--teal-strong)]">
                {tok}
              </span>
              {i < hypothesis.palpateFirst.length - 1 && (
                <span aria-hidden="true" className="sr-only">
                  ,{' '}
                </span>
              )}
            </span>
          ))}
          {hypothesis.then.length > 0 && (
            <>
              <span aria-hidden="true" className="text-[var(--muted)]">
                ·
              </span>
              <span className="text-[var(--muted)]">then {hypothesis.then.join(', ')}</span>
            </>
          )}
        </p>
      )}

      {editError && (
        <p role="status" className="text-xs font-medium text-[var(--amber-strong)]">
          {editError}
        </p>
      )}

      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Button
            type="button"
            aria-expanded={adding}
            onClick={() => setAdding((v) => !v)}
            className="min-h-8 rounded-full border border-dashed border-[var(--teal)] px-3 font-semibold text-[var(--teal)] hover:bg-[var(--teal-light)]"
          >
            + Add test
          </Button>
          {adding && (
            <span
              role="group"
              aria-label="New movement test"
              className="flex flex-wrap items-center gap-1.5"
            >
              <select
                aria-label="Test segment"
                value={draft.segment}
                onChange={(e) => setDraft({ ...draft, segment: e.target.value as FmSegment })}
                className="h-8 max-tab:h-10 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1"
              >
                {segChoices.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <select
                aria-label="Test side"
                value={draft.side}
                onChange={(e) =>
                  setDraft({ ...draft, side: e.target.value as '' | FmRowSide })
                }
                className="h-8 max-tab:h-10 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1"
              >
                <option value="">—</option>
                <option value="Right">R</option>
                <option value="Left">L</option>
                <option value="Bilateral">Both</option>
              </select>
              <input
                ref={addMoveRef}
                aria-label="Test movement"
                placeholder="e.g. Squat"
                value={draft.movement}
                onChange={(e) => setDraft({ ...draft, movement: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    submitNewTest();
                  }
                }}
                className="h-8 max-tab:h-10 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1"
              />
              <Button
                type="button"
                disabled={!draft.movement.trim()}
                onClick={submitNewTest}
                className="min-h-8 max-tab:min-h-10 rounded-lg bg-[var(--teal)] px-3 font-semibold text-white disabled:opacity-40"
              >
                Add
              </Button>
            </span>
          )}
        </div>
      )}
    </section>
  );
}
