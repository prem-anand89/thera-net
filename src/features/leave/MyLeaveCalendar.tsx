import { useState } from 'react';
import { isScheduledWorkday, leaveTypeLabel, type LeaveRequest } from '@/domain/leave';
import { leaveTypeCode, monthWeeks } from '@/domain/leaveCalendar';
import { leaveMarks, shiftMonth, type LeaveDayMark } from './myLeave';
import type { LeavePerson } from './useLeavePeople';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const longDay = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const navBtn = 'grid h-9 w-9 place-items-center rounded-full text-lg text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]';

/** Approved is filled, waiting is a dashed outline; a half day fills its own half; a day off inside a leave is a faint band. */
function markLook(m: LeaveDayMark, first: boolean, last: boolean): { className: string; style?: React.CSSProperties } {
  const joinLeft = m.before && !first;
  const joinRight = m.after && !last;
  const ends = `${joinLeft ? 'rounded-l-none' : 'rounded-l-xl ml-0.5'} ${joinRight ? 'rounded-r-none' : 'rounded-r-xl mr-0.5'}`;
  if (m.waiting) {
    const half = m.part === 'am' || m.part === 'pm' ? { background: `linear-gradient(to ${m.part === 'am' ? 'right' : 'left'}, var(--amber-light) 50%, transparent 50%)` } : undefined;
    return { className: `${ends} border border-dashed border-[var(--amber)] ${joinLeft ? 'border-l-0' : ''} ${joinRight ? 'border-r-0' : ''} ${m.part && !half ? 'bg-[var(--amber-light)]' : ''}`, style: half };
  }
  if (m.part === null) return { className: `${ends} bg-[var(--teal-mist)]` };
  if (m.part === 'full') return { className: `${ends} bg-[var(--teal)]` };
  return { className: `${ends} border border-[var(--teal)]`, style: { background: `linear-gradient(to ${m.part === 'am' ? 'right' : 'left'}, var(--teal-light) 50%, transparent 50%)` } };
}

function markWords(m: LeaveDayMark, india: boolean): string {
  if (m.part === null) return 'day off during leave';
  const half = m.part === 'am' ? ', morning' : m.part === 'pm' ? ', afternoon' : '';
  return `${leaveTypeLabel(m.type, india)}${half}, ${m.waiting ? 'waiting for approval' : 'approved'}`;
}

/** One person's month: their leave, their days off, and any free working day opens Ask for leave on that date. */
export function MyLeaveCalendar({ rows, person, today, india, onPick }: { rows: readonly LeaveRequest[]; person: LeavePerson; today: string; india: boolean; onPick: (date: string) => void }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const marks = leaveMarks(rows);
  const title = new Date(`${month}-01T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const shown = [...marks].filter(([d]) => d.startsWith(month)).map(([, m]) => m);

  return (
    <section aria-label="Leave calendar" className="rounded-2xl bg-[var(--surface)] p-4">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="pl-1 font-display text-base font-semibold text-[var(--ink)]" aria-live="polite">
          {title}
        </h2>
        <div className="flex items-center">
          <button type="button" aria-label="Previous month" className={navBtn} onClick={() => setMonth((m) => shiftMonth(m, -1))}>
            ‹
          </button>
          <button type="button" aria-label="Next month" className={navBtn} onClick={() => setMonth((m) => shiftMonth(m, 1))}>
            ›
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-xs text-[var(--muted)]" aria-hidden="true">
        {WEEKDAYS.map((d) => (
          <span key={d} className="pb-1.5">
            {d}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-1">
        {monthWeeks(month).flatMap((week, wi) =>
          week.map((date, di) => {
            if (!date) return <span key={`${wi}-${di}`} />;
            const day = Number(date.slice(8));
            const mark = marks.get(date);
            const works = isScheduledWorkday(person.workingOn(date), person.closedOn(date));
            const isToday = date === today;
            const number = <span className={isToday ? 'underline decoration-2 underline-offset-4' : ''}>{day}</span>;
            if (mark) {
              const look = markLook(mark, di === 0 || day === 1, di === 6 || week[di + 1] === null);
              const text = mark.waiting ? 'text-[var(--amber-strong)]' : mark.part === 'full' ? 'text-white' : mark.part === null ? 'text-[var(--muted)]' : 'text-[var(--teal-strong)]';
              return (
                <div key={date} role="img" aria-label={`${longDay(date)}${isToday ? ', today' : ''}, ${markWords(mark, india)}`} title={markWords(mark, india)} className={`flex h-11 flex-col items-center justify-center text-sm font-medium ${look.className} ${text}`} style={look.style}>
                  {number}
                  {mark.part && <span className="text-caption font-semibold">{leaveTypeCode(mark.type, india)}</span>}
                </div>
              );
            }
            if (!works) {
              return (
                <span key={date} title="Day off" className="grid h-11 place-items-center text-sm text-[var(--muted)]/50">
                  {number}
                  <span className="sr-only">, day off</span>
                </span>
              );
            }
            return (
              <button
                key={date}
                type="button"
                aria-label={`${longDay(date)}${isToday ? ', today' : ''}, ask for leave`}
                className="mx-0.5 grid h-11 place-items-center rounded-xl text-sm text-[var(--ink)] hover:bg-[var(--teal-light)]"
                onClick={() => onPick(date)}
              >
                {number}
              </button>
            );
          })
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 pl-1 text-xs text-[var(--muted)]">
        {shown.some((m) => !m.waiting) && (
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-3 w-3 rounded bg-[var(--teal)]" /> Approved
          </span>
        )}
        {shown.some((m) => m.waiting) && (
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-3 w-3 rounded border border-dashed border-[var(--amber)] bg-[var(--amber-light)]" /> Waiting
          </span>
        )}
        <span>Tap a working day to ask for leave.</span>
      </div>
    </section>
  );
}
