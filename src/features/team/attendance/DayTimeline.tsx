import type { AttendanceRow } from './attendanceRows';

const HOUR = 3_600_000;

export interface DayAxis {
  from: number;
  to: number;
  now: number;
}

/** The hours the timeline covers: every shift and clock-in shown plus now, out to whole hours, at least 8 of them. */
export function dayAxis(rows: readonly AttendanceRow[], now: Date): DayAxis {
  const at: number[] = [now.getTime()];
  for (const r of rows) {
    for (const t of [r.dueAt, r.dueEnd]) if (t && r.status !== 'on_leave' && r.status !== 'off') at.push(Date.parse(t));
    // A night shift begun yesterday starts at the left edge rather than stretching the day.
    for (const s of r.spans) for (const t of [s.start, s.end]) if (t && now.getTime() - Date.parse(t) < 16 * HOUR) at.push(Date.parse(t));
  }
  // Half-hour zones: round on the clock face by working from the first shift's own minutes past the hour.
  const base = rows.find((r) => r.shiftStart)?.shiftStart;
  const off = base ? Date.parse(base) % (HOUR / 2) : 0;
  const from = Math.floor((Math.min(...at) - off) / (HOUR / 2)) * (HOUR / 2) + off;
  const to = Math.max(Math.ceil((Math.max(...at) - off) / (HOUR / 2)) * (HOUR / 2) + off, from + 8 * HOUR);
  return { from, to, now: now.getTime() };
}

const pct = (axis: DayAxis, t: number) => Math.min(100, Math.max(0, ((t - axis.from) / (axis.to - axis.from)) * 100));
const span = (axis: DayAxis, a: number, b: number) => ({ left: `${pct(axis, a)}%`, width: `${Math.max(0, pct(axis, b) - pct(axis, a))}%` });

/** Hour marks every 2 or 3 hours on the clinic's clock, with the time now in teal (marks too close to it are left out). */
export function TimelineHours({ axis, zone }: { axis: DayAxis; zone: string }) {
  const minuteOf = (t: number) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: zone, minute: '2-digit' }).format(t));
  const hourOf = (t: number) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(t));
  const step = axis.to - axis.from > 10 * HOUR ? 3 : 2;
  const marks: number[] = [];
  for (let t = Math.ceil(axis.from / 900_000) * 900_000; t <= axis.to; t += 900_000) {
    if (minuteOf(t) === 0 && hourOf(t) % step === 0 && Math.abs(pct(axis, t) - pct(axis, axis.now)) > 11) marks.push(t);
  }
  const text = (t: number, o: Intl.DateTimeFormatOptions) => new Date(t).toLocaleTimeString('en-US', { timeZone: zone, ...o });
  return (
    <div aria-hidden="true" className="relative h-4 text-xs text-[var(--muted)]">
      {marks.map((t) => (
        <span key={t} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${pct(axis, t)}%` }}>
          {text(t, { hour: 'numeric' })}
        </span>
      ))}
      <span className="absolute -translate-x-1/2 whitespace-nowrap font-semibold text-[var(--teal)]" style={{ left: `${pct(axis, axis.now)}%` }}>
        {text(axis.now, { hour: 'numeric', minute: '2-digit' })}
      </span>
    </div>
  );
}

/** One person's day: the shift (less a half day of leave) as a pale bar, time in as teal, coming in late as amber, and a hairline at now. Decorative: the words beside it say the same. */
export function TimelineBar({ row, axis }: { row: AttendanceRow; axis: DayAxis }) {
  const bar = 'absolute top-1/2 h-2.5 -translate-y-1/2';
  const away = row.status === 'on_leave' || row.status === 'off';
  return (
    <div aria-hidden="true" className="relative h-9">
      {!away && row.dueAt && row.dueEnd && <span className={`${bar} rounded-full bg-[var(--teal-light)]`} style={span(axis, Date.parse(row.dueAt), Date.parse(row.dueEnd))} />}
      {row.lateMin > 0 && row.dueAt && row.inAt && <span className={`${bar} rounded-l-full bg-[var(--amber)] opacity-60`} style={span(axis, Date.parse(row.dueAt), Date.parse(row.inAt))} />}
      {row.spans.map((s, i) => (
        <span
          key={s.start}
          className={`${bar} bg-[var(--teal)] ${i === 0 && row.lateMin > 0 ? '' : 'rounded-l-full'} ${s.end ? 'rounded-r-full' : ''}`}
          style={span(axis, Date.parse(s.start), s.end ? Date.parse(s.end) : axis.now)}
        />
      ))}
      <span className="absolute inset-y-0 w-px bg-[var(--border)]" style={{ left: `${pct(axis, axis.now)}%` }} />
    </div>
  );
}
