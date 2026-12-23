import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { clinicTimezone } from '@/domain/clinicRegion';
import { findLeaveBalance, leaveBalanceText, leaveDaysLabel, leaveRangeLabel, leaveTypeLabel, type LeaveRequest } from '@/domain/leave';
import type { CalendarItem, StaleLeave } from '@/domain/leaveCalendar';
import type { Appointment, Clinic } from '@/domain/types';
import { toFriendlyMessage } from '@/lib/errors';
import { leaveService } from '@/services/leaveService';
import { ErrorNote, Pill, SheetDialog, linkChip, pillSmAccent, pillSmDanger, pillSmNeutral, pillSmPrimary } from '@/components/ui';
import { EndLeaveEarly } from '../EndLeaveEarly';
import { LeaveMoveList } from '../LeaveMoveList';
import { askCancelLeave, askShortenLeave, leaveChanges } from '../leaveChange';
import type { LeavePerson } from '../useLeavePeople';
import { alsoAwayNames, bookedOnLeave } from '../leaveImpact';
import { LEAVE_CHANGED_EVENT } from '../useTeamLeaveNav';
import { personLabel } from './personLabel';
import type { LeaveCalendarData } from './useLeaveCalendarData';

const dayCount = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
const dayName = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * What a calendar bar opens: the leave in full, what it costs (balance, appointments to move, who else is away, the
 * minimum), and the actions: Approve / Decline a waiting request; End early, or Shorten / Cancel, approved leave, with its
 * booked appointments to move; Record leave / Add the time for an absence.
 * Beside the bar on a tablet or desktop; a sheet on a phone (no anchor).
 */
