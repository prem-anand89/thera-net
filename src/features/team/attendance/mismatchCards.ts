import { formatHours } from '@/features/me/myAttendanceTime';
import type { AttendanceMismatch } from '@/services/attendanceService';
import { clockLabel } from './attendanceTime';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "Sun 20 Dec" for a clinic day (YYYY-MM-DD). The day is already a clinic date, so it is never shifted by a zone. */
export function mismatchDayLabel(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return day;
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** The card's sentence, times read in the clinic's zone. */
export function mismatchSentence(m: AttendanceMismatch, zone: string): string {
  const d = m.detail;
  if (m.kind === 'visit_no_clock') return `${plural(d.visits ?? 0, 'visit', 'visits')} logged, no clock-in.`;
  if (m.kind === 'appt_outside_clock') {
    const first = d.firstAt ? ` (first at ${clockLabel(d.firstAt, zone)})` : '';
    return `${plural(d.appointments ?? 0, 'appointment', 'appointments')} attended outside clocked-in time${first}.`;
  }
  const hours = d.hours !== null ? formatHours(d.hours * 3_600_000) : d.startedAt && d.endedAt ? formatHours(Date.parse(d.endedAt) - Date.parse(d.startedAt)) : null;
  const span = d.startedAt && d.endedAt ? `${clockLabel(d.startedAt, zone)}-${clockLabel(d.endedAt, zone)}` : null;
  const inner = [hours, span && `(${span})`].filter(Boolean).join(' ');
  return `Clocked in${inner ? ` ${inner}` : ''}, no visits logged.`;
}

/** Newest day first, then by name, then by kind. */
export function sortMismatches(list: readonly AttendanceMismatch[]): AttendanceMismatch[] {
  return [...list].sort((a, b) => (a.day === b.day ? a.name.localeCompare(b.name) || a.kind.localeCompare(b.kind) : a.day < b.day ? 1 : -1));
}

export const mismatchKey = (m: Pick<AttendanceMismatch, 'kind' | 'therapistId' | 'day'>) => `${m.kind}:${m.therapistId}:${m.day}`;
