import { Fragment, useRef, type CSSProperties } from 'react';
import { PersonAvatar } from '@/features/team/PersonAvatar';
import { LEAVE_TYPES } from '@/domain/leave';
import { layoutPersonBars, leaveTypeCode, leaveTypeWord, monthSummary, summaryText } from '@/domain/leaveCalendar';
import { PersonLink } from '@/features/team/people/PersonLink';
import type { LayoutProps } from './LeaveMonthCalendar';
import { barAriaLabel, barStyle, coverText, halfDayStyle, personBarText } from './barText';
import { useOpenOnToday } from './useOpenOnToday';

const WEEKDAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

/**
 * By person: one row per person, two half-day columns per day, each leave one
 * continuous bar with its type on it, the month's total under each name, and a "Therapists in" row at the foot. Days keep a
 * readable width, so on a narrow screen the month scrolls sideways, opening on today with the names held in place. What
 * the letters mean is under the table. A free working day records leave.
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
  jumps = 0,
  onPickDay,
}: LayoutProps & { days: string[]; /** Changes when Today is pressed. */ jumps?: number; onPickDay?: (personKey: string, date: string) => void }) {
  const month = days[0]?.slice(0, 7) ?? '';
  const cols = `12rem repeat(${days.length * 2}, minmax(calc(var(--day) / 2), 1fr))`;
  // As wide as its columns: a fixed (sticky) name only stays put inside its own container, so a narrower one lets the
  // names slide off at the far end.
  const minWidth = `calc(12.75rem + ${days.length} * var(--day))`;
  const lastCol = days.length * 2 + 1;
  const cover = new Map(data.cover.map((c) => [c.date, c]));
  const groups = [
    { kind: 'therapist' as const, title: 'Therapists', people: data.people.filter((p) => p.kind === 'therapist') },
    { kind: 'staff' as const, title: 'Support staff', people: data.people.filter((p) => p.kind === 'staff') },
  ].filter((g) => g.people.length > 0);
  const closedAll = (date: string) => data.people.length > 0 && data.people.every((p) => p.closedOn(date));
  const weekEdge = (i: number) => (i > 0 && weekday(days[i]) === 1 ? 'border-l border-l-[var(--border)]' : '');
  const box = useRef<HTMLDivElement>(null);
  useOpenOnToday(box, 0.4, `${month} ${jumps}`);
  const shownTypes = LEAVE_TYPES.filter((t) => data.items.some((i) => i.request?.leaveType === t));
  const key = [...shownTypes.map((t) => `${leaveTypeCode(t, india)}: ${leaveTypeWord(t, india).toLowerCase()}.`), ...(data.items.some((i) => i.kind === 'absent') ? ['A: absent with no leave.'] : [])].join(' ');
  let row = 1;

  return (
    <div className="space-y-3">
    <div ref={box} className="overflow-x-auto rounded-2xl bg-[var(--surface)]">
      <div className="grid items-stretch pb-3 pr-3 pt-3 [--day:2.25rem] desktop:[--day:2rem]" style={{ gridTemplateColumns: cols, minWidth }}>
        {/* Header */}
        <div data-names className="sticky left-0 z-20 bg-[var(--surface)]" style={{ gridRow: row, gridColumn: 1 }} />
        {days.map((d, i) => {
          const closed = closedAll(d);
          const wd = weekday(d);
          return (
            <div key={d} data-today={d === today ? '' : undefined} className={`pb-1 text-center ${weekEdge(i)}`} style={{ gridRow: row, gridColumn: `${i * 2 + 2} / span 2` }}>
              <div className="text-hint text-[var(--muted)]" title={closed ? holidays?.get(d) : undefined}>{WEEKDAY_LETTER[wd]}</div>
              <div
                className={`mx-auto text-xs leading-6 ${d === today ? `grid h-6 w-6 place-items-center rounded-full bg-[var(--teal)] text-white` : closed ? 'text-[var(--muted)]' : 'text-[var(--ink)]'}`}
              >
                {Number(d.slice(8))}
              </div>
            </div>
          );
        })}

        {groups.map((g) => {
          row += 1;
          const groupRow = row;
          return (
            <Fragment key={g.kind}>
              <div className="sticky left-0 z-20 border-b border-[var(--border)] bg-[var(--surface)] pb-1 pl-3 pt-3 text-label text-[var(--muted)]" style={{ gridRow: groupRow, gridColumn: 1 }}>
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
                  b.col1 - b.col0 === 1 && placed.filter((o) => o.col0 < (dayOf(b) + 1) * 2 && o.col1 > dayOf(b) * 2).length === 1
                    ? { ...b, col0: dayOf(b) * 2, col1: dayOf(b) * 2 + 2, wholeDay: true }
                    : { ...b, wholeDay: false }
                );
                const s = summaryText(monthSummary(p.key, month, data.items, india));
                return (
                  <Fragment key={p.key}>
                    <div className="sticky left-0 z-20 flex min-h-14 items-center gap-2 border-b border-[var(--border)] bg-[var(--surface)] py-1.5 pl-3 pr-2" style={{ gridRow: r, gridColumn: 1 }}>
                      <PersonAvatar name={p.label} color={p.color} photoPath={p.photoPath} size="sm" />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-[var(--ink)]" title={p.label}>
                          <PersonLink therapistId={p.therapistId} staffId={p.staffId}>{p.label}</PersonLink>
                        </span>
                        <span className="flex flex-wrap gap-x-2 text-hint text-[var(--muted)]">
                          {s.main !== 'No leave' && <span>{s.main}</span>}
                          {s.waiting && <span className="font-semibold text-[var(--amber-strong)]">{s.waiting}</span>}
                          {s.absent && <span className="font-semibold text-[var(--rust)]">{s.absent}</span>}
                        </span>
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
                      const t = personBarText(b.item, india, width);
                      const { className, style } = b.wholeDay ? { className: '', style: halfDayStyle(b.item, p.color) } : barStyle(b.item, p.color);
                      const tight = width < 6;
                      const half = width === 1;
                      return (
                        <button
                          key={b.item.id}
                          type="button"
                          aria-label={barAriaLabel(b.item, p.label, india)}
                          aria-pressed={selectedId === b.item.id}
                          onClick={(e) => onSelect(b.item, e.currentTarget)}
                          className={`relative z-10 my-1.5 flex min-w-0 flex-col justify-center rounded-md leading-tight ${half ? 'overflow-hidden px-0 text-center' : tight ? 'overflow-hidden px-0.5 text-center' : 'items-start px-2 text-left'} ${className} ${selectedId === b.item.id ? 'ring-2 ring-[var(--teal)]' : ''}`}
                          style={{ gridRow: r, gridColumn: `${b.col0 + 2} / ${b.col1 + 2}`, ...style } as CSSProperties}
                        >
                          {/* A long bar keeps its words in view, just past the names, when its start is scrolled away. */}
                          <span className={`font-semibold ${tight ? 'overflow-hidden text-clip whitespace-nowrap text-hint' : 'sticky left-[12.5rem] max-w-full truncate text-xs'}`}>{t.main}</span>
                          {t.sub && <span className="sticky left-[12.5rem] max-w-full truncate text-hint">{t.sub}</span>}
                        </button>
                      );
                    })}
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
              <div className="sticky left-0 z-20 bg-[var(--surface)] pl-3 pt-2" style={{ gridRow: r, gridColumn: 1 }}>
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
                    {c.inNow === c.ifApproved || !below ? (
                      coverText(c.inNow, c.inNow)
                    ) : (
                      <>
                        <span>{coverText(c.inNow, c.inNow)}</span>
                        <span className="text-hint font-normal">→{coverText(c.ifApproved, c.ifApproved)}</span>
                      </>
                    )}
                  </div>
                );
              })}
            </>
          );
        })()}
      </div>
    </div>
    {key && <p className="px-1 text-xs text-[var(--muted)]">{key}</p>}
    </div>
  );
}
