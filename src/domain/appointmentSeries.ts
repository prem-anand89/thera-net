import { isActiveAppointmentStatus } from './appointmentStatus';
import type { Appointment } from './types';

/** Where a repeat booking's session sits in its series, and how many open sessions "Cancel this and later" would cancel.
 *  Null when the appointment isn't part of a series. Schedule and Workspace both read this. */
export function appointmentSeries(
  appointment: Appointment | null | undefined,
  all: Appointment[]
): { label: string; followingCount: number } | null {
  if (!appointment?.seriesId) return null;
  const members = all
    .filter((a) => a.seriesId === appointment.seriesId)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  return {
    label: `Session ${members.findIndex((a) => a.id === appointment.id) + 1} of ${members.length}`,
    followingCount: members.filter((a) => a.scheduledAt >= appointment.scheduledAt && isActiveAppointmentStatus(a.status)).length,
  };
}
