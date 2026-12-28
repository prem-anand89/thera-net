import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { useSession } from '@/app/useSession';
import { RowMenu } from '@/components/RowMenu';
import { ErrorNote, LoadingRows, pillSmAccent, segBtn, segGroup } from '@/components/ui';
import { clinicCountryCode, clinicTimezone, clinicToday } from '@/domain/clinicRegion';
import { leaveTypeShortLabel, type LeaveRequest } from '@/domain/leave';
import { zonedInstant } from '@/domain/shiftTimes';
import { useLeavePeople } from '@/features/leave/useLeavePeople';
import { LEAVE_CHANGED_EVENT } from '@/features/leave/useTeamLeaveNav';
import { PersonLink } from '@/features/team/people/PersonLink';
import { PersonAvatar } from '@/features/team/PersonAvatar';
import { notify } from '@/lib/notify';
import { attendanceService, type AttendanceSession, type TrackingEntry } from '@/services/attendanceService';
import { leaveService } from '@/services/leaveService';
import { DAY_GROUPS, attendanceRows, dayGroup, type AttendanceRow, type LeaveToday } from './attendanceRows';
import { clockLabel, serverMessage } from './attendanceTime';
import { TimelineBar, TimelineHours, dayAxis } from './DayTimeline';
import { FixTimesSheet, type FixTarget } from './FixTimesSheet';
import { MonthRegister } from './MonthRegister';

const REFRESH_MS = 60_000;
const ASK_AN_ADMIN = 'Ask an admin';
const rowGrid = 'grid grid-cols-[minmax(0,1fr)_2.25rem] items-center gap-x-4 px-4 tab:grid-cols-[14rem_minmax(0,1fr)_2.25rem] desktop:grid-cols-[17rem_minmax(0,1fr)_2.25rem]';

/** Approved full or part days of leave today, by roster key. */
function leaveToday(requests: readonly LeaveRequest[], today: string, india: boolean): (key: string) => LeaveToday | null {
  const byKey = new Map<string, LeaveToday>();
  for (const r of requests) {
    if (r.status !== 'approved') continue;
    const day = r.dayList.find((d) => d.date === today);
    if (!day) continue;
    const key = r.therapistId ? `t:${r.therapistId}` : r.staffId ? `s:${r.staffId}` : '';
    if (!key) continue;
    // A morning and an afternoon asked for separately make a full day.
    const other = byKey.get(key);
    byKey.set(key, { part: other && other.part !== day.part ? 'full' : day.part, label: leaveTypeShortLabel(r.leaveType, india) });
  }
  return (key) => byKey.get(key) ?? null;
}

/** The line under a name: when they came and went, how when that is worth knowing, and lateness in amber. */
function StatusLine({ row, zone, missing }: { row: AttendanceRow; zone: string; missing: boolean }) {
  const parts: string[] = [];
  if (row.inAt) {
    parts.push(row.outAt ? `${clockLabel(row.inAt, zone)} to ${clockLabel(row.outAt, zone)}` : `In at ${clockLabel(row.inAt, zone)}`);
    if (row.how === 'PIN at the desk') parts.push('at the desk');
    else if (row.how !== 'Clocked in on their phone') parts.push(row.how.charAt(0).toLowerCase() + row.how.slice(1));
  } else if (row.status === 'not_in' && row.dueAt) parts.push(`${missing ? 'Due at' : 'Starts at'} ${clockLabel(row.dueAt, zone)}`);
  else if (row.status === 'on_leave') parts.push(`On leave, ${row.how.replace(/ approved$/, '')}`);
  else parts.push(row.how);
  if (row.leaveNote) parts.push(row.leaveNote.toLowerCase());
  return (
    <span className={`block text-label ${missing ? 'text-[var(--rust)]' : 'text-[var(--muted)]'}`}>
      {parts.join(', ')}
      {row.lateMin > 0 && <span className="font-medium text-[var(--amber-strong)]">, {row.lateMin} min late</span>}
    </span>
  );
}

/**
 * Attendance: today's people grouped by where they are (not in yet, here now, still to come, left, not working), each with
 * their day as a bar from tablet up, with the usual week's shifts (`shifts`) underneath; or the month register. What waits on a decision is in Approvals, not here. Reads
 * through `attendance_day` (HR managers). A manager's own ⋯ is disabled ("Ask an admin"), as the server refuses it.
 */
