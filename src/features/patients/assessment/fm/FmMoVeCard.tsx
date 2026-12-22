/**
 * FM Card 6 — Re-check (redesign 2026-12-04, §F). Runs tissue first, then movement:
 *  1. Palpatory re-check (treated points in Card 5 sequence order, then any other treated points).
 *  2. MoVe re-test (Card 3 rows with read-only Pre, Post 0–10 input, and Change).
 *  3. Response (Better / Same / Worse) + Overall pain after (`fm.postVrs`), read against the pain before: today's, or
 *     on a session note without one, the last recorded score and its date. On a session note Response is the note's
 *     own `sessionResponse` (passed in as `session`), never the assessment's.
 *  4. Quiet "+ Add aftercare / next-visit note" toggle (`fm.notes`).
 */
import { useState } from 'react';
import { Button } from '@/components/Button';
import type { AssessmentPayloadV14, Response3 } from '@/domain/assessment/payload';
import { gradeTone, recheckOrder, setPost } from '@/domain/fm/fmGrid';
import { dmy } from '@/domain/assessment/sentences/secondary';
import type { SessionSinceLast } from '@/domain/sessionNote';
import {
  addSymptomTest,
  moVeChange,
  moVeRows,
  painReference,
  palpationRecheckSummary,
  removeSymptomTest,
  setMoVe,
  setPostVrs,
  setSymptomTest,
  symptomTestChange,
  symptomTestSuggestions,
  type PainReference,
} from '@/domain/fm/fmMoVe';
import { sideLetter } from '@/domain/fm/fmPatterns';
import {
  cellKey,
  PLANE_LABEL,
  PV_POST_GRADES,
  readFm,
  withFm,
  type FmModuleV1,
} from '@/domain/fm/fmPayload';
import { PV_GRADE_CLS } from '../assessmentColours';
import { SegmentedChoice } from '../AssessmentControls';
import { FmCardHeader } from './FmCardHeader';
import { ScoreInput } from './ScoreInput';

const RESPONSES = [
  { key: 'Better' as const, label: 'Better', tone: 'clear' as const },
  { key: 'Same' as const, label: 'Same' },
  { key: 'Worse' as const, label: 'Worse', tone: 'concern' as const },
];

/** On a session note: the note's own response and the pain the after score is read against. */
export interface FmSessionRecheck {
  response?: Response3;
  onResponse: (r: Response3 | undefined) => void;
  painBefore?: PainReference;
  /** The note's own "Since last session" (asked in the last-treatment banner). */
  sinceLast?: SessionSinceLast | null;
  onSinceLast?: (v: SessionSinceLast | null) => void;
}

