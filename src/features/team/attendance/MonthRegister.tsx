import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ErrorNote, LoadingRows, SheetDialog, btnSecondary, pillSmAccent } from '@/components/ui';
import { RowMenu } from '@/components/RowMenu';
import { clinicCountryCode, clinicTimezone, clinicToday } from '@/domain/clinicRegion';
import { dayText, leaveTypeCode, leaveTypeWord } from '@/domain/leaveCalendar';
import { navBtn } from '@/features/leave/calendar/controls';
import { useOpenOnToday } from '@/features/leave/calendar/useOpenOnToday';
import { LEAVE_CHANGED_EVENT } from '@/features/leave/useTeamLeaveNav';
import { PersonAvatar } from '@/features/team/PersonAvatar';
import { LEAVE_TYPES, approvedLeaveDays, joinLeaveParts, type LeaveRequest, type LeaveType } from '@/domain/leave';
import { pastHoursState } from '@/domain/hoursHistory';
import type { LeavePart } from '@/domain/schedule';
import type { Clinic } from '@/domain/types';
import type { LeavePerson } from '@/features/leave/useLeavePeople';
import { HOURS_START_CHANGED_EVENT } from '@/services/hoursHistoryService';
import { formatHours, monthBounds, monthLabel, shiftMonth } from '@/features/me/myAttendanceTime';
import { leaveService } from '@/services/leaveService';
import { attendanceService, type AttendanceSession, type TrackingEntry } from '@/services/attendanceService';
import { dayLabel, wallDate } from './attendanceTime';
import { downloadCsv, registerCsv, registerFilename, sessionsCsv, sessionsFilename } from './csv';
import { FixTimesSheet, type FixTarget } from './FixTimesSheet';
import { buildRegister, sessionKey, type RegisterCell, type RegisterPerson, type RegisterRow } from './monthRegister';
import { daysToCheck, startGap } from './registerView';
import { PersonMonthSheet, SessionLine } from './SessionLines';

const WEEKDAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
/** Fewer blank days than this have no room for "Started 14 Dec" in the row; it goes under the name instead. */
const NOTE_DAYS = 4;
const CHECKS_SHOWN = 3;
/** Column widths in rem. A day is a little wider than its tile, so tiles never touch; the days ahead need less. */
const DAY = 1.625;
const DAY_AHEAD = 1.25;
const HOURS = 5.75;
const weekEdge = (weekday: number) => (weekday === 1 ? 'border-l border-l-[var(--border)]' : '');

const tint = (c: string) => ({ backgroundColor: `color-mix(in srgb, ${c} 20%, white)`, color: `color-mix(in srgb, ${c} 60%, black)` });

/** What a day looks like: a quiet dot for a normal day (a day off is only shaded), so leave, absences and above all checks stand out. */
function DayMark({ cell, leave, color }: { cell: RegisterCell; leave: string | undefined; color: string | undefined }) {
  const tile = 'grid h-6 min-w-6 place-items-center rounded-md px-0.5 text-hint font-semibold';
  if (cell.check) return <span className={`${tile} bg-[var(--amber-strong)] text-white`}>?</span>;
  if (cell.code === 'A') return <span className={`${tile} bg-[var(--rust-light)] text-[var(--rust-text)]`}>A</span>;
  if (cell.code === '½') return <span className={`${tile} bg-[var(--amber-light)] text-[var(--amber-strong)]`}>½</span>;
  if (cell.code === 'L' || cell.code === '½L') {
    return (
      <span className={tile} style={tint(color ?? 'var(--slate)')}>
        {cell.code === '½L' ? '½' : (leave ?? 'L')}
      </span>
    );
  }
  if (cell.code === 'P') return <span className={`h-2 w-2 rounded-full ${cell.extra ? 'border-2 border-[var(--teal)]' : 'bg-[var(--teal)] opacity-60'}`} />;
  return null;
}
const hoursLabel = (h: number) => (h > 0 ? formatHours(h * 3_600_000) : '–');
const dateWords = (date: string) => dayLabel(`${date}T12:00:00Z`, 'UTC');

/** "17½ in · 1 leave · 2 absent", and when they started if that explains blank days the row has no room to explain. */
function Summary({ row, never, started }: { row: RegisterRow; never: boolean; started: string | null }) {
  const { presentDays, leaveDays, absentDays } = row.totals;
  return (
    <>
      {never ? 'Hasn’t clocked in yet' : `${presentDays === 0 ? '0' : dayText(presentDays)} in`}
      {leaveDays > 0 && ` · ${dayText(leaveDays)} leave`}
      {absentDays > 0 && (
        <>
          {' · '}
          <span className="font-semibold text-[var(--rust)]">{dayText(absentDays)} absent</span>
        </>
      )}
      {started && ` · started ${started}`}
    </>
  );
}

