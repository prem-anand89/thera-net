import type { CSSProperties } from 'react';
import { clipToRange, layoutWeekBars, monthWeeks, type CalendarItem } from '@/domain/leaveCalendar';
import { personLabel } from './personLabel';
import type { LeaveCalendarData } from './useLeaveCalendarData';
import { barAriaLabel, barStyle, monthBarDetail, shortText } from './barText';

export interface LayoutProps {
  data: LeaveCalendarData;
  india: boolean;
  today: string;
  min: number | null;
  selectedId: string | null;
  onSelect: (item: CalendarItem, anchor: HTMLElement) => void;
  /** Closed-day names by date ("Christmas"); a closed day without one says "Closed". */
  holidays?: ReadonlyMap<string, string>;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * Month calendar: Monday-first weeks; each leave is one continuous bar per week row (squared off where it carries
 * across a week edge), stacked in lanes so two leaves on a day never overlap. How many therapists are in shows only on a day from today that is under the clinic's minimum.
 */
export function LeaveMonthCalendar({ data, india, today, min, selectedId, onSelect, holidays, month }: LayoutProps & { month: string }) {
  const weeks = monthWeeks(month);
  const monthDays = weeks.flat().filter((d): d is string => d !== null);
  // Unclipped, so a leave running into the next month still runs off the last week.
  const items = data.items.filter((it) => clipToRange(it, monthDays[0], monthDays[monthDays.length - 1]) !== null);
  const byKey = new Map(data.people.map((p) => [p.key, p]));
  const cover = new Map(data.cover.map((c) => [c.date, c]));
  const stale = new Set(data.stale.map((x) => x.request.id));
  const closedAll = (date: string) => data.people.length > 0 && data.people.every((p) => p.closedOn(date));

  return (
    <div className="overflow-hidden rounded-2xl bg-[var(--surface)]">
      <div className="grid grid-cols-7 border-b border-[var(--border)]">
        {WEEKDAYS.map((d) => (
          <div key={d} className="px-3 pb-2 pt-3 text-xs text-[var(--muted)]">
            {d}
          </div>
        ))}
      </div>
      {weeks.map((week, wi) => {
        const bars = layoutWeekBars(week, items);
        const lanes = bars.reduce((n, b) => Math.max(n, b.lane + 1), 0);
        return (
          <div key={wi} className="relative grid grid-cols-7 border-b border-[var(--border)] last:border-b-0" style={{ gridTemplateRows: `auto repeat(${lanes}, 30px) minmax(8px, 1fr)` }}>
            {week.map((date, di) => {
              const edge = di < 6 ? 'border-r border-[var(--border)]' : '';
              const back = { gridColumn: `${di + 1}`, gridRow: `1 / span ${lanes + 2}` };
              if (!date) return <div key={`x${di}`} className={`${edge} bg-[var(--paper)]/60`} style={back} />;
              const closed = closedAll(date);
              return (
                <div
                  key={`bg-${date}`}
                  className={`min-h-[5.25rem] ${edge} ${closed ? 'bg-[var(--paper)]/60' : ''}`}
                  style={back}
                />
              );
            })}
            {week.map((date, di) => {
              if (!date) return null;
              const closed = closedAll(date);
              const c = cover.get(date);
              const short = c && date >= today ? shortText(c, min) : null;
              return (
                <div key={`hd-${date}`} data-testid={`day-${date}`} className="@container relative z-10 flex min-w-0 items-center justify-between gap-1 px-3 pb-1.5 pt-2" style={{ gridColumn: `${di + 1}`, gridRow: '1' }}>
                  <span
                    className={`text-sm ${date === today ? '-ml-1.5 grid h-6 w-6 place-items-center rounded-full bg-[var(--teal)] font-medium text-white' : closed ? 'text-[var(--muted)]' : 'text-[var(--ink)]'}`}
                  >
                    {Number(date.slice(8))}
                  </span>
                  {closed ? (
                    <span className="truncate text-xs text-[var(--muted)]">{holidays?.get(date) ?? 'Closed'}</span>
                  ) : short ? (
                    <span data-testid={`cover-${date}`} title={`${short}. The clinic's minimum is ${min}.`} className="truncate text-xs font-medium text-[var(--amber-strong)]">
                      {/* A narrow day (a tablet, or Approvals open beside): the number alone, in the same amber. */}
                      <span className="hidden @[8.25rem]:inline">{short}</span>
                      <span className="@[8.25rem]:hidden" aria-hidden="true">
                        {short.replace(/^Only /, '').replace(/ if approved$/, '')}
                      </span>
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
              const recount = b.item.request ? stale.has(b.item.request.id) : false;
              return (
                <button
                  key={`${b.item.id}-${wi}`}
                  type="button"
                  aria-label={`${barAriaLabel(b.item, name, india)}${recount ? ', no longer matches the shift' : ''}`}
                  title={`${name}, ${monthBarDetail(b.item, india, b.contRight)}`}
                  aria-pressed={selectedId === b.item.id}
                  onClick={(e) => onSelect(b.item, e.currentTarget)}
                  className={`@container relative z-10 mx-1.5 mb-1 flex min-w-0 items-center gap-1.5 overflow-hidden rounded-lg px-2 text-left text-label ${className} ${b.contLeft ? 'ml-0 rounded-l-none border-l-0' : ''} ${b.contRight ? 'mr-0 rounded-r-none border-r-0' : ''} ${selectedId === b.item.id ? 'ring-2 ring-[var(--teal)]' : ''}`}
                  style={{ gridColumn: `${b.col0 + 1} / ${b.col1 + 2}`, gridRow: `${b.lane + 2}`, ...style } as CSSProperties}
                >
                  {/* A narrow bar (a one-day bar on a tablet) shows the name only; its look says approved, to approve or absent. */}
                  <span className="min-w-0 truncate font-semibold @[8rem]:max-w-[60%] @[8rem]:shrink-0">{name}</span>
                  <span className="hidden min-w-0 truncate @[8rem]:inline">{recount ? 'Recount days' : monthBarDetail(b.item, india, b.contRight)}</span>
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
