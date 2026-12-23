import { findLeaveBalance, leaveLeft, leaveTypeLabel, type LeaveBalance, type LeaveType } from '@/domain/leave';
import { compOffDays, expiringLine } from '@/features/compOff/compOffText';
import type { CompOffSummary } from '@/services/compOffService';
import type { LeavePerson } from './useLeavePeople';

// On a phone (two columns) a lone last card takes the whole row.
const card = 'min-w-0 rounded-2xl bg-[var(--surface)] p-4 last:odd:col-span-2 tab:last:odd:col-span-1';

/** What is left this year, a card for each tracked type, and comp-off when there is some to use. */
export function MyLeaveBalances({ balances, person, compOff, india }: { balances: readonly LeaveBalance[]; person: LeavePerson; compOff: CompOffSummary | null; india: boolean }) {
  const tracked = (['casual', 'sick', 'earned'] as LeaveType[]).flatMap((type) => {
    const b = findLeaveBalance(balances, person, type);
    return b ? [{ type, b }] : [];
  });
  const hasCompOff = compOff !== null && compOff.available > 0;
  if (tracked.length === 0 && !hasCompOff) return null;
  return (
    <ul aria-label="Leave left this year" className="grid grid-cols-2 gap-3 tab:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]">
      {tracked.map(({ type, b }) => {
        const pct = (n: number) => `${b.entitled > 0 ? Math.min(100, (n / b.entitled) * 100) : 0}%`;
        return (
          <li key={type} className={card}>
            <p className="text-label text-[var(--muted)]">{leaveTypeLabel(type, india)}</p>
            <p className="mt-1 text-sm text-[var(--ink)]">
              <span className="font-num font-display text-2xl font-semibold">{leaveLeft(b)}</span> of {b.entitled} days left
            </p>
            <div aria-hidden="true" className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-[var(--teal-light)]">
              <span className="bg-[var(--teal)]" style={{ width: pct(b.used) }} />
              <span className="bg-[var(--amber)]" style={{ width: pct(b.pending) }} />
            </div>
            <p className="mt-1.5 text-xs text-[var(--muted)]">
              {b.used} used{b.pending > 0 && <span className="text-[var(--amber-strong)]">, {b.pending} waiting</span>}
            </p>
          </li>
        );
      })}
      {hasCompOff && (
        <li className={card}>
          <p className="text-label text-[var(--muted)]">{leaveTypeLabel('comp_off', india)}</p>
          <p className="mt-1 text-sm text-[var(--ink)]">
            <span className="font-num font-display text-2xl font-semibold">{compOffDays(compOff.available).split(' ')[0]}</span> {compOffDays(compOff.available).split(' ')[1]} to use
          </p>
          <p className="mt-1.5 text-xs text-[var(--muted)]">{expiringLine(compOff) ?? 'For days you worked on a day off'}</p>
        </li>
      )}
    </ul>
  );
}