export function LeavePopover({
  clinic,
  item,
  anchor,
  person,
  data,
  appointments,
  india,
  today,
  min,
  canDecide,
  onClose,
  onRecordLeave,
}: {
  clinic: Clinic;
  item: CalendarItem;
  anchor: HTMLElement | null;
  person: LeavePerson | undefined;
  data: LeaveCalendarData;
  appointments: readonly Appointment[] | undefined;
  india: boolean;
  today: string;
  min: number | null;
  canDecide: boolean;
  onClose: () => void;
  onRecordLeave: (personKey: string, date: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState('');
  const [ending, setEnding] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const name = person?.label ?? personLabel(data, item.personKey);
  const r = item.request;

  /** Saves, tells the page, and closes unless there is something left to do here. */
  async function save(fn: () => Promise<unknown>, stay = false) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      window.dispatchEvent(new Event(LEAVE_CHANGED_EVENT));
      if (!stay) onClose();
    } catch (e) {
      setError(toFriendlyMessage(e));
      void data.reload();
    } finally {
      setBusy(false);
    }
  }

  const hits = r && appointments ? bookedOnLeave(r, appointments, clinicTimezone(clinic), person?.workingOn) : [];

  // Approving a therapist's leave with appointments booked stays open on them, so they are moved while it is in mind.
  async function decide(req: LeaveRequest, approve: boolean) {
    const toMove = approve && hits.length > 0;
    await save(async () => {
      await leaveService.decide(req.id, approve, approve ? undefined : note, req.updatedAt);
      if (toMove) setMoveOpen(true);
    }, toMove);
  }
  const recount = (s: StaleLeave) => save(() => leaveService.recount(s.request.id, s.days, s.request.updatedAt));
  async function cancel(req: LeaveRequest) {
    if (await askCancelLeave(req, name)) await save(() => leaveService.cancel(req.id));
  }
  async function shorten(req: LeaveRequest) {
    const lastKept = await askShortenLeave(req, name);
    if (lastKept) await save(() => leaveService.shorten(req.id, lastKept));
  }

  const nameOf = (x: LeaveRequest) => personLabel(data, x.therapistId ? `t:${x.therapistId}` : `s:${x.staffId}`);
  const lines: ReactNode[] = [];
  let badge: ReactNode;
  let actions: ReactNode = null;

  if (item.kind === 'absent' || !r) {
    badge = <Pill tone="rust">Absent, no leave</Pill>;
    lines.push(<p key="when" className="text-sm text-[var(--ink)]">{dayName(item.start)}</p>);
    lines.push(
      <p key="why" className="text-xs text-[var(--muted)]">
        A working day with no clock-in and no leave. It clears once leave is recorded or the time is added.
      </p>
    );
    actions = (
      <>
        <button type="button" className={pillSmPrimary} onClick={() => onRecordLeave(item.personKey, item.start)}>
          Record leave
        </button>
        <Link to="/team" search={{ tab: 'attendance' }} className={linkChip}>
          Add the time
        </Link>
      </>
    );
  } else {
    badge = r.status === 'pending' ? <Pill tone="amber">To approve</Pill> : <Pill tone="slate">Approved</Pill>;
    const part = r.dayList.length === 1 ? r.dayList[0].part : undefined;
    lines.push(<p key="type" className="text-sm font-medium text-[var(--ink)]">{leaveTypeLabel(r.leaveType, india)}</p>);
    lines.push(
      <p key="when" className="text-sm text-[var(--ink)]">
        {leaveRangeLabel(r.startDate, r.endDate)} · {leaveDaysLabel(r.days, part)}
      </p>
    );
    if (r.reason) lines.push(<p key="reason" className="break-words text-xs text-[var(--muted)]">{r.reason}</p>);
    if (r.askedAtDesk) lines.push(<p key="desk" className="text-xs text-[var(--muted)]">Asked at the desk</p>);
    if (r.status === 'pending') {
      const b = findLeaveBalance(data.balances, r, r.leaveType);
      if (b) lines.push(<p key="bal" className="text-xs text-[var(--muted)]">{leaveBalanceText(b)}</p>);
    }
    if (hits.length > 0) {
      const words = `${hits.length} ${hits.length === 1 ? 'appointment' : 'appointments'} to move`;
      lines.push(
        r.status === 'approved' ? (
          <div key="move" className="pt-1">
            <button type="button" className={pillSmAccent} aria-expanded={moveOpen} onClick={() => setMoveOpen((v) => !v)}>
              {words}
            </button>
            {moveOpen && <LeaveMoveList hits={hits} name={name} clinicName={clinic.name} zone={clinicTimezone(clinic)} />}
          </div>
        ) : (
          <p key="move" className="text-xs font-medium text-[var(--ink)]">{words}</p>
        )
      );
    }
    if (r.status === 'pending') {
      const clash = alsoAwayNames(r, data.rows, nameOf);
      if (clash.length > 0) lines.push(<p key="clash" className="text-xs text-[var(--amber-strong)]">Also away: {clash.join(', ')}</p>);
      if (min !== null && r.therapistId) {
        const low = r.dayList
          .map((d) => data.cover.find((c) => c.date === d.date))
          .filter((c): c is NonNullable<typeof c> => Boolean(c) && (c as { ifApproved: number }).ifApproved < min);
        if (low.length > 0) {
          const more = low.length > 1 ? ` and ${low.length - 1} more ${low.length === 2 ? 'day' : 'days'}` : '';
          lines.push(
            <p key="min" className="text-xs font-medium text-[var(--amber-strong)]">
              Leaves {low[0].ifApproved} {low[0].ifApproved === 1 ? 'therapist' : 'therapists'} in on {dayName(low[0].date)}
              {more} (minimum {min})
            </p>
          );
        }
      }
      actions = !canDecide ? (
        <span className="text-xs text-[var(--muted)]">Another admin or manager decides this</span>
      ) : declining ? null : (
        <>
          <button type="button" className={pillSmPrimary} disabled={busy} onClick={() => void decide(r, true)}>
            Approve
          </button>
          <button type="button" className={pillSmNeutral} disabled={busy} onClick={() => setDeclining(true)}>
            Decline
          </button>
        </>
      );
    } else if (canDecide && !ending) {
      const can = leaveChanges(r, today);
      actions = can.endEarly ? (
        <button type="button" className={pillSmNeutral} disabled={busy} onClick={() => setEnding(true)}>
          End leave early
        </button>
      ) : can.cancel ? (
        <>
          {can.shorten && (
            <button type="button" className={pillSmNeutral} disabled={busy} onClick={() => void shorten(r)}>
              Shorten leave
            </button>
          )}
          <button type="button" className={pillSmDanger} disabled={busy} onClick={() => void cancel(r)}>
            Cancel leave
          </button>
        </>
      ) : null;
    }
  }

  const stale = r ? data.stale.find((s) => s.request.id === r.id) : undefined;
  const recountBox = stale ? (
    <div className="rounded-xl border border-[var(--amber-strong)] bg-[var(--paper)] p-3">
      <p className="text-xs font-medium text-[var(--ink)]">No longer matches the shift</p>
      <p className="mt-0.5 text-xs text-[var(--muted)]">
        Counted {dayCount(stale.before)}; with the current shift it is {dayCount(stale.after)}.
      </p>
      {canDecide && (
        <div className="mt-2 flex gap-2">
          <button type="button" className={pillSmPrimary} disabled={busy} onClick={() => void recount(stale)}>
            Recount
          </button>
          <button type="button" className={pillSmNeutral} onClick={onClose}>
            Leave as is
          </button>
        </div>
      )}
    </div>
  ) : null;

  const declineBox =
    declining && r ? (
      <div className="rounded-xl border border-[var(--border)] bg-[var(--paper)] p-3">
        <label className="text-xs font-medium text-[var(--ink)]" htmlFor={`cal-decline-${r.id}`}>
          A note for {name} (optional)
        </label>
        <textarea
          id={`cal-decline-${r.id}`}
          rows={2}
          maxLength={300}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
        />
        <div className="mt-2 flex gap-2">
          <button type="button" className={pillSmDanger} disabled={busy} onClick={() => void decide(r, false)}>
            Decline leave
          </button>
          <button type="button" className={pillSmNeutral} onClick={() => setDeclining(false)}>
            Back
          </button>
        </div>
      </div>
    ) : null;

  const body = (
    <div className="space-y-1.5">
      {lines}
      {recountBox}
      {declineBox}
      {ending && r?.status === 'approved' && <EndLeaveEarly r={r} name={name} today={today} busy={busy} onEnd={(day) => void save(() => leaveService.shorten(r.id, day))} onBack={() => setEnding(false)} />}
    </div>
  );

  if (!anchor) {
    return (
      <SheetDialog open title={name} onClose={onClose} busy={busy} error={error} footer={<div className="flex flex-wrap justify-end gap-2">{actions}</div>} headerAction={badge}>
        {body}
      </SheetDialog>
    );
  }
  return (
    <Floating anchor={anchor} onClose={onClose} label={`${name}, leave details`}>
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="truncate text-sm font-semibold text-[var(--ink)]">{name}</span>
          {badge}
        </div>
        <button type="button" aria-label="Close" className={pillSmNeutral} onClick={onClose}>
          ×
        </button>
      </div>
      {body}
      <ErrorNote message={error} />
      {actions && <div className="mt-3 flex flex-wrap items-center justify-end gap-2">{actions}</div>}
    </Floating>
  );
}

