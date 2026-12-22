import { useCallback, useEffect, useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { useSession } from '@/app/useSession';
import { usePermissions } from '@/app/usePermissions';
import { clinicCountryCode, clinicToday } from '@/domain/clinicRegion';
import { findLeaveBalance, leaveBalanceText, leaveDaysLabel, leaveRangeLabel, leaveTypeLabel, type LeaveBalance, type LeaveRequest, type LeaveType } from '@/domain/leave';
import { toFriendlyMessage } from '@/lib/errors';
import { askConfirm } from '@/lib/notify';
import { leaveService } from '@/services/leaveService';
import { btnPrimary, ErrorNote, SectionCard, pillSmNeutral } from '@/components/ui';
import { LeaveSheet } from './LeaveSheet';
import { LeaveStatusPill } from './LeaveStatusPill';
import { useLeavePeople } from './useLeavePeople';

/**
 * "My leave": the signed-in therapist's or support-staff member's own requests, with Ask for leave. A request waits for an admin or manager (an
 * admin's own is approved at once and logged). Needs a connection, like all leave data.
 */
export function MyLeavePage() {
  const clinic = useClinic();
  const { session } = useSession();
  const { hrOn } = usePermissions();
  const india = clinicCountryCode(clinic) === '+91';
  const people = useLeavePeople(clinic, false, { includeOwnStaff: true });
  const me = (people ?? []).filter((p) => p.userId && p.userId === session?.user?.id);
  /** Only the person who asked can change or withdraw a request; leave a manager recorded for you cannot be. */
  const askedByMe = (r: LeaveRequest) => Boolean(session?.user?.id) && r.requestedBy === session?.user?.id;
  const [rows, setRows] = useState<LeaveRequest[] | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ editing: LeaveRequest | null } | null>(null);
  const [balances, setBalances] = useState<LeaveBalance[]>([]);

  const load = useCallback(async () => {
    try {
      setRows(await leaveService.list(clinic.id));
      setError(null);
      leaveService.balances(clinic.id).then(setBalances).catch(() => setBalances([]));
    } catch (e) {
      setRows([]);
      setError(toFriendlyMessage(e));
    }
  }, [clinic.id]);
  useEffect(() => {
    void load();
  }, [load]);

  async function withdraw(r: LeaveRequest) {
    const ok = await askConfirm({
      title: 'Withdraw this leave?',
      message: `${leaveRangeLabel(r.startDate, r.endDate)} · ${leaveDaysLabel(r.days)}.`,
      confirmLabel: 'Withdraw',
      destructive: true,
    });
    if (!ok) return;
    try {
      await leaveService.withdraw(r.id);
      await load();
    } catch (e) {
      setError(toFriendlyMessage(e));
    }
  }

  if (!hrOn) return <p className="text-sm text-[var(--muted)]">Leave is not turned on for this clinic.</p>;
  if (people && me.length === 0) {
    return <p className="text-sm text-[var(--muted)]">Leave requests are for people on the therapist or support-staff roster. Ask an admin or manager to record leave for you.</p>;
  }
  const mine = (rows ?? []).filter((r) => me.some((p) => (p.therapistId && p.therapistId === r.therapistId) || (p.staffId && p.staffId === r.staffId)));

  return (
    <div className="space-y-4">
      <SectionCard
        title="My leave"
        action={
          <button type="button" className={btnPrimary} onClick={() => setSheet({ editing: null })} disabled={!people}>
            Ask for leave
          </button>
        }
      >
        {error && <ErrorNote message={error} />}
        {me[0] && (
          <ul className="mb-3 flex flex-wrap gap-2" aria-label="Leave left this year">
            {(['casual', 'sick', 'earned'] as LeaveType[]).map((t) => {
              const b = findLeaveBalance(balances, me[0], t);
              return b ? (
                <li key={t} className="rounded-xl border border-[var(--border)] bg-[var(--paper)]/40 px-3 py-1.5 text-xs text-[var(--ink)]">
                  <span className="font-semibold">{leaveTypeLabel(t, india)}</span> · {leaveBalanceText(b)}
                </li>
              ) : null;
            })}
          </ul>
        )}
        {rows === undefined ? (
          <p className="text-sm text-[var(--muted)]">Loading…</p>
        ) : mine.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">No leave yet. Tap Ask for leave to send a request.</p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {mine.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--ink)]">
                    {leaveRangeLabel(r.startDate, r.endDate)} · {leaveDaysLabel(r.days, r.dayList.length === 1 ? r.dayList[0].part : undefined)}
                  </p>
                  <p className="text-xs text-[var(--muted)]">{leaveTypeLabel(r.leaveType, india)}</p>
                  {!askedByMe(r) && <p className="text-xs text-[var(--muted)]">Recorded for you by your manager</p>}
                  {r.status === 'rejected' && r.decisionNote && <p className="text-xs text-[var(--muted)]">Note: {r.decisionNote}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <LeaveStatusPill status={r.status} />
                  {r.status === 'pending' && askedByMe(r) && (
                    <button type="button" className={pillSmNeutral} onClick={() => setSheet({ editing: r })}>
                      Change
                    </button>
                  )}
                  {(r.status === 'pending' || r.status === 'approved') && r.startDate > clinicToday(clinic) && askedByMe(r) && (
                    <button type="button" className={pillSmNeutral} onClick={() => void withdraw(r)}>
                      Withdraw
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
      <LeaveSheet
        open={sheet !== null}
        clinic={clinic}
        people={me}
        mode="self"
        editing={sheet?.editing ?? null}
        onClose={() => setSheet(null)}
        onSaved={() => void load()}
      />
    </div>
  );
}
