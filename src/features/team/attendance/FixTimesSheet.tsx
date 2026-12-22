import { useEffect, useMemo, useState } from 'react';
import { Field, SheetDialog, btnPrimary, btnSecondary, inputCls } from '@/components/ui';
import { clinicTimezone } from '@/domain/clinicRegion';
import { shiftTimesForDate } from '@/domain/shiftTimes';
import type { Clinic } from '@/domain/types';
import type { LeavePerson } from '@/features/leave/useLeavePeople';
import { attendanceService, type AttendanceSession, type SessionEdit } from '@/services/attendanceService';
import type { DeskWho } from '@/services/deskService';
import { clockLabel, dayLabel, instantAt, serverMessage, wallDate, wallTime } from './attendanceTime';

const FIVE_MIN = 5 * 60_000;
const DAY = 24 * 60 * 60_000;

/** The next calendar date (YYYY-MM-DD) after `date`. */
function nextDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/** What the sheet edits: a recorded session, or a session nobody recorded (for a person). */
export type FixTarget =
  | { mode: 'fix'; session: AttendanceSession }
  | { mode: 'add'; name: string; who: DeskWho; person: LeavePerson | null; /** The clinic day to start on (default: today). */ day?: string };

/** "Fixed by Ann: 9:00 AM to 9:30 AM, forgot to clock out". */
export function editLine(e: SessionEdit, zone: string): string {
  const verb = { fix: 'Fixed', confirm: 'Confirmed', add: 'Added', request: 'Fixed on request', undo: 'Undid clock out' }[e.kind] ?? 'Changed';
  const times =
    e.newStartedAt && e.kind !== 'undo' ? `: ${clockLabel(e.newStartedAt, zone)} to ${e.newEndedAt ? clockLabel(e.newEndedAt, zone) : 'still in'}` : '';
  return `${verb} by ${e.editedByName ?? 'someone'}${times}${e.reason ? `, ${e.reason}` : ''}`;
}

/**
 * Fix a session's start and end (or add one nobody recorded). Times are typed in the clinic's zone, never the device's.
 * The checks mirror the server so a mistake shows as you type; the server still has the last word and its message is
 * shown as it came. Nothing changed = a confirm, which needs no reason.
 */
