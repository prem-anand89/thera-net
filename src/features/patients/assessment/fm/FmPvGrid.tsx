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
  gridSuggestions,
  hiddenCfCount,
  layoutPlanes,
  orderEarlierVisits,
  PV_LAYOUT_LABEL,
  PV_LAYOUTS,
  setGrade,
  setPost,
  sideCounts,
  todayGridSegments,
  toggleTreated,
  type EarlierVisit,
  type PvLayout,
} from '@/domain/fm/fmGrid';
import {
  cellKey,
  FM_CF_PLANES,
  PV_GRADES,
  PV_POST_GRADES,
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

export type PvDensity = 'desktop' | 'tablet' | 'phone';
type SideView = FmSide | 'Both';
type Point = { segment: FmSegment; side: FmSide; plane: FmPlane };

const CF_BAND = 'bg-[#f7f3f9]';
const CF_BAND_HEAD = 'bg-[#efe8f3] text-[#6a4c7d]';
const isCf = (p: FmPlane) => FM_CF_PLANES.includes(p);
const segName = (s: FmSegment) => SEGMENT_NAMES[s === 'CP1' || s === 'CP2' || s === 'CP3' ? 'CP' : s] ?? s;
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
  const cur = cell?.post ?? cell?.grade;
  const cls = `relative grid h-full w-full place-items-center rounded font-num font-semibold tabular-nums ${big ? 'text-sm' : 'text-[12.5px]'} ${
    cur !== undefined ? PV_GRADE_CLS[gradeTone(cur)] : ''
  } ${picked ? 'ring-2 ring-[var(--teal)]' : ''} ${earlierVisit && cur !== undefined ? 'opacity-50' : ''}`;
  const inner = (
    <>
      {cell?.post !== undefined && <span className="absolute left-1 top-0.5 text-[9px] leading-none opacity-75">{cell.grade}</span>}
      {cur}
      {cell?.treated && <span className="absolute right-1 top-0.5 text-[10px] font-extrabold leading-none text-[var(--teal-strong)]">✓</span>}
    </>
  );
  if (locked) {
    return (
      <span role="img" aria-label={`${cellLabel(point, cell)}${earlierVisit ? ' (earlier visit)' : ''}`} className={cls}>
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
      onClick={(e) => onOpen?.(e.currentTarget)}
      className={`${cls} ${cur === undefined ? 'hover:bg-[var(--teal)]/10' : ''} focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--teal)]`}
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
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  /** Earlier visits of the episode (read from earlier notes, never copied). */
  earlier?: readonly EarlierVisit[];
  density?: PvDensity;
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
  const popRef = useRef<HTMLDivElement>(null);

  // Turning a phone changes the width: drop a hand-picked side so landscape shows Both and portrait one side.
  useEffect(() => setSideChoice(null), [density]);

  const phoneDefault: FmSide = complaintSide === 'Left' ? 'Left' : 'Right';
  const wanted: SideView = sideChoice ?? (isPhone ? phoneDefault : 'Both');
  const effSide: SideView = isPhone && wanted === 'Both' ? phoneDefault : wanted;
  const sides: FmSide[] = effSide === 'Both' ? ['Right', 'Left'] : [effSide];
  const planes = layoutPlanes(layout);
  const groups = PV_LAYOUTS[layout];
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
  const slotH = isPhone ? 'h-10' : density === 'tablet' ? 'h-[34px]' : 'h-[38px]';
  const minW = isPhone ? 'min-w-[380px]' : density === 'tablet' ? 'min-w-[720px]' : 'min-w-[760px]';

  const update = (fn: (cur: FmModuleV1 | undefined) => FmModuleV1) => onChange((prev) => withFm(prev, fn(readFm(prev))));

  const close = useCallback((refocus = true) => {
    setPicked((cur) => {
      if (cur && refocus) cellRefs.current.get(cellKey(cur.point))?.focus();
      return null;
    });
  }, []);

  useEffect(() => {
    if (!picked && !full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (picked) close();
      else setFull(false);
    };
    document.addEventListener('keydown', onKey);
    if (!picked) return () => document.removeEventListener('keydown', onKey);
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (popRef.current?.contains(t)) return;
      if ([...cellRefs.current.values()].some((el) => el.contains(t))) return;
      close(false);
    };
    // Position goes stale when anything scrolls; closing is simpler than tracking (prototype rule).
    const onScroll = () => close(false);
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [picked, full, close]);

  useEffect(() => {
    if (picked) popRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, [picked]);

  /** The popover opens beside the cell (right, else left), centred on it; above / below only when neither side fits. */
  function open(point: Point, el: HTMLButtonElement) {
    if (readOnly) return;
    if (picked && cellKey(picked.point) === cellKey(point)) {
      close();
      return;
    }
    const r = el.getBoundingClientRect();
    const W = isPhone ? 340 : 300;
    const H = 104;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = r.right + 8;
    if (left + W > vw - 8) left = r.left - W - 8;
    let top = Math.max(8, Math.min(r.top + r.height / 2 - H / 2, vh - H - 8));
    if (left < 8) {
      left = Math.max(8, Math.min(r.left + r.width / 2 - W / 2, vw - W - 8));
      top = r.bottom + 6 + H > vh ? Math.max(8, r.top - H - 6) : r.bottom + 6;
    }
    setPicked({ point, top, left });
  }

  function clear(point: Point) {
    const before = fm;
    update((cur) => clearCell(cur, point));
    close();
    notifyRemove(`${point.segment} ${sideWord(point.side)} ${point.plane}`, () => onChange((prev) => withFm(prev, before)));
  }

  const pickedCell = picked ? byKey.get(cellKey(picked.point)) : undefined;
  const { treated, untreatedHigh, graded } = fmCounts(fm);
  const hiddenCf = hiddenCfCount(cells, layout);

  const filterBtn = (on: boolean) =>
    `px-2.5 py-1 text-xs font-semibold ${on ? 'bg-[var(--teal-mid)] text-white' : 'bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--paper)]'}`;

  /** Lines: thin between points, thicker between groups, thickest between Right and Left. */
  const lineCls = (si: number, plane: FmPlane) => {
    const pi = planes.indexOf(plane);
    if (si > 0 && pi === 0) return 'border-l-[3px] border-l-[#cfcfcc]';
    const g = groups.find((x) => x.planes.includes(plane));
    if (pi > 0 && g?.planes[0] === plane) return 'border-l-2 border-l-[var(--border)]';
    return 'border-l border-l-[var(--border)]/60';
  };
  const stickySeg = showDate ? (isPhone ? 'left-10' : 'left-[52px]') : 'left-0';

  const renderRow = (seg: FmSegment, source: { date?: string; cells: Map<string, FmCell> }, prior: boolean, key: string) => (
    <tr key={key} data-testid={prior ? 'pv-prior-row' : 'pv-row'} className={prior ? 'bg-[#fbfbfa]' : ''}>
      {showDate && (
        <td className={`sticky left-0 z-[1] border-b border-[var(--border)]/60 px-2 text-left font-num text-[11px] text-[var(--muted)] ${prior ? 'bg-[#fbfbfa]' : 'bg-[var(--surface)]'}`}>
          {source.date ? dm(source.date) : 'Today'}
        </td>
      )}
      <td
        className={`sticky z-[1] overflow-hidden text-ellipsis whitespace-nowrap border-b border-[var(--border)]/60 px-1.5 text-left shadow-[2px_0_0_var(--border)] ${stickySeg} ${prior ? 'bg-[#fbfbfa]' : 'bg-[var(--surface)]'}`}
        title={segName(seg)}
      >
        <b className="font-num text-xs">{seg}</b>
        {names && <span className="ml-1 text-xs text-[var(--muted)]">{segName(seg)}</span>}
      </td>
      {sides.map((side, si) =>
        planes.map((plane) => {
          const point = { segment: seg, side, plane };
          const k = cellKey(point);
          return (
            <td
              key={`${side}-${plane}`}
              className={`border-b border-[var(--border)]/60 p-0.5 ${prior ? 'h-[30px]' : slotH} ${isCf(plane) ? CF_BAND : ''} ${lineCls(si, plane)}`}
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
        }),
      )}
      {showRemoveCol && (
        <td className="border-b border-[var(--border)]/60 px-0.5 text-center">
          {!prior && removable(seg) && (
            <Button
              type="button"
              aria-label={`Remove ${seg} from the grid`}
              onClick={() => {
                const segCells = cells.filter((c) => c.segment === seg);
                const before = fm;
                setAdded((a) => a.filter((x) => x !== seg));
                if (segCells.length) {
                  update((cur) => ({ ...(cur ?? { version: '1.0' }), cells: (cur?.cells ?? []).filter((c) => c.segment !== seg) }));
                  notifyRemove(`${seg} from the grid`, () => onChange((prev) => withFm(prev, before)));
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

  const headCls = 'bg-[var(--paper)] text-[10.5px] font-semibold uppercase tracking-wide text-[var(--muted)]';
  const btnSize = isPhone ? 'h-10 w-9' : 'h-[30px] w-[30px]';

  return (
    <section
      id="fm-card-grid"
      data-testid="fm-card-grid"
      data-full={full ? 'true' : undefined}
      className={
        full
          ? 'fixed inset-0 z-40 space-y-3 overflow-auto bg-[var(--surface)] px-[max(12px,env(safe-area-inset-left,0px))] pb-[max(12px,env(safe-area-inset-bottom,0px))] pt-[max(12px,env(safe-area-inset-top,0px))]'
          : 'scroll-mt-28 space-y-3'
      }
    >
      <FmCardHeader number={3} title="Palpatory verification" hint="Tap a box, pick its grade · ✓ treated today · ⌫ clears (Undo)" />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
        <span className="flex items-center gap-1.5">
          <span className="font-medium text-[var(--muted)]">Side</span>
          <span role="group" aria-label="Side" className="inline-flex overflow-hidden rounded-md border border-[var(--border)]">
            {(isPhone ? (['Right', 'Left'] as const) : (['Right', 'Left', 'Both'] as const)).map((s) => (
              <button key={s} type="button" aria-pressed={effSide === s} onClick={() => setSideChoice(s)} className={filterBtn(effSide === s)}>
                {s === 'Both' ? 'Both' : `${s[0]}${counts[s] ? ` · ${counts[s]}` : ''}`}
              </button>
            ))}
          </span>
        </span>
        {visits.length > 0 && (
          <span className="flex items-center gap-1.5">
            <span className="font-medium text-[var(--muted)]">Visit</span>
            <span role="group" aria-label="Visit" className="inline-flex overflow-hidden rounded-md border border-[var(--border)]">
              {(['all', 'today'] as const).map((v) => (
                <button key={v} type="button" aria-pressed={visit === v} onClick={() => setVisit(v)} className={filterBtn(visit === v)}>
                  {v === 'all' ? 'All' : 'Today'}
                </button>
              ))}
            </span>
          </span>
        )}
        <span className="flex items-center gap-1.5">
          <span className="font-medium text-[var(--muted)]">Layout</span>
          <span role="group" aria-label="Layout" className="inline-flex overflow-hidden rounded-md border border-[var(--border)]">
            {(Object.keys(PV_LAYOUT_LABEL) as PvLayout[]).map((l) => (
              <button key={l} type="button" aria-pressed={layout === l} onClick={() => setLayout(l)} className={filterBtn(layout === l)}>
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
        <table className={`w-full table-fixed border-separate border-spacing-0 text-xs ${minW}`} aria-label="Palpatory verification grid">
          <colgroup>
            {showDate && <col className={isPhone ? 'w-10' : 'w-[52px]'} />}
            <col className={names ? 'w-[190px]' : isPhone ? 'w-10' : 'w-12'} />
            {sides.flatMap((s) => planes.map((p) => <col key={`${s}-${p}`} />))}
            {showRemoveCol && <col className="w-8" />}
          </colgroup>
          <thead>
            <tr>
              {showDate && (
                <th rowSpan={2} className={`sticky left-0 z-[2] px-2 text-left ${headCls}`}>
                  Date
                </th>
              )}
              <th rowSpan={2} className={`sticky z-[2] px-1.5 text-left shadow-[2px_0_0_var(--border)] ${stickySeg} ${headCls}`}>
                {names ? 'Segment' : 'Seg'}
              </th>
              {sides.map((s, si) =>
                groups.map((g, gi) => (
                  <th
                    key={`${s}-${g.group}`}
                    colSpan={g.planes.length}
                    className={`border-b border-[var(--border)] px-1.5 py-1 text-left ${headCls} ${si > 0 && gi === 0 ? 'border-l-[3px] border-l-[#cfcfcc]' : gi > 0 ? 'border-l-2 border-l-[var(--border)]' : ''}`}
                  >
                    {gi === 0 && <b className="mr-1 text-[var(--ink)]">{s} ·</b>}
                    {g.group.replace(' (Diagonals)', '').replace(' (Coordination)', '')}
                  </th>
                )),
              )}
              {showRemoveCol && <th rowSpan={2} className={headCls} aria-hidden="true" />}
            </tr>
            <tr>
              {sides.map((s, si) =>
                planes.map((p) => (
                  <th
                    key={`${s}-${p}`}
                    scope="col"
                    className={`border-b border-[var(--border)] py-1 text-center text-[11px] font-semibold ${isCf(p) ? CF_BAND_HEAD : 'bg-[var(--paper)] text-[var(--ink)]'} ${lineCls(si, p)}`}
                  >
                    {p}
                  </th>
                )),
              )}
            </tr>
          </thead>
          <tbody>
            {olderHidden > 0 && (
              <tr>
                <td colSpan={colCount} className="px-2 py-1">
                  <Button type="button" onClick={() => setShowOlder(true)} className="text-xs font-semibold text-[var(--teal)] hover:underline">
                    Show {olderHidden} older visit{olderHidden === 1 ? '' : 's'}
                  </Button>
                </td>
              </tr>
            )}
            {shownVisits.map((v) => {
              const vCells = new Map((v.fm.cells ?? []).filter((c) => c.grade).map((c) => [cellKey(c), c]));
              const segs = [...new Set([...vCells.values()].map((c) => c.segment))].sort(bySegmentOrder);
              return [
                <tr key={`b-${v.date}-${v.kind}`}>
                  <td colSpan={colCount} className="bg-[var(--paper)] px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                    Earlier visit · {dm(v.date)} {v.kind === 'session' ? 'session note' : 'assessment'}
                  </td>
                </tr>,
                ...segs.map((seg) => renderRow(seg, { date: v.date, cells: vCells }, true, `p-${v.date}-${v.kind}-${seg}`)),
              ];
            })}
            {showDate && (
              <tr>
                <td colSpan={colCount} className="bg-[var(--paper)] px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Today
                </td>
              </tr>
            )}
            {todaySegs.map((seg) => renderRow(seg, { cells: byKey }, false, `t-${seg}`))}
            {todaySegs.length === 0 && (
              <tr>
                <td colSpan={colCount} className="px-2 py-3 text-xs text-[var(--muted)]">
                  No segments yet — add them in Card 1, or add one to the grid below.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {!readOnly && (
        // What to palpate next (owner, 2026-12-03): old injuries from History, then the segments next to the rows
        // already in the grid; the full list stays closed under "Other segments".
        <div data-testid="pv-add" className="space-y-2 rounded-lg border border-[var(--border)] px-3 py-2.5 text-xs">
          {suggest.fromHistory.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Add from History">
              <span className="min-w-[9.5rem] font-semibold text-[var(--ink)]">From History</span>
              {suggest.fromHistory.map((g) => (
                <button
                  key={g.segment}
                  type="button"
                  onClick={() => addRow(g.segment)}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--amber)] bg-[var(--amber-light)] px-3 text-[12.5px] text-[var(--amber-strong)] hover:brightness-95"
                >
                  + <b className="font-num">{g.segment}</b> {segName(g.segment)}
                  <span className="text-[11.5px] opacity-80">· {g.why}</span>
                </button>
              ))}
            </div>
          )}
          {suggest.neighbours.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Add next along the chain">
              <span className="min-w-[9.5rem] font-semibold text-[var(--ink)]">Next along the chain</span>
              {suggest.neighbours.map((g) => (
                <button
                  key={g.segment}
                  type="button"
                  onClick={() => addRow(g.segment)}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-dashed border-[var(--teal)] bg-[var(--surface)] px-3 text-[12.5px] text-[var(--teal-strong)] hover:bg-[var(--teal-light)]"
                >
                  + <b className="font-num">{g.segment}</b> {segName(g.segment)}
                  <span className="text-[11.5px] text-[var(--muted)]">· {g.why}</span>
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
                <ChipButton key={g.key} selected={addGroup === g.key} onClick={() => setAddGroup(addGroup === g.key ? null : g.key)}>
                  {g.label}
                </ChipButton>
              ))}
          </div>
          {showOthers && addGroup && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Segments to add to the grid">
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
        <span className="rounded-full bg-[var(--teal-light)] px-2.5 py-0.5 font-semibold text-[var(--teal-strong)]">✓ {treated} treated</span>
        <span className={`rounded-full px-2.5 py-0.5 font-semibold ${untreatedHigh ? 'bg-[var(--amber-light)] text-[var(--amber-strong)]' : 'bg-[var(--paper)] text-[var(--muted)]'}`}>
          {untreatedHigh} untreated (2 or higher)
        </span>
        <span className="text-[var(--muted)]">
          {graded} point{graded === 1 ? '' : 's'} graded today
        </span>
      </div>
      {hiddenCf > 0 && (
        <p role="status" className="rounded-md bg-[var(--amber-light)] px-2.5 py-1.5 text-xs font-semibold text-[var(--amber-strong)]">
          {hiddenCf} graded CF point{hiddenCf === 1 ? ' is' : 's are'} hidden by “CCs only”.
        </p>
      )}

      {picked && (
        <div
          ref={popRef}
          role="dialog"
          aria-label={`Grade ${picked.point.segment} ${sideWord(picked.point.side)} ${picked.point.plane}`}
          data-testid="pv-popover"
          style={{ top: picked.top, left: picked.left }}
          className="fixed z-50 space-y-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 shadow-lg"
        >
          <div className="text-[11px] text-[var(--muted)]">
            {picked.point.segment} · {picked.point.side === 'Right' ? 'R' : 'L'} · {picked.point.plane}
          </div>
          {/* One row that swaps (owner, 2026-12-03): the grades before ✓, the after-grades once ✓ is ticked. */}
          <div className="flex items-center gap-[3px]">
            {pickedCell?.treated ? (
              <span role="group" aria-label="After treatment" className="flex items-center gap-[3px]">
                <span className="mr-0.5 text-[10.5px] font-bold text-[var(--muted)]">After</span>
                {PV_POST_GRADES.map((g) => (
                  <button
                    key={g}
                    type="button"
                    aria-pressed={pickedCell.post === g}
                    onClick={() => {
                      update((cur) => setPost(cur, picked.point, pickedCell.post === g ? undefined : g));
                      close();
                    }}
                    className={`inline-grid place-items-center rounded-md border border-[var(--border)] font-num text-xs font-semibold ${isPhone ? 'h-10 w-[34px]' : 'h-[30px] w-[28px]'} ${PV_GRADE_CLS[gradeTone(g)]} ${pickedCell.post === g ? 'ring-2 ring-[var(--teal)]' : ''}`}
                  >
                    {g}
                  </button>
                ))}
              </span>
            ) : (
              <span role="group" aria-label="Grade" className="flex items-center gap-[3px]">
                {PV_GRADES.map((g) => (
                  <button
                    key={g}
                    type="button"
                    aria-pressed={pickedCell?.grade === g}
                    onClick={() => {
                      update((cur) => setGrade(cur, picked.point, g));
                      close();
                    }}
                    className={`inline-grid place-items-center rounded-md border border-[var(--border)] font-num text-xs font-semibold ${btnSize} ${PV_GRADE_CLS[gradeTone(g)]} ${pickedCell?.grade === g ? 'ring-2 ring-[var(--teal)]' : ''}`}
                  >
                    {g}
                  </button>
                ))}
              </span>
            )}
            <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-[var(--border)]" />
            <button
              type="button"
              aria-label="Treated today"
              aria-pressed={Boolean(pickedCell?.treated)}
              disabled={!pickedCell?.grade}
              onClick={() => update((cur) => toggleTreated(cur, picked.point))}
              className={`inline-grid place-items-center rounded-md border border-[var(--border)] text-xs font-extrabold disabled:opacity-40 ${btnSize} ${pickedCell?.treated ? 'bg-[var(--teal-light)] text-[var(--teal-strong)] ring-2 ring-[var(--teal)]' : 'text-[var(--teal-strong)]'}`}
            >
              ✓
            </button>
            <button
              type="button"
              aria-label="Clear"
              disabled={!pickedCell}
              onClick={() => clear(picked.point)}
              className={`inline-grid place-items-center rounded-md border border-[var(--border)] text-xs text-[var(--muted)] hover:text-[var(--rust)] disabled:opacity-40 ${btnSize}`}
            >
              ⌫
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
