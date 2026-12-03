/**
 * FM Card 4 — Hypothesis & sequence (FM plan rev 3.1, §4.4). The banner and the detected patterns are derived from
 * the grades BEFORE treatment. Sequences and antagonist pairs are offered together; the densest one (grades added up) is
 * only SUGGESTED, never applied for the therapist. Tapping a pattern adds its points to the sequence. The sequence only keeps the order; ✓ on a step is the grid cell's own tick (disabled until graded).
 */
import { useState } from 'react';
import { Button } from '@/components/Button';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { fmSegmentRows } from '@/domain/fm/fmBridge';
import {
  FM_PLANES,
  FM_SEGMENTS,
  cellKey,
  readFm,
  restoreFmKeys,
  withFm,
  type FmModuleV1,
  type FmPlane,
  type FmSegment,
  type FmSide,
} from '@/domain/fm/fmPayload';
import { toggleTreated, type EarlierVisit } from '@/domain/fm/fmGrid';
import {
  detectPairs,
  detectPatterns,
  hypothesisLabel,
  hypothesisReason,
  sequenceOnOneSegment,
  sideLetter,
  strongestCandidate,
  topFindings,
} from '@/domain/fm/fmPatterns';
import {
  REASONING_TAGS,
  addPattern,
  addToSequence,
  applyTopFindings,
  clearSequence,
  moveInSequence,
  removeFromSequence,
  removePattern,
  setReasoning,
  sortSequenceByGrade,
} from '@/domain/fm/fmSequence';
import { ChipButton } from '../AssessmentControls';
import { useUndoRemove } from '../AssessmentRefinements';
import { FmCardHeader } from './FmCardHeader';

