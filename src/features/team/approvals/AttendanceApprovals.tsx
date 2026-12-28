import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePermissions } from '@/app/usePermissions';
import { useSession } from '@/app/useSession';
import { ErrorNote, Field, SheetDialog, btnPrimary, btnSecondary, cellSub, inputCls, pillNeutral, pillPrimary } from '@/components/ui';
import { clinicTimezone, clinicToday } from '@/domain/clinicRegion';
import { zonedInstant } from '@/domain/shiftTimes';
import type { Clinic } from '@/domain/types';
import { LeaveSheet } from '@/features/leave/LeaveSheet';
import type { LeavePerson } from '@/features/leave/useLeavePeople';
import { LEAVE_CHANGED_EVENT } from '@/features/leave/useTeamLeaveNav';
import { clockLabel, serverMessage, wallDate } from '@/features/team/attendance/attendanceTime';
import { CompOffCards } from '@/features/team/attendance/CompOffCards';
import { CompOffReviewCards } from '@/features/team/attendance/CompOffReviewCards';
import { FixTimesSheet, type FixTarget } from '@/features/team/attendance/FixTimesSheet';
import { MismatchCards } from '@/features/team/attendance/MismatchCards';
import { mismatchDayLabel, mismatchKey, sortMismatches } from '@/features/team/attendance/mismatchCards';
import { attendanceService, type AttendanceMismatch, type AttendanceSession, type FixRequest } from '@/services/attendanceService';
import { compOffService, type CompOffCandidate, type CompOffReview } from '@/services/compOffService';
import { ASK_AN_ADMIN, ApprovalGroup, ApprovalRow, type ApprovalPerson } from './ApprovalRow';

const personKey = (kind: 'therapist' | 'staff' | null, id: string | null) => (kind && id ? `${kind === 'therapist' ? 't' : 's'}:${id}` : '');
const announce = () => window.dispatchEvent(new Event(LEAVE_CHANGED_EVENT));

/**
 * The attendance part of Approvals. "Clock times": fix requests, sessions that closed by themselves, and visits that don't
 * match the clock-ins. "Comp-off": days off worked, and credits whose day was changed after approval. A manager's own
 * items are disabled ("Ask an admin"), as the server refuses them.
 */
