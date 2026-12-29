import { useState } from 'react';
import { WEEKDAY_NAMES, minutesToTime } from '@/domain/schedule';
import type { WorkingHours } from '@/domain/types';

type Day = keyof WorkingHours;
const WEEK_ORDER: Day[] = ['1', '2', '3', '4', '5', '6', '0']; // Monday first

const toMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

type ClinicHoursForSheet = { startHour: number; endHour: number; closedWeekdays?: number[]; operating?: WorkingHours | null };

/**
 * Clinic hours on every open weekday — the starting point for custom hours. A clinic that closes at midday starts the
 * therapist on the same sessions (9–1 and 4–8), not on one long block across the closure.
 */
export function defaultWorkingHours(clinic: ClinicHoursForSheet): WorkingHours {
  const hours: WorkingHours = {};
  for (const day of WEEK_ORDER) {
    if ((clinic.closedWeekdays ?? []).includes(Number(day))) continue;
    const stored: unknown = clinic.operating?.[day];
    const sessions = Array.isArray(stored)
      ? stored.filter((p): p is [number, number] => Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number')
      : [];
    hours[day] = sessions.length > 0 ? sessions.map(([start, end]) => [start, end] as [number, number]) : [[clinic.startHour * 60, clinic.endHour * 60]];
  }
  return hours;
}

/**
 * One therapist's own weekly hours, day by day: a day on or off, its start and end, and up to three breaks (the gaps
 * between intervals). Used inside `WorkingHoursSheet` and inline in the Team → Shifts person sheet. A day switched on
 * starts from the clinic's own sessions that day.
 */
export function WorkingHoursEditor({
  hours,
  onChange,
  clinic,
}: {
  hours: WorkingHours;
  onChange: (next: WorkingHours) => void;
  clinic: ClinicHoursForSheet;
}) {
  const setHours = (fn: (current: WorkingHours) => WorkingHours) => onChange(fn(hours));
  const update = (day: Day, intervals: [number, number][]) =>
    setHours((current) => {
      const next = { ...current };
      if (intervals.length) next[day] = intervals;
      else delete next[day];
      return next;
    });

  return (
    <ul className="space-y-3">
      {WEEK_ORDER.map((day) => {
        const intervals = hours[day] ?? [];
        const working = intervals.length > 0;
        return (
          <li key={day} className="rounded-xl border border-[var(--border)] p-3">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-sm font-medium text-[var(--ink)]">
                <input
                  type="checkbox"
                  checked={working}
                  onChange={(event) =>
                    update(day, event.target.checked ? (defaultWorkingHours(clinic)[day] ?? [[clinic.startHour * 60, clinic.endHour * 60]]) : [])
                  }
                />
                {WEEKDAY_NAMES[Number(day)]}
              </label>
              {!working && <span className="text-xs text-[var(--muted)]">Day off</span>}
              {working && day === '1' && (
                <button
                  type="button"
                  className="text-xs font-medium text-[var(--teal)] hover:underline"
                  onClick={() =>
                    setHours((current) => {
                      const next: WorkingHours = {};
                      for (const target of WEEK_ORDER) {
                        if (target === '0' || target === '6') {
                          if (current[target]) next[target] = current[target];
                        } else next[target] = current['1']!.map(([a, b]) => [a, b] as [number, number]);
                      }
                      return next;
                    })
                  }
                >
                  Copy to Tue–Fri
                </button>
              )}
            </div>
            {working && <DayTimes intervals={intervals} onChange={(next) => update(day, next)} />}
          </li>
        );
      })}
    </ul>
  );
}

type Draft = { start: number; end: number; breaks: [number, number][]; sent: string };

const draftOf = (intervals: [number, number][]): Draft => ({
  start: intervals[0][0],
  end: intervals[intervals.length - 1][1],
  breaks: intervals.slice(1).map((next, i) => [intervals[i][1], next[0]] as [number, number]),
  sent: JSON.stringify(intervals),
});

/** Is the break inside the day? One that starts after it ends is kept, so the overlap is reported and blocks saving. */
const breakFits = (b: [number, number], start: number, end: number) => b[0] > start && b[0] < end && b[1] < end;

/** The working intervals of a day: its start and end, split around the breaks that fit. */
function intervalsFrom(start: number, end: number, breaks: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  let cur = start;
  for (const b of breaks.filter((x) => breakFits(x, start, end)).sort((a, b) => a[0] - b[0])) {
    out.push([cur, b[0]]);
    cur = b[1];
  }
  out.push([cur, end]);
  return out;
}

/**
 * One day's start, end and breaks. The breaks are held here while the times change: a time picker passes through other
 * times on its way (12:00 on the way to 18:00), and a lunch that does not fit for that moment must come back. One that
 * still does not fit is left out of the saved hours, and said so.
 */
function DayTimes({ intervals, onChange }: { intervals: [number, number][]; onChange: (next: [number, number][]) => void }) {
  const [held, setHeld] = useState<Draft>(() => draftOf(intervals));
  // Changed from outside ("Copy to Tue–Fri", another person): start again from what came in.
  let draft = held;
  if (JSON.stringify(intervals) !== held.sent) {
    draft = draftOf(intervals);
    setHeld(draft);
  }
  const { start, end, breaks } = draft;
  const set = (nextStart: number, nextEnd: number, nextBreaks: [number, number][]) => {
    // A cleared time field: keep the last time rather than save an empty one.
    if (![nextStart, nextEnd, ...nextBreaks.flat()].every(Number.isFinite)) return;
    const next = intervalsFrom(nextStart, nextEnd, nextBreaks);
    setHeld({ start: nextStart, end: nextEnd, breaks: nextBreaks, sent: JSON.stringify(next) });
    onChange(next);
  };
  const setBreak = (index: number, value: [number, number]) => set(start, end, breaks.map((b, i) => (i === index ? value : b)));
  const lastEnd = breaks.length ? Math.max(...breaks.map((b) => b[1])) : start;
  const noRoom = lastEnd >= end || breaks.length >= 3;
  const timeCls = 'min-h-10 w-full max-w-[140px] rounded-lg border px-2 text-sm';
  const plainCls = `${timeCls} border-[var(--border)] bg-[var(--surface)]`;
  const breakCls = `${timeCls} border-[var(--amber-strong)]/30 bg-[var(--amber-light)] text-[var(--amber-strong)] focus:ring-[var(--amber)]`;

  return (
    <div className="mt-3 space-y-4 rounded-lg bg-[var(--paper)] p-3">
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-[var(--muted)] uppercase tracking-wider">Working Hours</span>
        <div className="flex items-center gap-2">
          <input type="time" step={300} aria-label="Starts" className={plainCls} value={minutesToTime(start)} onChange={(e) => set(toMinutes(e.target.value), end, breaks)} />
          <span className="text-xs text-[var(--muted)]">to</span>
          <input type="time" step={300} aria-label="Ends" className={plainCls} value={minutesToTime(end)} onChange={(e) => set(start, toMinutes(e.target.value), breaks)} />
        </div>
      </div>

      {breaks.map((b, index) => (
        <div key={index} className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--amber-strong)] uppercase tracking-wider">Break Time</span>
            <button
              type="button"
              className="text-[11px] font-medium text-[var(--rust)] hover:underline"
              onClick={() => set(start, end, breaks.filter((_, i) => i !== index))}
            >
              Remove
            </button>
          </div>
          <div className="flex items-center gap-2">
            <input type="time" step={300} aria-label="Break starts" className={breakCls} value={minutesToTime(b[0])} onChange={(e) => setBreak(index, [toMinutes(e.target.value), b[1]])} />
            <span className="text-xs text-[var(--muted)]">to</span>
            <input type="time" step={300} aria-label="Break ends" className={breakCls} value={minutesToTime(b[1])} onChange={(e) => setBreak(index, [b[0], toMinutes(e.target.value)])} />
          </div>
          {end > start && !breakFits(b, start, end) && (
            <p className="text-xs text-[var(--amber-strong)]">This break is outside the hours above, so it won&apos;t be saved.</p>
          )}
        </div>
      ))}

      <button
        type="button"
        className="text-xs font-medium text-[var(--teal)] hover:underline disabled:cursor-not-allowed disabled:text-[var(--muted)] disabled:no-underline"
        disabled={noRoom}
        onClick={() => {
          const remaining = end - lastEnd;
          const breakStart = remaining > 60 ? lastEnd + Math.floor((remaining - 60) / 2) : lastEnd;
          set(start, end, [...breaks, [breakStart, Math.min(end, breakStart + 30)]]);
        }}
      >
        {breaks.length === 0 ? '+ Add a break' : '+ Add another break'}
      </button>
    </div>
  );
}
