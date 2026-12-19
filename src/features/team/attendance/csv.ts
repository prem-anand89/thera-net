import type { AttendanceSession } from '@/services/attendanceService';
import { wallDate, wallTime } from './attendanceTime';
import type { Register } from './monthRegister';

const BOM = '\uFEFF';

/** One CSV field: a leading = + - @ tab or CR gets an apostrophe (spreadsheet formula guard), then RFC 4180 quoting. */
export function csvField(value: string | number | null | undefined): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[ \t]*[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const line = (fields: ReadonlyArray<string | number | null | undefined>) => fields.map(csvField).join(',');
const hoursText = (h: number) => (Math.round(h * 100) / 100).toString();

/** The register, one row per person and one column per day. A "*" after the code is extra work on a day off; "?" needs a check. */
export function registerCsv(register: Register): string {
  const head = ['Name', ...register.days.map((d) => d.date), 'Present days', 'Absent days', 'Leave days', 'Hours'];
  const body = register.rows.map((r) =>
    line([
      r.name,
      ...r.cells.map((c) => c.code + (c.extra && c.code ? '*' : '') + (c.check ? '?' : '')),
      r.totals.presentDays,
      r.totals.absentDays,
      r.totals.leaveDays,
      hoursText(r.totals.hours),
    ])
  );
  return [line(head), ...body].join('\r\n') + '\r\n';
}

const SOURCE: Record<string, string> = { desk_pin: 'PIN at the desk', login: 'Their phone', admin: 'Added by an admin' };

function endedText(s: AttendanceSession): string {
  if (s.endedAt === null) return 'Still in';
  if (s.needsCheck) return 'Auto-closed';
  if (s.endKind === 'handover') return 'Handed over';
  return 'Clocked out';
}

/** Sessions, one row each, with the date and times read in the clinic's zone. */
export function sessionsCsv(sessions: readonly AttendanceSession[], zone: string): string {
  const head = ['Person', 'Date', 'In', 'Out', 'Hours', 'Source', 'How it ended', 'Needs check', 'Edited'];
  const sorted = [...sessions].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.name.localeCompare(b.name));
  const body = sorted.map((s) => {
    const date = wallDate(s.startedAt, zone);
    let out = '';
    if (s.endedAt) {
      const outDate = wallDate(s.endedAt, zone);
      out = outDate === date ? wallTime(s.endedAt, zone) : `${outDate} ${wallTime(s.endedAt, zone)}`;
    }
    const hours = s.endedAt ? hoursText((Date.parse(s.endedAt) - Date.parse(s.startedAt)) / 3_600_000) : '';
    return line([s.name, date, wallTime(s.startedAt, zone), out, hours, SOURCE[s.source] ?? s.source, endedText(s), s.needsCheck ? 'Yes' : 'No', s.edited ? 'Yes' : 'No']);
  });
  return [line(head), ...body].join('\r\n') + '\r\n';
}

/** "attendance-register-2026-12.csv". */
export const registerFilename = (year: number, month: number) => `attendance-register-${year}-${String(month).padStart(2, '0')}.csv`;
export const sessionsFilename = (year: number, month: number) => `attendance-sessions-${year}-${String(month).padStart(2, '0')}.csv`;

/** Saves text as a UTF-8 file (with a BOM so Excel reads it right) through a temporary link. */
export function downloadCsv(filename: string, text: string): void {
  const blob = new Blob([BOM, text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
