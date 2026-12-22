import { isActiveAppointmentStatus } from '@/domain/appointmentStatus';
import type { LeaveRequest } from '@/domain/leave';
import type { Interval } from '@/domain/schedule';
import type { Appointment } from '@/domain/types';
import { wallDate, wallTime } from '@/features/team/attendance/attendanceTime';

/**
 * Booked appointments of a therapist's leave days (active, no visit yet), earliest first. Nothing is cancelled for you.
 * The caller decides whose leave to ask about (the list passes approved leave; the calendar popover also asks about waiting).
 * A half day splits morning from afternoon at the middle of that day's shift, else 1:00 PM.
 */
export function bookedOnLeave(
  r: Pick<LeaveRequest, 'therapistId' | 'dayList'>,
  appointments: readonly Appointment[],
  zone: string,
  workingOn: ((date: string) => Interval[]) | undefined
): Appointment[] {
  if (!r.therapistId) return [];
  const parts = new Map(r.dayList.map((d) => [d.date, d.part]));
  const midpoint = (date: string) => {
    const iv = workingOn?.(date) ?? [];
    return iv.length > 0 ? (Math.min(...iv.map((i) => i.start)) + Math.max(...iv.map((i) => i.end))) / 2 : 13 * 60;
  };
  return appointments
    .filter((a) => {
      if (a.therapistId !== r.therapistId || !isActiveAppointmentStatus(a.status) || a.visitId) return false;
      // The clinic's day and time of the appointment, never the device's.
      const date = wallDate(a.scheduledAt, zone);
      const part = parts.get(date);
      if (!part) return false;
      if (part === 'full') return true;
      const [h, m] = wallTime(a.scheduledAt, zone).split(':').map(Number);
      const morning = h * 60 + m < midpoint(date);
      return part === 'am' ? morning : !morning;
    })
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
}

/** Other people already off (approved) on any day of this request, each name once, so an approver sees a clash first. */
export function alsoAwayNames(r: LeaveRequest, rows: readonly LeaveRequest[], nameOf: (r: LeaveRequest) => string): string[] {
  const mine = new Set(r.dayList.map((d) => d.date));
  const names = new Set<string>();
  for (const o of rows) {
    if (o.id === r.id || o.status !== 'approved') continue;
    if (o.dayList.some((d) => mine.has(d.date))) names.add(nameOf(o));
  }
  return [...names];
}
