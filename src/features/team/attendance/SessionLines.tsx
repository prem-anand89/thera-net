import { SheetDialog, btnSecondary, cellSub, pillSmNeutral } from '@/components/ui';
import { formatHours } from '@/features/me/myAttendanceTime';
import type { AttendanceSession } from '@/services/attendanceService';
import { clockLabel, dayLabel, wallDate } from './attendanceTime';
import type { RegisterRow } from './monthRegister';
import { monthList } from './registerView';

/** One clock-in and clock-out, its length, and Fix times. `own`: a manager cannot fix their own times. */
export function SessionLine({ session: s, zone, own, day, onFix }: { session: AttendanceSession; zone: string; own: boolean; /** The day it is listed under. */ day: string; onFix: (s: AttendanceSession) => void }) {
  const began = wallDate(s.startedAt, zone);
  const ended = s.endedAt ? wallDate(s.endedAt, zone) : null;
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0 text-sm text-[var(--ink)]">
        <p>
          {clockLabel(s.startedAt, zone)}
          {began !== day && `, ${dayLabel(s.startedAt, zone)}`} to {s.endedAt ? clockLabel(s.endedAt, zone) : 'still in'}
          {s.endedAt && ended !== day && `, ${dayLabel(s.endedAt, zone)}`}
          {s.endedAt && <span className="text-[var(--muted)]"> · <span className="whitespace-nowrap">{formatHours(Date.parse(s.endedAt) - Date.parse(s.startedAt))}</span></span>}
        </p>
        {s.needsCheck && <p className="text-xs font-medium text-[var(--amber-strong)]">Auto-closed, please check</p>}
        {s.offDay && <p className={cellSub}>Day off, extra</p>}
      </div>
      <button type="button" className={`${pillSmNeutral} shrink-0`} disabled={own} title={own ? 'Ask an admin' : undefined} onClick={() => onFix(s)}>
        Fix times
      </button>
    </div>
  );
}

/** Everything one person clocked in the month on screen, latest first, with their absences and leave between. */
export function PersonMonthSheet({
  row,
  month,
  summary,
  zone,
  own,
  leaveWord,
  onFix,
  onClose,
}: {
  row: RegisterRow | null;
  month: string;
  summary: React.ReactNode;
  zone: string;
  own: boolean;
  /** "Casual leave" for a day of leave. */
  leaveWord: (date: string) => string;
  onFix: (s: AttendanceSession) => void;
  onClose: () => void;
}) {
  const list = row ? monthList(row) : [];
  return (
    <SheetDialog
      open={row !== null}
      title={row ? `${row.name}, ${month}` : 'Month'}
      onClose={onClose}
      footer={
        <button type="button" className={btnSecondary} onClick={onClose}>
          Close
        </button>
      }
    >
      {row && (
        <>
          <p className="pb-2 text-sm text-[var(--muted)]">{summary}</p>
          {list.length === 0 && <p className="text-sm text-[var(--muted)]">Nothing recorded this month.</p>}
          <ul className="divide-y divide-[var(--border)]">
            {list.map(({ cell, sessions }) => (
              <li key={cell.date} className="grid grid-cols-[3.75rem_minmax(0,1fr)] gap-x-3 py-2.5">
                <span className="text-sm font-medium text-[var(--ink)]">
                  {dayLabel(`${cell.date}T12:00:00Z`, 'UTC')}
                  <span className="block text-xs font-normal text-[var(--muted)]">{new Date(`${cell.date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })}</span>
                </span>
                <div className="space-y-2">
                  {sessions.map((s) => (
                    <SessionLine key={s.sessionId} session={s} zone={zone} own={own} day={cell.date} onFix={onFix} />
                  ))}
                  {cell.code === 'A' && <p className="text-sm font-medium text-[var(--rust)]">Absent, no leave</p>}
                  {(cell.code === 'L' || cell.code === '½L') && <p className="text-sm text-[var(--muted)]">{leaveWord(cell.date)}</p>}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </SheetDialog>
  );
}
