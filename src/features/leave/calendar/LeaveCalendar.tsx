import { useMemo, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { clinicCountryCode, clinicToday } from '@/domain/clinicRegion';
import { datesBetween, leaveRangeLabel, type LeaveRequest } from '@/domain/leave';
import { leaveTypeCode, leaveTypeWord, type CalendarItem } from '@/domain/leaveCalendar';
import { addDays } from '@/domain/schedule';
import type { Appointment, Clinic } from '@/domain/types';
import { repos } from '@/services';
import { CLOSED_HATCH_STYLE } from '@/components/schedule/scheduleColors';
import { ErrorNote } from '@/components/ui';
import { useIsPhone } from '@/features/schedule/useIsPhone';
import { LeaveByPerson } from './LeaveByPerson';
import { LeaveMonthCalendar } from './LeaveMonthCalendar';
import { LeavePopover } from './LeavePopover';
import { chip, navBtn, seg, segBtn } from './controls';
import { personLabel } from './personLabel';
import { useLeaveCalendarData } from './useLeaveCalendarData';

type Layout = 'month' | 'person';
type Range = '2w' | 'm';
type Group = 'all' | 'therapist' | 'staff';

const mondayOf = (date: string) => addDays(date, -((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7));
const monthDaysOf = (date: string) => {
  const [y, m] = date.slice(0, 7).split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return datesBetween(`${date.slice(0, 7)}-01`, `${date.slice(0, 7)}-${String(last).padStart(2, '0')}`);
};
const shiftMonth = (date: string, n: number) => {
  const [y, m] = date.slice(0, 7).split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;
};
const dayName = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
/** "Sat 19 Dec"; "Sat 19, Mon 21 Dec" for up to three days in one month; else "4 days". */
function absentDates(dates: readonly string[]): string {
  if (dates.length === 1) return dayName(dates[0]);
  if (dates.length > 3 || new Set(dates.map((d) => d.slice(0, 7))).size > 1) return `${dates.length} days`;
  const short = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
  const month = new Date(`${dates[0]}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
  return `${dates.map(short).join(', ')} ${month}`;
}
const monthTitle = (date: string) => new Date(`${date.slice(0, 7)}-01T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/**
 * Team › Leave › Calendar (admins and managers). Month calendar or By person; filters and Focus; a Needs-attention row
 * (waiting requests, days short of the minimum, absences with no leave); a popover to decide from the calendar. Phones get
 * a week strip and that day's list instead of the grids.
 */
export function LeaveCalendar({
  clinic,
  appointments,
  ownBlocked,
  onRecordLeave,
  onOpenInList,
  leading,
  trailing,
}: {
  clinic: Clinic;
  appointments: readonly Appointment[] | undefined;
  ownBlocked: (r: LeaveRequest) => boolean;
  onRecordLeave: (personKey: string, date: string) => void;
  onOpenInList: (requestId: string) => void;
  /** Put at the start of the toolbar row (the page's List | Calendar switch). */
  leading?: ReactNode;
  /** Put at the end of the toolbar row (the page's actions). */
  trailing?: ReactNode;
}) {
  const india = clinicCountryCode(clinic) === '+91';
  const today = clinicToday(clinic);
  const phone = useIsPhone();
  const [layout, setLayout] = useState<Layout>('month');
  const [range, setRange] = useState<Range>('m');
  const [at, setAt] = useState(today);
  const [group, setGroup] = useState<Group>('all');
  const [onlyWithLeave, setOnlyWithLeave] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  const [selected, setSelected] = useState<{ item: CalendarItem; anchor: HTMLElement | null } | null>(null);
  const [phoneDay, setPhoneDay] = useState(today);

  const view: 'week' | 'month' | '2w' = phone ? 'week' : layout === 'person' && range === '2w' ? '2w' : 'month';
  const days = useMemo(() => {
    if (view === 'week') return datesBetween(mondayOf(at), addDays(mondayOf(at), 6));
    if (view === '2w') return datesBetween(mondayOf(at), addDays(mondayOf(at), 13));
    return monthDaysOf(at);
  }, [view, at]);
  const data = useLeaveCalendarData(clinic, days);
  const min = clinic.minTherapistsIn ?? null;
  const closedRows = useLiveQuery(() => repos.clinicClosedDates.listByClinic(clinic.id), [clinic.id]);
  const holidays = useMemo(() => new Map((closedRows ?? []).filter((c) => !c.removedAt && c.label).map((c) => [c.closedDate, c.label as string])), [closedRows]);

  const nameOf = (key: string) => personLabel(data, key);
  const filtered = data.people.filter((p) => group === 'all' || p.kind === group);
  const shownKeys = new Set(filtered.map((p) => p.key));
  const shownData = group === 'all' ? data : { ...data, items: data.items.filter((i) => shownKeys.has(i.personKey)) };

  function move(n: number) {
    setSelected(null);
    if (view === 'month') setAt(shiftMonth(at, n));
    else setAt(addDays(at, n * (view === '2w' ? 14 : 7)));
    if (view === 'week') setPhoneDay(addDays(mondayOf(at), n * 7));
  }
  const title = view === 'month' ? monthTitle(at) : leaveRangeLabel(days[0], days[days.length - 1]);

  // Needs attention.
  const waiting = data.items.filter((i) => i.kind === 'leave' && i.waiting && i.request && !ownBlocked(i.request)).sort((a, b) => a.start.localeCompare(b.start));
  const absentItems = data.items.filter((i) => i.kind === 'absent');
  // One chip per person with absences, oldest first: "Prem absent Sat 19, Mon 21 Dec, no leave" (or "3 days").
  const absentByPerson = [...new Set(absentItems.map((a) => a.personKey))].map((key) => {
    const mine = absentItems.filter((a) => a.personKey === key).sort((a, b) => a.start.localeCompare(b.start));
    return { key, first: mine[0], when: absentDates(mine.map((a) => a.start)) };
  });
  const open = (item: CalendarItem, anchor: HTMLElement | null) => setSelected({ item, anchor: phone ? null : anchor });
  const shortChips = data.short
    .map((date) => ({ date, item: waiting.find((w) => w.start <= date && w.end >= date && w.request?.therapistId) }))
    .filter((s): s is { date: string; item: CalendarItem } => Boolean(s.item));
  const staleChips = data.stale
    .filter((s) => !ownBlocked(s.request))
    .map((s) => ({ s, item: data.items.find((i) => i.kind === 'leave' && i.request?.id === s.request.id) }))
    .filter((x): x is { s: (typeof data.stale)[number]; item: CalendarItem } => Boolean(x.item));
  const hasChips = waiting.length > 0 || shortChips.length > 0 || absentItems.length > 0 || staleChips.length > 0;
  const awayToday = data.items
    .filter((i) => i.kind === 'leave' && !i.waiting && i.request?.dayList.some((d) => d.date === today))
    .map((i) => {
      const part = i.request?.dayList.find((d) => d.date === today)?.part;
      return `${nameOf(i.personKey)}${part === 'am' ? ' (morning)' : part === 'pm' ? ' (afternoon)' : ''}`;
    });

  const selPerson = selected ? data.people.find((p) => p.key === selected.item.personKey) : undefined;
  const legendCodes = (['casual', 'sick', 'earned', 'comp_off', 'unpaid'] as const).map((t) => `${leaveTypeCode(t, india)} ${leaveTypeWord(t, india)}`).join(' · ');

  return (
    <div className="space-y-3">
      {/* Toolbar: one row (wraps on a tablet) — the page's switch, the month, the layout, the page's actions. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {leading}
        <div className="flex items-center gap-1.5">
          <button type="button" className={navBtn} aria-label="Previous" onClick={() => move(-1)}>
            ‹
          </button>
          <h3 className="min-w-0 px-1 font-display text-base font-semibold text-[var(--ink)]">{title}</h3>
          <button type="button" className={navBtn} aria-label="Next" onClick={() => move(1)}>
            ›
          </button>
          <button type="button" className={`${navBtn} ml-1 px-3`} onClick={() => { setAt(today); setPhoneDay(today); setSelected(null); }}>
            Today
          </button>
        </div>
        <span className="flex-1" />
        {!phone && (
          <div className={seg} role="group" aria-label="Layout">
            <button type="button" aria-pressed={layout === 'month'} className={segBtn(layout === 'month')} onClick={() => setLayout('month')}>
              Month calendar
            </button>
            <button type="button" aria-pressed={layout === 'person'} className={segBtn(layout === 'person')} onClick={() => setLayout('person')}>
              By person
            </button>
          </div>
        )}
        {!phone && layout === 'person' && (
          <div className={seg} role="group" aria-label="Range">
            <button type="button" aria-pressed={range === '2w'} className={segBtn(range === '2w')} onClick={() => setRange('2w')}>
              2 weeks
            </button>
            <button type="button" aria-pressed={range === 'm'} className={segBtn(range === 'm')} onClick={() => setRange('m')}>
              Month
            </button>
          </div>
        )}
        {trailing && <div className="ml-auto">{trailing}</div>}
      </div>

      {/* Filters: who to show, and Focus on one therapist, on one row. */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-2 text-xs text-[var(--muted)]">
          Show
          <select
            value={group}
            onChange={(e) => { const g = e.target.value as Group; setGroup(g); if (g === 'staff') setFocus(null); }}
            className="min-h-8 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)]"
          >
            <option value="all">Everyone</option>
            <option value="therapist">Therapists</option>
            <option value="staff">Support staff</option>
          </select>
        </label>
        {!phone && group !== 'staff' && data.people.some((p) => p.kind === 'therapist') && (
          <>
            <span aria-hidden="true" className="mx-1 h-5 w-px bg-[var(--border)]" />
            <span className="text-xs text-[var(--muted)]">Focus on</span>
            {data.people
              .filter((p) => p.kind === 'therapist')
              .map((p) => (
                <button key={p.key} type="button" aria-pressed={focus === p.key} className={chip(focus === p.key)} onClick={() => setFocus(focus === p.key ? null : p.key)}>
                  <span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} />
                  {p.label}
                </button>
              ))}
          </>
        )}
        {!phone && layout === 'person' && (
          <label className="ml-auto inline-flex items-center gap-2 text-xs text-[var(--ink)]">
            <input type="checkbox" checked={onlyWithLeave} onChange={(e) => setOnlyWithLeave(e.target.checked)} />
            Only people with leave
          </label>
        )}
      </div>

      {/* Needs attention */}
      {(hasChips || awayToday.length > 0) && (
        <div className="space-y-2 rounded-2xl border border-[var(--border)] bg-[var(--teal-mist)] px-4 py-3">
          {hasChips && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[var(--ink)]">Needs attention</span>
              {waiting.length > 0 && (
                <button type="button" className="rounded-full bg-[var(--amber-light)] px-3 py-1 text-xs font-semibold text-[var(--amber-strong)]" onClick={(e) => open(waiting[0], e.currentTarget)}>
                  {waiting.length} waiting for you
                </button>
              )}
              {shortChips.map((s) => (
                <button key={s.date} type="button" className="rounded-full bg-[var(--amber-light)] px-3 py-1 text-xs font-semibold text-[var(--amber-strong)]" onClick={(e) => open(s.item, e.currentTarget)}>
                  Short on {dayName(s.date)} if approved
                </button>
              ))}
              {absentByPerson.map((a) => (
                <button key={`absent-${a.key}`} type="button" className="rounded-full bg-[var(--rust-light)] px-3 py-1 text-xs font-semibold text-[var(--rust)]" onClick={(e) => open(a.first, e.currentTarget)}>
                  {nameOf(a.key)} absent {a.when}, no leave
                </button>
              ))}
              {staleChips.map(({ s, item }) => (
                <button key={`stale-${s.request.id}`} type="button" className="rounded-full bg-[var(--amber-light)] px-3 py-1 text-xs font-semibold text-[var(--amber-strong)]" onClick={(e) => open(item, e.currentTarget)}>
                  {nameOf(item.personKey)}&apos;s leave {leaveRangeLabel(s.request.startDate, s.request.endDate)} no longer matches their shift
                </button>
              ))}
            </div>
          )}
          {awayToday.length > 0 && (
            <p className="text-xs text-[var(--muted)]">
              Away today: <span className="font-semibold text-[var(--ink)]">{awayToday.join(', ')}</span>
            </p>
          )}
        </div>
      )}

      {data.status === 'error' && <ErrorNote message={data.error} />}
      {data.status === 'loading' && <p className="text-sm text-[var(--muted)]">Loading…</p>}

      {data.status === 'ready' &&
        (phone ? (
          <PhoneWeek days={days} today={today} day={phoneDay} onDay={setPhoneDay} items={shownData.items} nameOf={nameOf} india={india} onOpen={(item) => open(item, null)} />
        ) : layout === 'month' ? (
          <LeaveMonthCalendar data={shownData} india={india} today={today} min={min} focus={focus} selectedId={selected?.item.id ?? null} onSelect={open} holidays={holidays} month={at.slice(0, 7)} />
        ) : (
          <LeaveByPerson data={shownData} india={india} today={today} min={min} focus={focus} selectedId={selected?.item.id ?? null} onSelect={open} holidays={holidays} days={days} range={range} onlyWithLeave={onlyWithLeave} group={group} />
        ))}

      {/* Legend */}
      {!phone && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-hint text-[var(--muted)]">
          <LegendSwatch style={{ borderLeftColor: 'var(--teal)', background: 'color-mix(in srgb, var(--teal) 20%, white)' }} label="Approved, in the person's colour" />
          <LegendSwatch style={{ borderLeftColor: 'var(--teal)', background: 'var(--surface)' }} label="Waiting" />
          <LegendSwatch style={{ borderLeftColor: 'var(--rust)', background: 'var(--rust-light)' }} label="Absent, no leave" />
          <LegendSwatch style={{ ...CLOSED_HATCH_STYLE, borderLeftColor: 'var(--border)' }} label="Clinic closed" />
          <LegendSwatch style={{ backgroundImage: 'radial-gradient(var(--border) 1px, transparent 1.2px)', backgroundSize: '6px 6px', borderLeftColor: 'var(--border)' }} label="Weekly off" />
          <span>{legendCodes}</span>
        </div>
      )}

      {selected && (
        <LeavePopover
          clinic={clinic}
          item={selected.item}
          anchor={selected.anchor}
          person={selPerson}
          data={data}
          appointments={appointments}
          india={india}
          min={min}
          canDecide={selected.item.request ? !ownBlocked(selected.item.request) : true}
          onClose={() => setSelected(null)}
          onRecordLeave={(key, date) => {
            setSelected(null);
            onRecordLeave(key, date);
          }}
          onOpenInList={(id) => {
            setSelected(null);
            onOpenInList(id);
          }}
        />
      )}
    </div>
  );
}

function LegendSwatch({ style, label }: { style: React.CSSProperties; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden="true" className="inline-block h-3 w-5 rounded-sm border border-l-4 border-[var(--border)]" style={style} />
      {label}
    </span>
  );
}

/** Phones: Monday-to-Sunday strip (a dot under a day with leave), then that day's list. */
function PhoneWeek({
  days,
  today,
  day,
  onDay,
  items,
  nameOf,
  india,
  onOpen,
}: {
  days: string[];
  today: string;
  day: string;
  onDay: (d: string) => void;
  items: CalendarItem[];
  nameOf: (key: string) => string;
  india: boolean;
  onOpen: (item: CalendarItem) => void;
}) {
  const on = (d: string) => items.filter((i) => i.start <= d && i.end >= d && (i.kind === 'absent' || i.request?.dayList.some((x) => x.date === d)));
  const current = days.includes(day) ? day : days[0];
  const list = on(current);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-7 gap-1" role="group" aria-label="Days of the week">
        {days.map((d) => {
          const has = on(d).length > 0;
          return (
            <button key={d} type="button" aria-pressed={d === current} aria-label={dayName(d)} onClick={() => onDay(d)} className={`flex flex-col items-center rounded-xl py-2 ${d === current ? 'bg-[var(--teal-light)]' : 'bg-[var(--surface)]'}`}>
              <span className="text-hint text-[var(--muted)]">{dayName(d).slice(0, 3)}</span>
              <span className={`grid h-7 w-7 place-items-center rounded-full font-display text-sm font-semibold ${d === today ? 'ring-2 ring-[var(--teal)]' : ''} text-[var(--ink)]`}>{Number(d.slice(8))}</span>
              <span aria-hidden="true" className={`mt-0.5 h-1.5 w-1.5 rounded-full ${has ? 'bg-[var(--teal)]' : 'bg-transparent'}`} />
            </button>
          );
        })}
      </div>
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
        <p className="border-b border-[var(--border)] px-4 py-2 text-xs font-semibold text-[var(--muted)]">{dayName(current)}</p>
        {list.length === 0 ? (
          <p className="px-4 py-4 text-sm text-[var(--muted)]">Nobody is away.</p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {list.map((i) => {
              const part = i.request?.dayList.find((x) => x.date === current)?.part;
              const what = i.kind === 'absent' || !i.request ? null : `${leaveTypeWord(i.request.leaveType, india)}${part === 'am' ? ' · morning' : part === 'pm' ? ' · afternoon' : ''}`;
              return (
                <li key={i.id}>
                  <button type="button" onClick={() => onOpen(i)} className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-[var(--paper)]">
                    <span className="min-w-0 text-sm text-[var(--ink)]">
                      <span className="font-semibold">{nameOf(i.personKey)}</span>
                      {what ? ` · ${what}` : ''}
                    </span>
                    {i.kind === 'absent' ? (
                      <span className="shrink-0 rounded-full bg-[var(--rust-light)] px-2 py-0.5 text-hint font-semibold text-[var(--rust)]">Absent</span>
                    ) : i.waiting ? (
                      <span className="shrink-0 rounded-full bg-[var(--amber-light)] px-2 py-0.5 text-hint font-semibold text-[var(--amber-strong)]">Waiting</span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
