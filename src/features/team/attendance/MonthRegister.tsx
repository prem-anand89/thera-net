import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ErrorNote, LoadingRows, SheetDialog, btnSecondary, cellSub, pillSmAccent, pillSmNeutral } from '@/components/ui';
import { RowMenu } from '@/components/RowMenu';
import { clinicCountryCode, clinicTimezone, clinicToday } from '@/domain/clinicRegion';
import { leaveTypeCode } from '@/domain/leaveCalendar';
import { navBtn } from '@/features/leave/calendar/controls';
import { useOpenOnToday } from '@/features/leave/calendar/useOpenOnToday';
import { LEAVE_CHANGED_EVENT } from '@/features/leave/useTeamLeaveNav';
import { PersonAvatar } from '@/features/team/PersonAvatar';
import type { LeaveRequest } from '@/domain/leave';
import type { LeavePart } from '@/domain/schedule';
import type { Clinic } from '@/domain/types';
import type { LeavePerson } from '@/features/leave/useLeavePeople';
import { formatHours, monthBounds, monthLabel, shiftMonth } from '@/features/me/myAttendanceTime';
import { leaveService } from '@/services/leaveService';
import { attendanceService, type AttendanceSession, type TrackingEntry } from '@/services/attendanceService';
import { clockLabel, dayLabel, wallDate } from './attendanceTime';
import { downloadCsv, registerCsv, registerFilename, sessionsCsv, sessionsFilename } from './csv';
import { FixTimesSheet, type FixTarget } from './FixTimesSheet';
import { buildRegister, sessionKey, type RegisterCell, type RegisterPerson } from './monthRegister';

const WEEKDAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
/** What a day looks like: a quiet dot for a normal day and a dash for a day off, so only leave, absences and checks stand out. */
function DayMark({ cell, leave, color }: { cell: RegisterCell; leave: string | undefined; color: string | undefined }) {
  const tile = 'grid h-6 min-w-6 place-items-center rounded-md px-0.5 text-hint font-semibold';
  if (cell.check) return <span className={`${tile} bg-[var(--amber-light)] text-[var(--amber-strong)]`}>?</span>;
  if (cell.code === 'A') return <span className={`${tile} bg-[var(--rust-light)] text-[var(--rust)]`}>A</span>;
  if (cell.code === '½') return <span className={`${tile} bg-[var(--amber-light)] text-[var(--amber-strong)]`}>½</span>;
  if (cell.code === 'L' || cell.code === '½L') {
    const c = color ?? 'var(--slate)';
    return (
      <span className={tile} style={{ backgroundColor: `color-mix(in srgb, ${c} 20%, white)`, color: `color-mix(in srgb, ${c} 60%, black)` }}>
        {cell.code === '½L' ? '½' : (leave ?? 'L')}
      </span>
    );
  }
  if (cell.code === 'P') return <span className={`h-2 w-2 rounded-full ${cell.extra ? 'border-2 border-[var(--teal)]' : 'bg-[var(--teal)] opacity-60'}`} />;
  if (cell.code === 'WO' || cell.code === 'H') return <span className="h-0.5 w-2 rounded-full bg-[var(--border)]" />;
  return null;
}
const hoursLabel = (h: number) => formatHours(h * 3_600_000);

/** Approved leave days by roster key and date. */
export function leaveDayMap(requests: readonly LeaveRequest[]): Map<string, Map<string, LeavePart>> {
  const out = new Map<string, Map<string, LeavePart>>();
  for (const r of requests) {
    if (r.status !== 'approved') continue;
    const key = r.therapistId ? `t:${r.therapistId}` : r.staffId ? `s:${r.staffId}` : '';
    if (!key) continue;
    const days = out.get(key) ?? new Map<string, LeavePart>();
    for (const d of r.dayList) days.set(d.date, d.part);
    out.set(key, days);
  }
  return out;
}

/**
 * The month register (HR managers): tracked people down the side, the days of one clinic-zone month across, one code
 * per cell. Online only. Reads `attendance_day` for the month; approved leave is read for the shown month (`leaveService.listApproved`), shifts come from the Attendance tab.
 */
