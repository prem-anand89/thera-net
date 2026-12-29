import type { Appointment, Clinic, WorkingHours } from '@/domain/types';
import { departmentHours } from '@/domain/departmentHours';
import { toLocalDateStr } from '@/domain/schedule';
import { appointmentsOutsideHours } from '@/features/schedule/hoursConflicts';

/** Upcoming bookings of a therapist that a change of hours leaves outside them. One that is outside already is not this change's doing. */
export function bookingsLeftOutside(input: { therapistId: string; before: WorkingHours | null; after: WorkingHours | null; appointments: Appointment[]; clinic: Clinic }): Appointment[] {
  const { therapistId, before, after, appointments, clinic } = input;
  const outside = (hours: WorkingHours | null) =>
    appointmentsOutsideHours({
      appointments,
      therapistId,
      hours,
      clinicHours: departmentHours(clinic, 'clinic').clinicHours,
      slotMinutes: clinic.slotDurationMinutes || 30,
      todayIso: toLocalDateStr(new Date()),
    });
  const already = new Set(outside(before).map((a) => a.id));
  return outside(after)
    .filter((a) => !already.has(a.id))
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
}

/** "3 upcoming appointments fall outside these hours. They stay booked; you can move them on the Schedule." */
export function bookingsText(count: number): string {
  return count === 1
    ? '1 upcoming appointment falls outside these hours. It stays booked; you can move it on the Schedule.'
    : `${count} upcoming appointments fall outside these hours. They stay booked; you can move them on the Schedule.`;
}
