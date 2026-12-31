import { useEffect, useRef, useState } from 'react';
import { monthName, type FyMonth } from '@/domain/fiscalYear';
import { segOption, segTrack } from '@/components/ui';
import type { InsightsTrendPeriodMode } from './insightsTrendPeriod';

const PERIODS: { key: Exclude<InsightsTrendPeriodMode, 'mom'>; label: string }[] = [
  { key: '6m', label: '6 months' },
  { key: 'ytd', label: 'Calendar year' },
  { key: 'fy', label: 'Financial year' },
];

const short = (m: FyMonth) => `${monthName(m.month).slice(0, 3)} ${m.year}`;
const keyOf = (m: FyMonth) => m.year * 12 + m.month - 1;
const step = 'inline-flex min-h-9 w-8 items-center justify-center text-base font-semibold text-[var(--teal)] hover:bg-[var(--paper)] disabled:opacity-35';

/**
 * The month every card on Numbers follows, in the bar that stays while the page scrolls. The arrows move one month;
 * the name opens the year's months and how many months the charts show.
 */
export function NumbersMonthPicker({
  month,
  current,
  period,
  windowLabel,
  onMonth,
  onPeriod,
}: {
  month: FyMonth;
  /** The clinic's month today: nothing later can be picked. */
  current: FyMonth;
  period: InsightsTrendPeriodMode;
  windowLabel: string;
  onMonth: (m: FyMonth) => void;
  /** Left out for people who see no charts over time. */
  onPeriod?: (p: InsightsTrendPeriodMode) => void;
}) {
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(month.year);
  const box = useRef<HTMLDivElement>(null);
  const isCurrent = keyOf(month) === keyOf(current);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  const move = (delta: 1 | -1) => {
    const k = keyOf(month) + delta;
    onMonth({ year: Math.floor(k / 12), month: (k % 12) + 1 });
  };

  return (
    <div ref={box} className="relative shrink-0" data-testid="numbers-month">
      <div className="inline-flex items-center overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
        <button type="button" aria-label="Previous month" className={step} onClick={() => move(-1)}>‹</button>
        <button
          type="button"
          aria-expanded={open}
          aria-haspopup="dialog"
          className="min-h-9 whitespace-nowrap px-1 text-sm font-semibold text-[var(--ink)] hover:text-[var(--teal-strong)]"
          onClick={() => { setYear(month.year); setOpen((v) => !v); }}
        >
          {short(month)} <span aria-hidden="true" className="text-[var(--muted)]">▾</span>
        </button>
        <button type="button" aria-label="Next month" className={step} disabled={isCurrent} onClick={() => move(1)}>›</button>
      </div>

      {open && (
        <div role="dialog" aria-label="Pick a month" className="absolute left-0 top-full z-30 mt-2 w-72 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-lg">
          <div className="flex items-center justify-between">
            <button type="button" aria-label="Year before" className={`${step} rounded-lg`} onClick={() => setYear((y) => y - 1)}>‹</button>
            <span className="font-num text-sm font-semibold text-[var(--ink)]">{year}</span>
            <button type="button" aria-label="Year after" className={`${step} rounded-lg`} disabled={year >= current.year} onClick={() => setYear((y) => y + 1)}>›</button>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {Array.from({ length: 12 }, (_, i) => {
              const m = { year, month: i + 1 };
              const on = keyOf(m) === keyOf(month);
              return (
                <button
                  key={i}
                  type="button"
                  aria-pressed={on}
                  disabled={keyOf(m) > keyOf(current)}
                  onClick={() => { onMonth(m); setOpen(false); }}
                  className={`min-h-9 rounded-lg text-sm disabled:opacity-35 ${on ? 'bg-[var(--teal)] font-semibold text-white' : 'text-[var(--ink)] enabled:hover:bg-[var(--paper)]'}`}
                >
                  {monthName(i + 1).slice(0, 3)}
                </button>
              );
            })}
          </div>
          {!isCurrent && (
            <button type="button" className="min-h-8 text-sm font-medium text-[var(--teal)] hover:underline" onClick={() => { onMonth(current); setOpen(false); }}>
              Back to this month
            </button>
          )}
          {onPeriod && (
            <div className="space-y-1.5 border-t border-[var(--border)] pt-3">
              <p className="text-xs text-[var(--muted)]">Charts show {windowLabel}</p>
              <div className={segTrack} role="group" aria-label="Charts show">
                {PERIODS.map((p) => {
                  const on = (period === 'mom' ? '6m' : period) === p.key;
                  return <button key={p.key} type="button" aria-pressed={on} className={`${segOption(on)} !px-2`} onClick={() => onPeriod(p.key)}>{p.label}</button>;
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
