/**
 * FM Card 3 — Palpatory verification grid (FM plan rev 3.1, §4.3). Kept from the prototype: 10 points per side,
 * three layouts, rows by visit date and segment, earlier visits dimmed and read-only, the grade popover
 * (1 · 2 · 2+ · 3 · 3+ | ✓ | ⌫), ✓ top-right, side / visit / layout filters, small cells.
 * New: the optional after-treatment row in the popover (shown once ✓), the original grade small top-left when an
 * after-grade is given, ⌫ with Undo, Both from tablet up and one side on phones, earlier visits read from earlier notes.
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

type SideView = FmSide | 'Both';
type Point = { segment: FmSegment; side: FmSide; plane: FmPlane };

const segName = (s: FmSegment) => SEGMENT_NAMES[s === 'CP1' || s === 'CP2' || s === 'CP3' ? 'CP' : s] ?? s;
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const sideWord = (s: FmSide) => (s === 'Right' ? 'right' : 'left');

function cellLabel(p: Point, c: FmCell | undefined): string {
  const base = `${p.segment} ${sideWord(p.side)} ${p.plane}`;
  if (!c?.grade) return `${base}, not graded`;
  return `${base}, grade ${c.grade}${c.treated ? ', treated' : ''}${c.post !== undefined ? `, after treatment ${c.post}` : ''}`;
}

/** One small grid cell: the current grade in the centre, the original small top-left when re-checked, ✓ top-right. */
function PvCell({
  point,
  cell,
  prior,
  earlierVisit,
  picked,
  onOpen,
  cellRef,
}: {
  point: Point;
  cell?: FmCell;
  /** Not editable (an earlier visit, or a read-only note). */
  prior?: boolean;
  /** Said to screen readers when the cell belongs to an earlier visit. */
  earlierVisit?: boolean;
  picked?: boolean;
  onOpen?: (el: HTMLButtonElement) => void;
  cellRef?: (el: HTMLButtonElement | null) => void;
}) {
  const cur = cell?.post ?? cell?.grade;
  const tone = cur !== undefined ? PV_GRADE_CLS[gradeTone(cur)] : '';
  const cls = `relative inline-grid h-[26px] w-[30px] place-items-center rounded font-num text-xs font-semibold tabular-nums ${
    cur !== undefined ? `${tone} border border-black/5` : 'border border-dashed border-[var(--border)]'
  } ${picked ? 'ring-2 ring-[var(--teal)] ring-offset-1' : ''}`;
  const inner = (
    <>
      {cell?.post !== undefined && <span className="absolute left-[3px] top-px text-[8px] leading-none opacity-75">{cell.grade}</span>}
      {cur}
      {cell?.treated && <span className="absolute right-[3px] top-px text-[9px] font-extrabold leading-none text-[var(--teal-strong)]">✓</span>}
    </>
  );
  if (prior) {
    return (
      <span role="img" aria-label={`${cellLabel(point, cell)}${earlierVisit ? ' (earlier visit)' : ''}`} className={`${cls} ${earlierVisit ? 'opacity-55' : ''}`}>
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
      className={`${cls} focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--teal)]`}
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
  isPhone = false,
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  /** Earlier visits of the episode (read from earlier notes, never copied). */
  earlier?: readonly EarlierVisit[];
  isPhone?: boolean;
}) {
  const notifyRemove = useUndoRemove();
  const fm = readFm(payload);
  const cells = fm?.cells ?? [];
  const byKey = new Map(cells.map((c) => [cellKey(c), c]));
  const card1 = fmSegmentRows(payload).map((r) => r.segment);
  const complaintSide = payload.chiefComplaint.side;

  const [added, setAdded] = useState<FmSegment[]>([]);
  const [layout, setLayout] = useState<PvLayout>('cf-cc');
  const [visit, setVisit] = useState<'all' | 'today'>('all');
  const [showOlder, setShowOlder] = useState(false);
  const [sideView, setSideView] = useState<SideView>(() =>
    isPhone ? (complaintSide === 'Left' ? 'Left' : 'Right') : 'Both',
  );
  const [addGroup, setAddGroup] = useState<ComplaintAreaGroup | null>(null);
  const [picked, setPicked] = useState<{ point: Point; top: number; left: number } | null>(null);
  const cellRefs = useRef(new Map<string, HTMLButtonElement>());
  const popRef = useRef<HTMLDivElement>(null);

  // A phone never shows Both.
  const effSide: SideView = isPhone && sideView === 'Both' ? (complaintSide === 'Left' ? 'Left' : 'Right') : sideView;
  const sides: FmSide[] = effSide === 'Both' ? ['Right', 'Left'] : [effSide];
  const planes = layoutPlanes(layout);
  const groups = PV_LAYOUTS[layout];
  const counts = sideCounts(cells);
  const todaySegs = todayGridSegments(card1, cells, added);
  const visits = orderEarlierVisits(earlier);
  const shownVisits = visit === 'today' ? [] : showOlder ? visits : visits.slice(-2);
  const olderHidden = visit === 'all' && !showOlder ? visits.length - shownVisits.length : 0;

  const update = (fn: (cur: FmModuleV1 | undefined) => FmModuleV1) => onChange((prev) => withFm(prev, fn(readFm(prev))));

  const close = useCallback((refocus = true) => {
    setPicked((cur) => {
      if (cur && refocus) cellRefs.current.get(cellKey(cur.point))?.focus();
      return null;
    });
  }, []);

  useEffect(() => {
    if (!picked) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (popRef.current?.contains(t)) return;
      if ([...cellRefs.current.values()].some((el) => el.contains(t))) return;
      close(false);
    };
    // Position goes stale when anything scrolls; closing is simpler than tracking (prototype rule).
    const onScroll = () => close(false);
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [picked, close]);

  useEffect(() => {
    if (picked) popRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, [picked]);

  function open(point: Point, el: HTMLButtonElement) {
    if (readOnly) return;
    if (picked && cellKey(picked.point) === cellKey(point)) {
      close();
      return;
    }
    const r = el.getBoundingClientRect();
    const W = 232;
    const left = Math.max(8, Math.min(r.left + r.width / 2 - W / 2, window.innerWidth - W - 8));
    const above = r.top - 96;
    setPicked({ point, top: above < 8 ? r.bottom + 6 : above, left });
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

  const renderRow = (seg: FmSegment, source: { date?: string; cells: Map<string, FmCell> }, prior: boolean, key: string) => (
    <tr key={key} data-testid={prior ? 'pv-prior-row' : 'pv-row'} className="border-b border-[var(--border)]/50">
      <td className="sticky left-0 z-[1] w-14 bg-[var(--surface)] px-2 text-left font-num text-[11px] text-[var(--muted)]">
        {source.date ? dm(source.date) : 'Today'}
      </td>
      <td className="sticky left-14 z-[1] w-12 bg-[var(--surface)] px-1 font-num text-xs font-semibold shadow-[2px_0_0_var(--border)]" title={segName(seg)}>
        {seg}
      </td>
      {sides.map((side, si) =>
        planes.map((plane, pi) => {
          const point = { segment: seg, side, plane };
          const k = cellKey(point);
          const divider = (si > 0 && pi === 0) || (pi > 0 && groupOf(plane) !== groupOf(planes[pi - 1]));
          return (
            <td key={`${side}-${plane}`} className={`px-[3px] py-[3px] text-center ${divider ? (si > 0 && pi === 0 ? 'border-l-[3px] border-[var(--border)]' : 'border-l-2 border-[var(--border)]') : ''}`}>
              <PvCell
                point={point}
                cell={source.cells.get(k)}
                prior={prior || readOnly}
                earlierVisit={prior}
                picked={!prior && picked !== null && cellKey(picked.point) === k}
                onOpen={(el) => open(point, el)}
                cellRef={(el) => {
                  if (el) cellRefs.current.set(k, el);
                  else cellRefs.current.delete(k);
                }}
              />
            </td>
          );
        }),
      )}
      <td className="px-1">
        {!prior && !readOnly && !card1.includes(seg) && (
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
    </tr>
  );
  const groupOf = (plane: FmPlane) => groups.find((g) => g.planes.includes(plane))?.group;

  return (
    <section id="fm-card-grid" data-testid="fm-card-grid" className="scroll-mt-28 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="font-display text-[15px] font-semibold text-[var(--ink)]">3 · Palpatory verification</h3>
        <span className="text-xs text-[var(--muted)]">Tap a box, pick its grade · ✓ treated today · ⌫ clears (Undo)</span>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
        <span className="flex items-center gap-1.5">
          <span className="font-medium text-[var(--muted)]">Side</span>
          <span role="group" aria-label="Side" className="inline-flex overflow-hidden rounded-md border border-[var(--border)]">
            {(isPhone ? (['Right', 'Left'] as const) : (['Right', 'Left', 'Both'] as const)).map((s) => (
              <button key={s} type="button" aria-pressed={effSide === s} onClick={() => setSideView(s)} className={filterBtn(effSide === s)}>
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
      </div>

      {isPhone && (
        <div data-testid="pv-phone-cards" className="space-y-2">
          {[
            ...shownVisits.flatMap((v) => {
              const vCells = new Map((v.fm.cells ?? []).filter((c) => c.grade).map((c) => [cellKey(c), c]));
              return [...new Set([...vCells.values()].map((c) => c.segment))]
                .sort(bySegmentOrder)
                .map((seg) => ({ seg, date: v.date as string | undefined, cells: vCells, prior: true, key: `p-${v.date}-${v.kind}-${seg}` }));
            }),
            ...todaySegs.map((seg) => ({ seg, date: undefined as string | undefined, cells: byKey, prior: false, key: `t-${seg}` })),
          ].map((row) => (
            <div key={row.key} data-testid={row.prior ? 'pv-prior-card' : 'pv-card'} className={`rounded-lg border border-[var(--border)] p-2 ${row.prior ? 'bg-[var(--paper)]' : ''}`}>
              <div className="mb-1.5 flex items-baseline gap-2 text-xs">
                <span className="font-num font-semibold">{row.seg}</span>
                <span className="text-[var(--muted)]">{segName(row.seg)} · {effSide === 'Left' ? 'L' : 'R'}</span>
                <span className="ml-auto font-num text-[11px] text-[var(--muted)]">{row.date ? dm(row.date) : 'Today'}</span>
              </div>
              <div className="grid grid-cols-5 gap-x-1 gap-y-1.5">
                {planes.map((plane) => {
                  const point = { segment: row.seg, side: sides[0], plane };
                  const k = cellKey(point);
                  return (
                    <div key={plane} className="flex flex-col items-center gap-0.5">
                      <span className={`text-[10px] font-semibold ${['AL', 'AM', 'RL', 'RM'].includes(plane) ? 'text-[#6a4c7d]' : 'text-[var(--teal-strong)]'}`}>{plane}</span>
                      <PvCell
                        point={point}
                        cell={row.cells.get(k)}
                        prior={row.prior || readOnly}
                        earlierVisit={row.prior}
                        picked={!row.prior && picked !== null && cellKey(picked.point) === k}
                        onOpen={(el) => open(point, el)}
                        cellRef={(el) => {
                          if (row.prior) return;
                          if (el) cellRefs.current.set(k, el);
                          else cellRefs.current.delete(k);
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {!isPhone && (
      <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
        <table className="border-separate border-spacing-0 text-xs" aria-label="Palpatory verification grid">
          <thead>
            <tr>
              <th rowSpan={3} className="sticky left-0 z-[2] w-14 bg-[var(--paper)] px-2 text-left text-[10.5px] font-semibold uppercase text-[var(--muted)]">Date</th>
              <th rowSpan={3} className="sticky left-14 z-[2] w-12 bg-[var(--paper)] px-1 text-[10.5px] font-semibold uppercase text-[var(--muted)] shadow-[2px_0_0_var(--border)]">Seg</th>
              {sides.map((s, si) => (
                <th key={s} colSpan={planes.length} className={`bg-[var(--teal-light)] py-1 text-[11px] font-semibold tracking-wide text-[var(--teal-strong)] ${si > 0 ? 'border-l-[3px] border-[var(--border)]' : ''}`}>
                  {s === 'Right' ? 'RIGHT' : 'LEFT'}
                </th>
              ))}
              <th rowSpan={3} className="bg-[var(--paper)]" aria-hidden="true" />
            </tr>
            <tr>
              {sides.map((s, si) =>
                groups.map((g, gi) => (
                  <th key={`${s}-${g.group}`} colSpan={g.planes.length} className={`bg-[var(--paper)] py-0.5 text-[10px] font-semibold text-[var(--muted)] ${si > 0 && gi === 0 ? 'border-l-[3px] border-[var(--border)]' : gi > 0 ? 'border-l-2 border-[var(--border)]' : ''}`}>
                    {g.group}
                  </th>
                )),
              )}
            </tr>
            <tr>
              {sides.map((s, si) =>
                planes.map((p, pi) => (
                  <th key={`${s}-${p}`} scope="col" className={`bg-[var(--paper)] px-[3px] py-1 text-[10.5px] font-semibold ${['AL', 'AM', 'RL', 'RM'].includes(p) ? 'text-[#6a4c7d]' : 'text-[var(--teal-strong)]'} ${si > 0 && pi === 0 ? 'border-l-[3px] border-[var(--border)]' : pi > 0 && groupOf(p) !== groupOf(planes[pi - 1]) ? 'border-l-2 border-[var(--border)]' : ''}`}>
                    {p}
                  </th>
                )),
              )}
            </tr>
          </thead>
          <tbody>
            {olderHidden > 0 && (
              <tr>
                <td colSpan={planes.length * sides.length + 3} className="px-2 py-1">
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
                  <td colSpan={planes.length * sides.length + 3} className="bg-[var(--paper)] px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                    Earlier visit · {dm(v.date)} {v.kind === 'session' ? 'session note' : 'assessment'}
                  </td>
                </tr>,
                ...segs.map((seg) => renderRow(seg, { date: v.date, cells: vCells }, true, `p-${v.date}-${v.kind}-${seg}`)),
              ];
            })}
            {shownVisits.length > 0 && (
              <tr>
                <td colSpan={planes.length * sides.length + 3} className="bg-[var(--paper)] px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Today
                </td>
              </tr>
            )}
            {todaySegs.map((seg) => renderRow(seg, { cells: byKey }, false, `t-${seg}`))}
            {todaySegs.length === 0 && (
              <tr>
                <td colSpan={planes.length * sides.length + 3} className="px-2 py-3 text-xs text-[var(--muted)]">
                  No segments yet — add them in Card 1, or add one to the grid below.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      )}

      {!readOnly && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-semibold text-[var(--muted)]">+ Add segment to grid:</span>
            {COMPLAINT_AREA_GROUPS.map((g) => (
              <ChipButton key={g.key} selected={addGroup === g.key} onClick={() => setAddGroup(addGroup === g.key ? null : g.key)}>
                {g.label}
              </ChipButton>
            ))}
          </div>
          {addGroup && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Segments to add to the grid">
              {segmentsOfGroup(addGroup, true)
                .filter((s) => !todaySegs.includes(s))
                .map((s) => (
                  <ChipButton key={s} selected={false} onClick={() => { setAdded((a) => [...a, s]); setAddGroup(null); }}>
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
        <span className="text-[var(--muted)]">{graded} point{graded === 1 ? '' : 's'} graded today</span>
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
          style={{ top: picked.top, left: picked.left, width: 232 }}
          className="fixed z-50 space-y-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 shadow-lg"
        >
          <div className="text-[11px] text-[var(--muted)]">
            {picked.point.segment} · {picked.point.side === 'Right' ? 'R' : 'L'} · {picked.point.plane}
          </div>
          <div className="flex items-center gap-[3px]" role="group" aria-label="Grade">
            {PV_GRADES.map((g) => (
              <button
                key={g}
                type="button"
                aria-pressed={pickedCell?.grade === g}
                onClick={() => {
                  update((cur) => setGrade(cur, picked.point, g));
                  close();
                }}
                className={`inline-grid h-7 w-[30px] place-items-center rounded-md border border-[var(--border)] font-num text-xs font-semibold ${PV_GRADE_CLS[gradeTone(g)]} ${pickedCell?.grade === g ? 'ring-2 ring-[var(--teal)]' : ''}`}
              >
                {g}
              </button>
            ))}
            <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-[var(--border)]" />
            <button
              type="button"
              aria-label="Treated today"
              aria-pressed={Boolean(pickedCell?.treated)}
              disabled={!pickedCell?.grade}
              onClick={() => update((cur) => toggleTreated(cur, picked.point))}
              className={`inline-grid h-7 w-[30px] place-items-center rounded-md border border-[var(--border)] text-xs font-extrabold disabled:opacity-40 ${pickedCell?.treated ? 'bg-[var(--teal-light)] text-[var(--teal-strong)] ring-2 ring-[var(--teal)]' : 'text-[var(--teal-strong)]'}`}
            >
              ✓
            </button>
            <button
              type="button"
              aria-label="Clear"
              disabled={!pickedCell}
              onClick={() => clear(picked.point)}
              className="inline-grid h-7 w-[30px] place-items-center rounded-md border border-[var(--border)] text-xs text-[var(--muted)] hover:text-[var(--rust)] disabled:opacity-40"
            >
              ⌫
            </button>
          </div>
          {pickedCell?.treated && (
            <div className="flex items-center gap-[3px]" role="group" aria-label="After treatment">
              <span className="w-9 text-[10.5px] font-bold text-[var(--muted)]">After</span>
              {PV_POST_GRADES.map((g) => (
                <button
                  key={g}
                  type="button"
                  aria-pressed={pickedCell.post === g}
                  onClick={() => {
                    update((cur) => setPost(cur, picked.point, pickedCell.post === g ? undefined : g));
                    close();
                  }}
                  className={`inline-grid h-7 w-[26px] place-items-center rounded-md border border-[var(--border)] font-num text-[11px] font-semibold ${PV_GRADE_CLS[gradeTone(g)]} ${pickedCell.post === g ? 'ring-2 ring-[var(--teal)]' : ''}`}
                >
                  {g}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

