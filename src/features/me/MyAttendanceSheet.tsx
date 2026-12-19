import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SheetDialog, btnSecondary, pillSmAccent, pillSmNeutral, pillSmAttention } from '@/components/ui';
import { useClinic } from '@/app/clinicContext';
import { clinicToday, clinicTimezone } from '@/domain/clinicRegion';
import { CompOffHistorySheet } from '@/features/compOff/CompOffHistorySheet';
import { compOffDays } from '@/features/compOff/compOffText';
import { compOffService, type CompOffSummary } from '@/services/compOffService';
import { myAttendanceService, type MyFixRequest, type MySession } from '@/services/myAttendanceService';
import type { SessionEdit } from '@/services/attendanceService';
import { clockLabel, dayLabel, serverMessage, wallDate } from '@/features/team/attendance/attendanceTime';
import { editLine } from '@/features/team/attendance/FixTimesSheet';
import { AskForFixSheet } from './AskForFixSheet';
import { formatHours, monthBounds, monthLabel, shiftMonth } from './myAttendanceTime';

const FIX_WINDOW_MS = 120 * 24 * 60 * 60_000;

const tag = 'rounded-full border px-2 py-0.5 text-[11px] font-medium';

/**
 * A person's own attendance for one month: each session, the hours, and a way to ask an admin for a fix. Online only.
 * Months and times are the clinic's own, never the device's.
 */
