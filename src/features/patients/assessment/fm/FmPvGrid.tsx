/**
 * FM Card 3 — Palpatory verification grid (FM plan rev 3.1, §4.3; layout per the owner-approved "PV grid: as built vs
 * proposed" mockup, 2026-12-02).
 * Kept from the prototype: 10 points per side, three layouts, rows by visit and segment, earlier visits read-only, the
 * grade popover (1 · 2 · 2+ · 3 · 3+ | ✓ | ⌫), ✓ top-right, side / visit / layout filters.
 * Layout: the grid fills the card; each point is a full column slot with thin grid lines; empty points are plain,
 * graded points solid blocks; CF points carry a faint plum band in every layout (plum = CF); a thin line between
 * points, thicker between groups, thickest between Right and Left; headers in the Core style.
 * Sized by width: desktop shows segment names; tablet (iPad portrait, a phone turned sideways) shows both sides with
 * codes; a phone in portrait shows one side as a table that scrolls with the segment column pinned. Full screen on
 * phone and tablet widths.
 */
import { dmy } from '@/domain/assessment/sentences/secondary';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/Button';
import { SEGMENT_NAMES } from '@/domain/assessment/bodyChartSegments';
import { COMPLAINT_AREA_GROUPS, type ComplaintAreaGroup } from '@/domain/assessment/complaintAreas';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { fmSegmentRows, segmentsOfGroup } from '@/domain/fm/fmBridge';
import {
  bySegmentOrder,
  clearCell,
  gradeTone,
  gridColumnGroups,
  gridSuggestions,
  hiddenCfCount,
  layoutPlanes,
  orderEarlierVisits,
  PV_LAYOUT_LABEL,
  restoreCells,
  sideCounts,
  todayGridSegments,
  toggleTreated,
  type EarlierVisit,
  type PvColumnGroup,
  type PvLayout,
} from '@/domain/fm/fmGrid';
import {
  cellKey,
  FM_CF_PLANES,
  gradeRank,
  readFm,
  withFm,
  type FmCell,
  type FmModuleV1,
  type FmPlane,
  type FmSegment,
  type FmSide,
} from '@/domain/fm/fmPayload';
import { fmCounts } from '@/domain/fm/fmRemaining';
import { PV_GRADE_CLS } from '../assessmentColours';
import { ChipButton } from '../AssessmentControls';
import { useUndoRemove } from '../AssessmentRefinements';
import { FmCardHeader } from './FmCardHeader';
import { popoverPosition, PvPopover } from './PvPopover';

export type PvDensity = 'desktop' | 'tablet' | 'phone';
type SideView = FmSide | 'Both';
type Point = { segment: FmSegment; side: FmSide; plane: FmPlane };

const CF_BAND = 'bg-[#f7f3f9]';
const CF_BAND_HEAD = 'bg-[#efe8f3] text-[#6a4c7d]';
const isCf = (p: FmPlane) => FM_CF_PLANES.includes(p);
const segName = (s: FmSegment) =>
  SEGMENT_NAMES[s === 'CP1' || s === 'CP2' || s === 'CP3' ? 'CP' : s] ?? s;
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const sideWord = (s: FmSide) => (s === 'Right' ? 'right' : 'left');

function cellLabel(p: Point, c: FmCell | undefined): string {
  const base = `${p.segment} ${sideWord(p.side)} ${p.plane}`;
  if (!c?.grade) return `${base}, not graded`;
  return `${base}, grade ${c.grade}${c.treated ? ', treated' : ''}${c.post !== undefined ? `, after treatment ${c.post}` : ''}`;
}

