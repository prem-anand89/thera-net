import { WEEKDAY_ORDER, formatCompactTime, formatRange12h } from './shiftUtils';
import { spansText, type Span, type WeekContext } from './shiftWeek';
import { clinicSessionsOn } from './shiftUtils';

/** Whole hours that hold every time given, at least the clinic's own day. */
export function dayRange(spans: readonly Span[], clinic: WeekContext['clinic']): Span {
  const all = [...WEEKDAY_ORDER.flatMap((d) => clinicSessionsOn(clinic, d)), ...spans];
  const from = Math.min(...all.map(([a]) => a), 1440);
  const to = Math.max(...all.map(([, b]) => b), 0);
  return from < to ? [Math.floor(from / 60) * 60, Math.ceil(to / 60) * 60] : [540, 1020];
}

const clock = (m: number) => `${formatCompactTime(m)} ${m < 720 ? 'AM' : 'PM'}`;

/** The hours under a set of bars: the start, the middle and the end. */
export function BarAxis({ range: [from, to] }: { range: Span }) {
  return (
    <div className="flex justify-between text-hint text-[var(--muted)]" aria-hidden="true">
      <span>{clock(from)}</span>
      <span>{clock(Math.round((from + to) / 120) * 60)}</span>
      <span>{clock(to)}</span>
    </div>
  );
}

/** Working times drawn along the day. The track is shaded where the clinic is shut, so gaps and overlaps show. */
export function DayBar({ spans, range: [from, to], open, tone, label }: { spans: readonly Span[]; range: Span; open: readonly Span[]; tone: string; label: string }) {
  const place = ([a, b]: Span) => ({ left: `${((a - from) / (to - from)) * 100}%`, width: `${((b - a) / (to - from)) * 100}%` });
  return (
    <div className="relative h-8 overflow-hidden rounded-lg bg-[var(--ink)]/[0.09]" role="img" aria-label={`${label}: ${spans.map(([a, b]) => formatRange12h(a, b)).join(' and ') || 'off'}`}>
      {open.map((s) => (
        <span key={s[0]} className="absolute inset-y-0 bg-[var(--paper)]" style={place(s)} />
      ))}
      {spans.map((s) => (
        <span key={s[0]} className={`absolute inset-y-0 flex items-center justify-center overflow-hidden whitespace-nowrap rounded-lg border text-hint font-medium ${tone}`} style={place(s)}>
          {(s[1] - s[0]) / (to - from) > 0.18 ? spansText([s]) : ''}
        </span>
      ))}
    </div>
  );
}
