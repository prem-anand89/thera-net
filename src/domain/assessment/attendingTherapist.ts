/**
 * Who a NEW assessment is attributed to by default (the "Attending therapist" field). A wrong default puts the wrong
 * name on the clinical record, so there is no arbitrary fallback: when nothing sensible applies the result is null and
 * the editor asks the person to choose (saving waits until they do). Pure. (Claude, 2026-11-30)
 *
 *  - A non-admin therapist is always themselves (the self-lockout rule; the field is locked for them).
 *  - An admin: the linked visit's therapist, else the appointment's therapist, else their own therapist profile, else the therapist on the patient's
 *    most recent visit, else nobody.
 * Only therapists still on the active roster are returned.
 */
import type { UUID } from '../types';

export type AttendingSource = 'self' | 'linked-visit' | 'appointment' | 'own-profile' | 'last-visit';

export interface AttendingDefault {
  therapistId: UUID;
  source: AttendingSource;
}

export function defaultAttendingTherapist(opts: {
  isAdmin: boolean;
  myTherapistId: UUID | null | undefined;
  linkedVisitTherapistId: UUID | null | undefined;
  lastVisitTherapistId: UUID | null | undefined;
  /** The therapist on the appointment the note was opened from (an arrived appointment with no visit yet). */
  appointmentTherapistId?: UUID | null;
  /** Ids of therapists still active in the clinic. */
  activeTherapistIds: readonly UUID[];
}): AttendingDefault | null {
  const active = new Set(opts.activeTherapistIds);
  if (!opts.isAdmin) return opts.myTherapistId ? { therapistId: opts.myTherapistId, source: 'self' } : null;
  if (opts.linkedVisitTherapistId && active.has(opts.linkedVisitTherapistId)) {
    return { therapistId: opts.linkedVisitTherapistId, source: 'linked-visit' };
  }
  if (opts.appointmentTherapistId && active.has(opts.appointmentTherapistId)) {
    return { therapistId: opts.appointmentTherapistId, source: 'appointment' };
  }
  if (opts.myTherapistId && active.has(opts.myTherapistId)) return { therapistId: opts.myTherapistId, source: 'own-profile' };
  if (opts.lastVisitTherapistId && active.has(opts.lastVisitTherapistId)) {
    return { therapistId: opts.lastVisitTherapistId, source: 'last-visit' };
  }
  return null;
}

/** Why the field has this value, for the hint under it ("From the visit you opened this from"). */
export function attendingSourceLabel(source: AttendingSource | null): string {
  switch (source) {
    case 'linked-visit':
      return "From the visit this note is for";
    case 'appointment':
      return 'From the appointment';
    case 'own-profile':
      return 'You';
    case 'last-visit':
      return "From the patient's most recent visit";
    default:
      return '';
  }
}
