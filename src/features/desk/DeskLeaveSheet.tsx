import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { SheetDialog, btnSecondary, pillSmAccent, pillSmNeutral, pillSmPrimary } from '@/components/ui';
import { clinicCountryCode, clinicToday } from '@/domain/clinicRegion';
import { departmentHours } from '@/domain/departmentHours';
import { closedForPerson, leaveDaysFor, staffWorkingOn, type LeavePart, type LeaveType } from '@/domain/leave';
import type { StaffShiftSchedule } from '@/domain/clinicStaff';
import { LeaveForm } from '@/features/leave/LeaveForm';
import { useLeavePeople } from '@/features/leave/useLeavePeople';
import { toFriendlyMessage } from '@/lib/errors';
import { repos } from '@/services';
import { DeskError, deskService } from '@/services/deskService';
import { leaveService } from '@/services/leaveService';
import { firstName } from './deskTime';
import { PinKeypad } from './PinKeypad';

type Who = { kind: 'therapist' | 'staff'; id: string; name: string };

const OFFLINE = 'Asking for leave needs a connection.';

/**
 * "Ask for leave for…" at the shared desk: pick someone without a login, fill in the leave, then that person's own PIN
 * sends it. The request always waits for an admin or manager. Needs a connection.
 */
export function DeskLeaveSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const clinic = useClinic();
  const india = clinicCountryCode(clinic) === '+91';
  const today = clinicToday(clinic);
  const therapistPeople = useLeavePeople(clinic, false);
  const templates = useLiveQuery(() => repos.shiftTemplates.list(clinic.id, true), [clinic.id]);
  const closedDates = useLiveQuery(() => repos.clinicClosedDates.listByClinic(clinic.id), [clinic.id]);

  const [people, setPeople] = useState<Who[] | null>(null);
  const [schedules, setSchedules] = useState<Record<string, unknown>>({});
  const [who, setWho] = useState<Who | null>(null);
  const [type, setType] = useState<LeaveType>('casual');
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [part, setPart] = useState<LeavePart>('full');
  const [reason, setReason] = useState('');
  const [digits, setDigits] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const inFlight = useRef(false);

  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const [schedState, setSchedState] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const [schedTry, setSchedTry] = useState(0);
  const offline = !online;

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  useEffect(() => {
    if (!open) {
      setDigits('');
      return;
    }
    setWho(null);
    setType('casual');
    setStart(today);
    setEnd(today);
    setPart('full');
    setReason('');
    setDigits('');
    setSent(false);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset on open only
  }, [open, clinic.id]);

  useEffect(() => {
    if (!open) return;
    setPeople(null);
    if (!online) {
      setPeople([]);
      return;
    }
    let cancelled = false;
    leaveService
      .deskPeople(clinic.id)
      .then((rows) => {
        if (!cancelled) setPeople(rows);
      })
      .catch((e) => {
        if (!cancelled) {
          setPeople([]);
          setError(toFriendlyMessage(e));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, clinic.id, online]);

  // A staff member's own shifts decide which days count; days stay empty until this has loaded.
  useEffect(() => {
    if (!open || !online) return;
    setSchedState('loading');
    let cancelled = false;
    deskService
      .people(clinic.id)
      .then((rows) => {
        if (cancelled) return;
        setSchedules(Object.fromEntries(rows.map((r) => [`${r.kind}:${r.id}`, r.shiftSchedule])));
        setSchedState('loaded');
      })
      .catch(() => {
        if (!cancelled) setSchedState('failed');
      });
    return () => {
      cancelled = true;
    };
  }, [open, clinic.id, online, schedTry]);

  const staffWait = who?.kind === 'staff' && schedState !== 'loaded';

  const workingOn = useMemo(() => {
    if (!who) return null;
    if (who.kind === 'staff' && schedState !== 'loaded') return null;
    if (who.kind === 'therapist') {
      const lp = therapistPeople?.find((x) => x.therapistId === who.id);
      return lp ? { workingOn: lp.workingOn, closedOn: lp.closedOn } : null;
    }
    if (!templates || !closedDates) return null;
    const opHours = departmentHours(clinic, 'clinic').clinicHours;
    const schedule = (schedules[`staff:${who.id}`] ?? null) as StaffShiftSchedule | null;
    return {
      workingOn: (date: string) => staffWorkingOn(schedule, templates, date, opHours),
      closedOn: (date: string) => closedForPerson(clinic, ['clinic'], date, closedDates),
    };
  }, [who, schedState, therapistPeople, templates, closedDates, schedules, clinic]);

  const days = useMemo(
    () => (workingOn && start && end && end >= start ? leaveDaysFor({ start, end, part, workingOn: workingOn.workingOn, closedOn: workingOn.closedOn }) : []),
    [workingOn, start, end, part]
  );

  function cancel() {
    setDigits('');
    onClose();
  }

  /** One submit at a time: the flag is set synchronously, so the ✓ key and the 4th-digit auto-submit cannot both fire. */
  async function submit(pin: string) {
    if (inFlight.current || busy) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setError(OFFLINE);
      setDigits('');
      return;
    }
    if (staffWait) {
      setDigits('');
      return;
    }
    if (!who) {
      setError('Choose who the leave is for.');
      setDigits('');
      return;
    }
    if (!start || !end || end < start) {
      setError('The last day cannot be before the first day.');
      setDigits('');
      return;
    }
    if (days.length === 0) {
      setError('None of those days is a working day for them, so there is nothing to take leave on.');
      setDigits('');
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await leaveService.requestFor(clinic.id, who.kind === 'therapist' ? { therapistId: who.id } : { staffId: who.id }, pin, { type, start, end, days, reason });
      setDigits('');
      setSent(true);
    } catch (e) {
      setError(e instanceof DeskError ? e.message : toFriendlyMessage(e));
      setDigits('');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <SheetDialog
      open={open}
      title="Ask for leave"
      onClose={cancel}
      busy={busy}
      error={offline ? OFFLINE : error}
      footer={
        sent ? (
          <button type="button" className={pillSmPrimary} onClick={cancel}>
            Done
          </button>
        ) : (
          <button type="button" className={btnSecondary} onClick={cancel} disabled={busy}>
            Cancel
          </button>
        )
      }
    >
      {sent ? (
        <p role="status" className="py-2 text-sm text-[var(--ink)]">
          Sent. An admin or manager will decide.
        </p>
      ) : (
        !offline && (
          <div className="space-y-3">
            <div>
              <p className="mb-1.5 text-sm font-medium text-[var(--ink)]">For:</p>
              <div className="flex flex-wrap gap-2">
                {people === null && <p className="text-sm text-[var(--muted)]">Loading…</p>}
                {people !== null && people.length === 0 && <p className="text-sm text-[var(--muted)]">No one to show yet.</p>}
                {(people ?? []).map((p) => (
                  <button
                    key={`${p.kind}:${p.id}`}
                    type="button"
                    aria-pressed={who?.kind === p.kind && who.id === p.id}
                    className={who?.kind === p.kind && who.id === p.id ? pillSmAccent : pillSmNeutral}
                    onClick={() => {
                      setWho(p);
                      setDigits('');
                      setError(null);
                    }}
                    disabled={busy}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </div>
            <LeaveForm
              india={india}
              type={type}
              onType={setType}
              start={start}
              end={end}
              onStart={(v) => {
                setStart(v);
                if (end < v) setEnd(v);
              }}
              onEnd={setEnd}
              part={part}
              onPart={setPart}
              reason={reason}
              onReason={setReason}
              days={days}
            />
            {who && (
              <div className="flex flex-col items-center gap-3 border-t border-[var(--border)] pt-3">
                {who.kind === 'staff' && schedState === 'failed' && (
                  <div className="flex flex-col items-center gap-2">
                    <p className="text-sm text-[var(--rust)]">Couldn't load their shifts. Try again.</p>
                    <button type="button" className={pillSmAccent} onClick={() => setSchedTry((n) => n + 1)}>
                      Try again
                    </button>
                  </div>
                )}
                <p className="text-sm text-[var(--muted)]">{`Enter ${firstName(who.name)}'s PIN to send it`}</p>
                <PinKeypad length={4} value={digits} onChange={setDigits} onComplete={(pin) => void submit(pin)} disabled={busy || staffWait} />
              </div>
            )}
          </div>
        )
      )}
    </SheetDialog>
  );
}