/**
 * The month register (HR managers): tracked people down the side, the days of one clinic-zone month across, one code
 * per cell, each person's totals under their name. Tap a day for its times, or a name for the whole month's. Online only. Reads `attendance_day` for the month; approved leave is read for the shown month (`leaveService.listApproved`), shifts come from the Attendance tab.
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
  /** The person whose whole month is open, by row key. */
  const [monthOf, setMonthOf] = useState<string | null>(null);
  /** Fix times was opened from a person's month: go back to it afterwards. */
  const [backTo, setBackTo] = useState<string | null>(null);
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

  // Past days are judged by the hours that applied then: until those are read, a missed day could read wrongly as absent.
  const pastHours = pastHoursState(people);

  const register = useMemo(() => {
    if (!sessions || pastHours !== 'ready') return null;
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
    return buildRegister({ year: y, month: m, zone, people: regPeople, sessions, leaveDaysByPerson: approvedLeaveDays(leave), closedDates, today: clinicToday(clinic, now), now });
  }, [sessions, pastHours, tracking, people, leave, ym, zone, clinic, now]);

  const india = clinicCountryCode(clinic) === '+91';
  // The type (two for a day made of two halves) of approved leave by person and day. It also covers the days still to come, which the register leaves blank.
  const leaveOn = useMemo(() => {
    const out = new Map<string, { types: LeaveType[]; part: LeavePart }>();
    for (const r of leave) {
      if (r.status !== 'approved') continue;
      for (const d of r.dayList) {
        const key = `${r.therapistId ? `t:${r.therapistId}` : `s:${r.staffId}`} ${d.date}`;
        const other = out.get(key);
        out.set(key, { types: [...new Set([...(other?.types ?? []), r.leaveType])], part: joinLeaveParts(other?.part, d.part) });
      }
    }
    return out;
  }, [leave]);
  const codeOn = (key: string, date: string) => {
    const l = leaveOn.get(`${key} ${date}`);
    return l && leaveTypeCode(l.types[0], india);
  };
  const personBy = useMemo(() => new Map(people.map((p) => [p.key, p])), [people]);
  const firstBy = useMemo(() => new Map(tracking.map((t) => [`${t.kind === 'therapist' ? 't' : 's'}:${t.personId}`, t.firstSessionDay])), [tracking]);
  const colorOf = useMemo(() => new Map(people.map((p) => [p.key, p.color])), [people]);
  const todayDate = clinicToday(clinic, now);
  const box = useRef<HTMLDivElement>(null);
  // Today towards the right: what matters here is the days just gone.
  useOpenOnToday(box, 0.8, `${ym} ${register ? 'ready' : ''}`);

  const checks = useMemo(() => (register ? daysToCheck(register) : []), [register]);
  const gapOf = (r: RegisterRow) => {
    const gap = startGap(r, firstBy.get(r.key), todayDate);
    // Leave before they started still shows day by day.
    const inRow = gap !== null && gap.days >= NOTE_DAYS && r.cells.slice(0, gap.days).every((c) => c.code !== 'L');
    const first = firstBy.get(r.key);
    const started = gap && !gap.never && first ? dateWords(first) : null;
    return { days: inRow ? gap.days : 0, never: gap?.never ?? false, started, under: inRow ? null : started };
  };
  const summaryOf = (r: RegisterRow) => {
    const g = gapOf(r);
    return <Summary row={r} never={g.never} started={g.under} />;
  };
  const openDay = (r: RegisterRow, cell: RegisterCell) => setDayOf({ name: r.name, key: r.key, cell });
  const monthRow = register?.rows.find((r) => r.key === monthOf) ?? null;

  const [year, month] = ym.split('-').map(Number);
  const exportSessions = () => {
    if (!register || !sessions) return;
    const keep = new Set(register.rows.map((r) => r.key));
    downloadCsv(sessionsFilename(year, month), sessionsCsv(sessions.filter((s) => keep.has(sessionKey(s))), zone));
  };

  // Only the marks on screen are explained.
  const cells = register?.rows.flatMap((r) => r.cells) ?? [];
  const has = (test: (c: RegisterCell) => boolean) => cells.some(test);
  const under = has((c) => c.code === '½' && !c.check);
  const rowKeys = new Set(register?.rows.map((r) => r.key));
  const shownLeave = [...leaveOn].filter(([k]) => rowKeys.has(k.split(' ')[0]) && k.split(' ')[1].startsWith(ym)).map(([, l]) => l);
  const halfLeave = has((c) => c.code === '½L') || shownLeave.some((l) => l.part !== 'full');
  const keyText = [
    has((c) => c.code === 'P' && !c.extra) && 'Dot: came in.',
    has((c) => c.code === 'P' && c.extra) && 'Ring: came in on a day off.',
    has((c) => c.check) && '?: needs a check.',
    has((c) => c.code === 'A') && 'A: absent with no leave.',
    (under || halfLeave) && `½: ${[under && 'under half the shift', halfLeave && 'half a day of leave'].filter(Boolean).join(', or ')}.`,
    ...LEAVE_TYPES.filter((t) => shownLeave.some((l) => l.types.includes(t))).map((t) => `${leaveTypeCode(t, india)}: ${leaveTypeWord(t, india).toLowerCase()}.`),
    has((c) => c.code === 'WO' || c.code === 'H') && 'Grey: off or closed.',
  ]
    .filter(Boolean)
    .join(' ');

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
  if (error || pastHours === 'failed') {
    body = (
      <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--muted)]">
        <ErrorNote message="Couldn't load the month." />
        <button type="button" className={pillSmAccent} onClick={() => {
            window.dispatchEvent(new Event(HOURS_START_CHANGED_EVENT));
            void load();
          }}>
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
      <>
        {checks.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--amber-light)] py-2 pl-4 pr-2 text-sm text-[var(--ink)]">
            <p className="mr-auto">
              <span className="font-semibold text-[var(--amber-strong)]">{checks.length === 1 ? '1 day needs a check' : `${checks.length} days need a check`}</span>
              {checks.length === 1 && ` · ${checks[0].row.name}, ${dateWords(checks[0].cell.date)}`}
            </p>
            {checks.slice(0, CHECKS_SHOWN).map(({ row, cell }) => (
              <button key={`${row.key} ${cell.date}`} type="button" className={`${navBtn} border-transparent px-3`} onClick={() => openDay(row, cell)}>
                {checks.length === 1 ? 'Check times' : `${row.name}, ${dateWords(cell.date)}`}
              </button>
            ))}
            {checks.length > CHECKS_SHOWN && <span className="px-1 text-xs text-[var(--muted)]">and {checks.length - CHECKS_SHOWN} more</span>}
          </div>
        )}
        <div ref={box} className="max-h-[75dvh] overflow-auto rounded-2xl bg-[var(--surface)] [--names:10rem] tab:[--names:13rem]">
          <table
            className="w-full table-fixed border-separate border-spacing-0 text-xs"
            style={{ minWidth: `calc(var(--names) + ${register.days.reduce((n, d) => n + (d.date > todayDate ? DAY_AHEAD : DAY), HOURS)}rem)` }}
          >
            <colgroup>
              <col style={{ width: 'var(--names)' }} />
              {register.days.map((d) => (
                <col key={d.date} style={{ width: `${d.date > todayDate ? DAY_AHEAD : DAY}rem` }} />
              ))}
              <col style={{ width: `${HOURS}rem` }} />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" data-names className="sticky left-0 top-0 z-20 bg-[var(--surface)]">
                  <span className="sr-only">Person</span>
                </th>
                {register.days.map((d) => (
                  <th
                    key={d.date}
                    scope="col"
                    data-today={d.date === todayDate ? '' : undefined}
                    className={`sticky top-0 z-10 bg-[var(--surface)] pb-1.5 pt-3 text-center font-medium ${weekEdge(d.weekday)}`}
                    title={d.closed ? 'Clinic closed' : undefined}
                  >
                    <span className={`mx-auto block max-w-6 rounded-lg py-0.5 ${d.date === todayDate ? 'bg-[var(--teal)] text-white' : d.date > todayDate ? 'text-hint font-normal text-[var(--muted)]' : d.closed ? 'text-[var(--muted)]' : 'text-[var(--ink)]'}`}>
                      <span className={`block text-hint font-normal ${d.date === todayDate ? '' : 'text-[var(--muted)]'}`}>{WEEKDAY_LETTER[d.weekday]}</span>
                      {d.dayOfMonth}
                    </span>
                  </th>
                ))}
                <th scope="col" data-totals className="sticky top-0 z-10 bg-[var(--surface)] pb-1.5 pr-4 text-right align-bottom font-normal text-[var(--muted)] tab:right-0 tab:z-20">
                  Hours
                </th>
              </tr>
            </thead>
            <tbody>
              {register.rows.map((r) => {
                const person = personBy.get(r.key);
                const color = colorOf.get(r.key);
                const gap = gapOf(r);
                return (
                  <tr key={r.key}>
                    <th scope="row" className="sticky left-0 z-10 border-t border-[var(--border)] bg-[var(--surface)] p-0 text-left font-normal">
                      <button type="button" aria-label={`${r.name}, all times in ${monthLabel(ym)}`} className="flex min-h-14 w-full items-center gap-2 py-1.5 pl-3 pr-2 text-left hover:bg-[var(--paper)] tab:pl-4" onClick={() => setMonthOf(r.key)}>
                        <span className="hidden tab:block">
                          <PersonAvatar name={r.name} color={color} photoPath={person?.photoPath} size="sm" />
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-[var(--ink)]" title={r.name}>
                            {r.name}
                          </span>
                          <span className="block text-hint text-[var(--muted)]">{summaryOf(r)}</span>
                        </span>
                      </button>
                    </th>
                    {gap.days > 0 && (
                      <td colSpan={gap.days} className="border-t border-[var(--border)] px-2 text-[var(--muted)]">
                        {/* The row's start may be scrolled away: the words stay beside the names, or beside the day they started. */}
                        <span className={`block w-fit whitespace-nowrap ${gap.never ? 'sticky left-[calc(var(--names)+0.5rem)]' : 'ml-auto'}`}>{gap.never ? 'Nothing to count yet' : `Started ${gap.started}`}</span>
                      </td>
                    )}
                    {r.cells.slice(gap.days).map((c, i) => {
                      const weekday = register.days[gap.days + i].weekday;
                      const ahead = c.date > todayDate;
                      const code = codeOn(r.key, c.date);
                      const off = c.code === 'WO' || c.code === 'H' || (ahead && person !== undefined && (person.closedOn(c.date) || person.workingOn(c.date).length === 0));
                      const cls = `border-t border-[var(--border)] p-0 text-center ${weekEdge(weekday)} ${off ? 'bg-[var(--paper)]' : ''}`;
                      const day = `${r.name}, ${dateWords(c.date)}`;
                      if (ahead)
                        return (
                          <td key={c.date} className={cls}>
                            {code && !off && (
                              <span role="img" aria-label={`${day}, ${code} approved`} className="mx-px grid h-6 place-items-center overflow-hidden rounded-md text-hint font-semibold opacity-80" style={tint(color ?? 'var(--slate)')}>
                                {leaveOn.get(`${r.key} ${c.date}`)?.part !== 'full' ? '½' : code.length < 3 ? code : ''}
                              </span>
                            )}
                          </td>
                        );
                      const face = (
                        <span className="flex h-12 w-full items-center justify-center">
                          <DayMark cell={c} leave={code} color={color} />
                        </span>
                      );
                      const label = `${day}, ${c.check ? 'needs a check' : c.code || 'no entry'}${c.extra ? ', extra' : ''}`;
                      return (
                        <td key={c.date} className={cls}>
                          {c.sessions.length > 0 ? (
                            <button type="button" aria-label={label} className="block w-full rounded-md hover:bg-[var(--teal-light)]" onClick={() => openDay(r, c)}>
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
                    <td className="font-num whitespace-nowrap border-t border-[var(--border)] bg-[var(--surface)] pr-4 text-right text-label text-[var(--ink)] tab:sticky tab:right-0 tab:z-10">{hoursLabel(r.totals.hours)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="px-1 text-xs text-[var(--muted)]">
          <span className="font-medium text-[var(--ink)]">Tap a day for its times, or a name for the whole month.</span> {keyText}
        </p>
      </>
    );
  }

  return (
    <div className="space-y-3">
      {nav}
      {body}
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
            {dayOf.cell.sessions.map((s) => (
              <li key={s.sessionId} className="rounded-xl border border-[var(--border)] p-3">
                <SessionLine
                  session={s}
                  zone={zone}
                  own={isOwn(dayOf.key)}
                  day={dayOf.cell.date}
                  onFix={(session) => {
                    setDayOf(null);
                    setFix({ mode: 'fix', session });
                  }}
                />
              </li>
            ))}
          </ul>
        )}
      </SheetDialog>
      <PersonMonthSheet
        row={monthRow}
        month={monthLabel(ym)}
        summary={monthRow && summaryOf(monthRow)}
        zone={zone}
        own={monthRow !== null && isOwn(monthRow.key)}
        leaveWord={(date) => {
          const l = monthRow && leaveOn.get(`${monthRow.key} ${date}`);
          return l ? `${l.types.map((t, i) => (i === 0 ? leaveTypeWord(t, india) : leaveTypeWord(t, india).toLowerCase())).join(' and ')} leave${l.part === 'full' ? '' : ', half day'}` : 'Leave';
        }}
        onFix={(session) => {
          setBackTo(monthOf);
          setMonthOf(null);
          setFix({ mode: 'fix', session });
        }}
        onClose={() => setMonthOf(null)}
      />
      <FixTimesSheet
        open={fix !== null}
        clinic={clinic}
        target={fix}
        onClose={() => {
          setFix(null);
          setMonthOf(backTo);
          setBackTo(null);
        }}   onSaved={() => window.dispatchEvent(new Event(LEAVE_CHANGED_EVENT))}
      />
    </div>
  );
}
