import { Fragment, type CSSProperties } from 'react';
import { PersonAvatar } from '@/features/team/PersonAvatar';
import { findLeaveBalance, leaveLeft, type LeaveType } from '@/domain/leave';
import { layoutPersonBars, leaveTypeCode, monthSummary, summaryText } from '@/domain/leaveCalendar';
import { PersonLink } from '@/features/team/people/PersonLink';
import type { LeavePerson } from '../useLeavePeople';
import type { LayoutProps } from './LeaveMonthCalendar';
import { barAriaLabel, barStyle, coverText, halfDayStyle, personBarText } from './barText';

const WEEKDAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

/**
 * By person: one row per person (with what they have left this year), two half-day columns per day, each leave one
 * continuous bar with its type on it, a "This month" total per person, and a "Therapists in" row at the foot. A month fits
 * beside Approvals; where it does not, it scrolls sideways with the names held in place. A free working day records leave.
 */
export function LeaveByPerson({
  data,
  india,
  today,
  min,
  selectedId,
  onSelect,
  holidays,
  days,
  range,
  onlyWithLeave,
  group,
  onPickDay,
}: LayoutProps & { days: string[]; range: '2w' | 'm'; onlyWithLeave: boolean; group: 'all' | 'therapist' | 'staff'; onPickDay?: (personKey: string, date: string) => void }) {
  const month = days[0]?.slice(0, 7) ?? '';
  const half = range === '2w' ? 'minmax(30px,1fr)' : 'minmax(8.5px,1fr)';
  const cols = `minmax(8.5rem,13rem) repeat(${days.length * 2}, ${half}) 6rem`;
  const lastCol = days.length * 2 + 2;
  const cover = new Map(data.cover.map((c) => [c.date, c]));
  const withLeave = new Set(data.items.filter((i) => days.some((d) => d >= i.start && d <= i.end)).map((i) => i.personKey));
  const shown = (p: LeavePerson) => (group === 'all' || p.kind === group) && (!onlyWithLeave || withLeave.has(p.key));
  const groups = [
    { kind: 'therapist' as const, title: 'Therapists', people: data.people.filter((p) => p.kind === 'therapist' && shown(p)) },
    { kind: 'staff' as const, title: 'Support staff', people: data.people.filter((p) => p.kind === 'staff' && shown(p)) },
  ].filter((g) => g.people.length > 0);
  const closedAll = (date: string) => data.people.length > 0 && data.people.every((p) => p.closedOn(date));
  const weekEdge = (i: number) => (i > 0 && weekday(days[i]) === 1 ? 'border-l border-l-[var(--border)]' : '');
  /** "CL 8, SL 6 left": what is left this year of each tracked type. */
  const leftText = (p: LeavePerson): string | null => {
    const parts = (['casual', 'sick', 'earned'] as LeaveType[]).flatMap((t) => {
      const b = findLeaveBalance(data.balances, p, t);
      return b ? [`${leaveTypeCode(t, india)} ${leaveLeft(b)}`] : [];
    });
    return parts.length > 0 ? `${parts.join(', ')} left` : null;
  };
  let row = 1;

  return (
    <div className="overflow-x-auto rounded-2xl bg-[var(--surface)]">
      <div className="grid items-stretch px-3 pb-3 pt-3" style={{ gridTemplateColumns: cols }}>
        {/* Header */}
        <div className="sticky left-0 z-20 bg-[var(--surface)]" style={{ gridRow: row, gridColumn: 1 }} />
        {days.map((d, i) => {
          const closed = closedAll(d);
          const wd = weekday(d);
          return (
            <div key={d} className={`pb-1 text-center ${weekEdge(i)}`} style={{ gridRow: row, gridColumn: `${i * 2 + 2} / span 2` }}>
              <div className="text-hint text-[var(--muted)]">{range === '2w' ? WEEKDAY_SHORT[wd] : WEEKDAY_LETTER[wd]}</div>
              <div
                className={`mx-auto ${range === 'm' ? 'text-hint leading-5' : 'text-sm leading-6'} ${d === today ? `grid ${range === 'm' ? 'h-5 w-5' : 'h-6 w-6'} place-items-center rounded-full bg-[var(--teal)] text-white` : closed ? 'text-[var(--muted)]' : 'text-[var(--ink)]'}`}
              >
                {Number(d.slice(8))}
              </div>
              {range === '2w' && closed && holidays?.get(d) && <div className="truncate text-hint text-[var(--muted)]">{holidays.get(d)}</div>}
            </div>
          );
        })}
        <div className="flex items-end pb-1 pl-3 text-xs text-[var(--muted)]" style={{ gridRow: row, gridColumn: lastCol }}>
          This month
        </div>

        {groups.map((g) => {
          row += 1;
          const groupRow = row;
          return (
            <Fragment key={g.kind}>
              <div className="sticky left-0 z-20 border-b border-[var(--border)] bg-[var(--surface)] pb-1 pt-3 text-label text-[var(--muted)]" style={{ gridRow: groupRow, gridColumn: 1 }}>
                {g.title}
              </div>
              <div className="border-b border-[var(--border)]" style={{ gridRow: groupRow, gridColumn: `2 / ${lastCol + 1}` }} />
              {g.people.map((p) => {
                row += 1;
                const r = row;
                const mine = data.items.filter((i) => i.personKey === p.key);
                // In a month half a day is too thin to read: it takes its whole day, unless the other half is leave too.
                const placed = layoutPersonBars(days, mine);
                const dayOf = (b: (typeof placed)[number]) => Math.floor(b.col0 / 2);
                const bars = placed.map((b) =>
                  range === 'm' && b.col1 - b.col0 === 1 && placed.filter((o) => o.col0 < (dayOf(b) + 1) * 2 && o.col1 > dayOf(b) * 2).length === 1
                    ? { ...b, col0: dayOf(b) * 2, col1: dayOf(b) * 2 + 2, wholeDay: true }
                    : { ...b, wholeDay: false }
                );
                const s = summaryText(monthSummary(p.key, month, data.items, india));
                return (
                  <Fragment key={p.key}>
                    <div className="sticky left-0 z-20 flex min-h-12 items-center gap-2 border-b border-[var(--border)] bg-[var(--surface)] pr-2" style={{ gridRow: r, gridColumn: 1 }}>
                      <PersonAvatar name={p.label} color={p.color} size="sm" />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-[var(--ink)]" title={p.label}>
                          <PersonLink therapistId={p.therapistId} staffId={p.staffId}>{p.label}</PersonLink>
                        </span>
                        {leftText(p) && <span className="block truncate text-hint text-[var(--muted)]">{leftText(p)}</span>}
                      </span>
                    </div>
                    {days.map((d, i) => {
                      const closed = p.closedOn(d);
                      const off = !closed && p.workingOn(d).length === 0;
                      const cell = `border-b border-[var(--border)] ${weekEdge(i)} ${closed || off ? 'bg-[var(--paper)]' : d === today ? 'bg-[var(--teal-mist)]' : ''}`;
                      const place = { gridRow: r, gridColumn: `${i * 2 + 2} / span 2` };
                      if (closed || off || !onPickDay) return <div key={d} className={cell} style={place} />;
                      // For the mouse and touch; from the keyboard, Record leave asks for the person and the day.
                      const words = `Record leave for ${p.label} on ${Number(d.slice(8))} ${new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })}`;
                      return <button key={d} type="button" tabIndex={-1} aria-label={words} title={words} className={`${cell} hover:bg-[var(--teal-light)]`} style={place} onClick={() => onPickDay(p.key, d)} />;
                    })}
                    {bars.map((b) => {
                      const width = b.col1 - b.col0;
                      const t = personBarText(b.item, india, range, width);
                      const { className, style } = b.wholeDay ? { className: '', style: halfDayStyle(b.item, p.color) } : barStyle(b.item, p.color);
                      const tight = range === 'm' ? width < 10 : width <= 2;
                      const half = width === 1;
                      return (
                        <button
                          key={b.item.id}
                          type="button"
                          aria-label={barAriaLabel(b.item, p.label, india)}
                          aria-pressed={selectedId === b.item.id}
                          onClick={(e) => onSelect(b.item, e.currentTarget)}
                          className={`relative z-10 my-1 flex min-w-0 flex-col justify-center overflow-hidden rounded-md leading-tight ${half && range === 'm' ? 'px-0 text-center' : tight ? 'px-0.5 text-center' : 'px-2 text-left'} ${className} ${selectedId === b.item.id ? 'ring-2 ring-[var(--teal)]' : ''}`}
                          style={{ gridRow: r, gridColumn: `${b.col0 + 2} / ${b.col1 + 2}`, ...style } as CSSProperties}
                        >
                          <span className={`font-semibold ${tight ? 'overflow-hidden text-clip whitespace-nowrap text-hint' : 'truncate text-xs'}`}>{t.main}</span>
                          {t.sub && <span className="truncate text-hint">{t.sub}</span>}
                        </button>
                      );
                    })}
                    <div className="flex flex-col justify-center border-b border-[var(--border)] pl-3" style={{ gridRow: r, gridColumn: lastCol }}>
                      {s.main === 'No leave' ? (
                        !s.waiting && !s.absent && <span className="text-xs text-[var(--muted)]" aria-label="No leave">–</span>
                      ) : (
                        <span className="text-xs font-semibold text-[var(--ink)]">{s.main}</span>
                      )}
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
                <div className="text-xs font-medium text-[var(--ink)]">Therapists in</div>
                {min !== null && <div className="text-hint text-[var(--muted)]">Minimum {min}</div>}
              </div>
              {days.map((d, i) => {
                const c = cover.get(d);
                if (!c || closedAll(d)) return <div key={d} style={{ gridRow: r, gridColumn: `${i * 2 + 2} / span 2` }} />;
                const below = min !== null && c.ifApproved < min;
                const words = `${coverText(c.inNow, c.inNow)} in${c.inNow === c.ifApproved ? '' : `, ${coverText(c.ifApproved, c.ifApproved)} if everything waiting is approved`}`;
                return (
                  <div
                    key={d}
                    data-testid={`cover-${d}`}
                    title={words}
                    className={`m-0.5 mt-2 flex flex-col items-center justify-center rounded-md py-1 text-xs leading-tight ${below ? 'bg-[var(--amber-light)] font-semibold text-[var(--amber-strong)]' : 'text-[var(--muted)]'}`}
                    style={{ gridRow: r, gridColumn: `${i * 2 + 2} / span 2` }}
                  >
                    {range === 'm' && (c.inNow === c.ifApproved || !below) ? (
                      coverText(c.inNow, c.inNow)
                    ) : range === 'm' ? (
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
