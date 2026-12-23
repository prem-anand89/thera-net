import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { useSession } from '@/app/useSession';
import { usePermissions } from '@/app/usePermissions';
import { clinicCountryCode, clinicTimezone, clinicToday } from '@/domain/clinicRegion';
import { findLeaveBalance, leaveBalanceText, leaveDaysLabel, leaveRangeLabel, leaveTypeShortLabel, type LeaveBalance, type LeaveRequest } from '@/domain/leave';
import type { Appointment } from '@/domain/types';
import { alsoAwayNames, bookedOnLeave } from './leaveImpact';
import { toFriendlyMessage } from '@/lib/errors';
import { repos } from '@/services';
import { leaveService } from '@/services/leaveService';
import { ErrorNote, LoadingRows, pillPrimary, pillSmAccent, pillSmDanger, pillSmNeutral, pillSmPrimary } from '@/components/ui';
import { downloadCsv } from '@/features/team/attendance/csv';
import { leaveCsv, leaveFilename } from './leaveCsv';
import { LeaveBalancesSheet } from './LeaveBalancesSheet';
import { LeaveSheet } from './LeaveSheet';
import { PersonLink } from '@/features/team/people/PersonLink';
import { EndLeaveEarly } from './EndLeaveEarly';
import { LeaveHistorySheet } from './LeaveHistorySheet';
import { LeaveMoveList } from './LeaveMoveList';
import { LeaveStatusPill } from './LeaveStatusPill';
import { askCancelLeave, askShortenLeave, isPastLeave, leaveChanges } from './leaveChange';
import { RowMenu } from '@/components/RowMenu';
import { LeaveCalendar, type MenuEntry } from './calendar/LeaveCalendar';
import { useLeavePeople } from './useLeavePeople';
import { navBtn, seg, segBtn } from './calendar/controls';
import { useIsPhone } from '@/features/schedule/useIsPhone';
import { PersonAvatar } from '@/features/team/PersonAvatar';
import { staleLeave } from '@/domain/leaveCalendar';
import { LEAVE_CHANGED_EVENT } from './useTeamLeaveNav';