export function FmMoVeCard({
  payload,
  onChange,
  readOnly,
  session,
  isPhone = false,
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  session?: FmSessionRecheck;
  /** Phone (< tab): stacked block per MoVe re-test row so there is no horizontal scrolling at 360px. */
  isPhone?: boolean;
}) {
  const fm = readFm(payload);
  const treated = recheckOrder(fm);
  const seqPos = new Map((fm?.sequence ?? []).map((s, i) => [cellKey(s), i + 1]));
  const rows = moVeRows(payload);
  const painBefore = session
    ? session.painBefore
    : painReference(payload.chiefComplaint.painProfile?.nrs.current);
  const response = session
    ? session.response
    : (payload.treatment.session?.response as Response3 | '' | undefined) || undefined;

  const [notesOpen, setNotesOpen] = useState(false);
  const showNotes = notesOpen || Boolean(fm?.notes);
  const [customSymptomOpen, setCustomSymptomOpen] = useState(false);
  const [customSymptomText, setCustomSymptomText] = useState('');

  const palpSummary = palpationRecheckSummary(treated);
  const hasIntRow =
    (fm?.segments ?? []).some((s) => s.role === 'Int') || Boolean(fm?.symptomTests?.length);
  const symptomTests = fm?.symptomTests ?? [];
  const symptomSuggestions = hasIntRow ? symptomTestSuggestions(payload) : [];

  const update = (fn: (cur: FmModuleV1 | undefined) => FmModuleV1) =>
    onChange((prev) => withFm(prev, fn(readFm(prev))));

  function setResponse(r: Response3 | undefined) {
    if (session) {
      session.onResponse(r);
      return;
    }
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

  return (
    <section id="fm-card-move" data-testid="fm-card-move" className="scroll-mt-[var(--fm-anchor-mt,11rem)] space-y-4">
      <FmCardHeader number={6} title="Re-check" hint="Tissue first, then movement" />

      {/* 1. Palpatory re-check */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-3">
          <span className="text-label font-medium text-[var(--ink)]">Palpatory re-check</span>
          <span
            data-testid="fm-recheck-count"
            className="font-num text-xs text-[var(--muted)] tabular-nums"
          >
            {treated.length} point{treated.length === 1 ? '' : 's'} treated
          </span>
          {palpSummary.regraded > 0 && (
            <span
              data-testid="fm-recheck-summary"
              className="font-num text-xs font-medium text-[var(--moss-strong)] tabular-nums"
            >
              {palpSummary.regraded} of {palpSummary.total} re-graded · {palpSummary.eased} eased
            </span>
          )}
        </div>
        {treated.length === 0 ? (
          <p data-testid="fm-recheck-empty" className="text-xs text-[var(--muted)]">
            Mark points treated (✓) in the grid to re-grade them here.
          </p>
        ) : (
          <ul className="flex flex-wrap gap-2" aria-label="Treated points">
            {treated.map((c) => {
              const stepNum = seqPos.get(cellKey(c));
              return (
                <li
                  key={cellKey(c)}
                  data-testid="fm-recheck-item"
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-label"
                >
                  {stepNum !== undefined && (
                    <span className="font-num inline-grid h-5 w-5 place-items-center rounded-full bg-[var(--teal)] text-hint font-bold text-white">
                      {stepNum}
                    </span>
                  )}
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
                        className={`font-num inline-grid h-8 w-8 max-tab:h-10 max-tab:w-10 place-items-center rounded-md border border-[var(--border)] text-xs font-semibold ${PV_GRADE_CLS[gradeTone(g)]} ${c.post === g ? 'ring-2 ring-[var(--teal)]' : ''} disabled:opacity-60`}
                      >
                        {g}
                      </button>
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* 2. MoVe re-test */}
      <div className="space-y-1.5">
        <span className="block text-label font-medium text-[var(--ink)]">MoVe re-test</span>
        {rows.length === 0 ? (
          <p
            data-testid="fm-move-empty"
            className="rounded-lg border border-dashed border-[var(--border)] px-3 py-3 text-xs text-[var(--muted)]"
          >
            No movement tests yet — add them in Card 3 (MoVe).
          </p>
        ) : isPhone ? (
          <ul
            aria-label="MoVe re-test rows"
            className="divide-y divide-[var(--border)]/60 rounded-lg border border-[var(--border)] bg-[var(--surface)]"
          >
            {rows.map((r) => {
              const d = moVeChange(r);
              return (
                <li
                  key={r.key}
                  data-testid="fm-move-row"
                  className="space-y-1.5 px-2.5 py-2"
                >
                  <div className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
                    <span className="min-w-0 truncate">
                      <b className="font-num text-[var(--ink)]">{r.segment}</b>
                      {r.side ? ` ${sideLetter(r.side)}` : ''}
                      {r.plane ? ` · ${PLANE_LABEL[r.plane] ?? r.plane}` : ''}
                    </span>
                    <span
                      data-testid="fm-move-change"
                      className={`ml-auto shrink-0 font-num font-semibold tabular-nums ${d === undefined ? 'text-[var(--muted)]' : d < 0 ? 'text-[var(--moss-strong)]' : d > 0 ? 'text-[var(--rust)]' : 'text-[var(--muted)]'}`}
                    >
                      {d === undefined
                        ? '—'
                        : d > 0
                          ? `+${d}`
                          : d === 0
                            ? '0'
                            : `−${Math.abs(d)}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 text-label font-medium text-[var(--ink)]">
                      {r.movement}
                    </span>
                    <span className="font-num shrink-0 text-xs font-semibold tabular-nums text-[var(--muted)]">
                      {r.pre !== undefined ? `${r.pre} →` : '— →'}
                    </span>
                    <ScoreInput
                      label={`${r.segment} ${r.movement} post-treatment pain`}
                      disabled={readOnly}
                      value={r.post}
                      bare
                      onValue={(v) => update((cur) => setMoVe(cur, r, { post: v }))}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="max-w-[720px] overflow-x-auto rounded-lg border border-[var(--border)]">
            <table className="w-full min-w-[540px] table-fixed border-collapse text-label">
              <colgroup>
                <col className="w-[96px]" />
                <col />
                <col className="w-[92px]" />
                <col className="w-[76px]" />
                <col className="w-[110px]" />
                <col className="w-[86px]" />
              </colgroup>
              <thead>
                <tr className="bg-[var(--paper)] text-left text-hint uppercase tracking-wide text-[var(--muted)]">
                  {['Segment', 'Movement / test', 'Plane', 'Pre', 'Post', 'Change'].map((h, i) => (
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
                  const d = moVeChange(r);
                  return (
                    <tr
                      key={r.key}
                      data-testid="fm-move-row"
                      className="border-b border-[var(--border)]/60 last:border-b-0"
                    >
                      <td className="whitespace-nowrap px-2.5 py-2">
                        <b className="font-num">{r.segment}</b> {sideLetter(r.side)}
                      </td>
                      <td className="px-2.5 py-2">{r.movement}</td>
                      <td className="whitespace-nowrap px-2.5 py-2 text-xs text-[var(--muted)]">
                        {r.plane ? (PLANE_LABEL[r.plane] ?? r.plane) : '—'}
                      </td>
                      <td className="font-num px-2.5 py-2 tabular-nums text-[var(--muted)]">
                        {r.pre !== undefined ? `${r.pre}/10` : '—'}
                      </td>
                      <td className="px-2.5 py-2">
                        <ScoreInput
                          label={`${r.segment} ${r.movement} post-treatment pain`}
                          disabled={readOnly}
                          value={r.post}
                          onValue={(v) => update((cur) => setMoVe(cur, r, { post: v }))}
                        />
                      </td>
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
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 2b. Within-session symptom tests (0–10) — shown when the note has an Int row */}
      {hasIntRow && (
        <div data-testid="fm-symptom-tests" className="space-y-2">
          <div className="flex flex-wrap items-center gap-x-2">
            <span className="text-label font-medium text-[var(--ink)]">Symptom tests (0–10)</span>
            <span className="text-xs text-[var(--muted)]">Before and after treatment today</span>
          </div>

          {symptomTests.length > 0 && (
            <ul
              aria-label="Within-session symptom tests"
              className="divide-y divide-[var(--border)]/60 rounded-lg border border-[var(--border)] bg-[var(--surface)]"
            >
              {symptomTests.map((s) => {
                const d = symptomTestChange(s);
                return (
                  <li
                    key={s.label}
                    data-testid="fm-symptom-test-row"
                    className="flex flex-wrap items-center gap-2 px-2.5 py-2 text-label"
                  >
                    <span className="min-w-0 flex-1 font-medium text-[var(--ink)]">{s.label}</span>
                    <div className="flex items-center gap-1.5">
                      <ScoreInput
                        label={`${s.label} before`}
                        disabled={readOnly}
                        value={s.pre}
                        bare
                        onValue={(v) => update((cur) => setSymptomTest(cur, s.label, { pre: v }))}
                      />
                      <span aria-hidden="true" className="text-xs text-[var(--muted)]">
                        →
                      </span>
                      <ScoreInput
                        label={`${s.label} after`}
                        disabled={readOnly}
                        value={s.post}
                        bare
                        onValue={(v) => update((cur) => setSymptomTest(cur, s.label, { post: v }))}
                      />
                      <span
                        data-testid="fm-symptom-test-change"
                        className={`font-num min-w-[2.25rem] text-right text-xs font-semibold tabular-nums ${
                          d === undefined
                            ? 'text-[var(--muted)]'
                            : d < 0
                              ? 'text-[var(--moss-strong)]'
                              : d > 0
                                ? 'text-[var(--rust)]'
                                : 'text-[var(--muted)]'
                        }`}
                      >
                        {d === undefined
                          ? '—'
                          : d > 0
                            ? `+${d}`
                            : d === 0
                              ? '0'
                              : `−${Math.abs(d)}`}
                      </span>
                      {!readOnly && (
                        <Button
                          type="button"
                          aria-label={`Remove ${s.label}`}
                          onClick={() => update((cur) => removeSymptomTest(cur, s.label))}
                          className="ml-0.5 text-xs text-[var(--muted)] hover:text-[var(--rust)]"
                        >
                          ×
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {!readOnly && (
            <div className="flex flex-wrap items-center gap-1.5">
              {symptomSuggestions.map((label) => (
                <Button
                  key={label}
                  type="button"
                  onClick={() => update((cur) => addSymptomTest(cur, label))}
                  className="min-h-8 rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--teal)] hover:text-[var(--teal)]"
                >
                  + {label}
                </Button>
              ))}
              {!customSymptomOpen ? (
                <Button
                  type="button"
                  onClick={() => setCustomSymptomOpen(true)}
                  className="min-h-8 rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--teal)]"
                >
                  + Type
                </Button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    aria-label="Custom symptom test"
                    value={customSymptomText}
                    onChange={(e) => setCustomSymptomText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && customSymptomText.trim()) {
                        e.preventDefault();
                        update((cur) => addSymptomTest(cur, customSymptomText));
                        setCustomSymptomText('');
                        setCustomSymptomOpen(false);
                      }
                    }}
                    placeholder="e.g. Deep breath"
                    className="min-h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--ink)]"
                  />
                  <Button
                    type="button"
                    disabled={!customSymptomText.trim()}
                    onClick={() => {
                      update((cur) => addSymptomTest(cur, customSymptomText));
                      setCustomSymptomText('');
                      setCustomSymptomOpen(false);
                    }}
                    className="min-h-8 rounded-full bg-[var(--teal)] px-3 text-xs font-semibold text-white disabled:opacity-40"
                  >
                    Add
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 3. Response + Overall pain after (aligned footer row) */}
      <div
        data-testid="fm-recheck-footer"
        className="flex flex-wrap items-center gap-x-4 gap-y-2.5 pt-1"
      >
        <div className="inline-flex flex-wrap items-center gap-2">
          <span className="text-label font-semibold text-[var(--ink)]">Response</span>
          <SegmentedChoice
            ariaLabel="Response to treatment"
            disabled={readOnly}
            value={response}
            options={RESPONSES}
            onChange={setResponse}
          />
        </div>
        <span
          aria-hidden="true"
          className="hidden h-[22px] w-px bg-[var(--border)] sm:inline-block"
        />
        <div className="inline-flex flex-wrap items-center gap-2">
          <span className="text-label font-semibold text-[var(--ink)]">Overall pain after</span>
          <ScoreInput
            label="Overall pain after"
            disabled={readOnly}
            value={fm?.postVrs}
            onValue={(v) => update((cur) => setPostVrs(cur, v))}
          />
          {painBefore && (
            <span data-testid="fm-pain-before" className="text-xs text-[var(--muted)]">
              {painBefore.date
                ? `last recorded ${painBefore.value}/10 on ${dmy(painBefore.date)}`
                : `was ${painBefore.value}/10 before treatment today`}
            </span>
          )}
        </div>
        {!showNotes && !readOnly && (
          <Button
            type="button"
            onClick={() => setNotesOpen(true)}
            className="ml-auto text-xs font-medium text-[var(--muted)] hover:text-[var(--teal)]"
          >
            + Add aftercare / next-visit note
          </Button>
        )}
      </div>

      {/* 4. Quiet notes panel (opened from the footer button above) */}
      {showNotes && (
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--muted)]">
              Aftercare / next-visit note
            </span>
            {!readOnly && !fm?.notes && (
              <Button
                type="button"
                onClick={() => setNotesOpen(false)}
                className="text-xs text-[var(--muted)] hover:text-[var(--ink)]"
              >
                Hide
              </Button>
            )}
          </div>
          <textarea
            aria-label="FM notes"
            disabled={readOnly}
            rows={2}
            value={fm?.notes ?? ''}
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
        </div>
      )}
    </section>
  );
}
