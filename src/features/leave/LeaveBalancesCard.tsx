import { useState } from 'react';
import { SectionCard, pillAccent } from '@/components/ui';
import { findLeaveBalance, leaveLeft, type LeaveBalance } from '@/domain/leave';
import { leaveTypeWord } from '@/domain/leaveCalendar';
import { PersonAvatar } from '@/features/team/PersonAvatar';
import { PersonLink } from '@/features/team/people/PersonLink';
import { LeaveLimitsSheet } from './LeaveLimitsSheet';
import { TRACKED_LEAVE } from './leaveChange';
import type { LeavePerson } from './useLeavePeople';

/** Under the calendar: what each person has left this year of each tracked type. An admin sets the yearly days here. */
export function LeaveBalancesCard({
  clinicId,
  people,
  balances,
  india,
  canEditLimits,
  onSaved,
}: {
  clinicId: string;
  people: readonly LeavePerson[];
  /** Null when they could not be read, undefined while reading. */
  balances: readonly LeaveBalance[] | null | undefined;
  india: boolean;
  canEditLimits: boolean;
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const list = balances ?? [];
  const types = TRACKED_LEAVE.filter((t) => list.some((b) => b.leaveType === t));
  const rows = people.filter((p) => types.some((t) => findLeaveBalance(list, p, t)));
  return (
    <>
      <SectionCard
        title="Leave balances"
        plain
        collapsible
        storageKey="thera.leave.balances"
        action={
          canEditLimits ? (
            <button type="button" className={pillAccent} onClick={() => setEditing(true)}>
              Yearly days
            </button>
          ) : undefined
        }
      >
        {balances === undefined && <p className="py-2 text-sm text-[var(--muted)]">Loading…</p>}
        {balances === null && <p className="py-2 text-sm text-[var(--muted)]">Balances couldn’t be read. They need a connection.</p>}
        {balances && rows.length === 0 && <p className="py-2 text-sm text-[var(--muted)]">No yearly days are set, so nothing is tracked.</p>}
        {rows.length > 0 && (
          <table className="w-full table-fixed text-left">
            <thead>
              <tr className="border-b border-[var(--border)] text-xs text-[var(--muted)]">
                <th className="w-[34%] py-2 pr-2 font-normal tab:w-[40%]">Days left this year</th>
                {types.map((t) => (
                  <th key={t} className="py-2 pr-2 font-normal">
                    {leaveTypeWord(t, india)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {rows.map((p) => (
                <tr key={p.key}>
                  <td className="py-2 pr-2">
                    <span className="flex items-center gap-3">
                      <span className="hidden tab:block">
                        <PersonAvatar name={p.label} color={p.color} />
                      </span>
                      <span className="min-w-0 break-words text-sm font-medium text-[var(--ink)]">
                        <PersonLink therapistId={p.therapistId} staffId={p.staffId}>{p.label}</PersonLink>
                      </span>
                    </span>
                  </td>
                  {types.map((t) => {
                    const b = findLeaveBalance(list, p, t);
                    return (
                      <td key={t} className="py-2 pr-2 align-middle text-sm text-[var(--ink)]">
                        {b ? (
                          <>
                            {leaveLeft(b)} <span className="text-[var(--muted)]">of {b.entitled}</span>
                            {b.pending > 0 && <span className="block text-xs text-[var(--amber-strong)]">{b.pending} to approve</span>}
                          </>
                        ) : (
                          <span className="text-[var(--muted)]">–</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </SectionCard>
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
    </>
  );
}