export function FmSequenceCard({
  payload,
  onChange,
  readOnly,
  earlier = [],
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  /** Earlier visits of the episode (read from earlier notes); the last hypothesis is shown for continuity. */
  earlier?: readonly EarlierVisit[];
}) {
  const notifyRemove = useUndoRemove();
  const fm = readFm(payload);
  const cells = fm?.cells ?? [];
  const byKey = new Map(cells.map((c) => [cellKey(c), c]));
  const seq = fm?.sequence ?? [];
  const patterns = detectPatterns(cells);
  const pairs = detectPairs(cells);
  // Patterns and antagonist pairs are offered together; the densest one (grades added up) is the suggestion.
  const candidates = [
    ...patterns.map((p) => ({
      key: `${p.plane}|${p.side}`,
      text: p.text,
      segments: p.segments,
      bothOn: [] as string[],
      points: p.points,
      score: p.score,
    })),
    ...pairs.map((p) => ({
      key: `pair|${p.planes.join('')}|${p.side}`,
      text: p.text,
      segments: p.segments,
      bothOn: p.bothOn as string[],
      points: p.points,
      score: p.score,
    })),
  ];
  const best = strongestCandidate(candidates);
  const lastVisit = [...earlier].reverse().find((v) => v.fm.sequence?.length);
  const lastLabel = lastVisit
    ? [hypothesisLabel(lastVisit.fm.sequence), lastVisit.fm.direction].filter(Boolean).join(' · ')
    : '';
  const label = hypothesisLabel(seq);
  const oneSeg = sequenceOnOneSegment(seq);
  const canTop = topFindings(cells).length > 0;
  const treatedN = seq.filter((p) => byKey.get(cellKey(p))?.treated).length;
  const [adding, setAdding] = useState(false);
  // A new point starts at the patient's first Primary segment and side (a midline or unset side starts at Right).
  const firstRow = fmSegmentRows(payload).find((r) => r.role === 'SiPa');
  const [pick, setPick] = useState<{ segment: FmSegment; side: FmSide; plane: FmPlane }>({
    segment: firstRow?.segment ?? 'GE',
    side: firstRow?.side === 'Left' ? 'Left' : 'Right',
    plane: 'La',
  });
  const dashedBtn =
    'min-h-8 rounded-full border border-dashed border-[var(--teal)] px-3 text-xs font-semibold text-[var(--teal)] hover:bg-[var(--teal-light)] disabled:opacity-40';

  const update = (fn: (cur: FmModuleV1 | undefined) => FmModuleV1) =>
    onChange((prev) => withFm(prev, fn(readFm(prev))));

  return (
    <section
      id="fm-card-sequence"
      data-testid="fm-card-sequence"
      className="scroll-mt-28 space-y-3"
    >
      <FmCardHeader number={4} title="Hypothesis & sequence" hint="Treated in numerical order" />

      <div
        data-testid="fm-hypothesis"
        className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-[var(--teal-light)] px-3 py-2"
      >
        {label ? (
          <>
            <b className="font-display text-base text-[var(--teal-strong)]">{label}</b>
            <span className="text-xs text-[var(--muted)]">
              from the planned sequence and the grades before treatment ·{' '}
              <span className="font-num">{hypothesisReason(seq, cells)}</span>
            </span>
          </>
        ) : best ? (
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--ink)]">
            Suggested: <b>{best.text}</b> ·{' '}
            <span className="font-num">{best.segments.join(', ')}</span>
            {!readOnly && (
              <Button
                type="button"
                onClick={() => update((cur) => addToSequence(cur, best.points))}
                className="min-h-8 rounded-full border border-[var(--teal)] px-3 text-xs font-semibold text-[var(--teal)] hover:bg-[var(--surface)]"
              >
                Use it
              </Button>
            )}
            {candidates.length > 1 && (
              <span className="text-xs text-[var(--muted)]">
                {candidates.length - 1} more below
              </span>
            )}
          </span>
        ) : (
          <span className="text-sm text-[var(--muted)]">
            Grade points in the grid to see a pattern (2 or more segments graded 2 or higher on one
            plane and side).
          </span>
        )}
        <span
          role="group"
          aria-label="Chain direction"
          className="ml-auto flex items-center gap-1 text-xs"
        >
          <span className="text-[var(--muted)]">A / D</span>
          {(['Ascending', 'Descending'] as const).map((d) => (
            <button
              key={d}
              type="button"
              disabled={readOnly}
              aria-pressed={fm?.direction === d}
              onClick={() =>
                update((cur) => {
                  const { direction: _d, ...rest } = cur ?? { version: '1.0' as const };
                  void _d;
                  return fm?.direction === d ? rest : { ...rest, direction: d };
                })
              }
              className={`min-h-8 rounded-full border px-2.5 font-semibold disabled:opacity-60 ${fm?.direction === d ? 'border-[var(--teal)] bg-[var(--teal)] text-white' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'}`}
            >
              {d}
            </button>
          ))}
        </span>
      </div>

      <div
        role="group"
        aria-label="Detected patterns"
        className="flex flex-wrap items-center gap-1.5 text-xs"
      >
        <span className="font-semibold text-[var(--muted)]">Detected patterns:</span>
        {candidates.length === 0 && <span className="text-[var(--muted)]">none yet</span>}
        {candidates.map((p) => {
          const added = p.points.every((pt) => seq.some((s) => cellKey(s) === cellKey(pt)));
          return (
            <button
              key={p.key}
              type="button"
              disabled={readOnly}
              aria-pressed={added}
              title={
                added
                  ? 'In the sequence — tap to take its points out'
                  : 'Add its points to the sequence'
              }
              onClick={() => {
                if (!added) {
                  update((cur) => addPattern(cur, p));
                  return;
                }
                const before = fm;
                update((cur) => removePattern(cur, p));
                notifyRemove(`${p.text} from the sequence`, () =>
                  onChange((prev) =>
                    withFm(prev, restoreFmKeys(readFm(prev), before, ['sequence']))
                  )
                );
              }}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-label ${
                added
                  ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
                  : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--teal)]'
              }`}
            >
              {added ? '✓' : '+'} {p.text} ·{' '}
              <span className="font-num">{p.segments.join(', ')}</span>
              {p.bothOn.length > 0 && (
                <span className="text-xs text-[var(--muted)]">· both on {p.bothOn.join(', ')}</span>
              )}
            </button>
          );
        })}
      </div>

      {lastVisit && lastLabel && (
        <p data-testid="fm-last-hypothesis" className="text-xs text-[var(--muted)]">
          Last visit ({lastVisit.date}): <b className="text-[var(--ink)]">{lastLabel}</b>
        </p>
      )}

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-label font-medium text-[var(--ink)]">Treatment sequence</span>
          <span
            data-testid="fm-seq-count"
            className="font-num text-xs text-[var(--muted)] tabular-nums"
          >
            {seq.length} point{seq.length === 1 ? '' : 's'} planned
            {treatedN ? ` · ${treatedN} treated` : ''}
          </span>
          {!readOnly && seq.length > 1 && (
            <Button
              type="button"
              title="Densest first (grade before treatment); ungraded last"
              onClick={() => update((cur) => sortSequenceByGrade(cur))}
              className="text-xs font-semibold text-[var(--teal)] hover:underline"
            >
              Sort by grade
            </Button>
          )}
          {!readOnly && seq.length > 0 && (
            <Button
              type="button"
              onClick={() => {
                const before = fm;
                update((cur) => clearSequence(cur));
                notifyRemove(
                  'the planned sequence',
                  () =>
                    onChange((prev) =>
                      withFm(prev, restoreFmKeys(readFm(prev), before, ['sequence']))
                    ),
                  'Cleared'
                );
              }}
              className="text-xs font-semibold text-[var(--muted)] hover:text-[var(--rust)] hover:underline"
            >
              Clear
            </Button>
          )}
        </div>
        {oneSeg && (
          <p role="status" className="text-xs text-[var(--muted)]">
            All planned points are on {oneSeg}. Consider points along the sequence.
          </p>
        )}
        <ol className="flex flex-wrap gap-1.5" aria-label="Treatment sequence">
          {seq.map((p, i) => {
            const cell = byKey.get(cellKey(p));
            const graded = Boolean(cell?.grade);
            const treated = Boolean(cell?.treated);
            return (
              <li
                key={cellKey(p)}
                data-testid="fm-seq-step"
                className={`inline-flex items-center gap-1.5 rounded-lg border bg-[var(--surface)] py-1 pl-1 pr-1.5 text-label ${treated ? 'border-[var(--teal)]' : 'border-[var(--border)]'}`}
              >
                <span
                  className={`font-num inline-grid h-5 w-5 place-items-center rounded-full text-hint font-bold ${treated ? 'bg-[var(--teal)] text-white' : 'bg-[var(--paper)]'}`}
                >
                  {i + 1}
                </span>
                <b className="font-num">{p.segment}</b> {sideLetter(p.side)} · {p.plane}
                {graded ? (
                  <span
                    title="Grade before treatment"
                    className="font-num rounded bg-[var(--paper)] px-1 text-hint font-semibold tabular-nums"
                  >
                    {cell?.grade}
                  </span>
                ) : (
                  <a
                    href="#fm-card-grid"
                    title="Not graded yet — go to the grid"
                    className="rounded border border-dashed border-[var(--amber)] px-1 text-hint font-semibold text-[var(--amber-strong)]"
                  >
                    not graded
                  </a>
                )}
                <button
                  type="button"
                  aria-pressed={treated}
                  aria-label={`Treated ${p.segment} ${sideLetter(p.side)} ${p.plane}`}
                  disabled={readOnly || !graded}
                  title={
                    !cell
                      ? 'Not in the grid yet'
                      : !graded
                        ? 'Grade this point in the grid first'
                        : treated
                          ? 'Treated — tap to undo'
                          : 'Mark treated'
                  }
                  onClick={() => update((cur) => toggleTreated(cur, p))}
                  className={`grid h-7 min-w-7 place-items-center rounded-md border font-extrabold ${treated ? 'border-[var(--teal)] bg-[var(--teal)] text-white' : 'border-[var(--border)] text-[var(--muted)]'} disabled:opacity-40`}
                >
                  ✓
                </button>
                {!readOnly && (
                  <span className="flex items-center">
                    <button
                      type="button"
                      aria-label={`Move ${p.segment} ${p.plane} earlier`}
                      disabled={i === 0}
                      onClick={() => update((cur) => moveInSequence(cur, i, -1))}
                      className="grid h-7 min-w-7 place-items-center text-[var(--muted)] disabled:opacity-30"
                    >
                      ‹
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${p.segment} ${p.plane} later`}
                      disabled={i === seq.length - 1}
                      onClick={() => update((cur) => moveInSequence(cur, i, 1))}
                      className="grid h-7 min-w-7 place-items-center text-[var(--muted)] disabled:opacity-30"
                    >
                      ›
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${p.segment} ${p.plane} from the sequence`}
                      onClick={() => {
                        const before = fm;
                        update((cur) => removeFromSequence(cur, i));
                        notifyRemove(`${p.segment} ${p.plane} from the sequence`, () =>
                          onChange((prev) =>
                            withFm(prev, restoreFmKeys(readFm(prev), before, ['sequence']))
                          )
                        );
                      }}
                      className="ml-1.5 grid h-7 min-w-7 place-items-center border-l border-[var(--border)] pl-1 text-[var(--muted)] hover:text-[var(--rust)]"
                    >
                      ✕
                    </button>
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              disabled={!canTop}
              title="Add the highest graded findings from the grid (needs a point graded 2 or higher)"
              onClick={() => update((cur) => applyTopFindings(cur))}
              className={dashedBtn}
            >
              Apply top findings
            </Button>
            <Button
              type="button"
              aria-expanded={adding}
              onClick={() => setAdding((v) => !v)}
              className={dashedBtn}
            >
              + Add point
            </Button>
            {adding && (
              <span
                role="group"
                aria-label="New point"
                className="flex flex-wrap items-center gap-1.5"
              >
                <select
                  aria-label="Segment"
                  value={pick.segment}
                  onChange={(e) => setPick({ ...pick, segment: e.target.value as FmSegment })}
                  className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs"
                >
                  {FM_SEGMENTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Side"
                  value={pick.side}
                  onChange={(e) => setPick({ ...pick, side: e.target.value as FmSide })}
                  className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs"
                >
                  <option value="Right">R</option>
                  <option value="Left">L</option>
                </select>
                <select
                  aria-label="Plane"
                  value={pick.plane}
                  onChange={(e) => setPick({ ...pick, plane: e.target.value as FmPlane })}
                  className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs"
                >
                  {FM_PLANES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  onClick={() => {
                    update((cur) => addToSequence(cur, [pick]));
                    setAdding(false);
                  }}
                  className="min-h-8 rounded-lg bg-[var(--teal)] px-3 text-xs font-semibold text-white"
                >
                  Add
                </Button>
              </span>
            )}
          </div>
        )}
      </div>

      <details
        className="rounded-lg border border-[var(--border)] px-3 py-2"
        open={Boolean(fm?.reasoning)}
      >
        <summary className="cursor-pointer text-label font-medium text-[var(--ink)]">
          Clinical reasoning &amp; context (optional)
        </summary>
        <div className="mt-2 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-[var(--muted)]">Quick tags:</span>
            {REASONING_TAGS.map((tag) => {
              const on = Boolean(fm?.reasoning?.tags?.includes(tag));
              return (
                <ChipButton
                  key={tag}
                  selected={on}
                  disabled={readOnly}
                  onClick={() =>
                    update((cur) => {
                      const tags = cur?.reasoning?.tags ?? [];
                      return setReasoning(cur, {
                        tags: on ? tags.filter((t) => t !== tag) : [...tags, tag],
                      });
                    })
                  }
                >
                  {tag}
                </ChipButton>
              );
            })}
          </div>
          <textarea
            aria-label="Clinical reasoning"
            disabled={readOnly}
            rows={2}
            value={fm?.reasoning?.text ?? ''}
            onChange={(e) => update((cur) => setReasoning(cur, { text: e.target.value }))}
            placeholder="e.g. chronic ankle sprain causing ascending tension along the lateral line to the knee"
            className="w-full max-w-[75ch] resize-y rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
          />
        </div>
      </details>
    </section>
  );
}
