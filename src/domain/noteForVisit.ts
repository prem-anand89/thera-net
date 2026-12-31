import { clinicDateOf } from './clinicRegion';
import type { ConsultationNote } from './types';

/**
 * The session note written today before its visit was logged, whose treatments the visit can start with: not yet tied to
 * a visit, and from this appointment when the visit comes from one. The latest, when there are several.
 */
export function noteAwaitingVisit(
  notes: readonly ConsultationNote[],
  { day, zone, appointmentId }: { day: string; zone: string; appointmentId?: string }
): ConsultationNote | null {
  const waiting = notes.filter(
    (n) =>
      !n.visitId &&
      (n.assessmentPayload as { kind?: string } | null)?.kind === 'session' &&
      (n.appointmentId ? n.appointmentId === appointmentId : true) &&
      clinicDateOf(n.updatedAt, { timezone: zone }) === day
  );
  const mine = appointmentId ? waiting.filter((n) => n.appointmentId === appointmentId) : [];
  return (mine.length > 0 ? mine : waiting).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;
}

/** The treatments ticked in a session note, as it names them. */
export function noteTreatments(note: ConsultationNote | null): string[] {
  const treatments = (note?.assessmentPayload as { intervention?: { treatments?: unknown } } | null)?.intervention?.treatments;
  return Array.isArray(treatments) ? treatments.filter((t): t is string => typeof t === 'string') : [];
}
