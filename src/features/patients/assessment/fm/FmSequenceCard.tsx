/**
 * FM Card 5 — Hypothesis & sequence (redesign 2026-12-04, §E). Compact, scannable layout:
 *  - Line 1: derived hypothesis label + Last visit beneath; Direction (Ascending / Descending) on the right.
 *  - Patterns row: detected sequences and antagonist pairs (no duplicate Suggested banner).
 *  - Treat in order: numbered steps with ✓ (Undo on untick), ungraded outlined dashed amber, fainter ‹ › ✕.
 *  - When empty: "Use treated from Grid (N)" if points are ticked in Grid; "Apply top findings" only when no patterns exist.
 *  - "+ Add point" lists graded grid points first as 1-tap chips; "+ Reasoning note" replaces the <details> box.
 */
import { useState } from 'react';
import { Button } from '@/components/Button';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { dmy } from '@/domain/assessment/sentences/secondary';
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
import { restoreCells, toggleTreated, type EarlierVisit } from '@/domain/fm/fmGrid';
import {
  detectPairs,
  detectPatterns,
  hypothesisLabel,
  sequenceOnOneSegment,
  sideLetter,
  topFindings,
} from '@/domain/fm/fmPatterns';
import {
  REASONING_TAGS,
  addPattern,
  addToSequence,
  applyTopFindings,
  applyTreatedFromGrid,
  clearSequence,
  moveInSequence,
  removeFromSequence,
  removePattern,
  setReasoning,
  sortSequenceByGrade,
  treatedFromGrid,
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
  const candidates = [
    ...patterns.map((p) => ({
      key: `${p.plane}|${p.side}`,
      text: p.text,
      segments: p.segments,
      bothOn: [] as string[],
      points: p.points,
    })),
    ...pairs.map((p) => ({
      key: `pair|${p.planes.join('')}|${p.side}`,
      text: p.text,
      segments: p.segments,
      bothOn: p.bothOn as string[],
      points: p.points,
    })),
  ];
  const lastVisit = [...earlier].reverse().find((v) => v.fm.sequence?.length);
  const lastLabel = lastVisit
    ? [hypothesisLabel(lastVisit.fm.sequence), lastVisit.fm.direction].filter(Boolean).join(' · ')
    : '';
  const label = hypothesisLabel(seq);
  const oneSeg = sequenceOnOneSegment(seq);
  const canTop = topFindings(cells).length > 0;
  const gridTreated = treatedFromGrid(cells);
  const treatedN = seq.filter((p) => byKey.get(cellKey(p))?.treated).length;

  const [adding, setAdding] = useState(false);
  const [showOtherPick, setShowOtherPick] = useState(false);
  const [reasoningOpen, setReasoningOpen] = useState(false);
  const showReasoning = reasoningOpen || Boolean(fm?.reasoning);

  const firstRow = fmSegmentRows(payload).find((r) => r.role === 'SiPa');
  const [pick, setPick] = useState<{ segment: FmSegment; side: FmSide; plane: FmPlane }>({
    segment: firstRow?.segment ?? 'GE',
    side: firstRow?.side === 'Left' ? 'Left' : 'Right',
    plane: 'La',
  });

  const gradedUnplanned = cells.filter(
    (c) => c.grade && !seq.some((s) => cellKey(s) === cellKey(c))
  );

  const dashedBtn =
    'min-h-8 rounded-full border border-dashed border-[var(--teal)] px-3 text-xs font-semibold text-[var(--teal)] hover:bg-[var(--teal-light)] disabled:opacity-40';

  const update = (fn: (cur: FmModuleV1 | undefined) => FmModuleV1) =>
    onChange((prev) => withFm(prev, fn(readFm(prev))));

  return (
    <section
      id="fm-card-sequence"
      data-testid="fm-card-sequence"
      className="scroll-mt-[var(--fm-anchor-mt,11rem)] space-y-3"
    >
      <FmCardHeader number={5} title="Hypothesis & sequence" hint="Treated in numerical order" />

      <div
        data-testid="fm-hypothesis"
        className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg bg-[var(--teal-light)] px-3 py-2"
      >
        <div className="min-w-0">
          {label ? (
            <b className="font-display block text-base text-[var(--teal-strong)]">{label}</b>
          ) : (
            <span className="block text-sm text-[var(--muted)]">
              {candidates.length > 0
                ? 'Choose a pattern below to set the hypothesis'
                : 'Grade points in the grid to detect a pattern'}
            </span>
          )}
          {lastVisit && lastLabel && (
            <span
              data-testid="fm-last-hypothesis"
              className="block text-xs text-[var(--muted)]"
            >
              Last visit ({dmy(lastVisit.date)}): <b className="text-[var(--ink)]">{lastLabel}</b>
            </span>
          )}
        </div>

        <span
          role="group"
          aria-label="Direction"
          className="ml-auto flex items-center gap-1 text-xs"
        >
          <span className="font-medium text-[var(--muted)]">Direction</span>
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
        <span className="font-semibold text-[var(--muted)]">Patterns:</span>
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
              className={`inline-block min-h-8 max-w-full rounded-2xl border px-3 py-1 text-left text-label leading-snug ${
                added
                  ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
                  : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--teal)]'
              }`}
            >
              {added ? '✓' : '+'} {p.text} ·{' '}
              <span className="font-num">{p.segments.join(', ')}</span>
              {p.bothOn.length > 0 && (
                <>
                  {' '}
                  <span className="text-xs text-[var(--muted)]">
                    · both on {p.bothOn.join(', ')}
                  </span>
                </>
              )}
            </button>
          );
        })}
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-label font-medium text-[var(--ink)]">Treat in order</span>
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
                title={graded ? undefined : 'Not graded yet — grade it in the grid'}
                className={`inline-flex items-center gap-1.5 rounded-lg border bg-[var(--surface)] py-1 pl-1 pr-1.5 text-label ${
                  !graded
                    ? 'border-dashed border-[var(--amber)]'
                    : treated
                      ? 'border-[var(--teal)]'
                      : 'border-[var(--border)]'
                }`}
              >
                <span
                  className={`font-num inline-grid h-5 w-5 place-items-center rounded-full text-hint font-bold ${treated ? 'bg-[var(--teal)] text-white' : 'bg-[var(--paper)]'}`}
                >
                  {i + 1}
                </span>
                {graded ? (
                  <span>
                    <b className="font-num">{p.segment}</b> {sideLetter(p.side)} · {p.plane}
                    {treated && cell?.post && (
                      <span
                        data-testid="fm-seq-post"
                        className="font-num ml-1.5 text-xs font-semibold text-[var(--teal-strong)]"
                      >
                        {cell.grade} → {cell.post}
                      </span>
                    )}
                  </span>
                ) : (
                  <a
                    href="#fm-card-grid"
                    title="Not graded yet — grade it in the grid"
                    className="hover:underline"
                  >
                    <b className="font-num">{p.segment}</b> {sideLetter(p.side)} · {p.plane}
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
                        ? 'Not graded yet — grade it in the grid'
                        : treated
                          ? 'Treated — tap to undo'
                          : 'Mark treated'
                  }
                  onClick={() => {
                    const before = cell;
                    update((cur) => toggleTreated(cur, p));
                    if (before?.treated) {
                      notifyRemove(`${p.segment} ${p.plane} treated mark`, () =>
                        update((cur) => restoreCells(cur, [before]))
                      );
                    }
                  }}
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
                      className="grid h-7 min-w-7 place-items-center text-[var(--muted)]/75 disabled:opacity-30"
                    >
                      ‹
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${p.segment} ${p.plane} later`}
                      disabled={i === seq.length - 1}
                      onClick={() => update((cur) => moveInSequence(cur, i, 1))}
                      className="grid h-7 min-w-7 place-items-center text-[var(--muted)]/75 disabled:opacity-30"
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
                      className="ml-1.5 grid h-7 min-w-7 place-items-center border-l border-[var(--border)] pl-1 text-[var(--muted)]/75 hover:text-[var(--rust)]"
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
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              {seq.length === 0 && gridTreated.length >= 1 && (
                <Button
                  type="button"
                  onClick={() => update((cur) => applyTreatedFromGrid(cur))}
                  className={dashedBtn}
                >
                  Use treated from Grid ({gridTreated.length})
                </Button>
              )}
              {candidates.length === 0 && canTop && (
                <Button
                  type="button"
                  title="Add the highest graded findings from the grid (needs a point graded 2 or higher)"
                  onClick={() => update((cur) => applyTopFindings(cur))}
                  className={dashedBtn}
                >
                  Apply top findings
                </Button>
              )}
              <Button
                type="button"
                aria-expanded={adding}
                onClick={() => setAdding((v) => !v)}
                className={dashedBtn}
              >
                + Add point
              </Button>
              {!showReasoning && (
                <Button
                  type="button"
                  onClick={() => setReasoningOpen(true)}
                  className="text-xs font-medium text-[var(--muted)] hover:text-[var(--teal)]"
                >
                  + Reasoning note
                </Button>
              )}
            </div>

            {adding && (
              <div
                role="group"
                aria-label="New point"
                className="space-y-2 rounded-lg border border-dashed border-[var(--teal)] bg-[var(--teal-mist)] p-2.5 text-xs"
              >
                {gradedUnplanned.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-[var(--muted)]">Graded in grid:</span>
                    {gradedUnplanned.map((c) => (
                      <ChipButton
                        key={cellKey(c)}
                        selected={false}
                        onClick={() =>
                          update((cur) =>
                            addToSequence(cur, [
                              { segment: c.segment, side: c.side, plane: c.plane },
                            ])
                          )
                        }
                      >
                        + {c.segment} {sideLetter(c.side)} {c.plane}
                      </ChipButton>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    aria-expanded={showOtherPick || gradedUnplanned.length === 0}
                    onClick={() => setShowOtherPick((v) => !v)}
                    className="font-semibold text-[var(--teal)] hover:underline"
                  >
                    Other point
                  </Button>
                  {(showOtherPick || gradedUnplanned.length === 0) && (
                    <>
                      <select
                        aria-label="Segment"
                        value={pick.segment}
                        onChange={(e) =>
                          setPick({ ...pick, segment: e.target.value as FmSegment })
                        }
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
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {showReasoning && (
        <div className="space-y-2 rounded-lg border border-[var(--border)] px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-[var(--muted)]">Reasoning:</span>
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
            {!readOnly && !fm?.reasoning && (
              <Button
                type="button"
                onClick={() => setReasoningOpen(false)}
                className="ml-auto text-xs text-[var(--muted)] hover:text-[var(--ink)]"
              >
                Hide
              </Button>
            )}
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
      )}
    </section>
  );
}
