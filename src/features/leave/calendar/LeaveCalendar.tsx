import { useMemo, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { clinicCountryCode, clinicToday } from '@/domain/clinicRegion';
import { datesBetween, leaveRangeLabel, type LeaveRequest } from '@/domain/leave';
import type { CalendarItem } from '@/domain/leaveCalendar';
import { addDays } from '@/domain/schedule';
import type { Appointment, Clinic } from '@/domain/types';
import { repos } from '@/services';
import { ErrorNote, LoadingRows } from '@/components/ui';
import { LeaveByPerson } from './LeaveByPerson';
import { LeaveMonthCalendar } from './LeaveMonthCalendar';
import { LeavePopover } from './LeavePopover';
import { chip, navBtn } from './controls';
import { useLeaveCalendarData } from './useLeaveCalendarData';

export interface MenuEntry {
  label: string;
  onSelect: () => void;
}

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
const monthTitle = (date: string) => new Date(`${date.slice(0, 7)}-01T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/**
 * Team › Leave › Month and People (admins and managers, tablet up; phones use the list). One row of controls: the title,
 * ‹ Today ›, then the page's switch and actions; the rarer choices are in the page's ⋯ menu, and one that is on shows as a
 * chip. A bar opens a popover to decide, recount, end, shorten, cancel or record leave. The list of what waits is Approvals.
 */
export function LeaveCalendar({
  clinic,
  layout,
  appointments,
  ownBlocked,
  onRecordLeave,
  actions,
}: {
  clinic: Clinic;
  layout: 'month' | 'person';
  appointments: readonly Appointment[] | undefined;
  ownBlocked: (r: LeaveRequest) => boolean;
  onRecordLeave: (personKey: string, date: string) => void;
  /** The page's switch and actions, given this view's own ⋯ choices. */
  actions: (menu: MenuEntry[]) => ReactNode;
}) {
  const india = clinicCountryCode(clinic) === '+91';
  const today = clinicToday(clinic);
  const [range, setRange] = useState<'2w' | 'm'>('m');
  const [at, setAt] = useState(today);
  const [therapistsOnly, setTherapistsOnly] = useState(false);
  const [onlyWithLeave, setOnlyWithLeave] = useState(false);
  const [selected, setSelected] = useState<{ item: CalendarItem; anchor: HTMLElement } | null>(null);

  const person = layout === 'person';
  const twoWeeks = person && range === '2w';
  const days = useMemo(() => (twoWeeks ? datesBetween(mondayOf(at), addDays(mondayOf(at), 13)) : monthDaysOf(at)), [twoWeeks, at]);
  const data = useLeaveCalendarData(clinic, days);
  const min = clinic.minTherapistsIn ?? null;
  const closedRows = useLiveQuery(() => repos.clinicClosedDates.listByClinic(clinic.id), [clinic.id]);
  const holidays = useMemo(() => new Map((closedRows ?? []).filter((c) => !c.removedAt && c.label).map((c) => [c.closedDate, c.label as string])), [closedRows]);
  const staffKeys = new Set(data.people.filter((p) => p.kind === 'staff').map((p) => p.key));
  const shownData = therapistsOnly ? { ...data, items: data.items.filter((i) => !staffKeys.has(i.personKey)) } : data;

  function move(n: number) {
    setSelected(null);
    setAt(twoWeeks ? addDays(at, n * 14) : shiftMonth(at, n));
  }
  const title = twoWeeks ? leaveRangeLabel(days[0], days[days.length - 1]) : monthTitle(at);
  const open = (item: CalendarItem, anchor: HTMLElement) => setSelected({ item, anchor });
  const menu: MenuEntry[] = [
    { label: therapistsOnly ? 'Show everyone' : 'Show therapists only', onSelect: () => setTherapistsOnly((v) => !v) },
    ...(person
      ? [
          { label: onlyWithLeave ? 'Show people with no leave' : 'Hide people with no leave', onSelect: () => setOnlyWithLeave((v) => !v) },
          { label: twoWeeks ? 'Show the whole month' : 'Show 2 weeks', onSelect: () => setRange(twoWeeks ? 'm' : '2w') },
        ]
      : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="font-display text-xl font-semibold text-[var(--ink)]" aria-live="polite">
          {title}
        </h2>
        {therapistsOnly && (
          <button type="button" className={chip(true)} onClick={() => setTherapistsOnly(false)}>
            Therapists only <span aria-hidden="true">✕</span>
            <span className="sr-only">, show everyone</span>
          </button>
        )}
        {person && onlyWithLeave && (
          <button type="button" className={chip(true)} onClick={() => setOnlyWithLeave(false)}>
            With leave only <span aria-hidden="true">✕</span>
            <span className="sr-only">, show everyone</span>
          </button>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button type="button" className={navBtn} aria-label="Previous" onClick={() => move(-1)}>
            ‹
          </button>
          <button
            type="button"
            className={`${navBtn} px-3`}
            onClick={() => {
              setAt(today);
              setSelected(null);
            }}
          >
            Today
          </button>
          <button type="button" className={navBtn} aria-label="Next" onClick={() => move(1)}>
            ›
          </button>
          {actions(menu)}
        </div>
      </div>

      {data.status === 'error' && <ErrorNote message={data.error} />}
      {data.status === 'loading' && <LoadingRows rows={5} label="Loading leave" />}
      {data.status === 'ready' &&
        (person ? (
          <LeaveByPerson data={shownData} india={india} today={today} min={min} selectedId={selected?.item.id ?? null} onSelect={open} holidays={holidays} days={days} range={range} onlyWithLeave={onlyWithLeave} group={therapistsOnly ? 'therapist' : 'all'} onPickDay={onRecordLeave} />
        ) : (
          <LeaveMonthCalendar data={shownData} india={india} today={today} min={min} selectedId={selected?.item.id ?? null} onSelect={open} holidays={holidays} month={at.slice(0, 7)} />
        ))}

      {selected && (
        <LeavePopover
          clinic={clinic}
          // As it is now: approving a request keeps this open while the calendar reads it again.
          item={data.items.find((i) => i.id === selected.item.id) ?? selected.item}
          anchor={selected.anchor}
          person={data.people.find((p) => p.key === selected.item.personKey)}
          data={data}
          appointments={appointments}
          india={india}
          today={today}
          min={min}
          canDecide={selected.item.request ? !ownBlocked(selected.item.request) : true}
          onClose={() => setSelected(null)}
          onRecordLeave={(key, date) => {
            setSelected(null);
            onRecordLeave(key, date);
          }}
        />
      )}
    </div>
  );
}
