/**
 * FM Card 5 — Movement verification (Mo/Ve) & palpatory re-check (FM plan rev 3.1, §4.5). Mo/Ve rows follow Card 1's
 * painful movements (Pre = the segment's VRS until typed; Post and the change are shown). The re-check is a short
 * list of the treated points: tapping an after-grade sets it on the grid cell itself (no second table). Response to
 * treatment is Intervention's own whole-visit field, shown in both places.
 */
import { Fragment, useState } from 'react';
import { Button } from '@/components/Button';
import type { AssessmentPayloadV14, Response3 } from '@/domain/assessment/payload';
import { setPost } from '@/domain/fm/fmGrid';
import {
  addMoVe,
  moVeChange,
  moVeRows,
  removeMoVe,
  setMoVe,
  type MoVeRow,
} from '@/domain/fm/fmMoVe';
import { fmSegmentRows } from '@/domain/fm/fmBridge';
import { sideLetter } from '@/domain/fm/fmPatterns';
import {
  FM_MOVE_PAIRS,
  PV_POST_GRADES,
  readFm,
  restoreFmKeys,
  withFm,
  type FmModuleV1,
  type FmMovePair,
  type FmSegment,
} from '@/domain/fm/fmPayload';
import { gradeTone } from '@/domain/fm/fmGrid';
import { PV_GRADE_CLS } from '../assessmentColours';
import { SegmentedChoice } from '../AssessmentControls';
import { useUndoRemove } from '../AssessmentRefinements';
import { FmCardHeader } from './FmCardHeader';
import { ScoreInput } from './ScoreInput';

const RESPONSES = [
  { key: 'Better' as const, label: 'Better', tone: 'clear' as const },
  { key: 'Same' as const, label: 'Same' },
  { key: 'Worse' as const, label: 'Worse', tone: 'concern' as const },
];

