import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { useSession } from '@/app/useSession';
import { ErrorNote, Field, LoadingRows, SheetDialog, btnPrimary, btnSecondary, cellSub, inputCls, pillAttention, pillSmAccent, pillSmDanger, pillSmNeutral, pillSmPrimary, segBtn, segGroup, td, th } from '@/components/ui';
import { clinicCountryCode, clinicTimezone, clinicToday } from '@/domain/clinicRegion';
import { leaveTypeShortLabel } from '@/domain/leave';
import { zonedInstant } from '@/domain/shiftTimes';
import { useLeavePeople } from '@/features/leave/useLeavePeople';
import { PersonLink } from '@/features/team/people/PersonLink';
import { attendanceService, type AttendanceMismatch, type AttendanceSession, type FixRequest, type TrackingEntry } from '@/services/attendanceService';
import { compOffService, type CompOffCandidate, type CompOffReview } from '@/services/compOffService';
import { chip } from '@/features/leave/calendar/controls';
import { LEAVE_CHANGED_EVENT } from '@/features/leave/useTeamLeaveNav';
import { leaveService } from '@/services/leaveService';
import { attendanceCounts, attendanceRows, matchesFilter, type AttendanceFilter, type AttendanceRow, type AttendanceStatus, type LeaveToday } from './attendanceRows';
import { clockLabel, dayLabel, serverMessage } from './attendanceTime';
import { FixTimesSheet, type FixTarget } from './FixTimesSheet';
import { CompOffCards } from './CompOffCards';
import { CompOffReviewCards } from './CompOffReviewCards';
import { MismatchCards } from './MismatchCards';
import { MonthRegister } from './MonthRegister';
import { mismatchKey, sortMismatches } from './mismatchCards';
import type { LeaveRequest } from '@/domain/leave';

const REFRESH_MS = 60_000;
const ASK_AN_ADMIN = 'Ask an admin';
const STATUS_LABEL: Record<AttendanceStatus, string> = {
  in: 'In',
  late: 'Late',
  at_desk: 'At the desk',
  left: 'Left',
  on_leave: 'On leave',
  not_in: 'Not in yet',
  off: 'Off',
};
const STATUS_TONE: Record<AttendanceStatus, string> = {
  in: 'bg-[var(--teal-light)] text-[var(--teal-strong)]',
  at_desk: 'bg-[var(--teal-light)] text-[var(--teal-strong)]',
  late: 'bg-[var(--amber-light)] text-[var(--amber-strong)]',
  not_in: 'bg-[var(--rust-light)] text-[var(--rust)]',
  left: 'bg-[var(--paper)] text-[var(--muted)]',
  on_leave: 'bg-[var(--paper)] text-[var(--muted)]',
  off: 'bg-[var(--paper)] text-[var(--muted)]',
};

const personKey = (kind: 'therapist' | 'staff' | null, id: string | null) => (kind && id ? `${kind === 'therapist' ? 't' : 's'}:${id}` : '');
const nameLinkCls = 'font-medium hover:text-[var(--teal)]';

/** Approved full or part days of leave today, by roster key. */
function leaveToday(requests: readonly LeaveRequest[], today: string, india: boolean): (key: string) => LeaveToday | null {
  const byKey = new Map<string, LeaveToday>();
  for (const r of requests) {
    if (r.status !== 'approved') continue;
    const day = r.dayList.find((d) => d.date === today);
    if (!day) continue;
    const key = r.therapistId ? `t:${r.therapistId}` : r.staffId ? `s:${r.staffId}` : '';
    if (key) byKey.set(key, { part: day.part, label: leaveTypeShortLabel(r.leaveType, india) });
  }
  return (key) => byKey.get(key) ?? null;
}