export function AttendanceTab({ onOpenStaff, shifts, onReady }: { onOpenStaff?: () => void; shifts?: ReactNode; /** Today's table (or why it cannot be read) is on screen. */ onReady?: () => void }) {
  const clinic = useClinic();
  const { isAdmin, canManageHr } = usePermissions();
  const { session: auth } = useSession();
  const zone = clinicTimezone(clinic);
  const people = useLeavePeople(clinic, canManageHr);
  const [sessions, setSessions] = useState<AttendanceSession[] | null>(null);
  const [tracking, setTracking] = useState<TrackingEntry[]>([]);
  const [leave, setLeave] = useState<LeaveRequest[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [untrackedOpen, setUntrackedOpen] = useState(false);
  const [startingKey, setStartingKey] = useState<string | null>(null);
  const [view, setView] = useState<'today' | 'month'>('today');
  const [fix, setFix] = useState<FixTarget | null>(null);
  const alive = useRef(true);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    const at = new Date();
    const today = clinicToday(clinic, at);
    try {
      // Yesterday too, read in the clinic's zone: a night shift begun then is still in.
      const [s, t, l] = await Promise.all([
        attendanceService.day(clinic.id, zonedInstant(today, -24 * 60, zone).toISOString(), zonedInstant(today, 24 * 60, zone).toISOString()),
        attendanceService.tracking(clinic.id),
        leaveService.list(clinic.id).catch(() => [] as LeaveRequest[]),
      ]);
      if (!alive.current || mine !== seq.current) return;
      setSessions(s);
      setTracking(t);
      setLeave(l);
      setNow(at);
      setError(null);
    } catch (e) {
      if (alive.current && mine === seq.current) setError(serverMessage(e));
    }
  }, [clinic, zone]);

  useEffect(() => {
    alive.current = true;
    void load();
    const again = () => void load();
    const timer = setInterval(again, REFRESH_MS);
    window.addEventListener('focus', again);
    // Something was answered in Approvals, or changed here.
    window.addEventListener(LEAVE_CHANGED_EVENT, again);
    return () => {
      alive.current = false;
      clearInterval(timer);
      window.removeEventListener('focus', again);
      window.removeEventListener(LEAVE_CHANGED_EVENT, again);
    };
  }, [load]);

  const india = clinicCountryCode(clinic) === '+91';
  const today = clinicToday(clinic, now);
  const rows = useMemo(
    () => (people && sessions ? attendanceRows({ people, tracking, sessions, leaveOn: leaveToday(leave, today, india), now, clinic }) : null),
    [people, sessions, tracking, leave, today, india, now, clinic]
  );
  const byKey = useMemo(() => new Map((people ?? []).map((p) => [p.key, p])), [people]);

  const ready = rows !== null || error !== null;
  useEffect(() => {
    if (ready) onReady?.();
  }, [ready, onReady]);

  /** Admin only, as on the person's page. */
  async function startTracking(r: AttendanceRow) {
    setStartingKey(r.key);
    try {
      await attendanceService.setTrack(clinic.id, r.kind === 'therapist' ? { therapistId: r.personId } : { staffId: r.personId }, true);
      notify.info(`${r.name} can now clock in and out.`);
      await load();
    } catch (e) {
      notify.error(serverMessage(e));
    } finally {
      if (alive.current) setStartingKey(null);
    }
  }

  /** A manager cannot fix their own times (the server refuses; an admin can). */
  const isOwn = (key: string) => !isAdmin && Boolean(auth?.user?.id) && byKey.get(key)?.userId === auth?.user?.id;

  if (!rows) {
    return (
      <div className="space-y-4">
        <ErrorNote message={error} />
        {/* The shifts are on the device, so they still show when attendance cannot be read. */}
        {error ? shifts : <LoadingRows rows={4} label="Loading attendance" />}
      </div>
    );
  }

  const switcher = (
    <div className={segGroup} role="group" aria-label="Attendance view">
      {(['today', 'month'] as const).map((v) => (
        <button key={v} type="button" aria-pressed={view === v} className={segBtn(view === v)} onClick={() => setView(v)}>
          {v === 'today' ? 'Today' : 'Month'}
        </button>
      ))}
    </div>
  );
  if (view === 'month') return <MonthRegister clinic={clinic} people={people ?? []} tracking={tracking} isOwn={isOwn} switcher={switcher} />;

  const main = rows.filter((r) => r.tracked || r.status !== 'off');
  const untracked = rows.filter((r) => !r.tracked && r.status === 'off');
  const nobodyScheduled = main.every((r) => r.status === 'off');
  const nobodyClockedIn = !nobodyScheduled && main.every((r) => r.session === null);
  const grace = clinic.attendanceLateGraceMin ?? 10;
  const groups = DAY_GROUPS.map((g) => ({ ...g, rows: main.filter((r) => dayGroup(r, now, grace) === g.id) })).filter((g) => g.rows.length > 0);
  const axis = dayAxis(main, now);
  const dateTitle = new Date(`${today}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

  const nameOf = (r: AttendanceRow) => (
    <PersonLink therapistId={r.kind === 'therapist' ? r.personId : null} staffId={r.kind === 'staff' ? r.personId : null} className="hover:text-[var(--teal)]">
      {r.name}
    </PersonLink>
  );
  const menu = (r: AttendanceRow) => {
    const own = isOwn(r.key);
    const session = r.session;
    return (
      <RowMenu
        label={`Change times for ${r.name}`}
        title={own ? ASK_AN_ADMIN : undefined}
        disabled={own}
        triggerClassName="grid h-9 w-9 place-items-center rounded-full text-base text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)] disabled:opacity-40"
        items={[
          ...(session ? [{ label: 'Fix times', onSelect: () => setFix({ mode: 'fix', session }) }] : []),
          {
            label: 'Add session',
            onSelect: () => setFix({ mode: 'add', name: r.name, who: r.kind === 'therapist' ? { therapistId: r.personId } : { staffId: r.personId }, person: byKey.get(r.key) ?? null }),
          },
        ]}
      />
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <h2 className="font-display text-xl font-semibold text-[var(--ink)]">{dateTitle}</h2>
          {nobodyScheduled && <p className="text-sm text-[var(--muted)]">Nobody is scheduled today.</p>}
          {nobodyClockedIn && (
            <div className="flex items-center gap-3 text-sm text-[var(--muted)]">
              <span>Nobody has clocked in yet.</span>
              {onOpenStaff && (
                <button type="button" className={pillSmAccent} onClick={onOpenStaff}>
                  Open Staff
                </button>
              )}
            </div>
          )}
        </div>
        {switcher}
      </div>
      <ErrorNote message={error} />

      {!nobodyScheduled && (
        <div className="rounded-2xl bg-[var(--surface)] pb-3 pt-3">
          <div className={`${rowGrid} hidden tab:grid`}>
            <span />
            <TimelineHours axis={axis} zone={zone} />
          </div>
          {groups.map((g) => (
            <section key={g.id} aria-label={g.title} className="pt-3 first:pt-0">
              <h3 className="px-4 pb-1 text-label text-[var(--muted)]">{g.title}</h3>
              <ul>
                {g.rows.map((r) => (
                  <li key={r.key} className={`${rowGrid} py-1.5`}>
                    <div className="flex min-w-0 items-center gap-3">
                      <PersonAvatar name={r.name} color={byKey.get(r.key)?.color} photoPath={byKey.get(r.key)?.photoPath} />
                      <div className="min-w-0">
                        <span className="block truncate text-sm font-medium text-[var(--ink)]">{nameOf(r)}</span>
                        <StatusLine row={r} zone={zone} missing={g.id === 'missing'} />
                      </div>
                    </div>
                    <div className="hidden tab:block">{g.id !== 'away' && <TimelineBar row={r} axis={axis} />}</div>
                    {menu(r)}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {untracked.length > 0 && (
        <div className="overflow-hidden rounded-2xl bg-[var(--surface)]">
          <button
            type="button"
            aria-expanded={untrackedOpen}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-label text-[var(--muted)] hover:text-[var(--ink)]"
            onClick={() => setUntrackedOpen((v) => !v)}
          >
            <span>Not tracked ({untracked.length})</span>
            <span aria-hidden="true">{untrackedOpen ? '▴' : '▾'}</span>
          </button>
          {untrackedOpen && (
            <ul aria-label="Not tracked" className="pb-3">
              {untracked.map((r) => (
                <li key={r.key} className="flex items-center gap-3 px-4 py-1.5">
                  <PersonAvatar name={r.name} color={byKey.get(r.key)?.color} photoPath={byKey.get(r.key)?.photoPath} />
                  <div className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-[var(--ink)]">{nameOf(r)}</span>
                    <span className="block text-label text-[var(--muted)]">Doesn’t clock in or out</span>
                  </div>
                  {isAdmin && (
                    <button type="button" className={pillSmAccent} aria-label={`Start tracking ${r.name}`} disabled={startingKey !== null} onClick={() => void startTracking(r)}>
                      Start tracking
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {shifts}

      <FixTimesSheet open={fix !== null} clinic={clinic} target={fix} onClose={() => setFix(null)} onSaved={() => window.dispatchEvent(new Event(LEAVE_CHANGED_EVENT))} />
    </div>
  );
}