export function AttendanceApprovals({ clinic, people, onCount }: { clinic: Clinic; people: readonly LeavePerson[]; onCount: (n: number | 'failed') => void }) {
  const { isAdmin } = usePermissions();
  const { session: auth } = useSession();
  const zone = clinicTimezone(clinic);
  const [requests, setRequests] = useState<FixRequest[] | null>(null);
  const [checks, setChecks] = useState<AttendanceSession[]>([]);
  const [mismatches, setMismatches] = useState<AttendanceMismatch[]>([]);
  const [mismatchFailed, setMismatchFailed] = useState(false);
  const [compOff, setCompOff] = useState<CompOffCandidate[]>([]);
  const [compOffFailed, setCompOffFailed] = useState(false);
  const [compReview, setCompReview] = useState<CompOffReview[]>([]);
  /** The closed-by-itself list or the credits to review could not be read (they have no line of their own). */
  const [partFailed, setPartFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [fix, setFix] = useState<FixTarget | null>(null);
  const [leaveFor, setLeaveFor] = useState<{ personKey: string; date: string } | null>(null);
  const [declining, setDeclining] = useState<FixRequest | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const alive = useRef(true);
  const seq = useRef(0);
  const dismissed = useRef(new Set<string>());
  const compOffDecided = useRef(new Set<string>());
  const reviewed = useRef(new Set<string>());

  const load = useCallback(async () => {
    // Each part loads on its own, so one failure never hides the rest. Only the latest read counts, and something decided
    // here stays gone even if an older read brings it back.
    const mine = ++seq.current;
    const current = () => alive.current && mine === seq.current;
    let quietFail = false;
    const parts = [
      attendanceService
        .mismatches(clinic.id)
        .then((m) => {
          if (!current()) return;
          setMismatches(m.filter((x) => !dismissed.current.has(mismatchKey(x))));
          setMismatchFailed(false);
        })
        .catch(() => current() && setMismatchFailed(true)),
      compOffService
        .candidates(clinic.id)
        .then((c) => {
          if (!current()) return;
          setCompOff(c.filter((x) => !compOffDecided.current.has(x.sessionId)));
          setCompOffFailed(false);
        })
        .catch(() => current() && setCompOffFailed(true)),
      compOffService
        .reviewList(clinic.id)
        .then((c) => current() && setCompReview(c.filter((x) => !reviewed.current.has(x.creditId))))
        .catch(() => {
          quietFail = true;
        }),
      // The 60-day list; when it cannot be read, the last week's sessions still show theirs.
      attendanceService
        .needsCheck(clinic.id)
        .catch(async () => {
          const today = clinicToday(clinic);
          const week = await attendanceService.day(clinic.id, zonedInstant(today, -7 * 24 * 60, zone).toISOString(), zonedInstant(today, 24 * 60, zone).toISOString());
          return week.filter((s) => s.needsCheck);
        })
        .then((c) => current() && setChecks([...c].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))))
        .catch(() => {
          quietFail = true;
        }),
    ];
    let open: FixRequest[] = [];
    let failed: string | null = null;
    try {
      open = await attendanceService.requestsOpen(clinic.id);
    } catch (e) {
      failed = serverMessage(e);
    }
    await Promise.all(parts);
    if (!current()) return;
    setRequests((cur) => (failed ? (cur ?? []) : open));
    setError(failed);
    setPartFailed(quietFail);
  }, [clinic, zone]);

  useEffect(() => {
    alive.current = true;
    void load();
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    // A leave decided in the same list can settle a day here.
    window.addEventListener(LEAVE_CHANGED_EVENT, onFocus);
    return () => {
      alive.current = false;
      window.removeEventListener('focus', onFocus);
      window.removeEventListener(LEAVE_CHANGED_EVENT, onFocus);
    };
  }, [load]);

  const byKey = useMemo(() => new Map(people.map((p) => [p.key, p])), [people]);
  // Someone made inactive could not be fixed (the server refuses), so only people still on the roster show.
  const shownMismatches = sortMismatches(mismatches.filter((m) => byKey.has(`t:${m.therapistId}`)));
  const clockCount = (requests?.length ?? 0) + checks.length + shownMismatches.length;
  const compCount = compOff.length + compReview.length;
  const failed = error !== null || mismatchFailed || compOffFailed || partFailed;
  useEffect(() => {
    if (requests) onCount(failed ? 'failed' : clockCount + compCount);
  }, [requests, failed, clockCount, compCount, onCount]);

  /** A manager cannot change their own times (the server refuses; an admin can). */
  const isOwn = (key: string) => !isAdmin && Boolean(auth?.user?.id) && byKey.get(key)?.userId === auth?.user?.id;
  const personOf = (x: { kind: 'therapist' | 'staff' | null; personId: string | null; name: string }): ApprovalPerson => ({
    name: x.name,
    color: byKey.get(personKey(x.kind, x.personId))?.color,
    photoPath: byKey.get(personKey(x.kind, x.personId))?.photoPath,
    therapistId: x.kind === 'therapist' ? x.personId : null,
    staffId: x.kind === 'staff' ? x.personId : null,
  });

  async function run(id: string, action: () => Promise<void>) {
    setBusyId(id);
    setErrors((e) => ({ ...e, [id]: '' }));
    try {
      await action();
      await load();
      announce();
    } catch (e) {
      setErrors((cur) => ({ ...cur, [id]: serverMessage(e) }));
    } finally {
      if (alive.current) setBusyId(null);
    }
  }

  return (
    <>
      <ErrorNote message={error ?? (partFailed ? "Couldn't load everything here. Close and open it again." : null)} />
      {(clockCount > 0 || (mismatchFailed && mismatches.length === 0)) && (
        <ApprovalGroup title="Clock times">
          {requests && requests.length > 0 && (
            <section aria-label="Requests waiting">
              <ul>
                {requests.map((q) => {
                  const own = isOwn(personKey(q.kind, q.personId));
                  const title = own ? ASK_AN_ADMIN : undefined;
                  const asked = `${q.startedAt ? clockLabel(q.startedAt, zone) : '—'} to ${q.endedAt ? clockLabel(q.endedAt, zone) : 'still in'}`;
                  const day = q.startedAt ?? q.currentStartedAt;
                  return (
                    <ApprovalRow
                      key={q.requestId}
                      person={personOf(q)}
                      when={day ? mismatchDayLabel(wallDate(day, zone)) : undefined}
                      error={errors[q.requestId]}
                      actions={
                        <>
                          <button type="button" className={pillPrimary} disabled={own || busyId === q.requestId} title={title} onClick={() => void run(q.requestId, () => attendanceService.decide(q.requestId, true))}>
                            Accept
                          </button>
                          <button type="button" className={pillNeutral} disabled={own || busyId === q.requestId} title={title} onClick={() => setDeclining(q)}>
                            Decline
                          </button>
                          {own && <span className={cellSub}>{ASK_AN_ADMIN}</span>}
                        </>
                      }
                    >
                      <p>{q.currentStartedAt ? `Asks for ${asked}, instead of ${clockLabel(q.currentStartedAt, zone)} to ${q.currentEndedAt ? clockLabel(q.currentEndedAt, zone) : 'still in'}.` : `Asks to add ${asked}.`}</p>
                      <p>“{q.reason}”</p>
                    </ApprovalRow>
                  );
                })}
              </ul>
            </section>
          )}
          {checks.length > 0 && (
            <section aria-label="Needs a check">
              <ul>
                {checks.map((s) => {
                  const own = isOwn(personKey(s.kind, s.personId));
                  const title = own ? ASK_AN_ADMIN : undefined;
                  return (
                    <ApprovalRow
                      key={s.sessionId}
                      person={personOf(s)}
                      when={mismatchDayLabel(wallDate(s.startedAt, zone))}
                      error={errors[s.sessionId]}
                      actions={
                        <>
                          <button type="button" className={pillPrimary} disabled={own || busyId === s.sessionId} title={title} onClick={() => void run(s.sessionId, () => attendanceService.fixSession(s.sessionId, s.startedAt, s.endedAt, ''))}>
                            Confirm
                          </button>
                          <button type="button" className={pillNeutral} disabled={own} title={title} onClick={() => setFix({ mode: 'fix', session: s })}>
                            Fix times
                          </button>
                          {own && <span className={cellSub}>{ASK_AN_ADMIN}</span>}
                        </>
                      }
                    >
                      In at {clockLabel(s.startedAt, zone)}, never clocked out.{s.endedAt ? ` Closed at ${clockLabel(s.endedAt, zone)}.` : ''}
                    </ApprovalRow>
                  );
                })}
              </ul>
            </section>
          )}
          <MismatchCards
            items={shownMismatches}
            zone={zone}
            isOwn={(m) => isOwn(`t:${m.therapistId}`)}
            personOf={(m) => personOf({ kind: 'therapist', personId: m.therapistId, name: m.name })}
            onFix={(m) => {
              const found = checks.find((s) => s.sessionId === m.detail.sessionId);
              if (found) return setFix({ mode: 'fix', session: found });
              if (!m.detail.sessionId || !m.detail.startedAt) return;
              // Built from the item's own numbers: they are the session's.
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
            onRecordLeave={(m) => setLeaveFor({ personKey: `t:${m.therapistId}`, date: m.day })}
            onDismiss={async (m, note) => {
              await attendanceService.dismissMismatch(clinic.id, { kind: m.kind, therapistId: m.therapistId, day: m.day, note });
              dismissed.current.add(mismatchKey(m));
              setMismatches((cur) => cur.filter((x) => mismatchKey(x) !== mismatchKey(m)));
              announce();
            }}
          />
          {mismatchFailed && mismatches.length === 0 && <p className={cellSub}>Couldn't load checks.</p>}
        </ApprovalGroup>
      )}

      {(compCount > 0 || (compOffFailed && compOff.length === 0)) && (
        <ApprovalGroup title="Comp-off">
          <CompOffCards
            items={compOff}
            zone={zone}
            isOwn={(c) => isOwn(personKey(c.kind, c.personId))}
            personOf={personOf}
            onDecide={async (c, approve, amount, note) => {
              try {
                await compOffService.decide(c.sessionId, approve, amount, note);
              } catch (e) {
                // Someone else already decided this day: it is decided, so drop the row and read again.
                if (!(e instanceof Error) || e.message !== 'This day has already been decided.') throw e;
                void load();
              }
              compOffDecided.current.add(c.sessionId);
              setCompOff((cur) => cur.filter((x) => x.sessionId !== c.sessionId));
              announce();
            }}
          />
          {compOffFailed && compOff.length === 0 && <p className={cellSub}>Couldn't load comp-off.</p>}
          <CompOffReviewCards
            items={compReview}
            zone={zone}
            isOwn={(c) => isOwn(personKey(c.kind, c.personId))}
            personOf={personOf}
            onKeep={async (c) => {
              await compOffService.keep(c.creditId);
              reviewed.current.add(c.creditId);
              setCompReview((cur) => cur.filter((x) => x.creditId !== c.creditId));
              announce();
            }}
            onRevoke={async (c) => {
              await compOffService.revoke(c.creditId);
              reviewed.current.add(c.creditId);
              setCompReview((cur) => cur.filter((x) => x.creditId !== c.creditId));
              announce();
            }}
          />
        </ApprovalGroup>
      )}

      <FixTimesSheet open={fix !== null} clinic={clinic} target={fix} onClose={() => setFix(null)} onSaved={() => void load().then(announce)} />
      <LeaveSheet open={leaveFor !== null} clinic={clinic} people={[...people]} mode="log" initial={leaveFor} onClose={() => setLeaveFor(null)} onSaved={() => void load().then(announce)} />
      <DeclineSheet
        request={declining}
        onClose={() => setDeclining(null)}
        onDecline={async (note) => {
          if (!declining) return;
          await attendanceService.decide(declining.requestId, false, note);
          setDeclining(null);
          await load();
          announce();
        }}
      />
    </>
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
