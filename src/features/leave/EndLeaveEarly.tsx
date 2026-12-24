import { useState } from 'react';
import { leaveRangeLabel, type LeaveRequest } from '@/domain/leave';
import { ErrorNote, pillSmDanger, pillSmNeutral } from '@/components/ui';
import { endEarlyBounds } from './leaveChange';

/** Picks the last day of leave that has already started. */
export function EndLeaveEarly({ r, name, today, busy, onEnd, onBack }: { r: LeaveRequest; name: string; today: string; busy: boolean; onEnd: (lastDay: string) => void; onBack: () => void }) {
  const { min, max } = endEarlyBounds(r, today);
  const [date, setDate] = useState(max);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--paper)] p-3">
      <label className="text-xs font-medium text-[var(--ink)]" htmlFor={`end-${r.id}`}>
        Last day of leave for {name}
      </label>
      <input id={`end-${r.id}`} type="date" min={min} max={max} value={date} onChange={(e) => setDate(e.target.value)} className="mt-1 block rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm" />
      <p className="mt-1 text-xs text-[var(--muted)]">Days after it become working days again. Days already taken stay on the record.</p>
      <ErrorNote message={error} />
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          className={pillSmDanger}
          disabled={busy}
          onClick={() => {
            if (!date || date < min || date > max) return setError(`Choose a last day from ${leaveRangeLabel(min, min)} to ${leaveRangeLabel(max, max)}.`);
            setError(null);
            onEnd(date);
          }}
        >
          End leave
        </button>
        <button type="button" className={pillSmNeutral} onClick={onBack}>
          Back
        </button>
      </div>
    </div>
  );
}
