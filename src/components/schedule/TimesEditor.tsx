import { useState } from 'react';
import { linkChip } from '@/components/ui';
import { minutesToTime } from '@/domain/schedule';

const toMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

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
export function TimesEditor({
  intervals,
  onChange,
  allowBreaks = true,
}: {
  intervals: [number, number][];
  onChange: (next: [number, number][]) => void;
  /** Support staff store one start and end a day, so no breaks. */
  allowBreaks?: boolean;
}) {
  const [held, setHeld] = useState<Draft>(() => draftOf(intervals));
  // Changed from outside (another day's times): start again from what came in.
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
  const timeCls = 'min-h-11 w-full max-w-[140px] rounded-lg border px-2 text-sm';
  const plainCls = `${timeCls} border-[var(--border)] bg-[var(--surface)]`;
  const breakCls = `${timeCls} border-[var(--amber-strong)]/30 bg-[var(--amber-light)] text-[var(--amber-strong)] focus:ring-[var(--amber)]`;

  return (
    <div className="space-y-3 rounded-xl bg-[var(--paper)] p-3">
      <div className="flex flex-col gap-1.5">
        <span className="text-label font-medium text-[var(--muted)]">Times</span>
        <div className="flex items-center gap-2">
          <input type="time" step={300} aria-label="Starts" className={plainCls} value={minutesToTime(start)} onChange={(e) => set(toMinutes(e.target.value), end, breaks)} />
          <span className="text-xs text-[var(--muted)]">to</span>
          <input type="time" step={300} aria-label="Ends" className={plainCls} value={minutesToTime(end)} onChange={(e) => set(start, toMinutes(e.target.value), breaks)} />
        </div>
      </div>

      {breaks.map((b, index) => (
        <div key={index} className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-label font-medium text-[var(--amber-strong)]">Break</span>
            <button
              type="button"
              className="inline-flex min-h-8 items-center text-xs font-medium text-[var(--rust)] hover:underline"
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

      {allowBreaks && (
        <button
          type="button"
          className={linkChip}
          disabled={noRoom}
          onClick={() => {
            const remaining = end - lastEnd;
            const breakStart = remaining > 60 ? lastEnd + Math.floor((remaining - 60) / 2) : lastEnd;
            set(start, end, [...breaks, [breakStart, Math.min(end, breakStart + 30)]]);
          }}
        >
          {breaks.length === 0 ? '+ Add a break' : '+ Add another break'}
        </button>
      )}
    </div>
  );
}
