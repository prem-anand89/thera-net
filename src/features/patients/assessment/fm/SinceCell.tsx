/**
 * Card 1's Since cell (FM polish B3): reads as a sentence ("2 weeks", with "first 3 years ago" underneath)
 * or a dashed "Add duration" button when empty. Pressing opens a small portalled popover (fixed-positioned so
 * the table's horizontal scroll wrapper never clips it) with `Since [n][unit]` and, unless the primary episode
 * is First, `First started [n][months|years]`. No Done button — outside tap, Escape or Enter closes.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/Button';
import { durationText, type ExactDuration } from '@/domain/assessment/duration';
import type { SinceBand } from '@/domain/assessment/payload';
import { sinceText } from '@/domain/assessment/sentences/secondary';
import { DurationInput, FIRST_STARTED_UNITS } from '../DurationInput';

export function SinceCell({
  segment,
  durationExact,
  sinceBand,
  durationDerived,
  derivedText,
  firstEpisode,
  hideFirst,
  readOnly,
  onDurationChange,
  onFirstEpisodeChange,
}: {
  segment: string;
  durationExact?: ExactDuration;
  sinceBand?: SinceBand;
  durationDerived?: boolean;
  derivedText?: string;
  firstEpisode?: ExactDuration;
  hideFirst: boolean;
  readOnly: boolean;
  onDurationChange: (d: ExactDuration | null) => void;
  onFirstEpisodeChange: (d: ExactDuration | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number } | null>(null);

  const place = useCallback(() => {
    const r = box.current?.querySelector('[data-since-btn]')?.getBoundingClientRect();
    if (!r) return;
    const width = Math.min(260, window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    setPos(
      below >= 110 || below >= above
        ? { top: r.bottom + 4, left }
        : { bottom: window.innerHeight - r.top + 4, left }
    );
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !pop.current?.contains(t)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const exactLabel = durationExact ? durationText(durationExact) : '';
  const bandLabel = !exactLabel && sinceBand ? sinceText(sinceBand) : '';
  const firstLabel = !hideFirst && firstEpisode ? `first ${durationText(firstEpisode)} ago` : '';

  if (durationDerived) {
    return (
      <div className="space-y-0.5">
        <span className="text-label text-[var(--ink)]">{derivedText ?? '—'}</span>
        {!readOnly && (
          <span className="block text-hint text-[var(--muted)]">from the injury / surgery date</span>
        )}
        {firstLabel && <span className="block text-hint text-[var(--muted)]">{firstLabel}</span>}
      </div>
    );
  }

  if (readOnly) {
    return (
      <div className="space-y-0.5">
        <span className={exactLabel ? 'text-label text-[var(--ink)]' : 'text-label text-[var(--muted)]'}>
          {exactLabel || bandLabel || '—'}
        </span>
        {firstLabel && <span className="block text-hint text-[var(--muted)]">{firstLabel}</span>}
      </div>
    );
  }

  const isEmpty = !exactLabel && !bandLabel;

  return (
    <span ref={box} className="inline-flex max-w-full items-center">
      <Button
        data-since-btn=""
        type="button"
        aria-expanded={open}
        aria-label={`${segment} since`}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex min-h-8 max-w-full flex-col items-start justify-center rounded-md border px-2 py-0.5 text-left transition-colors focus-visible:border-[var(--teal)] focus-visible:outline-none ${
          isEmpty
            ? 'border-dashed border-[var(--amber)] text-xs font-medium text-[var(--amber-strong)] hover:border-[var(--teal)] hover:text-[var(--teal)]'
            : open
              ? 'border-[var(--border)] bg-[var(--surface)]'
              : 'border-transparent hover:border-[var(--border)]'
        }`}
      >
        {isEmpty ? (
          <span>Add duration</span>
        ) : (
          <span className={exactLabel ? 'text-label text-[var(--ink)]' : 'text-label text-[var(--muted)]'}>
            {exactLabel || bandLabel}
          </span>
        )}
        {firstLabel && <span className="block text-hint text-[var(--muted)]">{firstLabel}</span>}
      </Button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={pop}
            role="group"
            aria-label={`${segment} duration`}
            style={{ top: pos.top, bottom: pos.bottom, left: pos.left }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') setOpen(false);
            }}
            className="fixed z-50 grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-2.5 shadow-lg"
          >
            <span className="whitespace-nowrap text-xs font-semibold text-[var(--muted)]">
              Since
            </span>
            <DurationInput
              label={`${segment} duration`}
              value={durationExact}
              legacyBand={sinceBand}
              compact
              onChange={onDurationChange}
            />
            {!hideFirst && (
              <>
                <span className="whitespace-nowrap text-xs font-semibold text-[var(--muted)]">
                  First started
                </span>
                <DurationInput
                  label={`${segment} first started`}
                  value={firstEpisode}
                  units={FIRST_STARTED_UNITS}
                  defaultUnit="years"
                  compact
                  onChange={onFirstEpisodeChange}
                />
              </>
            )}
          </div>,
          document.body
        )}
    </span>
  );
}