/** One point: fills its column slot; the current grade in the centre, the original small top-left when re-checked. */
function PvCell({
  point,
  cell,
  locked,
  earlierVisit,
  picked,
  big,
  onOpen,
  cellRef,
}: {
  point: Point;
  cell?: FmCell;
  /** Not editable (an earlier visit, or a read-only note). */
  locked?: boolean;
  /** Said to screen readers when the point belongs to an earlier visit. */
  earlierVisit?: boolean;
  picked?: boolean;
  big?: boolean;
  onOpen?: (el: HTMLButtonElement) => void;
  cellRef?: (el: HTMLButtonElement | null) => void;
}) {
  const grade = cell?.grade;
  const cls = `relative grid h-full w-full place-items-center rounded font-num font-semibold tabular-nums ${big ? 'text-sm' : 'text-label'} ${
    grade !== undefined ? PV_GRADE_CLS[gradeTone(grade)] : ''
  } ${picked ? 'ring-2 ring-[var(--teal)]' : ''} ${earlierVisit && grade !== undefined ? 'opacity-50' : ''}`;
  const inner = (
    <>
      {grade}
      {cell?.treated && (
        <span className="absolute right-1 top-0.5 text-hint font-extrabold leading-none text-[var(--teal-strong)]">
          ✓
        </span>
      )}
      {cell?.post !== undefined && (
        <span
          data-pv-post=""
          // eslint-disable-next-line no-restricted-syntax -- the after-grade in a grid cell corner
          className={`absolute bottom-0.5 right-1 text-[9px] font-bold leading-none ${
            grade !== undefined && gradeRank(cell.post) < gradeRank(grade)
              ? 'text-[var(--moss-strong)]'
              : 'text-[var(--muted)]'
          }`}
        >
          {cell.post}
        </span>
      )}
    </>
  );
  if (locked) {
    return (
      <span
        role="img"
        aria-label={`${cellLabel(point, cell)}${earlierVisit ? ' (earlier visit)' : ''}`}
        className={cls}
      >
        {inner}
      </span>
    );
  }
  return (
    <button
      type="button"
      ref={cellRef}
      aria-label={cellLabel(point, cell)}
      aria-haspopup="dialog"
      data-pv-cell=""
      onClick={(e) => onOpen?.(e.currentTarget)}
      className={`${cls} ${grade === undefined ? 'hover:bg-[var(--teal)]/10' : ''} focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--teal)]`}
    >
      {inner}
    </button>
  );
}

