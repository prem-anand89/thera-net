import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { useSession } from '@/app/useSession';
import { usePermissions } from '@/app/usePermissions';
import { clinicCountryCode, clinicTimezone, clinicToday } from '@/domain/clinicRegion';
import { addDays } from '@/domain/schedule';
import { leaveConflictMessage } from '@/domain/bookingMessages';
import { findLeaveBalance, leaveBalanceText, leaveDaysLabel, leaveRangeLabel, leaveTypeShortLabel, type LeaveBalance, type LeaveRequest } from '@/domain/leave';
import type { Appointment } from '@/domain/types';
import { alsoAwayNames, bookedOnLeave } from './leaveImpact';
import { toFriendlyMessage } from '@/lib/errors';
import { askConfirm, notify } from '@/lib/notify';
import { openPatientWhatsAppChat } from '@/lib/pdfShare';
import { repos } from '@/services';
import { leaveService } from '@/services/leaveService';
import { btnPrimary, ErrorNote, Pill, pillSmAccent, pillSmDanger, pillSmNeutral, pillSmPrimary } from '@/components/ui';
import { downloadCsv } from '@/features/team/attendance/csv';
import { leaveCsv, leaveFilename } from './leaveCsv';
import { LeaveBalancesSheet } from './LeaveBalancesSheet';
import { LeaveSheet } from './LeaveSheet';
import { wallDate } from '@/features/team/attendance/attendanceTime';
import { PersonLink } from '@/features/team/people/PersonLink';
import { LeaveStatusPill } from './LeaveStatusPill';
import { LeaveCalendar } from './calendar/LeaveCalendar';
import { useLeavePeople } from './useLeavePeople';
import { seg, segBtn } from './calendar/controls';
import { staleLeave } from '@/domain/leaveCalendar';
import { LEAVE_CHANGED_EVENT } from './useTeamLeaveNav';

/**
 * Team leave (admin and manager, when HR is on): one list (a table from tablet up, cards on phones) ordered by what needs
 * attention: requests waiting for a decision, who is away today, then later leave; Record leave for anyone, including
 * support staff. Nobody decides their own leave (the server refuses it too). After approving a
 * therapist's leave, any booked appointments that fall on those days are listed to move; nothing is cancelled for you.
 */
