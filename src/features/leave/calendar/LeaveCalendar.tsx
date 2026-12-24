import { useMemo, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { clinicCountryCode, clinicToday } from '@/domain/clinicRegion';
import { datesBetween, type LeaveRequest } from '@/domain/leave';
import type { CalendarItem } from '@/domain/leaveCalendar';
import type { Appointment, Clinic } from '@/domain/types';
import { repos } from '@/services';
import { ErrorNote, LoadingRows } from '@/components/ui';
import { LeaveByPerson } from './LeaveByPerson';
import { LeaveMonthCalendar } from './LeaveMonthCalendar';
import { LeavePopover } from './LeavePopover';
import { navBtn } from './controls';
import { useLeaveCalendarData } from './useLeaveCalendarData';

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
 * Team › Leave › Month and By person (admins and managers, tablet up; phones use the list). One row of controls: the title,
 * ‹ Today ›, then the page's switch and Record leave. A bar opens a popover to decide, recount, end, shorten, cancel or record leave. The list of what waits is Approvals.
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
  /** The page's switch and Record leave. */
  actions: ReactNode;
}) {
  const india = clinicCountryCode(clinic) === '+91';
  const today = clinicToday(clinic);
  const [at, setAt] = useState(today);
  // Counts presses of Today, so By person comes back to today even when the month does not change.
  const [jumps, setJumps] = useState(0);
  const [selected, setSelected] = useState<{ item: CalendarItem; anchor: HTMLElement } | null>(null);

  const days = useMemo(() => monthDaysOf(at), [at]);
  const data = useLeaveCalendarData(clinic, days);
  const min = clinic.minTherapistsIn ?? null;
  const closedRows = useLiveQuery(() => repos.clinicClosedDates.listByClinic(clinic.id), [clinic.id]);
  const holidays = useMemo(() => new Map((closedRows ?? []).filter((c) => !c.removedAt && c.label).map((c) => [c.closedDate, c.label as string])), [closedRows]);

  function move(n: number) {
    setSelected(null);
    setAt(shiftMonth(at, n));
  }
  const open = (item: CalendarItem, anchor: HTMLElement) => setSelected({ item, anchor });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="font-display text-xl font-semibold text-[var(--ink)]" aria-live="polite">
          {monthTitle(at)}
        </h2>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button type="button" className={navBtn} aria-label="Previous" onClick={() => move(-1)}>
            ‹
          </button>
          <button
            type="button"
            className={`${navBtn} px-3`}
            onClick={() => {
              setAt(today);
              setJumps((n) => n + 1);
              setSelected(null);
            }}
          >
            Today
          </button>
          <button type="button" className={navBtn} aria-label="Next" onClick={() => move(1)}>
            ›
          </button>
          {actions}
        </div>
      </div>

      {data.status === 'error' && <ErrorNote message={data.error} />}
      {data.status === 'loading' && <LoadingRows rows={5} label="Loading leave" />}
      {data.status === 'ready' &&
        (layout === 'person' ? (
          <LeaveByPerson data={data} india={india} today={today} min={min} selectedId={selected?.item.id ?? null} onSelect={open} holidays={holidays} days={days} jumps={jumps} onPickDay={onRecordLeave} />
        ) : (
          <LeaveMonthCalendar data={data} india={india} today={today} min={min} selectedId={selected?.item.id ?? null} onSelect={open} holidays={holidays} month={at.slice(0, 7)} />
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
