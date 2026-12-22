import { Fragment, type CSSProperties } from 'react';
import { CLOSED_HATCH_STYLE } from '@/components/schedule/scheduleColors';
import { layoutPersonBars, monthSummary, summaryText } from '@/domain/leaveCalendar';
import type { LeavePerson } from '../useLeavePeople';
import type { LayoutProps } from './LeaveMonthCalendar';
import { barAriaLabel, barStyle, coverText, personBarText } from './barText';

const WEEKDAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
const WEEKLY_OFF_STYLE: CSSProperties = { backgroundImage: 'radial-gradient(var(--border) 1px, transparent 1.2px)', backgroundSize: '6px 6px' };

/**
 * By person: one row per person, two half-day columns per day, each leave one continuous bar with its type on it, a
 * "This month" total per person, and a "Therapists in" row at the foot. Scrolls sideways with the names held in place.
 */
export function LeaveByPerson({
  data,
  india,
  today,
  min,
  focus,
  selectedId,
  onSelect,
  holidays,
  days,
  range,
  onlyWithLeave,
  group,
}: LayoutProps & { days: string[]; range: '2w' | 'm'; onlyWithLeave: boolean; group: 'all' | 'therapist' | 'staff' }) {
  const month = days[0]?.slice(0, 7) ?? '';
  const half = range === '2w' ? 'minmax(30px,1fr)' : 'minmax(12px,1fr)';
  const cols = `150px repeat(${days.length * 2}, ${half}) 112px`;
  const lastCol = days.length * 2 + 2;
  const cover = new Map(data.cover.map((c) => [c.date, c]));
  const withLeave = new Set(data.items.filter((i) => days.some((d) => d >= i.start && d <= i.end)).map((i) => i.personKey));
  const shown = (p: LeavePerson) => (group === 'all' || p.kind === group) && (!onlyWithLeave || withLeave.has(p.key));
  const groups = [
    { kind: 'therapist' as const, title: 'Therapists', people: data.people.filter((p) => p.kind === 'therapist' && shown(p)) },
    { kind: 'staff' as const, title: 'Support staff', people: data.people.filter((p) => p.kind === 'staff' && shown(p)) },
  ].filter((g) => g.people.length > 0);
  const closedAll = (date: string) => data.people.length > 0 && data.people.every((p) => p.closedOn(date));
  const weekEdge = (i: number) => (i > 0 && weekday(days[i]) === 1 ? 'border-l border-l-[var(--slate)]' : '');
  let row = 1;

  return (
    <div className="overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
      <div className="grid min-w-[60rem] items-stretch px-3 pb-3 pt-2" style={{ gridTemplateColumns: cols }}>
        {/* Header */}
        <div className="sticky left-0 z-20 flex items-end bg-[var(--surface)] pb-1 text-xs font-semibold text-[var(--muted)]" style={{ gridRow: row, gridColumn: 1 }}>
          {range === '2w' ? '' : new Date(`${month}-01T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })}
        </div>
        {days.map((d, i) => {
          const closed = closedAll(d);
          const wd = weekday(d);
          return (
            <div key={d} className={`pb-1 text-center ${weekEdge(i)}`} style={{ gridRow: row, gridColumn: `${i * 2 + 2} / span 2` }}>
              <div className="text-hint text-[var(--muted)]">{range === '2w' ? WEEKDAY_SHORT[wd] : WEEKDAY_LETTER[wd]}</div>
              <div
                className={`mx-auto font-display text-sm font-semibold ${d === today ? 'grid h-6 w-6 place-items-center rounded-full bg-[var(--teal)] text-white' : closed ? 'text-[var(--muted)]' : 'text-[var(--ink)]'}`}
              >
                {Number(d.slice(8))}
              </div>
              {range === '2w' && closed && holidays?.get(d) && <div className="truncate text-hint text-[var(--muted)]">{holidays.get(d)}</div>}
            </div>
          );
        })}
        <div className="flex items-end pb-1 pl-3 text-xs font-semibold text-[var(--muted)]" style={{ gridRow: row, gridColumn: lastCol }}>
          This month
        </div>

        {groups.map((g) => {
          row += 1;
          const groupRow = row;
          return (
            <Fragment key={g.kind}>
              <div className="sticky left-0 z-20 border-b border-[var(--border)] bg-[var(--surface)] pb-1 pt-3 text-xs font-semibold text-[var(--muted)]" style={{ gridRow: groupRow, gridColumn: 1 }}>
                {g.title}
              </div>
              <div className="border-b border-[var(--border)]" style={{ gridRow: groupRow, gridColumn: `2 / ${lastCol + 1}` }} />
              {g.people.map((p) => {
                row += 1;
                const r = row;
                const mine = data.items.filter((i) => i.personKey === p.key);
                const bars = layoutPersonBars(days, mine);
                const dim = focus !== null && focus !== p.key;
                const s = summaryText(monthSummary(p.key, month, data.items, india));
                return (
                  <Fragment key={p.key}>
                    <div className={`sticky left-0 z-20 flex min-h-11 items-center gap-2 border-b border-[var(--border)] bg-[var(--surface)] pr-2 ${dim ? 'opacity-25' : ''}`} style={{ gridRow: r, gridColumn: 1 }}>
                      <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: p.color }} />
                      <span className="truncate text-sm font-semibold text-[var(--ink)]">{p.label}</span>
                    </div>
                    {days.map((d, i) => {
                      const closed = p.closedOn(d);
                      const off = !closed && p.workingOn(d).length === 0;
                      return (
                        <div
                          key={d}
                          className={`border-b border-[var(--border)] ${weekEdge(i)} ${d === today ? 'bg-[var(--teal-mist)]' : ''}`}
                          style={{ gridRow: r, gridColumn: `${i * 2 + 2} / span 2`, ...(closed ? CLOSED_HATCH_STYLE : off ? WEEKLY_OFF_STYLE : {}) }}
                        />
                      );
                    })}
                    {bars.map((b) => {
                      const width = b.col1 - b.col0;
                      const t = personBarText(b.item, india, range, width);
                      const { className, style } = barStyle(b.item, p.color);
                      const tight = width <= 2;
                      const half = width === 1;
                      return (
                        <button
                          key={b.item.id}
                          type="button"
                          aria-label={barAriaLabel(b.item, p.label, india)}
                          aria-pressed={selectedId === b.item.id}
                          onClick={(e) => onSelect(b.item, e.currentTarget)}
                          className={`relative z-10 my-1 flex min-w-0 flex-col justify-center overflow-hidden rounded-md leading-tight ${half && range === 'm' ? 'border-l-2 px-0 text-center' : tight ? 'border-l-4 px-0.5 text-center' : 'border-l-4 px-2 text-left'} ${className} ${dim ? 'opacity-25' : ''} ${selectedId === b.item.id ? 'ring-2 ring-[var(--teal)]' : ''}`}
                          style={{ gridRow: r, gridColumn: `${b.col0 + 2} / ${b.col1 + 2}`, ...style } as CSSProperties}
                        >
                          <span className={`font-semibold ${tight ? 'overflow-hidden text-clip whitespace-nowrap text-hint' : 'truncate text-xs'}`}>{t.main}</span>
                          {t.sub && <span className={`truncate text-hint ${b.item.waiting ? 'font-semibold text-[var(--amber-strong)]' : 'text-[var(--muted)]'}`}>{t.sub}</span>}
                        </button>
                      );
                    })}
                    <div className={`flex flex-col justify-center border-b border-[var(--border)] pl-3 ${dim ? 'opacity-25' : ''}`} style={{ gridRow: r, gridColumn: lastCol }}>
                      <span className={`text-xs font-semibold ${s.main === 'No leave' ? 'font-normal text-[var(--muted)]' : 'text-[var(--ink)]'}`}>{s.main}</span>
                      {s.waiting && <span className="text-hint font-semibold text-[var(--amber-strong)]">{s.waiting}</span>}
                      {s.absent && <span className="text-hint font-semibold text-[var(--rust)]">{s.absent}</span>}
                    </div>
                  </Fragment>
                );
              })}
            </Fragment>
          );
        })}

        {/* Therapists in */}
        {(() => {
          row += 1;
          const r = row;
          return (
            <>
              <div className="sticky left-0 z-20 bg-[var(--surface)] pt-2" style={{ gridRow: r, gridColumn: 1 }}>
                <div className="text-xs font-semibold text-[var(--ink)]">Therapists in</div>
                {min !== null && <div className="text-hint text-[var(--muted)]">Minimum {min}</div>}
              </div>
              {days.map((d, i) => {
                const c = cover.get(d);
                if (!c || closedAll(d)) return <div key={d} style={{ gridRow: r, gridColumn: `${i * 2 + 2} / span 2` }} />;
                const below = min !== null && c.ifApproved < min;
                return (
                  <div
                    key={d}
                    data-testid={`cover-${d}`}
                    className={`m-0.5 mt-2 flex flex-col items-center justify-center rounded-md py-1 text-xs font-semibold leading-tight ${below ? 'bg-[var(--amber-light)] text-[var(--amber-strong)]' : 'bg-[var(--paper)] text-[var(--ink)]'}`}
                    style={{ gridRow: r, gridColumn: `${i * 2 + 2} / span 2` }}
                  >
                    {range === 'm' && c.inNow !== c.ifApproved ? (
                      <>
                        <span>{coverText(c.inNow, c.inNow)}</span>
                        <span className="text-hint font-normal">→{coverText(c.ifApproved, c.ifApproved)}</span>
                      </>
                    ) : (
                      coverText(c.inNow, c.ifApproved)
                    )}
                  </div>
                );
              })}
            </>
          );
        })()}
      </div>
    </div>
  );
}