export function FixTimesSheet({
  open,
  clinic,
  target,
  now = new Date(),
  onClose,
  onSaved,
}: {
  open: boolean;
  clinic: Clinic;
  target: FixTarget | null;
  now?: Date;
  onClose: () => void;
  onSaved: () => void;
}) {
  const zone = clinicTimezone(clinic);
  const session = target?.mode === 'fix' ? target.session : null;
  const [date, setDate] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  /** Null until the person ticks or unticks "Ends the next day": then the end's date follows the recorded end and the night-shift guess below. */
  const [nextDay, setNextDay] = useState<boolean | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [edits, setEdits] = useState<SessionEdit[]>([]);

  // Each time the sheet opens, start from what was recorded (or today for a new session).
  useEffect(() => {
    if (!open || !target) return;
    setError(null);
    setReason('');
    setEdits([]);
    setNextDay(null);
    if (target.mode === 'fix') {
      setDate(wallDate(target.session.startedAt, zone));
      setStart(wallTime(target.session.startedAt, zone));
      setEnd(target.session.endedAt ? wallTime(target.session.endedAt, zone) : '');
    } else {
      setDate(target.day ?? wallDate(now, zone));
      setStart('');
      setEnd('');
    }
    // `now` only seeds the date: a re-render must not reset what was typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, target, zone]);

  useEffect(() => {
    if (!open || !session?.edited) return;
    let live = true;
    attendanceService
      .sessionEdits(session.sessionId)
      .then((rows) => live && setEdits(rows))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [open, session?.sessionId, session?.edited]);

  // The end's date follows the recorded end (a night shift ends the next day); a new or open session ends on the start's day.
  const endDate = useMemo(() => {
    if (nextDay !== null) return nextDay ? nextDate(date) : date;
    if (session?.endedAt) return wallDate(session.endedAt, zone);
    return date;
  }, [nextDay, session?.endedAt, date, zone]);

  const startAt = session && start === wallTime(session.startedAt, zone) && date === wallDate(session.startedAt, zone) ? new Date(session.startedAt) : instantAt(date, start, zone);
  const endAt =
    end === ''
      ? null
      : nextDay === null && session?.endedAt && end === wallTime(session.endedAt, zone)
        ? new Date(session.endedAt)
        : (() => {
            const e = instantAt(endDate, end, zone);
            // Typing an earlier time than the start on the same day means the next day (a night shift).
            return nextDay === null && e && startAt && e <= startAt && !session?.endedAt ? new Date(e.getTime() + DAY) : e;
          })();

  const unchanged = Boolean(session && startAt && startAt.getTime() === Date.parse(session.startedAt) && (endAt ? endAt.getTime() === (session.endedAt ? Date.parse(session.endedAt) : NaN) : session.endedAt === null));
  const problem = (() => {
    if (!startAt) return 'Choose a start time.';
    if (startAt.getTime() > now.getTime() + FIVE_MIN) return 'The start cannot be in the future.';
    if (target?.mode === 'add' && !endAt) return 'Choose an end time.';
    if (endAt) {
      if (endAt <= startAt) return 'The end must be after the start.';
      if (endAt.getTime() > now.getTime() + FIVE_MIN) return 'The end cannot be in the future.';
    }
    if ((endAt ?? now).getTime() - startAt.getTime() > DAY) return 'A session can be at most 24 hours.';
    if (!unchanged && reason.trim() === '') return 'Give a reason for the change.';
    return null;
  })();
  // A blank reason is not an error to show before they have typed anything: the Save button just waits.
  const shown = error ?? (problem && problem !== 'Give a reason for the change.' ? problem : null);

  async function save() {
    if (!target || !startAt || problem) return;
    setBusy(true);
    setError(null);
    try {
      if (target.mode === 'fix') {
        await attendanceService.fixSession(target.session.sessionId, startAt.toISOString(), endAt ? endAt.toISOString() : null, reason.trim());
      } else {
        const shift = target.person ? shiftTimesForDate(target.person, clinic, date) : { start: null, end: null };
        await attendanceService.addSession(clinic.id, target.who, startAt.toISOString(), (endAt as Date).toISOString(), reason.trim(), shift);
      }
      onSaved();
      onClose();
    } catch (e) {
      setError(serverMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const title = target?.mode === 'add' ? `Add a missing session for ${target.name}` : target ? `Fix times for ${target.session.name}` : 'Fix times';
  return (
    <SheetDialog
      open={open}
      title={title}
      onClose={onClose}
      busy={busy}
      error={shown}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} onClick={() => void save()} disabled={busy || problem !== null}>
            {busy ? 'Saving…' : target?.mode === 'add' ? 'Add session' : unchanged ? 'Confirm times' : 'Save'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {session && (
          <p className="text-sm text-[var(--muted)]">
            Recorded {dayLabel(session.startedAt, zone)}: {clockLabel(session.startedAt, zone)} to {session.endedAt ? clockLabel(session.endedAt, zone) : 'still clocked in'}
            {session.needsCheck ? ' (closed automatically, please check)' : ''}
          </p>
        )}
        {target?.mode === 'add' && (
          <Field label="Date">
            <input type="date" className={inputCls} value={date} max={wallDate(now, zone)} onChange={(e) => setDate(e.target.value)} />
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start">
            <input type="time" className={inputCls} value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="End" hint={session && !session.endedAt ? 'Leave empty to keep them clocked in' : undefined}>
            <input type="time" className={inputCls} value={end} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm text-[var(--ink)]">
          <input type="checkbox" checked={nextDay ?? endDate !== date} onChange={(e) => setNextDay(e.target.checked)} />
          Ends the next day (a night shift)
        </label>
        <Field label="Why are you changing it?" hint={unchanged ? 'Not needed to confirm the recorded times' : undefined}>
          <textarea className={inputCls} rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {edits.length > 0 && (
          <div>
            <p className="mb-1 text-label font-medium text-[var(--muted)]">Changes so far</p>
            <ul className="space-y-1 text-sm text-[var(--ink)]">
              {edits.map((e, i) => (
                <li key={`${e.editedAt}-${i}`}>{editLine(e, zone)}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </SheetDialog>
  );
}