/** A small panel fixed beside the anchor (below it, or above when there is no room); closes on Escape, scroll, resize, or a click outside. */
function Floating({ anchor, onClose, label, children }: { anchor: HTMLElement; onClose: () => void; label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    // Where the bar was when it was opened: a reload can redraw the calendar behind this.
    const a = anchor.getBoundingClientRect();
    const place = () => {
      const h = ref.current?.offsetHeight ?? 260;
      const w = ref.current?.offsetWidth ?? 320;
      const left = Math.max(8, Math.min(a.left, window.innerWidth - w - 8));
      const below = a.bottom + 6;
      const fitsBelow = below + h <= window.innerHeight - 8;
      const top = fitsBelow ? below : a.top - h - 6 > 8 ? a.top - h - 6 : Math.max(8, window.innerHeight - h - 8);
      setPos({ top, left });
    };
    place();
    // It grows when a form or the appointments open in it.
    if (typeof ResizeObserver === 'undefined' || !ref.current) return;
    const ro = new ResizeObserver(place);
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, [anchor]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const away = (e: Event) => {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return;
      onClose();
    };
    window.addEventListener('keydown', key);
    window.addEventListener('scroll', away, true);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('scroll', away, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);
  return (
    <>
      <button type="button" aria-label="Close details" tabIndex={-1} className="fixed inset-0 z-40 cursor-default" onClick={onClose} />
      <div
        ref={ref}
        role="dialog"
        aria-label={label}
        className="fixed z-50 max-h-[calc(100dvh-1rem)] w-80 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-lg"
        style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
      >
        {children}
      </div>
    </>
  );
}
