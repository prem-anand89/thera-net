/**
 * The PV grade popover, shared by the assessment grid and the session-note FM block (C1, 2026-12-04):
 * shows the Before grades (with ✓ and ⌫), and once ✓ is ticked shows Before and After together so the
 * before grade can be corrected without unticking. Opens beside the cell and closes on Escape, outside tap,
 * scroll or resize.
 */
import { useEffect, useRef } from 'react';
import { gradeTone, setGrade, setPost, toggleTreated } from '@/domain/fm/fmGrid';
import {
  PV_GRADES,
  PV_POST_GRADES,
  type FmCell,
  type FmModuleV1,
  type FmPlane,
  type FmSegment,
  type FmSide,
} from '@/domain/fm/fmPayload';
import { PV_GRADE_CLS } from '../assessmentColours';

export type PvPoint = { segment: FmSegment; side: FmSide; plane: FmPlane };
export const sideWord = (s: FmSide) => (s === 'Right' ? 'right' : 'left');

/** Beside the cell (right, else left), centred on it; above / below only when neither side fits. */
export function popoverPosition(el: HTMLElement, isPhone: boolean): { top: number; left: number } {
  const r = el.getBoundingClientRect();
  const W = isPhone ? 340 : 316;
  const H = 136;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left = r.right + 8;
  if (left + W > vw - 8) left = r.left - W - 8;
  let top = Math.max(8, Math.min(r.top + r.height / 2 - H / 2, vh - H - 8));
  if (left < 8) {
    left = Math.max(8, Math.min(r.left + r.width / 2 - W / 2, vw - W - 8));
    top = r.bottom + 6 + H > vh ? Math.max(8, r.top - H - 6) : r.bottom + 6;
  }
  return { top, left };
}

export function PvPopover({
  point,
  cell,
  top,
  left,
  isPhone,
  update,
  onToggleTreated,
  onClear,
  onClose,
}: {
  point: PvPoint;
  cell?: FmCell;
  top: number;
  left: number;
  isPhone: boolean;
  update: (fn: (cur: FmModuleV1 | undefined) => FmModuleV1) => void;
  onToggleTreated?: () => void;
  onClear: () => void;
  /** `refocus` is true when it was closed from the keyboard or by choosing a grade. */
  onClose: (refocus: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const btnSize = isPhone ? 'h-10 w-9' : 'h-[30px] w-[30px]';

  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus();
    // Heard before the window around it (a session note's FM window, full screen): the first Escape closes only this box.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onClose(true);
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element;
      if (ref.current?.contains(t) || t.closest?.('[data-pv-cell]')) return;
      onClose(false);
    };
    // Position goes stale when anything scrolls; closing is simpler than tracking (prototype rule).
    const onScroll = () => onClose(false);
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`Grade ${point.segment} ${sideWord(point.side)} ${point.plane}`}
      data-testid="pv-popover"
      style={{ top, left }}
      className="fixed z-50 space-y-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 shadow-lg"
    >
      <div className="text-hint text-[var(--muted)]">
        {point.segment} · {point.side === 'Right' ? 'R' : 'L'} · {point.plane}
      </div>
      <div className="flex items-center gap-[3px]">
        {cell?.treated && (
          <span className="w-10 shrink-0 text-hint font-bold text-[var(--muted)]">Before</span>
        )}
        <span role="group" aria-label="Grade" className="flex items-center gap-[3px]">
          {PV_GRADES.map((g) => (
            <button
              key={g}
              type="button"
              aria-pressed={cell?.grade === g}
              onClick={() => {
                update((cur) => setGrade(cur, point, g));
                onClose(true);
              }}
              className={`inline-grid place-items-center rounded-md border border-[var(--border)] font-num text-xs font-semibold ${btnSize} ${PV_GRADE_CLS[gradeTone(g)]} ${cell?.grade === g ? 'ring-2 ring-[var(--teal)]' : ''}`}
            >
              {g}
            </button>
          ))}
        </span>
        <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-[var(--border)]" />
        <button
          type="button"
          aria-label="Treated today"
          aria-pressed={Boolean(cell?.treated)}
          disabled={!cell?.grade}
          onClick={() => (onToggleTreated ? onToggleTreated() : update((cur) => toggleTreated(cur, point)))}
          className={`inline-grid place-items-center rounded-md border border-[var(--border)] text-xs font-extrabold disabled:opacity-40 ${btnSize} ${cell?.treated ? 'bg-[var(--teal-light)] text-[var(--teal-strong)] ring-2 ring-[var(--teal)]' : 'text-[var(--teal-strong)]'}`}
        >
          ✓
        </button>
        <button
          type="button"
          aria-label="Clear"
          disabled={!cell}
          onClick={onClear}
          className={`inline-grid place-items-center rounded-md border border-[var(--border)] text-xs text-[var(--muted)] hover:text-[var(--rust)] disabled:opacity-40 ${btnSize}`}
        >
          ⌫
        </button>
      </div>
      {cell?.treated && (
        <div className="flex items-center gap-[3px]">
          <span className="w-10 shrink-0 text-hint font-bold text-[var(--muted)]">After</span>
          <span role="group" aria-label="After treatment" className="flex items-center gap-[3px]">
            {PV_POST_GRADES.map((g) => (
              <button
                key={g}
                type="button"
                aria-pressed={cell.post === g}
                onClick={() => {
                  update((cur) => setPost(cur, point, cell.post === g ? undefined : g));
                  onClose(true);
                }}
                className={`inline-grid place-items-center rounded-md border border-[var(--border)] font-num text-xs font-semibold ${isPhone ? 'h-10 w-[34px]' : 'h-[30px] w-[28px]'} ${PV_GRADE_CLS[gradeTone(g)]} ${cell.post === g ? 'ring-2 ring-[var(--teal)]' : ''}`}
              >
                {g}
              </button>
            ))}
          </span>
        </div>
      )}
    </div>
  );
}
