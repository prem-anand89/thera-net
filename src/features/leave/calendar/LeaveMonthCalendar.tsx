import type { CSSProperties } from 'react';
import { CLOSED_HATCH_STYLE } from '@/components/schedule/scheduleColors';
import { clipToRange, layoutWeekBars, monthWeeks, type CalendarItem } from '@/domain/leaveCalendar';
import { personLabel } from './personLabel';
import type { LeaveCalendarData } from './useLeaveCalendarData';
import { barAriaLabel, barStyle, coverText, monthBarDetail } from './barText';

export interface LayoutProps {
  data: LeaveCalendarData;
  india: boolean;
  today: string;
  min: number | null;
  /** personKey to keep bright; everyone else is dimmed. */
  focus: string | null;
  selectedId: string | null;
  onSelect: (item: CalendarItem, anchor: HTMLElement) => void;
  /** Closed-day names by date ("Christmas"); a closed day without one says "Closed". */
  holidays?: ReadonlyMap<string, string>;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * Month calendar: Monday-first weeks; each leave is one continuous bar per week row (squared with ← / → where it carries
 * across a week edge), stacked in lanes so two leaves on a day never overlap. Each day shows how many therapists are in.
 */
export function LeaveMonthCalendar({ data, india, today, min, focus, selectedId, onSelect, holidays, month }: LayoutProps & { month: string }) {
  const weeks = monthWeeks(month);
  const monthDays = weeks.flat().filter((d): d is string => d !== null);
  // Unclipped, so a leave running into the next month still shows → on the last week.
  const items = data.items.filter((it) => clipToRange(it, monthDays[0], monthDays[monthDays.length - 1]) !== null);
  const byKey = new Map(data.people.map((p) => [p.key, p]));
  const cover = new Map(data.cover.map((c) => [c.date, c]));
  const closedAll = (date: string) => data.people.length > 0 && data.people.every((p) => p.closedOn(date));

  return (
    <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
      <div className="grid grid-cols-7 border-b border-[var(--border)] bg-[var(--paper)]">
        {WEEKDAYS.map((d) => (
          <div key={d} className="px-2 py-1.5 text-xs font-semibold text-[var(--muted)]">
            {d}
          </div>
        ))}
      </div>
      {weeks.map((week, wi) => {
        const bars = layoutWeekBars(week, items);
        const lanes = bars.reduce((n, b) => Math.max(n, b.lane + 1), 0);
        return (
          <div key={wi} className="relative grid grid-cols-7 border-b border-[var(--border)] last:border-b-0" style={{ gridTemplateRows: `auto repeat(${lanes}, 26px) minmax(8px, 1fr)` }}>
            {week.map((date, di) => {
              const edge = di < 6 ? 'border-r border-[var(--border)]' : '';
              const back = { gridColumn: `${di + 1}`, gridRow: `1 / span ${lanes + 2}` };
              if (!date) return <div key={`x${di}`} className={`${edge} bg-[var(--paper)]`} style={back} />;
              const closed = closedAll(date);
              return (
                <div
                  key={`bg-${date}`}
                  className={`min-h-24 ${edge} ${date === today ? 'bg-[var(--teal-mist)]' : ''}`}
                  style={{ ...back, ...(closed ? CLOSED_HATCH_STYLE : {}) }}
                />
              );
            })}
            {week.map((date, di) => {
              if (!date) return null;
              const closed = closedAll(date);
              const c = cover.get(date);
              const below = c && min !== null && c.ifApproved < min;
              return (
                <div key={`hd-${date}`} data-testid={`day-${date}`} className="relative z-10 flex items-center justify-between gap-1 px-2 pb-1 pt-1.5" style={{ gridColumn: `${di + 1}`, gridRow: '1' }}>
                  <span
                    className={`font-display text-sm font-semibold ${date === today ? 'grid h-6 w-6 place-items-center rounded-full bg-[var(--teal)] text-white' : closed ? 'text-[var(--muted)]' : 'text-[var(--ink)]'}`}
                  >
                    {Number(date.slice(8))}
                  </span>
                  {closed ? (
                    <span className="truncate text-hint font-semibold text-[var(--muted)]">{holidays?.get(date) ?? 'Closed'}</span>
                  ) : c ? (
                    <span
                      data-testid={`cover-${date}`}
                      title="Therapists in (now → if waiting leave is approved)"
                      className={`rounded-full px-1.5 text-hint font-semibold ${below ? 'bg-[var(--amber-light)] text-[var(--amber-strong)]' : 'text-[var(--muted)]'}`}
                    >
                      {coverText(c.inNow, c.ifApproved)} in
                    </span>
                  ) : null}
                </div>
              );
            })}
            {bars.map((b) => {
              const p = byKey.get(b.item.personKey);
              const color = p?.color ?? 'var(--slate)';
              const name = p?.label ?? personLabel(data, b.item.personKey);
              const { className, style } = barStyle(b.item, color);
              const dim = focus !== null && focus !== b.item.personKey;
              const spanDays = b.col1 - b.col0 + 1;
              return (
                <button
                  key={`${b.item.id}-${wi}`}
                  type="button"
                  aria-label={barAriaLabel(b.item, name, india)}
                  aria-pressed={selectedId === b.item.id}
                  onClick={(e) => onSelect(b.item, e.currentTarget)}
                  className={`@container relative z-10 mx-1 flex min-w-0 items-center gap-1.5 overflow-hidden rounded-md border-l-4 px-2 text-left text-xs ${className} ${b.contLeft ? 'ml-0 rounded-l-none border-l-0' : ''} ${b.contRight ? 'mr-0 rounded-r-none' : ''} ${dim ? 'opacity-25' : ''} ${selectedId === b.item.id ? 'ring-2 ring-[var(--teal)]' : ''}`}
                  style={{ gridColumn: `${b.col0 + 1} / ${b.col1 + 2}`, gridRow: `${b.lane + 2}`, ...style } as CSSProperties}
                >
                  {b.contLeft && <span aria-hidden="true">←</span>}
                  {/* A narrow bar (a one-day bar on a tablet) shows the name only; the colour says approved, waiting or absent. */}
                  <span className="min-w-0 truncate font-semibold @[9rem]:max-w-[70%] @[9rem]:shrink-0">{name}</span>
                  <span className={`ml-auto hidden min-w-0 truncate text-right font-semibold @[9rem]:inline ${b.item.waiting ? 'text-[var(--amber-strong)]' : ''}`}>{monthBarDetail(b.item, india, spanDays)}</span>
                  {b.contRight && <span aria-hidden="true">→</span>}
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
