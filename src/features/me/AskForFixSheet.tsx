import { useEffect, useState } from 'react';
import { Field, SheetDialog, btnPrimary, btnSecondary, inputCls } from '@/components/ui';
import { useSelfAttendance } from '@/app/SelfAttendance';
import { clinicTimezone } from '@/domain/clinicRegion';
import type { Clinic } from '@/domain/types';
import type { MySession } from '@/services/myAttendanceService';
import { myAttendanceService } from '@/services/myAttendanceService';
import { clockLabel, dayLabel, instantAt, serverMessage, wallDate, wallTime } from '@/features/team/attendance/attendanceTime';

const FIVE_MIN = 5 * 60_000;
const DAY = 24 * 60 * 60_000;

/** The next calendar date (YYYY-MM-DD) after `date`. */
function nextDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/** A session to ask a fix for, or null to ask for a session that was never recorded. */
export function AskForFixSheet({
  open,
  clinic,
  session,
  now = new Date(),
  onClose,
  onSent,
}: {
  open: boolean;
  clinic: Clinic;
  session: MySession | null;
  now?: Date;
  onClose: () => void;
  onSent: () => void;
}) {
  const zone = clinicTimezone(clinic);
  const { shiftOn } = useSelfAttendance();
  const [date, setDate] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  /** Null until "Ends the next day" is ticked or unticked: then the end's date follows the recorded end and the night-shift guess below. */
  const [nextDay, setNextDay] = useState<boolean | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setReason('');
    setNextDay(null);
    if (session) {
      setDate(wallDate(session.startedAt, zone));
      setStart(wallTime(session.startedAt, zone));
      setEnd(session.endedAt ? wallTime(session.endedAt, zone) : '');
    } else {
      setDate(wallDate(now, zone));
      setStart('');
      setEnd('');
    }
    // `now` only seeds the date: a re-render must not reset what was typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, session, zone]);

  const startAt =
    session && start === wallTime(session.startedAt, zone) && date === wallDate(session.startedAt, zone)
      ? new Date(session.startedAt)
      : instantAt(date, start, zone);
  const endDate = nextDay !== null ? (nextDay ? nextDate(date) : date) : session?.endedAt ? wallDate(session.endedAt, zone) : date;
  const endAt =
    end === ''
      ? null
      : nextDay === null && session?.endedAt && end === wallTime(session.endedAt, zone)
        ? new Date(session.endedAt)
        : (() => {
            const e = instantAt(endDate, end, zone);
            // An earlier time than the start on the same day means the next day (a night shift).
            return nextDay === null && e && startAt && e <= startAt && !session?.endedAt ? new Date(e.getTime() + DAY) : e;
          })();

  const unchanged = Boolean(
    session && startAt && startAt.getTime() === Date.parse(session.startedAt) && (endAt ? endAt.getTime() === (session.endedAt ? Date.parse(session.endedAt) : NaN) : session.endedAt === null)
  );
  const problem = (() => {
    if (!startAt) return 'Choose a start time.';
    // A missing session needs to know whether that day was a working day, or it would be saved as a day off.
    if (!session && date && shiftOn(date) === undefined) return 'Still loading your schedule. Try again in a moment.';
    if (startAt.getTime() > now.getTime() + FIVE_MIN) return 'The start cannot be in the future.';
    if (!session && !endAt) return 'Choose an end time.';
    if (endAt) {
      if (endAt <= startAt) return 'The end must be after the start.';
      if (endAt.getTime() > now.getTime() + FIVE_MIN) return 'The end cannot be in the future.';
    }
    if ((endAt ?? now).getTime() - startAt.getTime() > DAY) return 'A session can be at most 24 hours.';
    if (unchanged) return 'Change the start or the end first.';
    if (reason.trim() === '') return 'Say what happened, so an admin can check.';
    return null;
  })();
  const waiting = problem === 'Say what happened, so an admin can check.' || problem === 'Change the start or the end first.';
  const shown = error ?? (problem && !waiting ? problem : null);

  async function send() {
    if (!startAt || problem) return;
    setBusy(true);
    setError(null);
    try {
      // Only for a session nobody recorded: a working day sends its shift, so it is not read as a day off.
      const shift = session ? null : (shiftOn(date) ?? null);
      await myAttendanceService.requestFix(clinic.id, {
        sessionId: session ? session.sessionId : null,
        startedAt: startAt.toISOString(),
        endedAt: endAt ? endAt.toISOString() : null,
        reason: reason.trim(),
        scheduledStart: shift?.start ?? null,
        scheduledEnd: shift?.end ?? null,
      });
      onSent();
      onClose();
    } catch (e) {
      setError(serverMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetDialog
      open={open}
      title={session ? 'Ask for a fix' : 'Add a missing session'}
      onClose={onClose}
      busy={busy}
      error={shown}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} onClick={() => void send()} disabled={busy || problem !== null}>
            {busy ? 'Sending…' : 'Send request'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {session && (
          <p className="text-sm text-[var(--muted)]">
            Recorded {dayLabel(session.startedAt, zone)}: {clockLabel(session.startedAt, zone)} to {session.endedAt ? clockLabel(session.endedAt, zone) : 'still clocked in'}
          </p>
        )}
        {!session && (
          <Field label="Date">
            <input type="date" className={inputCls} value={date} max={wallDate(now, zone)} onChange={(e) => setDate(e.target.value)} />
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start">
            <input type="time" className={inputCls} value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="End" hint={session && !session.endedAt ? 'Leave empty to stay clocked in' : undefined}>
            <input type="time" className={inputCls} value={end} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm text-[var(--ink)]">
          <input type="checkbox" checked={nextDay ?? endDate !== date} onChange={(e) => setNextDay(e.target.checked)} />
          Ends the next day (a night shift)
        </label>
        <Field label="What happened?">
          <textarea className={inputCls} rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <p className="text-xs text-[var(--muted)]">An admin will check your request. Nothing changes until they accept it.</p>
      </div>
    </SheetDialog>
  );
}
