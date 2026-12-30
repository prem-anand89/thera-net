import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { usePermissions } from '@/app/usePermissions';
import { useSession } from '@/app/useSession';
import { ErrorNote, pillDanger, pillNeutral, pillPrimary } from '@/components/ui';
import { clinicCountryCode, clinicTimezone } from '@/domain/clinicRegion';
import { findLeaveBalance, leaveBalanceText, leaveDaysLabel, leaveRangeLabel, leaveTypeShortLabel, type LeaveBalance, type LeaveRequest } from '@/domain/leave';
import { coverFor, itemsFromRequests } from '@/domain/leaveCalendar';
import type { Clinic } from '@/domain/types';
import { alsoAwayNames, bookedOnLeave } from '@/features/leave/leaveImpact';
import type { LeavePerson } from '@/features/leave/useLeavePeople';
import { LEAVE_CHANGED_EVENT } from '@/features/leave/useTeamLeaveNav';
import { toFriendlyMessage } from '@/lib/errors';
import { notify } from '@/lib/notify';
import { repos } from '@/services';
import { leaveService } from '@/services/leaveService';
import { ApprovalGroup, ApprovalRow } from './ApprovalRow';

const keyOf = (r: LeaveRequest) => (r.therapistId ? `t:${r.therapistId}` : `s:${r.staffId}`);
const dayName = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/** "Only 2 therapists would be in on Wed 30 Dec", counting approved leave and this request, when that is under the minimum. */
export function shortWarning(r: LeaveRequest, rows: readonly LeaveRequest[], people: readonly LeavePerson[], min: number | null): string | null {
  if (min === null || !r.therapistId) return null;
  const items = itemsFromRequests([...rows.filter((x) => x.status === 'approved' && x.id !== r.id), r], keyOf);
  const therapists = people.filter((p) => p.kind === 'therapist').map((p) => ({ key: p.key, worksOn: (d: string) => p.workingOn(d).length > 0 && !p.closedOn(d) }));
  const low = coverFor(r.dayList.map((d) => d.date), therapists, items).filter((c) => c.ifApproved < min);
  if (low.length === 0) return null;
  const n = Math.floor(low[0].ifApproved) === low[0].ifApproved ? String(low[0].ifApproved) : low[0].ifApproved < 1 ? '½' : `${Math.floor(low[0].ifApproved)}½`;
  const more = low.length > 1 ? ` and ${low.length - 1} more ${low.length === 2 ? 'day' : 'days'}` : '';
  return `Only ${n} ${low[0].ifApproved === 1 ? 'therapist' : 'therapists'} would be in on ${dayName(low[0].date)}${more}.`;
}

