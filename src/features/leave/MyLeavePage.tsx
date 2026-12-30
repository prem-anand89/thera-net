import { useCallback, useEffect, useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { useSession } from '@/app/useSession';
import { usePermissions } from '@/app/usePermissions';
import { clinicCountryCode, clinicTimezone, clinicToday } from '@/domain/clinicRegion';
import { leaveDaysLabel, leaveRangeLabel, leaveTypeLabel, type LeaveBalance, type LeaveRequest } from '@/domain/leave';
import { toFriendlyMessage } from '@/lib/errors';
import { askConfirm, notify } from '@/lib/notify';
import { compOffService, type CompOffSummary } from '@/services/compOffService';
import { leaveService } from '@/services/leaveService';
import { btnPrimary, ErrorNote, LoadingRows, pillSmNeutral } from '@/components/ui';
import { LeaveSheet } from './LeaveSheet';
import { LeaveStatusPill } from './LeaveStatusPill';
import { backOn, splitLeave, startsIn } from './myLeave';
import { MyLeaveBalances } from './MyLeaveBalances';
import { MyLeaveCalendar } from './MyLeaveCalendar';
import { MyLeaveRequest } from './MyLeaveRequest';
import { useLeavePeople } from './useLeavePeople';
import { LEAVE_CHANGED_EVENT } from './useTeamLeaveNav';

const EARLIER_SHOWN = 5;
const weekdayDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const changed = () => window.dispatchEvent(new Event(LEAVE_CHANGED_EVENT));

/**
 * "My leave": the signed-in therapist's or support-staff member's own leave: what is left this year, what is coming up and
 * how far each request has got, their month (a free working day opens Ask for leave on that date), and earlier leave. A
 * request waits for an admin or manager (an admin's own is approved at once and logged). Needs a connection.
 */
export function MyLeavePage() {
  const clinic = useClinic();
  const { session } = useSession();
  const { hrOn, isAdmin } = usePermissions();
  const india = clinicCountryCode(clinic) === '+91';
  const people = useLeavePeople(clinic, false, { includeOwnStaff: true, pastHours: true });
  const me = (people ?? []).filter((p) => p.userId && p.userId === session?.user?.id);
  /** Only the person who asked can change or withdraw a request; leave a manager recorded for you cannot be. */
  const askedByMe = (r: LeaveRequest) => Boolean(session?.user?.id) && r.requestedBy === session?.user?.id;
  const [rows, setRows] = useState<LeaveRequest[] | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ editing: LeaveRequest | null; date?: string } | null>(null);
  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  const [compOff, setCompOff] = useState<CompOffSummary | null>(null);
  const [allEarlier, setAllEarlier] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await leaveService.list(clinic.id));
      setError(null);
      leaveService.balances(clinic.id).then(setBalances).catch(() => setBalances([]));
      compOffService.mine(clinic.id).then(setCompOff).catch(() => setCompOff(null));
    } catch (e) {
      setRows((cur) => cur ?? []);
      setError(toFriendlyMessage(e));
    }
  }, [clinic.id]);
  useEffect(() => {
    void load();
    // An answer given meanwhile shows when the person comes back to the window.
    const again = () => void load();
    window.addEventListener('focus', again);
    window.addEventListener(LEAVE_CHANGED_EVENT, again);
    return () => {
      window.removeEventListener('focus', again);
      window.removeEventListener(LEAVE_CHANGED_EVENT, again);
    };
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
      changed();
    } catch (e) {
      setError(toFriendlyMessage(e));
    }
  }

  if (!hrOn) return <p className="text-sm text-[var(--muted)]">Leave is not turned on for this clinic.</p>;
  if (people && me.length === 0) {
    return <p className="text-sm text-[var(--muted)]">Leave requests are for people on the therapist or support-staff roster. Ask an admin or manager to record leave for you.</p>;
  }
  const person = me[0];
  const today = clinicToday(clinic);
  const zone = clinicTimezone(clinic);
  const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: zone });
  const mine = (rows ?? []).filter((r) => me.some((p) => (p.therapistId && p.therapistId === r.therapistId) || (p.staffId && p.staffId === r.staffId)));
  const { upcoming, earlier } = splitLeave(mine, today);
  const loading = rows === undefined || !person;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-xl font-semibold text-[var(--ink)]">My leave</h1>
        <button type="button" className={btnPrimary} onClick={() => setSheet({ editing: null })} disabled={!people}>
          Ask for leave
        </button>
      </div>
      <ErrorNote message={error} />
      {loading ? (
        <LoadingRows rows={4} label="Loading your leave" />
      ) : (
        <div className="grid items-start gap-4 desktop:grid-cols-[minmax(0,1fr)_24rem] desktop:grid-rows-[auto_1fr]">
          <div className="min-w-0 space-y-4">
            <MyLeaveBalances balances={balances} person={person} compOff={compOff} india={india} />
            <section aria-label="Coming up" className="rounded-2xl bg-[var(--surface)] p-4">
              <h2 className="font-display text-base font-semibold text-[var(--ink)]">Coming up</h2>
              {upcoming.length > 0 ? (
                <ul className="divide-y divide-[var(--border)]">
                  {upcoming.map((r) => {
                    const back = backOn(r, person);
                    return (
                      <MyLeaveRequest
                        key={r.id}
                        request={r}
                        india={india}
                        byManager={!askedByMe(r)}
                        when={startsIn(r, today)}
                        back={back && weekdayDate(back)}
                        dayOf={dayOf}
                        onChange={r.status === 'pending' && askedByMe(r) ? () => setSheet({ editing: r }) : undefined}
                        onWithdraw={(r.status === 'pending' || r.status === 'approved') && r.startDate > today && askedByMe(r) ? () => void withdraw(r) : undefined}
                      />
                    );
                  })}
                </ul>
              ) : (
                !error && (
                  <div className="py-3 text-sm">
                    <p className="text-[var(--ink)]">No leave coming up.</p>
                    <p className="mt-1 text-[var(--muted)]">
                      {isAdmin ? 'Pick a day on the calendar. As an admin, your own leave is approved at once.' : 'Pick a day on the calendar and send your request. Your manager answers it, and the answer shows here.'}
                    </p>
                  </div>
                )
              )}
            </section>
          </div>
          <div className="min-w-0 desktop:row-span-2">
            <MyLeaveCalendar rows={mine} person={person} today={today} india={india} onPick={(date) => setSheet({ editing: null, date })} />
          </div>
          {earlier.length > 0 && (
            <section aria-label="Earlier" className="min-w-0 rounded-2xl bg-[var(--surface)] p-4">
              <h2 className="font-display text-base font-semibold text-[var(--ink)]">Earlier</h2>
              <ul className="mt-1 divide-y divide-[var(--border)]">
                {(allEarlier ? earlier : earlier.slice(0, EARLIER_SHOWN)).map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm text-[var(--ink)]">
                        {leaveRangeLabel(r.startDate, r.endDate)}
                        {r.endDate.slice(0, 4) !== today.slice(0, 4) && ` ${r.endDate.slice(0, 4)}`}, {leaveDaysLabel(r.days, r.dayList.length === 1 ? r.dayList[0].part : undefined)}
                      </p>
                      <p className="text-xs text-[var(--muted)]">
                        {leaveTypeLabel(r.leaveType, india)}
                        {!askedByMe(r) && ', recorded by your manager'}
                      </p>
                      {r.status === 'rejected' && r.decisionNote && <p className="text-xs text-[var(--muted)]">“{r.decisionNote}”</p>}
                    </div>
                    <LeaveStatusPill status={r.status} />
                  </li>
                ))}
              </ul>
              {earlier.length > EARLIER_SHOWN && (
                <button type="button" className={`mt-2 ${pillSmNeutral}`} onClick={() => setAllEarlier((v) => !v)}>
                  {allEarlier ? 'Show fewer' : `Show all ${earlier.length}`}
                </button>
              )}
            </section>
          )}
        </div>
      )}
      <LeaveSheet
        open={sheet !== null}
        clinic={clinic}
        people={me}
        mode="self"
        editing={sheet?.editing ?? null}
        initial={sheet?.date && person ? { personKey: person.key, date: sheet.date } : null}
        onClose={() => setSheet(null)}
        onSaved={() => {
          if (!sheet?.editing) notify.info(isAdmin ? 'Your leave is recorded.' : 'Sent. Your manager will answer, and it shows here.');
          changed();
        }}
      />
    </div>
  );
}
