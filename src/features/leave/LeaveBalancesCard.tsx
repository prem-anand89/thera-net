import { useState } from 'react';
import { pillAccent } from '@/components/ui';
import { findLeaveBalance, leaveLeft, type LeaveBalance, type LeaveType } from '@/domain/leave';
import { leaveTypeWord } from '@/domain/leaveCalendar';
import { PersonAvatar } from '@/features/team/PersonAvatar';
import { plainDays } from './calendar/barText';
import { LeaveBar, leaveIsLow } from './LeaveBar';
import { LeaveLimitsSheet } from './LeaveLimitsSheet';
import { TRACKED_LEAVE } from './leaveChange';
import type { LeavePerson } from './useLeavePeople';

/**
 * Under the calendar: a card per person with the days left this year of each tracked type. Pressing a card shows only
 * that person's leave in the history below (pressing it again shows everyone). An admin sets the yearly days here.
 */
export function LeaveBalancesCard({
  clinicId,
  people,
  balances,
  year,
  india,
  canEditLimits,
  picked,
  onPick,
  onSaved,
}: {
  clinicId: string;
  people: readonly LeavePerson[];
  /** Null when they could not be read, undefined while reading. */
  balances: readonly LeaveBalance[] | null | undefined;
  year: string;
  india: boolean;
  canEditLimits: boolean;
  /** The person (`LeavePerson.key`) the history is showing, or null for everyone. */
  picked: string | null;
  onPick: (key: string | null) => void;
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const list = balances ?? [];
  const types = TRACKED_LEAVE.filter((t) => list.some((b) => b.leaveType === t));
  const rows = people.filter((p) => types.some((t) => findLeaveBalance(list, p, t)));
  const message =
    balances === undefined
      ? 'Loading…'
      : balances === null
        ? 'Balances couldn’t be read. They need a connection.'
        : rows.length === 0
          ? 'No yearly days are set, so nothing is tracked.'
          : null;
  return (
    <section aria-label="Leave balances">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2.5">
          <h2 className="font-display text-base font-semibold text-[var(--ink)]">Leave balances</h2>
          <p className="text-label text-[var(--muted)]">Days left in {year}</p>
        </div>
        {canEditLimits && (
          <button type="button" className={pillAccent} onClick={() => setEditing(true)}>
            Yearly days
          </button>
        )}
      </div>
      {message && <p className="rounded-2xl bg-[var(--surface)] px-4 py-4 text-sm text-[var(--muted)]">{message}</p>}
      {rows.length > 0 && (
        <ul aria-label="Days left" className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-3">
          {rows.map((p) => {
            const mine = types.map((t) => ({ t, b: findLeaveBalance(list, p, t) }));
            const on = picked === p.key;
            return (
              <li key={p.key}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => onPick(on ? null : p.key)}
                  className={`block h-full w-full rounded-2xl bg-[var(--surface)] px-4 py-3 text-left hover:bg-[var(--teal-mist)] ${on ? 'ring-2 ring-[var(--teal)]' : ''}`}
                >
                  <span className="flex min-h-9 items-center gap-2.5">
                    <PersonAvatar name={p.label} color={p.color} photoPath={p.photoPath} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-[var(--ink)]">{p.label}</span>
                      <ToApprove mine={mine} india={india} />
                    </span>
                  </span>
                  <span className="mt-2 grid gap-2.5" style={{ gridTemplateColumns: `repeat(${types.length}, minmax(0, 1fr))` }}>
                    {mine.map(({ t, b }) => (
                      <span key={t} className="block min-w-0 text-xs text-[var(--muted)]">
                        <span className="block whitespace-nowrap">
                          {b ? (
                            <>
                              <span className={`font-num font-display text-xl font-semibold leading-tight ${leaveIsLow(b) ? 'text-[var(--amber-strong)]' : 'text-[var(--ink)]'}`}>{plainDays(leaveLeft(b))}</span> of{' '}
                              {plainDays(b.entitled)}
                            </>
                          ) : (
                            <span className="text-xl leading-tight">–</span>
                          )}
                        </span>{' '}
                        <span className="block">{leaveTypeWord(t, india)}</span>
                        {b && <LeaveBar b={b} className="mt-1.5" />}
                      </span>
                    ))}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {editing && (
        <LeaveLimitsSheet
          clinicId={clinicId}
          india={india}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            onSaved();
          }}
        />
      )}
    </section>
  );
}

/** "3 casual days to approve", or the total when more than one type is waiting. */
function ToApprove({ mine, india }: { mine: { t: LeaveType; b: LeaveBalance | null }[]; india: boolean }) {
  const waiting = mine.flatMap(({ t, b }) => (b && b.pending > 0 ? [{ t, n: b.pending }] : []));
  if (waiting.length === 0) return null;
  const n = waiting.reduce((sum, w) => sum + w.n, 0);
  const type = waiting.length === 1 ? `${leaveTypeWord(waiting[0].t, india).toLowerCase()} ` : '';
  return (
    <span className="block text-xs text-[var(--amber-strong)]">
      {plainDays(n)} {type}
      {n > 1 ? 'days' : 'day'} to approve
    </span>
  );
}