export function FmMoVeCard({
  payload,
  onChange,
  readOnly,
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
}) {
  const notifyRemove = useUndoRemove();
  const fm = readFm(payload);
  const rows = moVeRows(payload);
  const treated = (fm?.cells ?? []).filter((c) => c.treated && c.grade);
  const card1 = fmSegmentRows(payload);
  const segments = [...new Set(card1.map((r) => r.segment))];
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<{ segment: FmSegment; movement: string }>({
    segment: segments[0] ?? 'GE',
    movement: '',
  });
  const response = (payload.treatment.session?.response as Response3 | '' | undefined) || undefined;

  const update = (fn: (cur: FmModuleV1 | undefined) => FmModuleV1) =>
    onChange((prev) => withFm(prev, fn(readFm(prev))));

  function setResponse(r: Response3 | undefined) {
    onChange((prev) => {
      const cur = prev.treatment;
      if (!r) {
        if (!cur.session) return prev;
        const rest = { ...cur.session };
        delete rest.response;
        return {
          ...prev,
          treatment: { ...cur, session: Object.keys(rest).length ? rest : undefined },
        };
      }
      return { ...prev, treatment: { ...cur, session: { ...cur.session, response: r } } };
    });
  }

  const scoreInput = (row: MoVeRow, which: 'pre' | 'post') => (
    <ScoreInput
      label={`${row.segment} ${row.movement} ${which === 'pre' ? 'pre-treatment' : 'post-treatment'} pain`}
      disabled={readOnly}
      value={row[which]}
      muted={which === 'pre' && row.preSuggested}
      onValue={(v) =>
        update((cur) =>
          // Typing Post also keeps the Pre that was shown (a suggested VRS), so the print never reads "– → 3".
          setMoVe(cur, row, {
            [which]: v,
            ...(which === 'post' && row.preSuggested && row.pre !== undefined
              ? { pre: row.pre }
              : {}),
          })
        )
      }
    />
  );

  return (
    <section id="fm-card-move" data-testid="fm-card-move" className="scroll-mt-28 space-y-3">
      <FmCardHeader
        number={5}
        title="Mo/Ve & re-check"
        hint="Pain 0–10 on the movements before and after treatment"
      />

      {rows.length === 0 ? (
        <p
          data-testid="fm-move-empty"
          className="rounded-lg border border-dashed border-[var(--border)] px-3 py-3 text-xs text-[var(--muted)]"
        >
          No movements yet — record painful movements in Card 1, or add one below.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="w-full min-w-[440px] border-collapse text-label">
            <thead>
              <tr className="bg-[var(--paper)] text-left text-hint uppercase tracking-wide text-[var(--muted)]">
                {['Segment', 'Movement', 'Plane pair', 'Pre', 'Post', 'Change', ''].map((h, i) => (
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
              {rows.map((r, i) => {
                const d = moVeChange(r);
                const heading = i === 0 || rows[i - 1].pair !== r.pair;
                return (
                  <Fragment key={r.key}>
                    {heading && (rows.some((x) => x.pair) || false) && (
                      <tr data-testid="fm-move-pair-head" className="bg-[var(--paper)]">
                        <td
                          colSpan={7}
                          className="px-2.5 py-0.5 text-hint font-semibold uppercase tracking-wide text-[var(--muted)]"
                        >
                          {r.pair ?? 'No plane pair'}
                        </td>
                      </tr>
                    )}
                    <tr
                      data-testid="fm-move-row"
                      className="border-b border-[var(--border)]/60 last:border-b-0"
                    >
                      <td className="whitespace-nowrap px-2.5 py-2">
                        <b className="font-num">{r.segment}</b> {sideLetter(r.side)}
                      </td>
                      <td className="px-2.5 py-2">{r.movement}</td>
                      <td className="px-2.5 py-2">
                        <select
                          aria-label={`${r.segment} ${r.movement} plane pair`}
                          disabled={readOnly}
                          value={r.pair ?? ''}
                          onChange={(e) =>
                            update((cur) =>
                              setMoVe(cur, r, {
                                pair: (e.target.value || null) as FmMovePair | null,
                              })
                            )
                          }
                          className="h-8 rounded-md border border-[var(--border)] bg-[var(--surface)] px-1.5 text-xs"
                        >
                          <option value="">—</option>
                          {FM_MOVE_PAIRS.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2.5 py-2">{scoreInput(r, 'pre')}</td>
                      <td className="px-2.5 py-2">{scoreInput(r, 'post')}</td>
                      <td
                        data-testid="fm-move-change"
                        className={`font-num px-2.5 py-2 font-semibold tabular-nums ${d === undefined ? 'text-[var(--muted)]' : d < 0 ? 'text-[var(--moss-strong)]' : d > 0 ? 'text-[var(--rust)]' : 'text-[var(--muted)]'}`}
                      >
                        {d === undefined
                          ? '—'
                          : d > 0
                            ? `+${d}`
                            : d === 0
                              ? '0'
                              : `−${Math.abs(d)}`}
                      </td>
                      <td className="px-1">
                        {!readOnly && !r.fromCard1 && (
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
                            className="min-h-8 min-w-8 text-xs text-[var(--muted)] hover:text-[var(--rust)]"
                          >
                            ✕
                          </Button>
                        )}
                      </td>
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Button
            type="button"
            aria-expanded={adding}
            onClick={() => setAdding((v) => !v)}
            className="min-h-8 rounded-lg border border-dashed border-[var(--border)] px-3 font-semibold text-[var(--teal)]"
          >
            + Add movement
          </Button>
          {adding && (
            <span
              role="group"
              aria-label="New movement"
              className="flex flex-wrap items-center gap-1.5"
            >
              <select
                aria-label="Movement segment"
                value={draft.segment}
                onChange={(e) => setDraft({ ...draft, segment: e.target.value as FmSegment })}
                className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1"
              >
                {(segments.length ? segments : (['GE'] as FmSegment[])).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <input
                aria-label="Movement"
                placeholder="e.g. Squat"
                value={draft.movement}
                onChange={(e) => setDraft({ ...draft, movement: e.target.value })}
                className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1"
              />
              <Button
                type="button"
                disabled={!draft.movement.trim()}
                onClick={() => {
                  const side = card1.find((r) => r.segment === draft.segment)?.side;
                  update((cur) =>
                    addMoVe(cur, { segment: draft.segment, side, movement: draft.movement })
                  );
                  setDraft({ ...draft, movement: '' });
                  setAdding(false);
                }}
                className="min-h-8 rounded-lg bg-[var(--teal)] px-3 font-semibold text-white disabled:opacity-40"
              >
                Add
              </Button>
            </span>
          )}
        </div>
      )}

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-3">
          <span className="text-label font-medium text-[var(--ink)]">Palpatory re-check</span>
          <span
            data-testid="fm-recheck-count"
            className="font-num text-xs text-[var(--muted)] tabular-nums"
          >
            {treated.length} point{treated.length === 1 ? '' : 's'} treated
          </span>
        </div>
        {treated.length === 0 ? (
          <p data-testid="fm-recheck-empty" className="text-xs text-[var(--muted)]">
            Mark points treated (✓) in the grid to re-grade them here.
          </p>
        ) : (
          <ul className="flex flex-wrap gap-2" aria-label="Treated points">
            {treated.map((c) => (
              <li
                key={`${c.segment}${c.side}${c.plane}`}
                data-testid="fm-recheck-item"
                className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-label"
              >
                <span>
                  <b className="font-num">{c.segment}</b> {sideLetter(c.side)} {c.plane}
                </span>
                <span
                  className={`font-num rounded px-1.5 py-0.5 text-xs font-semibold ${PV_GRADE_CLS[gradeTone(c.grade)]}`}
                  title="Before treatment"
                >
                  {c.grade}
                </span>
                <span aria-hidden="true" className="text-[var(--muted)]">
                  →
                </span>
                <span
                  role="group"
                  aria-label={`After treatment ${c.segment} ${sideLetter(c.side)} ${c.plane}`}
                  className="flex gap-[3px]"
                >
                  {PV_POST_GRADES.map((g) => (
                    <button
                      key={g}
                      type="button"
                      aria-pressed={c.post === g}
                      aria-label={`After ${g}`}
                      disabled={readOnly}
                      onClick={() => update((cur) => setPost(cur, c, c.post === g ? undefined : g))}
                      className={`font-num inline-grid h-8 w-8 place-items-center rounded-md border border-[var(--border)] text-xs font-semibold ${PV_GRADE_CLS[gradeTone(g)]} ${c.post === g ? 'ring-2 ring-[var(--teal)]' : ''} disabled:opacity-60`}
                    >
                      {g}
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <span className="text-label font-medium text-[var(--ink)]">Response to treatment</span>
        <SegmentedChoice
          ariaLabel="Response to treatment"
          disabled={readOnly}
          value={response}
          options={RESPONSES}
          onChange={setResponse}
        />
        <span className="text-xs text-[var(--muted)]">same field as in Intervention</span>
      </div>

      <textarea
        aria-label="FM notes"
        disabled={readOnly}
        rows={2}
        value={readFm(payload)?.notes ?? ''}
        onChange={(e) =>
          update((cur) => {
            const { notes: _n, ...rest } = cur ?? { version: '1.0' as const };
            void _n;
            return { ...rest, ...(e.target.value.trim() ? { notes: e.target.value } : {}) };
          })
        }
        placeholder="Optional notes — aftercare advice, reactions, anything to carry to the next visit"
        className="w-full max-w-[75ch] resize-y rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm disabled:opacity-60"
      />
    </section>
  );
}
