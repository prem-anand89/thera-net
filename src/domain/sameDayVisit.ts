import { clinicDateOf } from './clinicRegion';
import type { Appointment, ConsultationNote, UUID, Visit } from './types';

/** The patient's visits already logged on this date. A ward patient is often seen twice a day, so ward visits never count. */
export function visitsOnDate<V extends Pick<Visit, 'visitDate' | 'deleted' | 'location'>>(visits: readonly V[], date: string): V[] {
  return visits.filter((v) => !v.deleted && v.visitDate === date && v.location !== 'ward');
}

/** Starting this far ahead, an appointment is still "now"; a later one is another visit, and stays on the schedule. */
const EARLY_MS = 60 * 60_000;

/**
 * The appointment a visit logged without one belongs to, so that the appointment stops asking for a visit: the patient's
 * only appointment of that day with no visit yet, with the same therapist (or none chosen). Null when there is any doubt.
 */
export function appointmentForVisit(
  appointments: readonly Appointment[],
  visit: { patientId: UUID; therapistId: UUID; visitDate: string },
  { zone, now }: { zone: string; now: Date }
): Appointment | null {
  const open = appointments.filter(
    (a) =>
      a.patientId === visit.patientId &&
      !a.visitId &&
      (a.status === 'confirmed' || a.status === 'rescheduled' || a.status === 'arrived') &&
      a.location !== 'ward' &&
      clinicDateOf(a.scheduledAt, { timezone: zone }) === visit.visitDate
  );
  if (open.length !== 1) return null;
  const [only] = open;
  if (only.therapistId && only.therapistId !== visit.therapistId) return null;
  if (only.status !== 'arrived' && new Date(only.scheduledAt).getTime() > now.getTime() + EARLY_MS) return null;
  return only;
}

/**
 * The visit of today that a note started now is about: one that has no note yet, or only an open draft (`draftId`). The
 * therapist's own first. Null when every visit has its finished note: this is a new visit.
 */
export function visitForNote(
  visits: readonly Visit[],
  notes: readonly Pick<ConsultationNote, 'id' | 'visitId' | 'status'>[],
  today: string,
  therapistId: UUID | null | undefined
): { visit: Visit; draftId: UUID | null } | null {
  const open = visitsOnDate(visits, today).flatMap((visit) => {
    const own = notes.filter((n) => n.visitId === visit.id && n.status !== 'archived');
    if (own.some((n) => n.status !== 'draft')) return [];
    return [{ visit, draftId: own[0]?.id ?? null }];
  });
  return open.find((o) => o.visit.therapistId === therapistId) ?? open[0] ?? null;
}