/** Leave requests waiting, soonest first. Nobody decides their own leave except an admin (the server enforces it too). */
export function LeaveApprovals({ clinic, people, onCount }: { clinic: Clinic; people: readonly LeavePerson[]; onCount: (n: number | 'failed') => void }) {
  const { isAdmin } = usePermissions();
  const { session } = useSession();
  const india = clinicCountryCode(clinic) === '+91';
  const zone = clinicTimezone(clinic);
  const appointments = useLiveQuery(() => repos.appointments.listByClinic(clinic.id), [clinic.id]);
  const [rows, setRows] = useState<LeaveRequest[] | null>(null);
  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [declining, setDeclining] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    try {
      const list = await leaveService.list(clinic.id);
      setRows(list);
      setError(null);
      leaveService.balances(clinic.id).then(setBalances).catch(() => setBalances([]));
      return list;
    } catch (e) {
      setRows((cur) => cur ?? []);
      setError(toFriendlyMessage(e));
      return null;
    }
  }, [clinic.id]);
  useEffect(() => {
    void load();
    // Leave recorded from another row here, or decided on another screen.
    const again = () => void load();
    window.addEventListener(LEAVE_CHANGED_EVENT, again);
    window.addEventListener('focus', again);
    return () => {
      window.removeEventListener(LEAVE_CHANGED_EVENT, again);
      window.removeEventListener('focus', again);
    };
  }, [load]);

  const pending = useMemo(() => (rows ?? []).filter((r) => r.status === 'pending').sort((a, b) => a.startDate.localeCompare(b.startDate)), [rows]);
  useEffect(() => {
    if (rows) onCount(error ? 'failed' : pending.length);
  }, [rows, error, pending.length, onCount]);

  const personOf = (r: LeaveRequest) => people.find((p) => p.key === keyOf(r));
  const nameOf = (r: LeaveRequest) => personOf(r)?.label ?? r.personName ?? 'Someone';
  const bookedFor = (r: LeaveRequest) => (appointments ? bookedOnLeave(r, appointments, zone, personOf(r)?.workingOn).length : 0);

  async function decide(r: LeaveRequest, approve: boolean) {
    setBusy(r.id);
    setErrors((e) => ({ ...e, [r.id]: '' }));
    const toMove = approve ? bookedFor(r) : 0;
    let refused: string | null = null;
    try {
      await leaveService.decide(r.id, approve, approve ? undefined : note, r.updatedAt);
      setDeclining(null);
      setNote('');
      if (toMove > 0) notify.info(`Leave approved. ${toMove} ${toMove === 1 ? 'appointment' : 'appointments'} to move: open the Leave tab and tap this leave.`);
    } catch (e) {
      refused = toFriendlyMessage(e);
    }
    const list = await load();
    if (refused) {
      // Someone else decided it meanwhile: its row is gone, so say why somewhere that stays.
      if (list && !list.some((x) => x.id === r.id && x.status === 'pending')) notify.error(refused);
      else setErrors((cur) => ({ ...cur, [r.id]: refused as string }));
    }
    window.dispatchEvent(new Event(LEAVE_CHANGED_EVENT));
    setBusy(null);
  }

  if (error && pending.length === 0) return <ErrorNote message={error} />;
  if (pending.length === 0) return null;
  return (
    <ApprovalGroup title="Leave requests">
      <ErrorNote message={error} />
      <ul>
        {pending.map((r) => {
          const p = personOf(r);
          const own = !isAdmin && Boolean(p?.userId && p.userId === session?.user?.id);
          const balance = findLeaveBalance(balances, r, r.leaveType);
          const away = alsoAwayNames(r, rows ?? [], nameOf);
          const booked = bookedFor(r);
          const short = shortWarning(r, rows ?? [], people, clinic.minTherapistsIn ?? null);
          return (
            <ApprovalRow
              key={r.id}
              person={{ name: nameOf(r), color: p?.color, photoPath: p?.photoPath, therapistId: r.therapistId, staffId: r.staffId }}
              when={leaveRangeLabel(r.startDate, r.endDate)}
              warning={
                short || away.length > 0 || booked > 0 ? (
                  <>
                    {short && <p>{short}</p>}
                    {away.length > 0 && <p>Also away: {away.join(', ')}</p>}
                    {booked > 0 && (
                      <p>
                        {booked} {booked === 1 ? 'appointment is' : 'appointments are'} booked on these days.
                      </p>
                    )}
                  </>
                ) : null
              }
              error={errors[r.id]}
              actions={
                own ? (
                  <span className="text-xs text-[var(--muted)]">Another admin or manager decides this</span>
                ) : declining === r.id ? (
                  <div className="w-full space-y-2">
                    <label className="block text-xs font-medium text-[var(--ink)]" htmlFor={`approve-decline-${r.id}`}>
                      A note for {nameOf(r)} (optional)
                    </label>
                    <textarea
                      id={`approve-decline-${r.id}`}
                      rows={2}
                      maxLength={300}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
                    />
                    <div className="flex gap-2">
                      <button type="button" className={pillDanger} disabled={busy === r.id} onClick={() => void decide(r, false)}>
                        Decline leave
                      </button>
                      <button type="button" className={pillNeutral} disabled={busy === r.id} onClick={() => setDeclining(null)}>
                        Back
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <button type="button" className={pillPrimary} disabled={busy === r.id} onClick={() => void decide(r, true)}>
                      Approve
                    </button>
                    <button
                      type="button"
                      className={pillNeutral}
                      disabled={busy === r.id}
                      onClick={() => {
                        setDeclining(r.id);
                        setNote('');
                      }}
                    >
                      Decline
                    </button>
                  </>
                )
              }
            >
              <p>
                {leaveTypeShortLabel(r.leaveType, india)}, {leaveDaysLabel(r.days, r.dayList.length === 1 ? r.dayList[0].part : undefined)}
                {r.reason ? `. “${r.reason}”` : ''}
              </p>
              {balance && <p>{leaveBalanceText(balance)}</p>}
              {r.askedAtDesk && <p>Asked at the desk</p>}
            </ApprovalRow>
          );
        })}
      </ul>
    </ApprovalGroup>
  );
}