export function FmPvGrid({
  payload,
  onChange,
  readOnly,
  earlier = [],
  density = 'desktop',
  visitDate,
  visitKind,
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  /** Earlier visits of the episode (read from earlier notes, never copied). */
  earlier?: readonly EarlierVisit[];
  density?: PvDensity;
  /** This note's clinical date and kind: today's rows always sit under "Today · 3 Dec · assessment", from the first visit. */
  visitDate?: string;
  visitKind?: 'assessment' | 'session';
}) {
  const notifyRemove = useUndoRemove();
  const fm = readFm(payload);
  const cells = fm?.cells ?? [];
  const byKey = new Map(cells.map((c) => [cellKey(c), c]));
  const card1 = fmSegmentRows(payload).map((r) => r.segment);
  const complaintSide = payload.chiefComplaint.side;
  const isPhone = density === 'phone';

  const [added, setAdded] = useState<FmSegment[]>([]);
  const [layout, setLayout] = useState<PvLayout>('cf-cc');
  const [visit, setVisit] = useState<'all' | 'today'>('all');
  const [showOlder, setShowOlder] = useState(false);
  /** A side picked by hand; `null` = the width's default (Both, or the complaint's side on a phone). */
  const [sideChoice, setSideChoice] = useState<SideView | null>(null);
  const [full, setFull] = useState(false);
  const [addGroup, setAddGroup] = useState<ComplaintAreaGroup | null>(null);
  const [showOthers, setShowOthers] = useState(false);
  const [picked, setPicked] = useState<{ point: Point; top: number; left: number } | null>(null);
  const cellRefs = useRef(new Map<string, HTMLButtonElement>());

  // Turning a phone changes the width: drop a hand-picked side so landscape shows Both and portrait one side.
  useEffect(() => setSideChoice(null), [density]);

  const phoneDefault: FmSide = complaintSide === 'Left' ? 'Left' : 'Right';
  const wanted: SideView = sideChoice ?? (isPhone ? phoneDefault : 'Both');
  const effSide: SideView = isPhone && wanted === 'Both' ? phoneDefault : wanted;
  const sides: FmSide[] = effSide === 'Both' ? ['Right', 'Left'] : [effSide];
  const planes = layoutPlanes(layout);
  const colGroups = gridColumnGroups(layout, sides);
  const counts = sideCounts(cells);
  const todaySegs = todayGridSegments(card1, cells, added);
  const suggest = gridSuggestions(payload.history, todaySegs);
  const addRow = (seg: FmSegment) => {
    setAdded((a) => (a.includes(seg) ? a : [...a, seg]));
    setAddGroup(null);
  };
  const visits = orderEarlierVisits(earlier);
  const shownVisits = visit === 'today' ? [] : showOlder ? visits : visits.slice(-2);
  const olderHidden = visit === 'all' && !showOlder ? visits.length - shownVisits.length : 0;
  const showDate = shownVisits.length > 0;
  const removable = (seg: FmSegment) => !readOnly && !card1.includes(seg);
  const showRemoveCol = todaySegs.some(removable);
  const names = density === 'desktop';
  const colCount = planes.length * sides.length + 1 + (showDate ? 1 : 0) + (showRemoveCol ? 1 : 0);
  const slotH = 'h-10';
  const minW = isPhone ? 'min-w-[380px]' : density === 'tablet' ? 'min-w-[720px]' : 'min-w-[760px]';

  const update = (fn: (cur: FmModuleV1 | undefined) => FmModuleV1) =>
    onChange((prev) => withFm(prev, fn(readFm(prev))));

  const close = useCallback((refocus = true) => {
    setPicked((cur) => {
      if (cur && refocus) cellRefs.current.get(cellKey(cur.point))?.focus();
      return null;
    });
  }, []);

  // Escape leaves full screen (the popover handles its own Escape, outside tap, scroll and resize).
  useEffect(() => {
    if (!full || picked) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFull(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [full, picked]);

  function open(point: Point, el: HTMLButtonElement) {
    if (readOnly) return;
    if (picked && cellKey(picked.point) === cellKey(point)) {
      close();
      return;
    }
    setPicked({ point, ...popoverPosition(el, isPhone) });
  }

  function clear(point: Point) {
    const old = byKey.get(cellKey(point));
    update((cur) => clearCell(cur, point));
    close();
    notifyRemove(`${point.segment} ${sideWord(point.side)} ${point.plane}`, () =>
      onChange((prev) => withFm(prev, restoreCells(readFm(prev), old ? [old] : [])))
    );
  }

  const pickedCell = picked ? byKey.get(cellKey(picked.point)) : undefined;
  const { treated, untreatedHigh, graded } = fmCounts(fm);
  const hiddenCf = hiddenCfCount(cells, layout);

  const filterBtn = (on: boolean) =>
    `px-2.5 py-1 text-xs font-semibold ${on ? 'bg-[var(--teal-mid)] text-white' : 'bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--paper)]'}`;

  /** Lines: thin between points, thicker between groups, thickest between major halves (Right/Left or Ante/Retro). */
  const dividerCls = (div: PvColumnGroup['leftDivider'], forHead = false) => {
    if (div === 'heavy') return 'border-l-2 border-l-[var(--muted)]/30';
    if (div === 'group') return 'border-l-2 border-l-[var(--border)]';
    return forHead ? '' : 'border-l border-l-[var(--border)]/60';
  };
  const cellLineCls = (g: PvColumnGroup, pi: number) =>
    pi === 0 ? dividerCls(g.leftDivider) : 'border-l border-l-[var(--border)]/60';
  const stickySeg = showDate ? (isPhone ? 'left-10' : 'left-[52px]') : 'left-0';

  const renderRow = (
    seg: FmSegment,
    source: { date?: string; cells: Map<string, FmCell> },
    prior: boolean,
    key: string
  ) => (
    <tr
      key={key}
      data-testid={prior ? 'pv-prior-row' : 'pv-row'}
      className={prior ? 'bg-[#fbfbfa]' : ''}
    >
      {showDate && (
        <td
          className={`sticky left-0 z-[1] border-b border-[var(--border)]/60 px-2 text-left font-num text-hint text-[var(--muted)] ${prior ? 'bg-[#fbfbfa]' : 'bg-[var(--surface)]'}`}
        >
          {source.date ? dm(source.date) : visitDate ? dm(visitDate) : 'Today'}
        </td>
      )}
      <td
        className={`sticky z-[1] overflow-hidden text-ellipsis whitespace-nowrap border-b border-[var(--border)]/60 px-1.5 text-left shadow-[2px_0_0_var(--border)] ${stickySeg} ${prior ? 'bg-[#fbfbfa]' : 'bg-[var(--surface)]'}`}
        title={segName(seg)}
      >
        <b className="font-num text-xs">{seg}</b>
        {names && <span className="ml-1 text-xs text-[var(--muted)]">{segName(seg)}</span>}
      </td>
      {colGroups.flatMap((g) =>
        g.planes.map((plane, pi) => {
          const point = { segment: seg, side: g.side, plane };
          const k = cellKey(point);
          return (
            <td
              key={`${g.side}-${plane}`}
              className={`border-b border-[var(--border)]/60 p-0.5 ${prior ? 'h-[30px]' : slotH} ${isCf(plane) ? CF_BAND : ''} ${cellLineCls(g, pi)}`}
            >
              <PvCell
                point={point}
                cell={source.cells.get(k)}
                locked={prior || readOnly}
                earlierVisit={prior}
                big={density === 'desktop'}
                picked={!prior && picked !== null && cellKey(picked.point) === k}
                onOpen={(el) => open(point, el)}
                cellRef={(el) => {
                  if (prior) return;
                  if (el) cellRefs.current.set(k, el);
                  else cellRefs.current.delete(k);
                }}
              />
            </td>
          );
        })
      )}
      {showRemoveCol && (
        <td className="border-b border-[var(--border)]/60 px-0.5 text-center">
          {!prior && removable(seg) && (
            <Button
              type="button"
              aria-label={`Remove ${seg} from the grid`}
              onClick={() => {
                const segCells = cells.filter((c) => c.segment === seg);
                setAdded((a) => a.filter((x) => x !== seg));
                if (segCells.length) {
                  update((cur) => ({
                    ...(cur ?? { version: '1.0' }),
                    cells: (cur?.cells ?? []).filter((c) => c.segment !== seg),
                  }));
                  notifyRemove(`${seg} from the grid`, () => {
                    setAdded((a) => (a.includes(seg) ? a : [...a, seg]));
                    onChange((prev) => withFm(prev, restoreCells(readFm(prev), segCells)));
                  });
                }
              }}
              className="min-h-7 min-w-7 rounded text-xs text-[var(--muted)] hover:text-[var(--rust)]"
            >
              ✕
            </Button>
          )}
        </td>
      )}
    </tr>
  );

  const headCls =
    'bg-[var(--paper)] text-hint font-semibold uppercase tracking-wide text-[var(--muted)]';

  return (
    <section
      id="fm-card-grid"
      data-testid="fm-card-grid"
      data-full={full ? 'true' : undefined}
      className={
        full
          ? 'fixed inset-0 z-40 space-y-3 overflow-auto bg-[var(--surface)] px-[max(12px,env(safe-area-inset-left,0px))] pb-[max(12px,env(safe-area-inset-bottom,0px))] pt-[max(12px,env(safe-area-inset-top,0px))]'
          : 'scroll-mt-[var(--fm-anchor-mt,11rem)] space-y-3'
      }
    >
      <FmCardHeader
        number={4}
        title="Palpatory verification"
        hint="Tap a box, pick its grade · ✓ treated today · ⌫ clears (Undo)"
      />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
        <span className="flex items-center gap-1.5">
          <span className="font-medium text-[var(--muted)]">Side</span>
          <span
            role="group"
            aria-label="Side"
            className="inline-flex overflow-hidden rounded-md border border-[var(--border)]"
          >
            {(isPhone ? (['Right', 'Left'] as const) : (['Right', 'Left', 'Both'] as const)).map(
              (s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={effSide === s}
                  onClick={() => setSideChoice(s)}
                  className={filterBtn(effSide === s)}
                >
                  {s === 'Both' ? (
                    'Both'
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <span>{s[0]}</span>
                      {counts[s] > 0 && (
                        <>
                          {' '}
                          <span
                            data-side-count=""
                            className={`font-num inline-flex min-w-[18px] items-center justify-center rounded-full px-1 text-hint font-bold leading-4 tabular-nums ${
                              effSide === s
                                ? 'bg-white/20 text-white'
                                : 'bg-[var(--teal-light)] text-[var(--teal-strong)]'
                            }`}
                          >
                            {counts[s]}
                          </span>
                        </>
                      )}
                    </span>
                  )}
                </button>
              )
            )}
          </span>
        </span>
        {visits.length > 0 && (
          <span className="flex items-center gap-1.5">
            <span className="font-medium text-[var(--muted)]">Visit</span>
            <span
              role="group"
              aria-label="Visit"
              className="inline-flex overflow-hidden rounded-md border border-[var(--border)]"
            >
              {(['all', 'today'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={visit === v}
                  onClick={() => setVisit(v)}
                  className={filterBtn(visit === v)}
                >
                  {v === 'all' ? 'All' : 'Today'}
                </button>
              ))}
            </span>
          </span>
        )}
        <span className="flex items-center gap-1.5">
          <span className="font-medium text-[var(--muted)]">Layout</span>
          <span
            role="group"
            aria-label="Layout"
            className="inline-flex overflow-hidden rounded-md border border-[var(--border)]"
          >
            {(Object.keys(PV_LAYOUT_LABEL) as PvLayout[]).map((l) => (
              <button
                key={l}
                type="button"
                aria-pressed={layout === l}
                onClick={() => setLayout(l)}
                className={filterBtn(layout === l)}
              >
                {PV_LAYOUT_LABEL[l]}
              </button>
            ))}
          </span>
        </span>
        {density !== 'desktop' && (
          <Button
            type="button"
            aria-pressed={full}
            onClick={() => setFull((f) => !f)}
            className="ml-auto rounded-md border border-[var(--border)] px-2.5 py-1 text-xs font-semibold text-[var(--teal)] hover:border-[var(--teal)]"
          >
            {full ? '✕ Exit full screen' : '⤢ Full screen'}
          </Button>
        )}
      </div>

      <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
        <table
          className={`w-full table-fixed border-separate border-spacing-0 text-xs ${minW}`}
          aria-label="Palpatory verification grid"
        >
          <colgroup>
            {showDate && <col className={isPhone ? 'w-10' : 'w-[52px]'} />}
            <col className={names ? 'w-[190px]' : isPhone ? 'w-10' : 'w-12'} />
            {colGroups.flatMap((g) => g.planes.map((p) => <col key={`${g.side}-${p}`} />))}
            {showRemoveCol && <col className="w-8" />}
          </colgroup>
          <thead>
            <tr>
              {showDate && (
                <th rowSpan={2} className={`sticky left-0 z-[2] px-2 text-left ${headCls}`}>
                  Date
                </th>
              )}
              <th
                rowSpan={2}
                className={`sticky z-[2] px-1.5 text-left shadow-[2px_0_0_var(--border)] ${stickySeg} ${headCls}`}
              >
                {names ? 'Segment' : 'Seg'}
              </th>
              {colGroups.map((g, gi) => (
                <th
                  key={`${g.side}-${g.heading}-${gi}`}
                  colSpan={g.planes.length}
                  className={`border-b border-[var(--border)] px-1.5 py-1 text-left ${headCls} ${dividerCls(g.leftDivider, true)}`}
                >
                  {g.lead && <b className="mr-1 text-[var(--ink)]">{g.lead}</b>}
                  {g.heading}
                </th>
              ))}
              {showRemoveCol && <th rowSpan={2} className={headCls} aria-hidden="true" />}
            </tr>
            <tr>
              {colGroups.flatMap((g) =>
                g.planes.map((p, pi) => (
                  <th
                    key={`${g.side}-${p}`}
                    scope="col"
                    className={`border-b border-[var(--border)] py-1 text-center text-hint font-semibold ${isCf(p) ? CF_BAND_HEAD : 'bg-[var(--paper)] text-[var(--ink)]'} ${cellLineCls(g, pi)}`}
                  >
                    {p}
                  </th>
                ))
              )}
            </tr>
          </thead>
          <tbody>
            {olderHidden > 0 && (
              <tr>
                <td colSpan={colCount} className="px-2 py-1">
                  <Button
                    type="button"
                    onClick={() => setShowOlder(true)}
                    className="text-xs font-semibold text-[var(--teal)] hover:underline"
                  >
                    Show {olderHidden} older visit{olderHidden === 1 ? '' : 's'}
                  </Button>
                </td>
              </tr>
            )}
            {shownVisits.map((v, vi) => {
              const vCells = new Map(
                (v.fm.cells ?? []).filter((c) => c.grade).map((c) => [cellKey(c), c])
              );
              const segs = [...new Set([...vCells.values()].map((c) => c.segment))].sort(
                bySegmentOrder
              );
              return [
                <tr key={`b-${vi}-${v.date}-${v.kind}`}>
                  <td
                    colSpan={colCount}
                    data-testid="pv-earlier-head"
                    className="h-[18px] border-y border-[var(--border)] bg-[var(--paper)] px-2 py-0 text-hint font-semibold uppercase leading-4 tracking-wide text-[var(--muted)]"
                  >
                    Earlier visit · {dmy(v.date)} ·{' '}
                    {v.kind === 'session' ? 'session note' : 'assessment'}
                  </td>
                </tr>,
                ...segs.map((seg) =>
                  renderRow(
                    seg,
                    { date: v.date, cells: vCells },
                    true,
                    `p-${vi}-${v.date}-${v.kind}-${seg}`
                  )
                ),
              ];
            })}
            {(showDate || visitDate) && (
              <tr>
                <td
                  colSpan={colCount}
                  data-testid="pv-today-head"
                  className="h-[18px] border-y border-[var(--border)] bg-[var(--teal-mist)] px-2 py-0 text-hint font-semibold uppercase leading-4 tracking-wide text-[var(--teal-strong)]"
                >
                  Today{visitDate ? ` · ${dmy(visitDate)}` : ''}
                  {visitKind ? ` · ${visitKind === 'session' ? 'session note' : 'assessment'}` : ''}
                </td>
              </tr>
            )}
            {todaySegs.map((seg) => renderRow(seg, { cells: byKey }, false, `t-${seg}`))}
            {todaySegs.length === 0 && (
              <tr>
                <td colSpan={colCount} className="px-2 py-3 text-xs text-[var(--muted)]">
                  No segments yet — add one below, or in Card 1. The grid works on its own; the
                  cards above are optional.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {!readOnly && (
        // What to palpate next (owner, 2026-12-03): old injuries from History, then the segments next to the rows
        // already in the grid; the full list stays closed under "Other segments".
        <div
          data-testid="pv-add"
          className="space-y-2 rounded-lg border border-[var(--border)] px-3 py-2.5 text-xs"
        >
          {suggest.fromHistory.length > 0 && (
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Add from History"
            >
              <span className="min-w-[9.5rem] font-semibold text-[var(--ink)]">From History</span>
              {suggest.fromHistory.map((g) => (
                <button
                  key={g.segment}
                  type="button"
                  onClick={() => addRow(g.segment)}
                  className="inline-block min-h-8 max-w-full rounded-2xl border border-[var(--amber)] bg-[var(--amber-light)] px-3 py-1 text-left text-label leading-snug text-[var(--amber-strong)] hover:brightness-95"
                >
                  + <b className="font-num">{g.segment}</b> {segName(g.segment)}{' '}
                  <span className="text-xs opacity-80">· {g.why}</span>
                </button>
              ))}
            </div>
          )}
          {suggest.neighbours.length > 0 && (
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Add next along the chain"
            >
              <span className="min-w-[9.5rem] font-semibold text-[var(--ink)]">
                Next along the chain
              </span>
              {suggest.neighbours.map((g) => (
                <button
                  key={g.segment}
                  type="button"
                  onClick={() => addRow(g.segment)}
                  className="inline-block min-h-8 max-w-full rounded-2xl border border-dashed border-[var(--teal)] bg-[var(--surface)] px-3 py-1 text-left text-label leading-snug text-[var(--teal-strong)] hover:bg-[var(--teal-light)]"
                >
                  + <b className="font-num">{g.segment}</b> {segName(g.segment)}{' '}
                  <span className="text-xs text-[var(--muted)]">· {g.why}</span>
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              aria-expanded={showOthers}
              onClick={() => {
                setShowOthers((v) => !v);
                setAddGroup(null);
              }}
              className="min-h-8 font-semibold text-[var(--teal)] hover:underline"
            >
              {showOthers ? '▾' : '▸'} Other segments
            </Button>
            {showOthers &&
              COMPLAINT_AREA_GROUPS.map((g) => (
                <ChipButton
                  key={g.key}
                  selected={addGroup === g.key}
                  onClick={() => setAddGroup(addGroup === g.key ? null : g.key)}
                >
                  {g.label}
                </ChipButton>
              ))}
          </div>
          {showOthers && addGroup && (
            <div
              className="flex flex-wrap gap-1.5"
              role="group"
              aria-label="Segments to add to the grid"
            >
              {segmentsOfGroup(addGroup, true)
                .filter((s) => !todaySegs.includes(s))
                .map((s) => (
                  <ChipButton key={s} selected={false} onClick={() => addRow(s)}>
                    <span className="font-num">{s}</span> {segName(s)}
                  </ChipButton>
                ))}
            </div>
          )}
        </div>
      )}

      <div data-testid="pv-summary" className="flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-full bg-[var(--teal-light)] px-2.5 py-0.5 font-semibold text-[var(--teal-strong)]">
          ✓ {treated} treated
        </span>
        <span
          className={`rounded-full px-2.5 py-0.5 font-semibold ${untreatedHigh ? 'bg-[var(--amber-light)] text-[var(--amber-strong)]' : 'bg-[var(--paper)] text-[var(--muted)]'}`}
        >
          {untreatedHigh} untreated (2 or higher)
        </span>
        <span className="text-[var(--muted)]">
          {graded} point{graded === 1 ? '' : 's'} graded today
        </span>
      </div>
      {hiddenCf > 0 && (
        <p
          role="status"
          className="rounded-md bg-[var(--amber-light)] px-2.5 py-1.5 text-xs font-semibold text-[var(--amber-strong)]"
        >
          {hiddenCf} graded CF point{hiddenCf === 1 ? ' is' : 's are'} hidden by “CCs only”.
        </p>
      )}

      {picked && (
        <PvPopover
          point={picked.point}
          cell={pickedCell}
          top={picked.top}
          left={picked.left}
          isPhone={isPhone}
          update={update}
          onToggleTreated={() => {
            const before = pickedCell;
            update((cur) => toggleTreated(cur, picked.point));
            if (before?.treated) {
              notifyRemove(
                `${picked.point.segment} ${picked.point.plane} treated mark`,
                () => update((cur) => restoreCells(cur, [before]))
              );
            }
          }}
          onClear={() => clear(picked.point)}
          onClose={(refocus) => close(refocus)}
        />
      )}
    </section>
  );
}
