import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ErrorNote, LoadingRows, SheetDialog, btnSecondary, cellSub, pillSmAccent, pillSmNeutral } from '@/components/ui';
import { clinicTimezone, clinicToday } from '@/domain/clinicRegion';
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
import { buildRegister, sessionKey, type CellCode, type RegisterCell, type RegisterPerson } from './monthRegister';

const WEEKDAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const CODE_TONE: Record<CellCode, string> = {
  P: 'bg-[var(--teal-light)] text-[var(--teal-strong)]',
  '½': 'bg-[var(--amber-light)] text-[var(--amber-strong)]',
  A: 'bg-[var(--rust-light)] text-[var(--rust)]',
  L: 'bg-[var(--amber-light)] text-[var(--amber-strong)]',
  '½L': 'bg-[var(--amber-light)] text-[var(--amber-strong)]',
  WO: 'text-[var(--muted)]',
  H: 'text-[var(--muted)]',
  '': '',
};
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
}: {
  clinic: Clinic;
  people: readonly LeavePerson[];
  tracking: readonly TrackingEntry[];
  /** True for the signed-in manager's own row (they cannot fix their own times). */
  isOwn: (key: string) => boolean;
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

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setError(false);
    setSessions(null);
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
      setLeave(approved);
      setSessions(rows);
      setNow(at);
    } catch {
      if (alive.current && mine === seq.current) setError(true);
    }
  }, [clinic.id, ym, zone]);

  useEffect(() => {
    if (online) void load();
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

  const [year, month] = ym.split('-').map(Number);
  const exportSessions = () => {
    if (!register || !sessions) return;
    const keep = new Set(register.rows.map((r) => r.key));
    downloadCsv(sessionsFilename(year, month), sessionsCsv(sessions.filter((s) => keep.has(sessionKey(s))), zone));
  };

  const nav = (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={pillSmNeutral} onClick={() => setYm((v) => shiftMonth(v, -1))}>
        Previous month
      </button>
      <h2 className="font-display text-base font-semibold text-[var(--ink)]" aria-live="polite">
        {monthLabel(ym)}
      </h2>
      <button type="button" className={pillSmNeutral} disabled={ym >= thisMonth} onClick={() => setYm((v) => (v >= thisMonth ? v : shiftMonth(v, 1)))}>
        Next month
      </button>
      <span className="grow" />
      <button type="button" className={pillSmAccent} disabled={!register} onClick={() => register && downloadCsv(registerFilename(year, month), registerCsv(register))}>
        Export register
      </button>
      <button type="button" className={pillSmAccent} disabled={!register} onClick={exportSessions}>
        Export sessions
      </button>
    </div>
  );

  if (!online) return <p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-sm text-[var(--muted)]">The month register needs a connection.</p>;

  let body: React.ReactNode;
  if (error) {
    body = (
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-[var(--border)] p-4 text-sm text-[var(--muted)]">
        <ErrorNote message="Couldn't load the month." />
        <button type="button" className={pillSmAccent} onClick={() => void load()}>
          Try again
        </button>
      </div>
    );
  } else if (!register) {
    body = <LoadingRows rows={4} label="Loading the month" />;
  } else if (register.rows.length === 0) {
    body = <p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-sm text-[var(--muted)]">Nobody is tracked.</p>;
  } else {
    body = (
      <div className="max-h-[70vh] overflow-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
        <table className="border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 top-0 z-20 min-w-[8rem] border-b border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-left text-xs font-semibold text-[var(--muted)]">
                Person
              </th>
              {register.days.map((d) => (
                <th
                  key={d.date}
                  scope="col"
                  className={`sticky top-0 z-10 min-w-9 border-b border-[var(--border)] px-1 py-1 text-center font-semibold text-[var(--muted)] ${d.weekend || d.closed ? 'bg-[var(--paper)]' : 'bg-[var(--surface)]'}`}
                  title={d.closed ? 'Clinic closed' : undefined}
                >
                  <span className="block">{WEEKDAY_LETTER[d.weekday]}</span>
                  <span className="block text-[var(--ink)]">{d.dayOfMonth}</span>
                </th>
              ))}
              {['P', 'A', 'L', 'Hours'].map((t) => (
                <th key={t} scope="col" className="sticky top-0 z-10 min-w-12 border-b border-l border-[var(--border)] bg-[var(--surface)] px-2 py-2 text-center font-semibold text-[var(--muted)]">
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {register.rows.map((r) => (
              <tr key={r.key}>
                <th scope="row" className="sticky left-0 z-10 border-b border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-left text-sm font-medium text-[var(--ink)]">
                  {r.name}
                </th>
                {r.cells.map((c, i) => {
                  const day = register.days[i];
                  const shade = day.weekend || day.closed ? 'bg-[var(--paper)]' : '';
                  const text = c.check ? '?' : c.code;
                  const tone = c.check ? 'bg-[var(--amber-light)] text-[var(--amber-strong)] ring-1 ring-[var(--amber)]' : CODE_TONE[c.code];
                  const face = (
                    <span className={`flex h-9 min-w-9 items-center justify-center rounded-md px-1 font-semibold ${tone}`}>
                      {text}
                      {c.extra && c.code && <span aria-hidden="true">*</span>}
                    </span>
                  );
                  const label = `${r.name}, ${dayLabel(`${c.date}T12:00:00Z`, 'UTC')}, ${c.check ? 'needs a check' : c.code || 'no entry'}${c.extra ? ', extra' : ''}`;
                  return (
                    <td key={c.date} className={`border-b border-[var(--border)] p-0 text-center ${shade}`}>
                      {c.sessions.length > 0 ? (
                        <button type="button" aria-label={label} className="block" onClick={() => setDayOf({ name: r.name, key: r.key, cell: c })}>
                          {face}
                        </button>
                      ) : (
                        <span role="img" aria-label={label}>{face}</span>
                      )}
                    </td>
                  );
                })}
                <td className="border-b border-l border-[var(--border)] px-2 text-center">{r.totals.presentDays}</td>
                <td className="border-b border-[var(--border)] px-2 text-center">{r.totals.absentDays}</td>
                <td className="border-b border-[var(--border)] px-2 text-center">{r.totals.leaveDays}</td>
                <td className="whitespace-nowrap border-b border-[var(--border)] px-2 text-center">{hoursLabel(r.totals.hours)}</td>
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
      <p className={cellSub}>
        P clocked in · ½ under half the shift · A absent · L leave · WO day off · H clinic closed · ? needs a check · * worked on a day off. Shaded days are weekends or closed. Blank is a future day.
      </p>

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
      <FixTimesSheet open={fix !== null} clinic={clinic} target={fix} onClose={() => setFix(null)} onSaved={() => void load()} />
    </div>
  );
}