function Pills({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}

/**
 * Attendance: who is in, late, not in yet, today; then one "Needs you (N)" box with everything waiting on a decision
 * (fix requests first, then sessions closed by themselves, comp-off, and visits that don't match). Reads through `attendance_day` (HR managers). A manager sees the fix pills disabled on their own row
 * ("Ask an admin"), as the server refuses them.
 */
export function AttendanceTab({ onOpenStaff }: { onOpenStaff?: () => void }) {
  const clinic = useClinic();
  const { isAdmin, canManageHr } = usePermissions();
  const { session: auth } = useSession();
  const zone = clinicTimezone(clinic);
  const people = useLeavePeople(clinic, canManageHr);
  const [sessions, setSessions] = useState<AttendanceSession[] | null>(null);
  // Every session still needing a check in the last 60 days (the 8-day read above would drop an older one); null = not read.
  const [oldChecks, setOldChecks] = useState<AttendanceSession[] | null>(null);
  const [tracking, setTracking] = useState<TrackingEntry[]>([]);
  const [requests, setRequests] = useState<FixRequest[]>([]);
  const [leave, setLeave] = useState<LeaveRequest[]>([]);
  const [mismatches, setMismatches] = useState<AttendanceMismatch[]>([]);
  const [mismatchFailed, setMismatchFailed] = useState(false);
  const [compOff, setCompOff] = useState<CompOffCandidate[]>([]);
  const [compOffFailed, setCompOffFailed] = useState(false);
  const [compReview, setCompReview] = useState<CompOffReview[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [filter, setFilter] = useState<AttendanceFilter | null>(null);
  const [needsOpen, setNeedsOpen] = useState(true);
  const needsRef = useRef<HTMLElement>(null);
  const [untrackedOpen, setUntrackedOpen] = useState(false);
  const [view, setView] = useState<'today' | 'month'>('today');
  const [fix, setFix] = useState<FixTarget | null>(null);
  const [declining, setDeclining] = useState<FixRequest | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const alive = useRef(true);
  const mismatchSeq = useRef(0);
  const dismissed = useRef(new Set<string>());
  const compOffSeq = useRef(0);
  const compReviewSeq = useRef(0);
  const compOffDecided = useRef(new Set<string>());

  const load = useCallback(async () => {
    const at = new Date();
    const today = clinicToday(clinic, at);
    // Today and the last 7 days, read in the clinic's zone.
    const from = zonedInstant(today, -7 * 24 * 60, zone).toISOString();
    const to = zonedInstant(today, 24 * 60, zone).toISOString();
    // The visit-mismatch checks load on their own: a failure there never hides the rest of the tab.
    // Only the latest request counts, and a card dismissed here stays gone even if an older load brings it back.
    const seq = ++mismatchSeq.current;
    attendanceService
      .mismatches(clinic.id)
      .then((m) => {
        if (!alive.current || seq !== mismatchSeq.current) return;
        setMismatches(m.filter((x) => !dismissed.current.has(mismatchKey(x))));
        setMismatchFailed(false);
      })
      .catch(() => {
        if (alive.current && seq === mismatchSeq.current) setMismatchFailed(true);
      });
    // Comp-off waiting loads on its own too; a day decided here stays gone even if an older load brings it back.
    const compSeq = ++compOffSeq.current;
    compOffService
      .candidates(clinic.id)
      .then((c) => {
        if (!alive.current || compSeq !== compOffSeq.current) return;
        setCompOff(c.filter((x) => !compOffDecided.current.has(x.sessionId)));
        setCompOffFailed(false);
      })
      .catch(() => {
        if (alive.current && compSeq === compOffSeq.current) setCompOffFailed(true);
      });
    // Credits to keep or revoke load on their own too (a failure just leaves the list as it was).
    const reviewSeq = ++compReviewSeq.current;
    compOffService
      .reviewList(clinic.id)
      .then((c) => {
        if (alive.current && reviewSeq === compReviewSeq.current) setCompReview(c);
      })
      .catch(() => undefined);
    try {
      const [s, t, q, l, nc] = await Promise.all([
        attendanceService.day(clinic.id, from, to),
        attendanceService.tracking(clinic.id),
        attendanceService.requestsOpen(clinic.id),
        leaveService.list(clinic.id).catch(() => [] as LeaveRequest[]),
        attendanceService.needsCheck(clinic.id).catch(() => null),
      ]);
      if (!alive.current) return;
      setSessions(s);
      setOldChecks(nc);
      setTracking(t);
      setRequests(q);
      setLeave(l);
      setNow(at);
      setError(null);
      // Tell the Team nav badge to count again (it also counts what is waiting here).
      window.dispatchEvent(new Event(LEAVE_CHANGED_EVENT));
    } catch (e) {
      if (alive.current) setError(serverMessage(e));
    }
  }, [clinic, zone]);

  useEffect(() => {
    alive.current = true;
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => {
      alive.current = false;
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [load]);

  const india = clinicCountryCode(clinic) === '+91';
  const today = clinicToday(clinic, now);
  const rows = useMemo(
    () =>
      people && sessions
        ? attendanceRows({ people, tracking, sessions, leaveOn: leaveToday(leave, today, india), now, clinic })
        : null,
    [people, sessions, tracking, leave, today, india, now, clinic]
  );
  const byKey = useMemo(() => new Map((people ?? []).map((p) => [p.key, p])), [people]);

  /** A manager cannot fix their own times (the server refuses; an admin can). */
  const isOwn = (key: string) => !isAdmin && Boolean(auth?.user?.id) && byKey.get(key)?.userId === auth?.user?.id;

  if (!rows || !sessions) {
    return (
      <div className="space-y-3">
        <ErrorNote message={error} />
        {!error && <LoadingRows rows={4} label="Loading attendance" />}
      </div>
    );
  }

  const main = rows.filter((r) => r.tracked || r.status !== 'off');
  const untracked = rows.filter((r) => !r.tracked && r.status === 'off');
  const counts = attendanceCounts(rows);
  const shown = filter ? main.filter((r) => matchesFilter(r, filter)) : main;
  const nobodyScheduled = main.every((r) => r.status === 'off');
  const nobodyClockedIn = !nobodyScheduled && main.every((r) => r.session === null);
  // The 60-day list when it could be read, joined with this week's (a session just changed shows at once); else this week's only.
  const checkMap = new Map<string, AttendanceSession>();
  for (const s of [...(oldChecks ?? []), ...sessions.filter((x) => x.needsCheck)]) checkMap.set(s.sessionId, s);
  const checks = [...checkMap.values()].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));

  // A card for someone made inactive could not be fixed (Add refuses them), so only people still on the roster show.
  const shownMismatches = sortMismatches(people ? mismatches.filter((m) => byKey.has(`t:${m.therapistId}`)) : mismatches);
  const needsYou = requests.length + checks.length + compOff.length + shownMismatches.length + compReview.length;
  const loadFailed = (mismatchFailed && mismatches.length === 0) || (compOffFailed && compOff.length === 0);
  const showNeeds = () => {
    setNeedsOpen(true);
    needsRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };

  async function run(id: string, action: () => Promise<void>) {
    setBusyId(id);
    setActionError(null);
    try {
      await action();
      await load();
    } catch (e) {
      setActionError(serverMessage(e));
    } finally {
      if (alive.current) setBusyId(null);
    }
  }
  const confirmSession = (s: AttendanceSession) => run(s.sessionId, () => attendanceService.fixSession(s.sessionId, s.startedAt, s.endedAt, ''));

  const chips: { id: AttendanceFilter; label: string }[] = [
    { id: 'in', label: `${counts.in} in` },
    { id: 'late', label: `${counts.late} late` },
    { id: 'not_in', label: `${counts.notIn} not in yet` },
    { id: 'off_or_left', label: `${counts.offOrLeft} off or left` },
  ];

  /** The fix pills for a row: disabled with the reason on a manager's own row. */
  const rowActions = (r: AttendanceRow) => {
    const own = isOwn(r.key);
    const person = byKey.get(r.key) ?? null;
    return (
      <Pills>
        {r.session && (
          <button type="button" className={pillSmNeutral} disabled={own} title={own ? ASK_AN_ADMIN : undefined} onClick={() => setFix({ mode: 'fix', session: r.session as AttendanceSession })}>
            Fix times
          </button>
        )}
        <button
          type="button"
          className={pillSmNeutral}
          disabled={own}
          title={own ? ASK_AN_ADMIN : undefined}
          onClick={() => setFix({ mode: 'add', name: r.name, who: r.kind === 'therapist' ? { therapistId: r.personId } : { staffId: r.personId }, person })}
        >
          Add session
        </button>
        {own && <span className={cellSub}>{ASK_AN_ADMIN}</span>}
      </Pills>
    );
  };
  const nameOf = (r: AttendanceRow) => (
    <PersonLink therapistId={r.kind === 'therapist' ? r.personId : null} staffId={r.kind === 'staff' ? r.personId : null} className={nameLinkCls}>
      {r.name}
    </PersonLink>
  );
  const statusPill = (r: AttendanceRow) => (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_TONE[r.status]}`}>{STATUS_LABEL[r.status]}</span>
  );
  const inCell = (r: AttendanceRow) =>
    r.inAt ? (
      <>
        {clockLabel(r.inAt, zone)}
        {r.status === 'late' && r.shiftStart && <span className={cellSub}> (shift {clockLabel(r.shiftStart, zone)})</span>}
      </>
    ) : (
      '—'
    );

  const switcher = (
    <div className={segGroup} role="group" aria-label="Attendance view">
      {(['today', 'month'] as const).map((v) => (
        <button key={v} type="button" aria-pressed={view === v} className={segBtn(view === v)} onClick={() => setView(v)}>
          {v === 'today' ? 'Today' : 'Month'}
        </button>
      ))}
    </div>
  );

  if (view === 'month') {
    return (
      <div className="space-y-4">
        {switcher}
        <MonthRegister clinic={clinic} people={people ?? []} tracking={tracking} isOwn={isOwn} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {switcher}
      <ErrorNote message={error} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter today">
          {chips.map((c) => (
            <button key={c.id} type="button" aria-pressed={filter === c.id} className={chip(filter === c.id)} onClick={() => setFilter(filter === c.id ? null : c.id)}>
              {c.label}
            </button>
          ))}
        </div>
        {needsYou > 0 && (
          <button type="button" className={pillAttention} onClick={showNeeds}>
            {needsYou} {needsYou === 1 ? 'needs' : 'need'} you
          </button>
        )}
      </div>

      {nobodyScheduled && <p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-sm text-[var(--muted)]">Nobody is scheduled today.</p>}
      {nobodyClockedIn && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-[var(--border)] p-4 text-sm text-[var(--muted)]">
          <span>Nobody has clocked in yet.</span>
          {onOpenStaff && (
            <button type="button" className={pillSmAccent} onClick={onOpenStaff}>
              Open Staff
            </button>
          )}
        </div>
      )}

      {!nobodyScheduled && shown.length === 0 && <p className="text-sm text-[var(--muted)]">Nobody matches this filter.</p>}
      {!nobodyScheduled && shown.length > 0 && (
        <>
          <div className="hidden overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] tab:block">
            <table className="w-full">
              <thead>
                <tr className="border-b border-[var(--border)]">
                  <th className={th}>Person</th>
                  <th className={th}>Status</th>
                  <th className={th}>In</th>
                  <th className={th}>Out</th>
                  <th className={th}>How</th>
                  <th className={th}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.key} className="border-b border-[var(--border)] last:border-0">
                    <td className={td}>{nameOf(r)}</td>
                    <td className={td}>{statusPill(r)}</td>
                    <td className={td}>{inCell(r)}</td>
                    <td className={td}>{r.outAt ? clockLabel(r.outAt, zone) : '—'}</td>
                    <td className={`${td} text-[var(--muted)]`}>{r.how}</td>
                    <td className={td}>{rowActions(r)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="space-y-2 tab:hidden">
            {shown.map((r) => (
              <li key={r.key} className="space-y-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm">{nameOf(r)}</span>
                  {statusPill(r)}
                </div>
                <p className="text-sm text-[var(--ink)]">
                  In {inCell(r)} · Out {r.outAt ? clockLabel(r.outAt, zone) : '—'}
                </p>
                <p className={cellSub}>{r.how}</p>
                {rowActions(r)}
              </li>
            ))}
          </ul>
        </>
      )}

      {(needsYou > 0 || loadFailed) && (
        <section ref={needsRef} aria-label="Needs you" className="scroll-mt-20 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
          <h2>
            <button
              type="button"
              aria-expanded={needsOpen}
              className="flex min-h-8 w-full items-center justify-between gap-2 text-left font-display text-base font-semibold text-[var(--ink)]"
              onClick={() => setNeedsOpen((v) => !v)}
            >
              {needsYou > 0 ? `Needs you (${needsYou})` : 'Needs you'}
              <span aria-hidden className={`text-lg text-[var(--muted)] transition-transform motion-reduce:transition-none ${needsOpen ? 'rotate-90' : ''}`}>
                ›
              </span>
            </button>
          </h2>
          {needsOpen && (
            <div className="mt-2 space-y-4">
              <ErrorNote message={actionError} />
              {requests.length > 0 && (
                <section aria-label="Requests waiting" className="space-y-2">
                  <h3 className="font-display text-sm font-semibold text-[var(--ink)]">Requests waiting ({requests.length})</h3>
                  <ul className="space-y-2">
                    {requests.map((q) => {
                      const own = isOwn(personKey(q.kind, q.personId));
                      const asked = `${q.startedAt ? clockLabel(q.startedAt, zone) : '—'} to ${q.endedAt ? clockLabel(q.endedAt, zone) : 'still in'}`;
                      return (
                        <li key={q.requestId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] p-3">
                          <div className="min-w-0">
                            <p className="text-sm text-[var(--ink)]">
                              <PersonLink therapistId={q.kind === 'therapist' ? q.personId : null} staffId={q.kind === 'staff' ? q.personId : null} className={nameLinkCls}>
                                {q.name}
                              </PersonLink>
                            </p>
                            <p className="text-sm text-[var(--ink)]">
                              {q.currentStartedAt ? `Now ${clockLabel(q.currentStartedAt, zone)} to ${q.currentEndedAt ? clockLabel(q.currentEndedAt, zone) : 'still in'}, asked ${asked}` : `Asked to add ${asked}`}
                            </p>
                            <p className={cellSub}>“{q.reason}”</p>
                          </div>
                          <Pills>
                            <button type="button" className={pillSmPrimary} disabled={own || busyId === q.requestId} title={own ? ASK_AN_ADMIN : undefined} onClick={() => void run(q.requestId, () => attendanceService.decide(q.requestId, true))}>
                              Accept
                            </button>
                            <button type="button" className={pillSmDanger} disabled={own || busyId === q.requestId} title={own ? ASK_AN_ADMIN : undefined} onClick={() => setDeclining(q)}>
                              Decline
                            </button>
                            {own && <span className={cellSub}>{ASK_AN_ADMIN}</span>}
                          </Pills>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              {checks.length > 0 && (
                <section aria-label="Needs a check" className="space-y-2">
                  <h3 className="font-display text-sm font-semibold text-[var(--ink)]">Needs a check ({checks.length})</h3>
                  <ul className="space-y-2">
                    {checks.map((s) => {
                      const own = isOwn(personKey(s.kind, s.personId));
                      return (
                        <li key={s.sessionId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
                          <div className="min-w-0">
                            <p className="text-sm text-[var(--ink)]">
                              <PersonLink therapistId={s.kind === 'therapist' ? s.personId : null} staffId={s.kind === 'staff' ? s.personId : null} className={nameLinkCls}>
                                {s.name}
                              </PersonLink>
                              <span className="text-[var(--muted)]"> · {dayLabel(s.startedAt, zone)}</span>
                            </p>
                            <p className="text-sm text-[var(--ink)]">
                              {clockLabel(s.startedAt, zone)} to {s.endedAt ? clockLabel(s.endedAt, zone) : 'still in'}
                            </p>
                            <p className={cellSub}>{s.endedAt ? `Auto-closed at ${clockLabel(s.endedAt, zone)}, please check` : 'Please check'}</p>
                          </div>
                          <Pills>
                            <button type="button" className={pillSmPrimary} disabled={own || busyId === s.sessionId} title={own ? ASK_AN_ADMIN : undefined} onClick={() => void confirmSession(s)}>
                              Confirm
                            </button>
                            <button type="button" className={pillSmAccent} disabled={own} title={own ? ASK_AN_ADMIN : undefined} onClick={() => setFix({ mode: 'fix', session: s })}>
                              Fix times
                            </button>
                            {own && <span className={cellSub}>{ASK_AN_ADMIN}</span>}
                          </Pills>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              <CompOffCards
                items={compOff}
                zone={zone}
                isOwn={(c) => isOwn(personKey(c.kind, c.personId))}
                nameOf={(c) => (
                  <PersonLink therapistId={c.kind === 'therapist' ? c.personId : null} staffId={c.kind === 'staff' ? c.personId : null} className={nameLinkCls}>
                    {c.name}
                  </PersonLink>
                )}
                onDecide={async (c, approve, amount, note) => {
                  try {
                    await compOffService.decide(c.sessionId, approve, amount, note);
                  } catch (e) {
                    // Someone else already decided this day: it is decided, so drop the card and read again.
                    if (!(e instanceof Error) || e.message !== 'This day has already been decided.') throw e;
                    void load();
                  }
                  compOffDecided.current.add(c.sessionId);
                  setCompOff((cur) => cur.filter((x) => x.sessionId !== c.sessionId));
                }}
              />
              {compOffFailed && compOff.length === 0 && <p className={cellSub}>Couldn't load comp-off.</p>}

              <MismatchCards
                items={shownMismatches}
                zone={zone}
                isOwn={(m) => isOwn(`t:${m.therapistId}`)}
                nameOf={(m) => (
                  <PersonLink therapistId={m.therapistId} staffId={null} className={nameLinkCls}>
                    {m.name}
                  </PersonLink>
                )}
                onFix={(m) => {
                  const found = sessions.find((s) => s.sessionId === m.detail.sessionId);
                  if (found) return setFix({ mode: 'fix', session: found });
                  // The session is older than the loaded week: build it from the card's own numbers.
                  if (!m.detail.sessionId || !m.detail.startedAt) return;
                  setFix({
                    mode: 'fix',
                    session: {
                      sessionId: m.detail.sessionId, kind: 'therapist', personId: m.therapistId, name: m.name, source: 'login', atDesk: false,
                      startedAt: m.detail.startedAt, endedAt: m.detail.endedAt, endKind: null, needsCheck: false, offDay: false, scheduledStartAt: null,
                      scheduledEndAt: null, clockedByName: null, endedByName: null, edited: false, pendingRequest: null,
                    },
                  });
                }}
                onAdd={(m) => setFix({ mode: 'add', name: m.name, who: { therapistId: m.therapistId }, person: byKey.get(`t:${m.therapistId}`) ?? null, day: m.day })}
                onDismiss={async (m, note) => {
                  await attendanceService.dismissMismatch(clinic.id, { kind: m.kind, therapistId: m.therapistId, day: m.day, note });
                  dismissed.current.add(mismatchKey(m));
                  setMismatches((cur) => cur.filter((x) => mismatchKey(x) !== mismatchKey(m)));
                }}
              />
              {mismatchFailed && mismatches.length === 0 && <p className={cellSub}>Couldn't load checks.</p>}

              <CompOffReviewCards
                items={compReview}
                zone={zone}
                isOwn={(c) => isOwn(personKey(c.kind, c.personId))}
                nameOf={(c) => (
                  <PersonLink therapistId={c.kind === 'therapist' ? c.personId : null} staffId={c.kind === 'staff' ? c.personId : null} className={nameLinkCls}>
                    {c.name}
                  </PersonLink>
                )}
                onKeep={async (c) => {
                  await compOffService.keep(c.creditId);
                  setCompReview((cur) => cur.filter((x) => x.creditId !== c.creditId));
                  window.dispatchEvent(new Event(LEAVE_CHANGED_EVENT));
                }}
                onRevoke={async (c) => {
                  await compOffService.revoke(c.creditId);
                  setCompReview((cur) => cur.filter((x) => x.creditId !== c.creditId));
                  window.dispatchEvent(new Event(LEAVE_CHANGED_EVENT));
                }}
              />
            </div>
          )}
        </section>
      )}

      {untracked.length > 0 && (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
          <button type="button" aria-expanded={untrackedOpen} className="text-sm text-[var(--muted)]" onClick={() => setUntrackedOpen((v) => !v)}>
            Not tracked ({untracked.length})
          </button>
          {untrackedOpen && (
            <ul className="mt-2 space-y-1 text-sm">
              {untracked.map((r) => (
                <li key={r.key}>{nameOf(r)}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <FixTimesSheet open={fix !== null} clinic={clinic} target={fix} onClose={() => setFix(null)} onSaved={() => void load()} />
      <DeclineSheet
        request={declining}
        onClose={() => setDeclining(null)}
        onDecline={async (note) => {
          const q = declining;
          if (!q) return;
          await attendanceService.decide(q.requestId, false, note);
          setDeclining(null);
          await load();
        }}
      />
    </div>
  );
}

/** Declining asks for an optional note the person will see. */
function DeclineSheet({ request, onClose, onDecline }: { request: FixRequest | null; onClose: () => void; onDecline: (note: string) => Promise<void> }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setNote('');
    setError(null);
  }, [request]);
  return (
    <SheetDialog
      open={request !== null}
      title={request ? `Decline ${request.name}'s request` : 'Decline request'}
      onClose={onClose}
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className={btnPrimary}
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setError(null);
              onDecline(note)
                .catch((e) => setError(serverMessage(e)))
                .finally(() => setBusy(false));
            }}
          >
            Decline
          </button>
        </>
      }
    >
      <Field label="Note for them (optional)">
        <textarea className={inputCls} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </SheetDialog>
  );
}