export function MonthRegister({
  clinic,
  people,
  tracking,
  isOwn,
  switcher,
}: {
  clinic: Clinic;
  people: readonly LeavePerson[];
  tracking: readonly TrackingEntry[];
  /** True for the signed-in manager's own row (they cannot fix their own times). */
  isOwn: (key: string) => boolean;
  /** The page's Today | Month switch, at the end of the title row. */
  switcher?: React.ReactNode;
}) {
  const zone = clinicTimezone(clinic);
  const thisMonth = clinicToday(clinic).slice(0, 7);
  const [ym, setYm] = useState(thisMonth);
  const [sessions, setSessions] = useState<AttendanceSession[] | null>(null);
  const [leave, setLeave] = useState<LeaveRequest[]>([]);
  const [error, setError] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const [dayOf, setDayOf] = useState<{ name: string; key: string; cell: RegisterCell } | null>(null);
  const [fix, setFix] = useState<FixTarget | null>(null);
  const seq = useRef(0);
  const alive = useRef(true);
  const loaded = useRef(false);

  useEffect(() => {
    alive.current = true;
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      alive.current = false;
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  /** `quiet` keeps the month on screen while it is read again. */
  const load = useCallback(async (quiet = false) => {
    const mine = ++seq.current;
    if (!quiet) {
      setError(false);
      setSessions(null);
      loaded.current = false;
    }
    const at = new Date();
    const { from, to } = monthBounds(ym, zone);
    try {
      const last = `${ym}-${String(new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5)), 0)).getUTCDate()).padStart(2, '0')}`;
      // Leave is read for this month only; a failed leave read fails the month (a missing L would read as absent).
      const [rows, approved] = await Promise.all([
        attendanceService.day(clinic.id, from.toISOString(), to.toISOString()),
        leaveService.listApproved(clinic.id, `${ym}-01`, last),
      ]);
      if (!alive.current || mine !== seq.current) return;
      loaded.current = true;
      setLeave(approved);
      setSessions(rows);
      setError(false);
      setNow(at);
    } catch {
      if (alive.current && mine === seq.current && !loaded.current) setError(true);
    }
  }, [clinic.id, ym, zone]);

  useEffect(() => {
    if (!online) return;
    void load();
    // Something was answered in Approvals.
    const again = () => void load(true);
    window.addEventListener(LEAVE_CHANGED_EVENT, again);
    return () => window.removeEventListener(LEAVE_CHANGED_EVENT, again);
  }, [load, online]);

  const register = useMemo(() => {
    if (!sessions) return null;
    const trackedBy = new Map(tracking.map((t) => [`${t.kind}:${t.personId}`, t.tracked]));
    // No tracking entry (not loaded, or it failed) means no first clock-in day, so nobody is wrongly shown absent.
    const firstDayBy = new Map(tracking.map((t) => [`${t.kind}:${t.personId}`, t.firstSessionDay]));
    const regPeople: RegisterPerson[] = people.map((p) => {
      const kind: 'therapist' | 'staff' = p.therapistId ? 'therapist' : 'staff';
      const personId = (p.therapistId ?? p.staffId) as string;
      return { key: p.key, name: p.label, kind, personId, tracked: trackedBy.get(`${kind}:${personId}`) ?? true, firstSessionDay: firstDayBy.get(`${kind}:${personId}`) ?? null, workingOn: p.workingOn, closedOn: p.closedOn };
    });
    // Someone no longer on the roster (made inactive) who clocked in this month keeps their row, with no schedule, so their
    // days stay P and the totals do not lose them. Their name is the one kept on the session.
    const onRoster = new Set(regPeople.map((p) => p.key));
    const rosterTracked = regPeople.filter((p) => p.tracked);
    for (const s of sessions) {
      if (!s.kind || !s.personId) continue;
      const key = `${s.kind === 'therapist' ? 't' : 's'}:${s.personId}`;
      if (onRoster.has(key) || trackedBy.get(`${s.kind}:${s.personId}`) === false) continue;
      onRoster.add(key);
      // Their schedule is gone, so a day they clocked in counts as a scheduled one (plain P, never "worked on a day off").
      const mine = new Set(sessions.filter((x) => x.kind === s.kind && x.personId === s.personId).map((x) => wallDate(x.startedAt, zone)));
      regPeople.push({ key, name: s.name, kind: s.kind, personId: s.personId, tracked: true, firstSessionDay: [...mine].sort()[0] ?? null, workingOn: (date) => (mine.has(date) ? [{ start: 0, end: 1 }] : []), closedOn: () => false });
    }
    const [y, m] = ym.split('-').map(Number);
    // A day is closed for the whole clinic when it is closed for everyone tracked.
    const tracked = rosterTracked;
    const closedDates = new Set<string>();
    if (tracked.length > 0) {
      for (let d = 1; d <= new Date(Date.UTC(y, m, 0)).getUTCDate(); d += 1) {
        const date = `${ym}-${String(d).padStart(2, '0')}`;
        if (tracked.every((p) => p.closedOn(date))) closedDates.add(date);
      }
    }
    return buildRegister({ year: y, month: m, zone, people: regPeople, sessions, leaveDaysByPerson: leaveDayMap(leave), closedDates, today: clinicToday(clinic, now), now });
  }, [sessions, tracking, people, leave, ym, zone, clinic, now]);

  // The leave's own code by person and day ("CL"), for the day's tile.
  const leaveCode = useMemo(() => {
    const india = clinicCountryCode(clinic) === '+91';
    const out = new Map<string, string>();
    for (const r of leave) for (const d of r.dayList) out.set(`${r.therapistId ? `t:${r.therapistId}` : `s:${r.staffId}`} ${d.date}`, leaveTypeCode(r.leaveType, india));
    return out;
  }, [leave, clinic]);
  const colorOf = useMemo(() => new Map(people.map((p) => [p.key, p.color])), [people]);
  const todayDate = clinicToday(clinic, now);
  const box = useRef<HTMLDivElement>(null);
  // Today towards the right: what matters here is the days just gone.
  useOpenOnToday(box, 0.8, `${ym} ${register ? 'ready' : ''}`);

  const [year, month] = ym.split('-').map(Number);
  const exportSessions = () => {
    if (!register || !sessions) return;
    const keep = new Set(register.rows.map((r) => r.key));
    downloadCsv(sessionsFilename(year, month), sessionsCsv(sessions.filter((s) => keep.has(sessionKey(s))), zone));
  };

  const nav = (
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="mr-auto font-display text-xl font-semibold text-[var(--ink)]" aria-live="polite">
        {monthLabel(ym)}
      </h2>
      <button type="button" className={navBtn} aria-label="Previous month" onClick={() => setYm((v) => shiftMonth(v, -1))}>
        ‹
      </button>
      <button type="button" className={`${navBtn} disabled:opacity-40`} aria-label="Next month" disabled={ym >= thisMonth} onClick={() => setYm((v) => (v >= thisMonth ? v : shiftMonth(v, 1)))}>
        ›
      </button>
      <RowMenu
        label="Export"
        disabled={!register}
        triggerClassName={`${navBtn} px-3 disabled:opacity-40`}
        items={[
          { label: 'Export register', onSelect: () => register && downloadCsv(registerFilename(year, month), registerCsv(register)) },
          { label: 'Export sessions', onSelect: exportSessions },
        ]}
      >
        Export
      </RowMenu>
      {switcher}
    </div>
  );

  if (!online)
    return (
      <div className="space-y-3">
        {switcher}
        <p className="text-sm text-[var(--muted)]">The month register needs a connection.</p>
      </div>
    );

  let body: React.ReactNode;
  if (error) {
    body = (
      <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--muted)]">
        <ErrorNote message="Couldn't load the month." />
        <button type="button" className={pillSmAccent} onClick={() => void load()}>
          Try again
        </button>
      </div>
    );
  } else if (!register) {
    body = <LoadingRows rows={4} label="Loading the month" />;
  } else if (register.rows.length === 0) {
    body = <p className="text-sm text-[var(--muted)]">Nobody is tracked.</p>;
  } else {
    body = (
      <div ref={box} className="max-h-[75vh] overflow-auto rounded-2xl bg-[var(--surface)]">
        <table className="w-full min-w-[73.5rem] tab:min-w-[76.5rem] table-fixed border-separate border-spacing-0 text-xs">
          <colgroup>
            <col className="w-32 tab:w-44" />
            {register.days.map((d) => (
              <col key={d.date} />
            ))}
            <col className="w-10" />
            <col className="w-12" />
            <col className="w-14" />
            <col className="w-24" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col" data-names className="sticky left-0 top-0 z-20 bg-[var(--surface)]">
                <span className="sr-only">Person</span>
              </th>
              {register.days.map((d) => (
                <th key={d.date} scope="col" data-today={d.date === todayDate ? '' : undefined} className="sticky top-0 z-10 bg-[var(--surface)] pb-1.5 pt-3 text-center font-medium" title={d.closed ? 'Clinic closed' : undefined}>
                  <span className={`mx-auto block w-6 rounded-lg py-0.5 ${d.date === todayDate ? 'bg-[var(--teal)] text-white' : d.closed ? 'text-[var(--muted)]' : 'text-[var(--ink)]'}`}>
                    <span className={`block text-hint font-normal ${d.date === todayDate ? '' : 'text-[var(--muted)]'}`}>{WEEKDAY_LETTER[d.weekday]}</span>
                    {d.dayOfMonth}
                  </span>
                </th>
              ))}
              {['In', 'Leave', 'Absent', 'Hours'].map((t) => (
                <th key={t} scope="col" className={`sticky top-0 z-10 bg-[var(--surface)] pb-1.5 text-right align-bottom font-normal text-[var(--muted)] ${t === 'Hours' ? 'pr-4' : ''}`}>
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {register.rows.map((r) => (
              <tr key={r.key}>
                <th scope="row" className="sticky left-0 z-10 border-t border-[var(--border)] bg-[var(--surface)] py-1 pl-2.5 pr-2 text-left tab:pl-4">
                  <span className="flex items-center gap-2 text-sm font-medium text-[var(--ink)]">
                    <PersonAvatar name={r.name} color={colorOf.get(r.key)} size="sm" />
                    <span className="truncate" title={r.name}>{r.name}</span>
                  </span>
                </th>
                {r.cells.map((c) => {
                  const face = (
                    <span className="flex h-9 w-full items-center justify-center">
                      <DayMark cell={c} leave={leaveCode.get(`${r.key} ${c.date}`)} color={colorOf.get(r.key)} />
                    </span>
                  );
                  const label = `${r.name}, ${dayLabel(`${c.date}T12:00:00Z`, 'UTC')}, ${c.check ? 'needs a check' : c.code || 'no entry'}${c.extra ? ', extra' : ''}`;
                  return (
                    <td key={c.date} className="border-t border-[var(--border)] p-0 text-center">
                      {c.sessions.length > 0 ? (
                        <button type="button" aria-label={label} className="block w-full rounded-md hover:bg-[var(--paper)]" onClick={() => setDayOf({ name: r.name, key: r.key, cell: c })}>
                          {face}
                        </button>
                      ) : (
                        <span role="img" aria-label={label}>
                          {face}
                        </span>
                      )}
                    </td>
                  );
                })}
                {[
                  { k: 'in', v: r.totals.presentDays, cls: '' },
                  { k: 'leave', v: r.totals.leaveDays, cls: '' },
                  { k: 'absent', v: r.totals.absentDays, cls: 'font-semibold !text-[var(--rust)]' },
                ].map((t) => (
                  <td key={t.k} className={`font-num border-t border-[var(--border)] text-right text-label ${t.v === 0 ? 'text-[var(--muted)]' : `text-[var(--ink)] ${t.cls}`}`}>
                    {t.v}
                  </td>
                ))}
                <td className="font-num whitespace-nowrap border-t border-[var(--border)] pr-4 text-right text-label text-[var(--ink)]">{hoursLabel(r.totals.hours)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {nav}
      {body}
      <p className="px-1 text-xs text-[var(--muted)]">Dot: came in. Ring: came in on a day off. Dash: off or closed. ½: under half the shift, or half a day of leave. A: absent with no leave. ?: needs a check. Letters are the type of leave.</p>

      <SheetDialog
        open={dayOf !== null}
        title={dayOf ? `${dayOf.name}, ${dayLabel(`${dayOf.cell.date}T12:00:00Z`, 'UTC')}` : 'Sessions'}
        onClose={() => setDayOf(null)}
        footer={
          <button type="button" className={btnSecondary} onClick={() => setDayOf(null)}>
            Close
          </button>
        }
      >
        {dayOf && (
          <ul className="space-y-2">
            {dayOf.cell.sessions.map((s) => {
              const own = isOwn(dayOf.key);
              return (
                <li key={s.sessionId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] p-3">
                  <div className="min-w-0 text-sm text-[var(--ink)]">
                    <p>
                      {clockLabel(s.startedAt, zone)} to {s.endedAt ? clockLabel(s.endedAt, zone) : 'still in'}
                    </p>
                    {s.needsCheck && <p className={cellSub}>Auto-closed, please check</p>}
                    {s.offDay && <p className={cellSub}>Day off, extra</p>}
                  </div>
                  <button
                    type="button"
                    className={pillSmNeutral}
                    disabled={own}
                    title={own ? 'Ask an admin' : undefined}
                    onClick={() => {
                      setDayOf(null);
                      setFix({ mode: 'fix', session: s });
                    }}
                  >
                    Fix times
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </SheetDialog>
      <FixTimesSheet open={fix !== null} clinic={clinic} target={fix} onClose={() => setFix(null)} onSaved={() => window.dispatchEvent(new Event(LEAVE_CHANGED_EVENT))} />
    </div>
  );
}