export function MyAttendanceSheet({ open, onClose, now: nowProp }: { open: boolean; onClose: () => void; now?: Date }) {
  const clinic = useClinic();
  const zone = clinicTimezone(clinic);
  const nowFn = () => nowProp ?? new Date();
  const thisMonth = clinicToday(clinic, nowFn()).slice(0, 7);
  const [ym, setYm] = useState(thisMonth);
  const [sessions, setSessions] = useState<MySession[] | null>(null);
  const [requests, setRequests] = useState<MyFixRequest[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [fixing, setFixing] = useState<{ session: MySession | null } | null>(null);
  const [logFor, setLogFor] = useState<string | null>(null);
  const [log, setLog] = useState<SessionEdit[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [compOff, setCompOff] = useState<CompOffSummary | null>(null);
  const [compOffOpen, setCompOffOpen] = useState(false);
  const offline = typeof navigator !== 'undefined' && !navigator.onLine;

  // Only the newest load may write: flipping months quickly must never show an older month's rows.
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const seq = ++loadSeq.current;
    setError(null);
    try {
      const { from, to } = monthBounds(ym, zone);
      const [s, r] = await Promise.all([myAttendanceService.list(clinic.id, from.toISOString(), to.toISOString()), myAttendanceService.requests(clinic.id)]);
      if (seq !== loadSeq.current) return;
      setSessions(s);
      setRequests(r);
    } catch (e) {
      if (seq !== loadSeq.current) return;
      setError(serverMessage(e));
    }
  }, [ym, zone, clinic.id]);

  useEffect(() => {
    if (!open) return;
    setSessions(null);
    void load();
  }, [open, load]);

  // The comp-off balance is a nicety: when it cannot be read the line is simply left out.
  useEffect(() => {
    if (!open || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
    let live = true;
    setCompOff(null);
    compOffService
      .mine(clinic.id)
      .then((c) => live && setCompOff(c))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [open, clinic.id]);

  useEffect(() => {
    if (open) setYm(clinicToday(clinic, nowFn()).slice(0, 7));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset to this month each time it opens
  }, [open]);

  const total = useMemo(() => {
    const t = nowFn().getTime();
    return (sessions ?? []).reduce((sum, s) => sum + Math.max(0, (s.endedAt ? Date.parse(s.endedAt) : t) - Date.parse(s.startedAt)), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessions]);

  async function toggleLog(id: string) {
    if (logFor === id) {
      setLogFor(null);
      return;
    }
    setLogFor(id);
    setLog([]);
    try {
      setLog(await myAttendanceService.edits(id));
    } catch (e) {
      setError(serverMessage(e));
    }
  }

  async function withdraw(requestId: string) {
    setBusyId(requestId);
    setError(null);
    try {
      await myAttendanceService.withdraw(requestId);
      await load();
    } catch (e) {
      setError(serverMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  const nowMs = nowFn().getTime();
  const shownRequests = requests.filter((r) => r.status === 'pending' || r.status === 'accepted' || r.status === 'declined');

  return (
    <>
      <SheetDialog
        open={open}
        title="My attendance"
        onClose={onClose}
        error={error}
        footer={
          <button type="button" className={btnSecondary} onClick={onClose}>
            Close
          </button>
        }
      >
        {offline ? (
          <p className="text-sm text-[var(--muted)]">My attendance needs a connection.</p>
        ) : (
          <div className="space-y-4">
            {compOff && (compOff.available > 0 || compOff.credits.length > 0) && (
              <div>
                <button type="button" className={pillSmAccent} onClick={() => setCompOffOpen(true)}>
                  Comp-off: {compOffDays(compOff.available)} available
                </button>
              </div>
            )}
            <div className="flex items-center gap-2">
              <button type="button" className={pillSmNeutral} aria-label="Previous month" onClick={() => setYm((m) => shiftMonth(m, -1))}>
                Previous
              </button>
              <p className="min-w-0 flex-1 text-center text-sm font-semibold text-[var(--ink)]">{monthLabel(ym)}</p>
              <button type="button" className={pillSmNeutral} aria-label="Next month" disabled={ym >= thisMonth} onClick={() => setYm((m) => shiftMonth(m, 1))}>
                Next
              </button>
            </div>

            {sessions === null ? (
              <p className="text-sm text-[var(--muted)]">Loading…</p>
            ) : sessions.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">No clock-ins this month</p>
            ) : (
              <>
                <ul className="divide-y divide-[var(--border)]">
                  {[...sessions].reverse().map((s) => {
                    const endedDiffDay = s.endedAt && wallDate(s.endedAt, zone) !== wallDate(s.startedAt, zone);
                    const canAsk = nowMs - Date.parse(s.startedAt) <= FIX_WINDOW_MS;
                    return (
                      <li key={s.sessionId} className="space-y-1.5 py-2.5" data-testid="my-session">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="text-sm font-medium text-[var(--ink)]">{dayLabel(s.startedAt, zone)}</span>
                          <span className="text-sm text-[var(--ink)]">
                            {clockLabel(s.startedAt, zone)} to {s.endedAt ? `${endedDiffDay ? `${dayLabel(s.endedAt, zone)} ` : ''}${clockLabel(s.endedAt, zone)}` : 'still in'}
                          </span>
                          <span className="ml-auto text-sm font-semibold text-[var(--ink)]">
                            {formatHours((s.endedAt ? Date.parse(s.endedAt) : nowMs) - Date.parse(s.startedAt))}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {s.offDay && <span className={`${tag} border-[var(--border)] text-[var(--muted)]`}>Day off, extra</span>}
                          {s.needsCheck && <span className={`${tag} border-[var(--amber)] bg-[var(--amber-light)] text-[var(--amber-strong)]`}>Auto-closed, please check</span>}
                          {s.edited && (
                            <button type="button" className={`${tag} border-[var(--teal)] text-[var(--teal)]`} aria-expanded={logFor === s.sessionId} onClick={() => void toggleLog(s.sessionId)}>
                              Fixed by an admin
                            </button>
                          )}
                          {s.pendingRequest ? (
                            <>
                              <span className={`${tag} border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]`}>Fix requested</span>
                              <button type="button" className={pillSmNeutral} disabled={busyId === s.pendingRequest} onClick={() => void withdraw(s.pendingRequest as string)}>
                                Withdraw
                              </button>
                            </>
                          ) : (
                            canAsk && (
                              <button type="button" className={pillSmAccent} onClick={() => setFixing({ session: s })}>
                                Ask for a fix
                              </button>
                            )
                          )}
                        </div>
                        {logFor === s.sessionId && (
                          <ul className="space-y-1 rounded-lg bg-[var(--paper)] p-2 text-xs text-[var(--ink)]">
                            {log.length === 0 ? <li className="text-[var(--muted)]">Loading…</li> : log.map((e, i) => <li key={`${e.editedAt}-${i}`}>{editLine(e, zone)}</li>)}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <p className="text-sm font-semibold text-[var(--ink)]">Total this month: {formatHours(total)}</p>
              </>
            )}

            <div>
              <button type="button" className={pillSmAttention} onClick={() => setFixing({ session: null })}>
                Add a missing session
              </button>
            </div>

            {shownRequests.length > 0 && (
              <div>
                <p className="mb-1 text-label font-medium text-[var(--muted)]">My requests</p>
                <ul className="space-y-2" data-testid="my-requests">
                  {shownRequests.map((r) => (
                    <li key={r.requestId} className="rounded-lg border border-[var(--border)] p-2 text-sm text-[var(--ink)]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">
                          {r.sessionId ? 'Fix' : 'Missing session'}
                          {r.startedAt ? `: ${dayLabel(r.startedAt, zone)}, ${clockLabel(r.startedAt, zone)} to ${r.endedAt ? clockLabel(r.endedAt, zone) : 'still in'}` : ''}
                        </span>
                        <span className={`${tag} ml-auto ${r.status === 'declined' ? 'border-[var(--rust)] text-[var(--rust)]' : 'border-[var(--teal)] text-[var(--teal)]'}`}>
                          {r.status === 'pending' ? 'Waiting' : r.status === 'accepted' ? 'Accepted' : 'Declined'}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--muted)]">{r.reason}</p>
                      {r.decisionNote && <p className="text-xs text-[var(--ink)]">Admin: {r.decisionNote}</p>}
                      {r.status === 'pending' && (
                        <button type="button" className={`${pillSmNeutral} mt-1`} disabled={busyId === r.requestId} onClick={() => void withdraw(r.requestId)}>
                          Withdraw
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </SheetDialog>
      <CompOffHistorySheet open={compOffOpen} onClose={() => setCompOffOpen(false)} summary={compOff} title="My comp-off" />
      <AskForFixSheet open={fixing !== null} clinic={clinic} session={fixing?.session ?? null} now={nowProp} onClose={() => setFixing(null)} onSent={() => void load()} />
    </>
  );
}