/**
 * Team leave (admin and manager, when HR is on). From tablet up it is the calendar, as Month or People: a bar opens the
 * leave to decide, end, shorten or cancel it and to move its booked appointments, and what is over is under Leave history
 * in the ⋯ menu. A phone has no room for the calendar, so there it is a list ordered by what needs attention: waiting for a
 * decision, away today, later leave, earlier leave. Record leave works for anyone, including support staff. Nobody decides
 * their own leave (the server refuses it too); nothing booked is cancelled for you.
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
  // Month or People, remembered on this device; Month the first time. A phone has room for the list only.
  const phone = useIsPhone();
  const [view, setViewState] = useState<LeaveView>(readView);
  const setView = (v: LeaveView) => {
    setViewState(v);
    try {
      window.localStorage.setItem(VIEW_KEY, v);
    } catch {
      // Private mode: the choice just isn't remembered.
    }
  };
  const [allPast, setAllPast] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [balancesOpen, setBalancesOpen] = useState(false);
  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  // The leave whose booked appointments are open under its row (opened by the count button, and after approving).
  const [openMove, setOpenMove] = useState<string | null>(null);
  const [declining, setDeclining] = useState<string | null>(null);
  const [declineNote, setDeclineNote] = useState('');
  const [ending, setEnding] = useState<string | null>(null);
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
    // Something was answered in Approvals, or from a calendar bar.
    const again = () => void load();
    window.addEventListener(LEAVE_CHANGED_EVENT, again);
    return () => window.removeEventListener(LEAVE_CHANGED_EVENT, again);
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
  const colorOf = (r: LeaveRequest) => people?.find((p) => p.key === (r.therapistId ? `t:${r.therapistId}` : `s:${r.staffId}`))?.color;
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
    if (await askCancelLeave(r, nameOf(r))) await run(r.id, () => leaveService.cancel(r.id));
  }

  async function shorten(r: LeaveRequest) {
    const lastKept = await askShortenLeave(r, nameOf(r));
    if (lastKept) await run(r.id, () => leaveService.shorten(r.id, lastKept));
  }

  function openEndEarly(r: LeaveRequest) {
    setEnding(r.id);
    setDeclining(null);
    setOpenMove(null);
  }
  async function endEarly(r: LeaveRequest, lastDay: string) {
    await run(r.id, async () => {
      await leaveService.shorten(r.id, lastDay);
      setEnding(null);
    });
  }

  if (!canManageHr) return <p className="text-sm text-[var(--muted)]">Team leave is for admins and managers when HR is turned on.</p>;
  const isAwayToday = (r: LeaveRequest) => r.status === 'approved' && r.dayList.some((d) => d.date === today);
  const byStart = (a: LeaveRequest, b: LeaveRequest) => a.startDate.localeCompare(b.startDate);
  const pending = (rows ?? []).filter((r) => r.status === 'pending').sort(byStart);
  const upcoming = (rows ?? []).filter((r) => r.status === 'approved' && r.endDate >= today).sort(byStart);
  const past = (rows ?? []).filter((r) => isPastLeave(r, today)).slice(0, 30);
  // Waiting on you first (it needs a decision), then who is away today, then later dates, then what is over. A group with
  // nothing in it is left out, except Coming up, which says so.
  const groups: { title: string; rows: LeaveRequest[]; none?: string; past?: boolean }[] = [
    { title: 'To approve', rows: pending },
    { title: 'Away today', rows: upcoming.filter(isAwayToday) },
    { title: 'Coming up', rows: upcoming.filter((r) => !isAwayToday(r)), none: 'No leave coming up.' },
    { title: 'Earlier', rows: allPast ? past : past.slice(0, PAST_SHOWN), past: true },
  ].filter((g) => g.rows.length > 0 || g.none);

  /** Booked appointments of that therapist on the leave's days (nothing is cancelled for you). */
  const hitsFor = (r: LeaveRequest): Appointment[] => {
    if (r.status !== 'approved' || !r.therapistId || !appointments) return [];
    return bookedOnLeave(r, appointments, clinicTimezone(clinic), people?.find((p) => p.therapistId === r.therapistId)?.workingOn);
  };
  /** Other people already off on any of a pending request's days (so the approver sees a clash before deciding). */
  const alsoAway = (r: LeaveRequest): string[] => (r.status === 'pending' ? alsoAwayNames(r, rows ?? [], nameOf) : []);

  const daysText = (r: LeaveRequest) => leaveDaysLabel(r.days, r.dayList.length === 1 ? r.dayList[0].part : undefined);
  const datesText = (r: LeaveRequest) => `${leaveRangeLabel(r.startDate, r.endDate)}${r.endDate.slice(0, 4) < today.slice(0, 4) ? ` ${r.endDate.slice(0, 4)}` : ''}`;
  /** Why they asked, and the approver's note when it was not approved. */
  const reasonOf = (r: LeaveRequest) => (
    <>
      {r.reason && <p className="break-words text-label text-[var(--muted)]">{r.reason}</p>}
      {r.status === 'rejected' && r.decisionNote && <p className="break-words text-label text-[var(--muted)]">Note: {r.decisionNote}</p>}
    </>
  );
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
    const can = leaveChanges(r, today);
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
            ...(can.endEarly ? [{ label: 'End leave early', danger: true, onSelect: () => openEndEarly(r) }] : []),
            ...(can.shorten ? [{ label: 'Shorten leave', onSelect: () => void shorten(r) }] : []),
            ...(can.cancel ? [{ label: 'Cancel leave', danger: true, onSelect: () => void cancel(r) }] : []),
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
      return <EndLeaveEarly r={r} name={nameOf(r)} today={today} busy={busy === r.id} onEnd={(day) => void endEarly(r, day)} onBack={() => setEnding(null)} />;
    }
    if (openMove === r.id) {
      const hits = hitsFor(r);
      return hits.length > 0 ? <LeaveMoveList hits={hits} name={nameOf(r)} clinicName={clinic.name} zone={clinicTimezone(clinic)} /> : null;
    }
    return null;
  };

  // One row: the view, Record leave, and the rarer actions in a menu (a calendar view adds its own choices to it).
  const pageActions = (extra: MenuEntry[]) => (
    <>
      {!phone && (
        <div className={seg} role="group" aria-label="Leave view">
          {(['month', 'people'] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={segBtn(view === v)}>
              {VIEW_LABEL[v]}
            </button>
          ))}
        </div>
      )}
      <button type="button" className={`${pillPrimary} px-4`} onClick={() => { setLogInitial(null); setLogOpen(true); }} disabled={!people}>
        Record leave
      </button>
      <RowMenu
        label="More leave actions"
        triggerClassName={`${navBtn} disabled:opacity-50`}
        disabled={!people}
        items={[
          ...extra,
          ...(rows && rows.length > 0 ? [{ label: 'Export leave', onSelect: () => downloadCsv(leaveFilename(today), leaveCsv(rows, nameOf, india)) }] : []),
          ...(phone ? [] : [{ label: 'Leave history', onSelect: () => setHistoryOpen(true) }]),
          { label: 'Balances', onSelect: () => setBalancesOpen(true) },
        ]}
      />
    </>
  );

  return (
    <div className="space-y-4">
      {phone && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <h2 className="font-display text-xl font-semibold text-[var(--ink)]">All leave</h2>
          <div className="flex flex-wrap items-center gap-2">{pageActions([])}</div>
        </div>
      )}
      {error && <ErrorNote message={error} />}
      {!phone && (
        <LeaveCalendar
          clinic={clinic}
          layout={view === 'people' ? 'person' : 'month'}
          appointments={appointments}
          ownBlocked={ownBlocked}
          onRecordLeave={(personKey, date) => {
            setLogInitial(personKey ? { personKey, date } : null);
            setLogOpen(true);
          }}
          actions={pageActions}
        />
      )}
      {phone && rows === undefined && <LoadingRows rows={4} label="Loading leave" />}
      {phone && rows && rows.length === 0 && !error && (
        <p className="rounded-2xl bg-[var(--surface)] px-4 py-6 text-sm text-[var(--muted)]">No leave yet. It shows here once someone asks, or you record it.</p>
      )}
      {phone && rows && rows.length > 0 && (
        <div className="rounded-2xl bg-[var(--surface)] pb-2">
          {groups.map((g) => (
            <section key={g.title} aria-label={g.title} className="border-t border-[var(--border)] pt-3 first:border-t-0">
              <h3 className="px-4 text-label font-medium text-[var(--ink)]">{g.title}</h3>
              {g.rows.length === 0 && <p className="px-4 pb-3 pt-1 text-sm text-[var(--muted)]">{g.none}</p>}
              <ul className="divide-y divide-[var(--border)]">
                {g.rows.map((r) => {
                  const extra = panel(r);
                  const asks = r.status === 'pending';
                  const side = g.past ? <LeaveStatusPill status={r.status} /> : actions(r);
                  return (
                    <li key={r.id} id={`leave-card-${r.id}`} className="px-4 py-3">
                      <div className="flex items-start gap-3">
                        <PersonAvatar name={nameOf(r)} color={colorOf(r)} />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-[var(--ink)]">
                            <PersonLink therapistId={r.therapistId} staffId={r.staffId}>{nameOf(r)}</PersonLink>
                          </p>
                          <p className="text-label text-[var(--ink)]">
                            {datesText(r)}, {daysText(r)}
                          </p>
                          {clashNote(r)}
                          {staleNote(r)}
                          <p className="text-xs text-[var(--muted)]">
                            {leaveTypeShortLabel(r.leaveType, india)}
                            {balanceNote(r) ? `, ${balanceNote(r)}` : ''}
                          </p>
                          {reasonOf(r)}
                          {r.askedAtDesk && <p className="text-xs text-[var(--muted)]">Asked at the desk</p>}
                          {/* Approve and Decline get their own line; a lone ⋯ or a status sits beside the name. */}
                          {asks && <div className="mt-2 flex items-center gap-2">{side}</div>}
                        </div>
                        {!asks && <div className="flex shrink-0 items-center gap-2">{side}</div>}
                      </div>
                      {extra && <div className="mt-3">{extra}</div>}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          {past.length > PAST_SHOWN && (
            <button type="button" className={`mx-4 mb-2 mt-1 ${pillSmNeutral}`} onClick={() => setAllPast((v) => !v)}>
              {allPast ? 'Show fewer' : `Show all ${past.length}`}
            </button>
          )}
        </div>
      )}
      <LeaveSheet open={logOpen} clinic={clinic} people={people ?? []} mode="log" initial={logInitial} onClose={() => setLogOpen(false)} onSaved={() => window.dispatchEvent(new Event(LEAVE_CHANGED_EVENT))} />
      {historyOpen && <LeaveHistorySheet rows={rows} today={today} india={india} nameOf={nameOf} colorOf={colorOf} onClose={() => setHistoryOpen(false)} />}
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

/** Earlier leave shown before Show all. */
const PAST_SHOWN = 8;

type LeaveView = 'month' | 'people';
const VIEW_LABEL: Record<LeaveView, string> = { month: 'Month', people: 'People' };
const VIEW_KEY = 'thera.leave.view';
/** The view chosen on this device; Month the first time (and for the older saved values "list" and "calendar"). */
function readView(): LeaveView {
  try {
    return window.localStorage.getItem(VIEW_KEY) === 'people' ? 'people' : 'month';
  } catch {
    return 'month';
  }
}