export function TeamLeavePage() {
  const clinic = useClinic();
  const { session } = useSession();
  const { canManageHr, isAdmin } = usePermissions();
  const india = clinicCountryCode(clinic) === '+91';
  const today = clinicToday(clinic);
  const people = useLeavePeople(clinic, true);
  const [rows, setRows] = useState<LeaveRequest[] | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [logInitial, setLogInitial] = useState<{ personKey: string; date: string } | null>(null);
  // List or Calendar, remembered on this device.
  // Calendar the first time; List only when chosen on this device.
  const [view, setViewState] = useState<'list' | 'calendar'>(() => (readView() === 'list' ? 'list' : 'calendar'));
  const setView = (v: 'list' | 'calendar') => {
    setViewState(v);
    try {
      window.localStorage.setItem(VIEW_KEY, v);
    } catch {
      // Private mode: the choice just isn't remembered.
    }
  };
  const [balancesOpen, setBalancesOpen] = useState(false);
  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  // The leave whose booked appointments are open under its row (opened by the count button, and after approving).
  const [openMove, setOpenMove] = useState<string | null>(null);
  const [declining, setDeclining] = useState<string | null>(null);
  const [declineNote, setDeclineNote] = useState('');
  // Leave that has started is ended early with a date (the server refuses cancelling days already taken).
  const [ending, setEnding] = useState<string | null>(null);
  const [endDate, setEndDate] = useState('');
  const appointments = useLiveQuery(() => repos.appointments.listByClinic(clinic.id), [clinic.id]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await leaveService.list(clinic.id));
      setError(null);
      // Quiet when the balances cannot be read: the list still works.
      leaveService.balances(clinic.id).then(setBalances).catch(() => setBalances([]));
    } catch (e) {
      setRows([]);
      setError(toFriendlyMessage(e));
    }
  }, [clinic.id]);
  useEffect(() => {
    void load();
  }, [load]);

  // "8 of 12 days left this year" under the type of a request that is still waiting, so an approver sees the cost.
  const balanceNote = (r: LeaveRequest): string | null => {
    if (r.status !== 'pending') return null;
    const b = findLeaveBalance(balances, r, r.leaveType);
    return b ? leaveBalanceText(b) : null;
  };

  const nameOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of people ?? []) map.set(p.key, p.label);
    return (r: LeaveRequest) => map.get(r.therapistId ? `t:${r.therapistId}` : `s:${r.staffId}`) ?? r.personName ?? 'Someone';
  }, [people]);
  // Leave whose days no longer match the person's current hours (a shift changed after it was asked for).
  const staleById = useMemo(() => new Map(staleLeave(rows ?? [], people ?? [], today).map((s) => [s.request.id, s])), [rows, people, today]);
  // Nobody decides or changes their own leave except an admin (the server enforces the same rule).
  const ownBlocked = (r: LeaveRequest) => {
    const p = (people ?? []).find((x) => x.key === (r.therapistId ? `t:${r.therapistId}` : `s:${r.staffId}`));
    return !isAdmin && Boolean(p?.userId && p.userId === session?.user?.id);
  };

  async function run(id: string, fn: () => Promise<void>) {
    setBusy(id);
    setError(null);
    try {
      await fn();
      await load();
      window.dispatchEvent(new Event(LEAVE_CHANGED_EVENT));
    } catch (e) {
      setError(toFriendlyMessage(e));
      void load();
    } finally {
      setBusy(null);
    }
  }

  async function decide(r: LeaveRequest, approve: boolean, note?: string) {
    await run(r.id, async () => {
      await leaveService.decide(r.id, approve, note, r.updatedAt);
      if (approve && r.therapistId) setOpenMove(r.id);
      setDeclining(null);
      setDeclineNote('');
    });
  }

  async function cancel(r: LeaveRequest) {
    const ok = await askConfirm({ title: `Cancel ${nameOf(r)}'s leave?`, message: `${leaveRangeLabel(r.startDate, r.endDate)} · ${leaveDaysLabel(r.days)}. Their days become working days again.`, confirmLabel: 'Cancel leave', cancelLabel: 'Keep', destructive: true });
    if (ok) await run(r.id, () => leaveService.cancel(r.id));
  }

  async function shorten(r: LeaveRequest) {
    const days = r.dayList.map((d) => d.date).sort();
    if (days.length < 2) return notify.info('That leave is a single day. Cancel it instead.');
    const lastKept = days[days.length - 2];
    const ok = await askConfirm({ title: `Shorten ${nameOf(r)}'s leave?`, message: `The last leave day becomes ${leaveRangeLabel(lastKept, lastKept)}; the days after it become working days again.`, confirmLabel: 'Shorten' });
    if (ok) await run(r.id, () => leaveService.shorten(r.id, lastKept));
  }

  const started = (r: LeaveRequest) => r.startDate < today;
  // The last day kept may be yesterday at the earliest (days already taken stay on the record) and must cut the leave short.
  const endEarlyBounds = (r: LeaveRequest) => ({ min: addDays(today, -1), max: addDays(r.endDate, -1) });
  function openEndEarly(r: LeaveRequest) {
    setEnding(r.id);
    setDeclining(null);
    setOpenMove(null);
    setEndDate(endEarlyBounds(r).max);
  }
  async function endEarly(r: LeaveRequest) {
    const { min, max } = endEarlyBounds(r);
    if (!endDate || endDate < min || endDate > max) return setError(`Choose a last day from ${leaveRangeLabel(min, min)} to ${leaveRangeLabel(max, max)}.`);
    await run(r.id, async () => {
      await leaveService.shorten(r.id, endDate);
      setEnding(null);
    });
  }

  if (!canManageHr) return <p className="text-sm text-[var(--muted)]">Team leave is for admins and managers when HR is turned on.</p>;
  const isAwayToday = (r: LeaveRequest) => r.status === 'approved' && r.dayList.some((d) => d.date === today);
  const byStart = (a: LeaveRequest, b: LeaveRequest) => a.startDate.localeCompare(b.startDate);
  const pending = (rows ?? []).filter((r) => r.status === 'pending').sort(byStart);
  const upcoming = (rows ?? []).filter((r) => r.status === 'approved' && r.endDate >= today).sort(byStart);
  // Waiting on you first (it needs a decision), then who is away today, then later dates.
  const ordered = [...pending, ...upcoming.filter(isAwayToday), ...upcoming.filter((r) => !isAwayToday(r))];
  const past = (rows ?? []).filter((r) => (r.status === 'approved' && r.endDate < today) || r.status === 'rejected' || r.status === 'withdrawn' || r.status === 'cancelled').slice(0, 30);

  /** Booked appointments of that therapist on the leave's days (nothing is cancelled for you). */
  const hitsFor = (r: LeaveRequest): Appointment[] => {
    if (r.status !== 'approved' || !r.therapistId || !appointments) return [];
    return bookedOnLeave(r, appointments, clinicTimezone(clinic), people?.find((p) => p.therapistId === r.therapistId)?.workingOn);
  };
  /** Other people already off on any of a pending request's days (so the approver sees a clash before deciding). */
  const alsoAway = (r: LeaveRequest): string[] => (r.status === 'pending' ? alsoAwayNames(r, rows ?? [], nameOf) : []);

  const daysText = (r: LeaveRequest) => leaveDaysLabel(r.days, r.dayList.length === 1 ? r.dayList[0].part : undefined);
  const statusPill = (r: LeaveRequest) =>
    r.status === 'pending' ? <Pill tone="amber">Pending</Pill> : isAwayToday(r) ? <Pill tone="amber">Away today</Pill> : <Pill tone="slate">Coming up</Pill>;
  const clashNote = (r: LeaveRequest) => {
    const clash = alsoAway(r);
    return clash.length > 0 ? <p className="mt-0.5 whitespace-normal text-xs text-[var(--amber-strong)]">Also away: {clash.join(', ')}</p> : null;
  };

  const staleNote = (r: LeaveRequest) => {
    const s = staleById.get(r.id);
    if (!s) return null;
    return (
      <div className="mt-1 flex flex-wrap items-center gap-2 whitespace-normal">
        <span className="text-xs font-medium text-[var(--amber-strong)]">No longer matches the shift</span>
        {!ownBlocked(r) && (
          <button type="button" className={pillSmNeutral} disabled={busy === r.id} onClick={() => void run(r.id, () => leaveService.recount(r.id, s.days, r.updatedAt))}>
            Recount
          </button>
        )}
      </div>
    );
  };

  const actions = (r: LeaveRequest) => {
    if (r.status === 'pending') {
      if (ownBlocked(r)) return <span className="text-xs text-[var(--muted)]">Another admin or manager decides this</span>;
      return (
        <>
          <button type="button" className={pillSmPrimary} disabled={busy === r.id} onClick={() => void decide(r, true)}>
            Approve
          </button>
          <button type="button" className={pillSmNeutral} disabled={busy === r.id} aria-expanded={declining === r.id} onClick={() => { setDeclining(declining === r.id ? null : r.id); setDeclineNote(''); }}>
            Decline
          </button>
        </>
      );
    }
    if (ownBlocked(r)) return null;
    const hits = hitsFor(r);
    const open = openMove === r.id;
    return (
      <>
        {hits.length > 0 && (
          <button type="button" className={pillSmAccent} aria-expanded={open} onClick={() => setOpenMove(open ? null : r.id)}>
            {hits.length} to move
          </button>
        )}
        <RowMenu
          disabled={busy === r.id}
          items={[
            ...(started(r)
              ? endEarlyBounds(r).min <= endEarlyBounds(r).max
                ? [{ label: 'End leave early', danger: true, onSelect: () => openEndEarly(r) }]
                : []
              : [
                  ...(r.dayList.length > 1 ? [{ label: 'Shorten leave', onSelect: () => void shorten(r) }] : []),
                  { label: 'Cancel leave', danger: true, onSelect: () => void cancel(r) },
                ]),
          ]}
        />
      </>
    );
  };

  /** What opens under a row: the decline note, or the booked appointments to move. */
  const panel = (r: LeaveRequest) => {
    if (declining === r.id && r.status === 'pending') {
      return (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--paper)] p-3">
          <label className="text-xs font-medium text-[var(--ink)]" htmlFor={`decline-${r.id}`}>
            A note for {nameOf(r)} (optional)
          </label>
          <textarea
            id={`decline-${r.id}`}
            rows={2}
            maxLength={300}
            value={declineNote}
            onChange={(e) => setDeclineNote(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
          />
          <div className="mt-2 flex gap-2">
            <button type="button" className={pillSmDanger} disabled={busy === r.id} onClick={() => void decide(r, false, declineNote)}>
              Decline leave
            </button>
            <button type="button" className={pillSmNeutral} onClick={() => setDeclining(null)}>
              Back
            </button>
          </div>
        </div>
      );
    }
    if (ending === r.id && r.status === 'approved') {
      const { min, max } = endEarlyBounds(r);
      return (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--paper)] p-3">
          <label className="text-xs font-medium text-[var(--ink)]" htmlFor={`end-${r.id}`}>
            Last day of leave for {nameOf(r)}
          </label>
          <input id={`end-${r.id}`} type="date" min={min} max={max} value={endDate} onChange={(e) => setEndDate(e.target.value)} className="mt-1 block rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm" />
          <p className="mt-1 text-xs text-[var(--muted)]">Days after it become working days again. Days already taken stay on the record.</p>
          <div className="mt-2 flex gap-2">
            <button type="button" className={pillSmDanger} disabled={busy === r.id} onClick={() => void endEarly(r)}>
              End leave
            </button>
            <button type="button" className={pillSmNeutral} onClick={() => setEnding(null)}>
              Back
            </button>
          </div>
        </div>
      );
    }
    if (openMove === r.id) {
      const hits = hitsFor(r);
      return hits.length > 0 ? <MoveList hits={hits} name={nameOf(r)} clinicName={clinic.name} zone={clinicTimezone(clinic)} /> : null;
    }
    return null;
  };

  const th = 'px-3 py-2 text-left text-xs font-semibold text-[var(--muted)] desktop:px-4';
  const td = 'px-3 py-3 align-top text-sm text-[var(--ink)] desktop:px-4';

  const viewSwitch = (
    <div className={seg} role="group" aria-label="Leave view">
      {(['calendar', 'list'] as const).map((v) => (
        <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={segBtn(view === v)}>
          {v === 'list' ? 'List' : 'Calendar'}
        </button>
      ))}
    </div>
  );
  // The page's actions: Record leave, and the rarer Export and Balances in a menu.
  const pageActions = (
    <div className="flex items-center gap-2">
      <RowMenu
        label="More leave actions"
        triggerClassName="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-base text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)] disabled:opacity-50"
        disabled={!people}
        items={[
          ...(rows && rows.length > 0 ? [{ label: 'Export leave', onSelect: () => downloadCsv(leaveFilename(today), leaveCsv(rows, nameOf, india)) }] : []),
          { label: 'Balances', onSelect: () => setBalancesOpen(true) },
        ]}
      />
      <button type="button" className={btnPrimary} onClick={() => { setLogInitial(null); setLogOpen(true); }} disabled={!people}>
        Record leave
      </button>
    </div>
  );

  return (
    <div className="space-y-4">
      {view === 'list' && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {viewSwitch}
          <p className="min-w-0 flex-1 text-xs text-[var(--muted)]">Waiting on you first, then who is away today, then later dates.</p>
          {pageActions}
        </div>
      )}
      {error && <ErrorNote message={error} />}
      {view === 'calendar' && (
        <LeaveCalendar
          clinic={clinic}
          appointments={appointments}
          ownBlocked={ownBlocked}
          onRecordLeave={(personKey, date) => {
            setLogInitial(personKey ? { personKey, date } : null);
            setLogOpen(true);
          }}
          leading={viewSwitch}
          trailing={pageActions}
          onOpenInList={(id) => {
            setView('list');
            // After the list renders, bring the row into view.
            // The table on tablet and up, the card on a phone: whichever is showing.
            window.setTimeout(() => {
              const el = [document.getElementById(`leave-row-${id}`), document.getElementById(`leave-card-${id}`)].find((x) => x && x.offsetParent !== null);
              el?.scrollIntoView({ block: 'center' });
            }, 50);
          }}
        />
      )}
      {view === 'list' && rows === undefined && <p className="text-sm text-[var(--muted)]">Loading…</p>}
      {view === 'list' && rows && ordered.length === 0 && (
        <p className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-6 text-sm text-[var(--muted)]">Nothing waiting and no leave coming up.</p>
      )}
      {view === 'list' && ordered.length > 0 && (
        <>
          {/* Tablet and desktop: one table. */}
          <div className="hidden overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] tab:block">
            <table className="w-full">
              <thead className="bg-[var(--paper)]">
                <tr>
                  <th className={th}>Person</th>
                  <th className={th}>Dates</th>
                  <th className={th}>Days</th>
                  <th className={th}>Type</th>
                  <th className={`${th} hidden desktop:table-cell`}>Reason</th>
                  <th className={th}>Status</th>
                  <th className={`${th} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {ordered.map((r) => {
                  const extra = panel(r);
                  return (
                    <Fragment key={r.id}>
                      <tr id={`leave-row-${r.id}`} className="border-t border-[var(--border)]">
                        <td className={`${td} font-medium`}>
                          <PersonLink therapistId={r.therapistId} staffId={r.staffId}>{nameOf(r)}</PersonLink>
                          {r.askedAtDesk && <span className="block text-xs font-normal text-[var(--muted)]">Asked at the desk</span>}
                        </td>
                        <td className={`${td} whitespace-nowrap`}>
                          {leaveRangeLabel(r.startDate, r.endDate)}
                          {clashNote(r)}
                          {staleNote(r)}
                        </td>
                        <td className={`${td} whitespace-nowrap`}>{daysText(r)}</td>
                        <td className={td}>
                          {leaveTypeShortLabel(r.leaveType, india)}
                          {balanceNote(r) && <p className="mt-0.5 text-xs text-[var(--muted)]">{balanceNote(r)}</p>}
                          {/* Tablet: no Reason column, so the reason sits under the type. */}
                          {r.reason && <p className="mt-0.5 break-words text-xs text-[var(--muted)] desktop:hidden">{r.reason}</p>}
                        </td>
                        <td className={`${td} hidden max-w-[16rem] break-words text-[var(--muted)] desktop:table-cell`}>{r.reason || '—'}</td>
                        <td className={td}>{statusPill(r)}</td>
                        <td className={td}>
                          <div className="flex flex-nowrap items-center justify-end gap-2">{actions(r)}</div>
                        </td>
                      </tr>
                      {extra && (
                        <tr>
                          <td colSpan={7} className="px-4 pb-3">
                            {extra}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Phones: compact cards. */}
          <ul className="space-y-3 tab:hidden">
            {ordered.map((r) => {
              const extra = panel(r);
              const rowActions = actions(r);
              return (
                <li key={r.id} id={`leave-card-${r.id}`} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 text-sm font-semibold text-[var(--ink)]"><PersonLink therapistId={r.therapistId} staffId={r.staffId}>{nameOf(r)}</PersonLink></p>
                    {statusPill(r)}
                  </div>
                  <p className="mt-1 text-sm text-[var(--ink)]">
                    {leaveRangeLabel(r.startDate, r.endDate)} · {daysText(r)}
                  </p>
                  {clashNote(r)}
                  {staleNote(r)}
                  {r.askedAtDesk && <p className="text-xs text-[var(--muted)]">Asked at the desk</p>}
                  <p className="text-xs text-[var(--muted)]">
                    {leaveTypeShortLabel(r.leaveType, india)}
                    {balanceNote(r) ? ` · ${balanceNote(r)}` : ''}
                    {r.reason ? ` · ${r.reason}` : ''}
                  </p>
                  {rowActions && <div className="mt-3 flex items-center justify-end gap-2">{rowActions}</div>}
                  {extra && <div className="mt-3">{extra}</div>}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {view === 'list' && past.length > 0 && (
        <details className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
          <summary className="cursor-pointer text-sm font-semibold text-[var(--ink)]">Earlier ({past.length})</summary>
          <ul className="mt-2 divide-y divide-[var(--border)]">
            {past.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--ink)]">
                    {nameOf(r)} · {leaveRangeLabel(r.startDate, r.endDate)} · {daysText(r)}
                  </p>
                  <p className="text-xs text-[var(--muted)]">
                    {leaveTypeShortLabel(r.leaveType, india)}
                    {r.reason ? ` · ${r.reason}` : ''}
                  </p>
                  {r.status === 'rejected' && r.decisionNote && <p className="text-xs text-[var(--muted)]">Note: {r.decisionNote}</p>}
                </div>
                <LeaveStatusPill status={r.status} />
              </li>
            ))}
          </ul>
        </details>
      )}
      <LeaveSheet open={logOpen} clinic={clinic} people={people ?? []} mode="log" initial={logInitial} onClose={() => setLogOpen(false)} onSaved={() => { void load(); window.dispatchEvent(new Event(LEAVE_CHANGED_EVENT)); }} />
      <LeaveBalancesSheet
        open={balancesOpen}
        clinic={clinic}
        people={people ?? []}
        balances={balances}
        canEditLimits={isAdmin}
        onClose={() => setBalancesOpen(false)}
        onSaved={() => {
          setBalancesOpen(false);
          void load();
        }}
      />
    </div>
  );
}

const VIEW_KEY = 'thera.leave.view';
function readView(): string | null {
  try {
    return window.localStorage.getItem(VIEW_KEY);
  } catch {
    return null;
  }
}

/**
 * A small "⋯" menu for the less common row actions (Shorten, Cancel), so the destructive one is not a loose button. The
 * list is placed with fixed coordinates from the button, so the table's rounded, clipped box never hides it; it opens
 * upwards when there is no room below, and closes on scroll or resize (the button may have moved).
 */
function RowMenu({
  items,
  disabled,
  label = 'More actions',
  triggerClassName = pillSmNeutral,
}: {
  items: { label: string; danger?: boolean; onSelect: () => void }[];
  disabled?: boolean;
  label?: string;
  triggerClassName?: string;
}) {
  const [pos, setPos] = useState<{ top?: number; bottom?: number; right: number } | null>(null);
  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [pos]);
  const toggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (pos) return setPos(null);
    const rect = e.currentTarget.getBoundingClientRect();
    const right = Math.max(8, window.innerWidth - rect.right);
    const roomBelow = window.innerHeight - rect.bottom;
    setPos(roomBelow < 120 ? { bottom: window.innerHeight - rect.top + 4, right } : { top: rect.bottom + 4, right });
  };
  return (
    <>
      <button type="button" className={triggerClassName} aria-haspopup="menu" aria-expanded={pos !== null} aria-label={label} disabled={disabled} onClick={toggle}>
        ⋯
      </button>
      {pos && (
        <>
          <button type="button" aria-label="Close menu" tabIndex={-1} className="fixed inset-0 z-40 cursor-default" onClick={() => setPos(null)} />
          <div role="menu" style={{ top: pos.top, bottom: pos.bottom, right: pos.right }} className="fixed z-50 min-w-40 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] py-1 shadow-lg">
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className={`block w-full px-3 py-2 text-left text-sm hover:bg-[var(--paper)] ${item.danger ? 'text-[var(--rust)]' : 'text-[var(--ink)]'}`}
                onClick={() => {
                  setPos(null);
                  item.onSelect();
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

/** The booked appointments on an approved therapist leave, under its row: move them (Schedule) or message the patient. */
function MoveList({ hits, name, clinicName, zone }: { hits: Appointment[]; name: string; clinicName: string; zone: string }) {
  return (
    <div className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--paper)] p-3">
      <p className="mb-1 text-xs text-[var(--muted)]">These stay booked until you move them. Nothing is cancelled for you.</p>
      <ul className="divide-y divide-[var(--border)]">
        {hits.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="text-sm text-[var(--ink)]">
              {a.patientName} · {new Date(a.scheduledAt).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: zone })}
            </span>
            <span className="flex gap-2">
              <Link to="/schedule" search={{ date: wallDate(a.scheduledAt, zone), appointment: a.id }} className={pillSmAccent}>
                Move
              </Link>
              {a.patientPhone && (
                <button
                  type="button"
                  className={pillSmNeutral}
                  onClick={() => openPatientWhatsAppChat(leaveConflictMessage({ patientName: a.patientName, clinicName, scheduledAt: a.scheduledAt, therapistName: name }), a.patientPhone)}
                >
                  Message
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
