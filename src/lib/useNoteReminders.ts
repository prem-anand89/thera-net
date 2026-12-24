import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { clinicTimezone, clinicToday } from '@/domain/clinicRegion';
import { firstVisitDates } from '@/domain/noteEntry';
import { noteDueVisitIds, noteRemindersOf } from '@/domain/noteReminders';
import type { Clinic, ConsultationNote, ProgressReviewCadence, UUID } from '@/domain/types';
import { repos } from '@/services';

/**
 * For a list that loads only some visits: each patient's first visit date and the visits that need a note, both worked
 * out from every visit of the clinic (any therapist, department or date filter). `noteDue` is empty while loading.
 * `notes` stays undefined for someone who cannot read them.
 */
export function useNoteReminders(
  clinic: Clinic,
  notes: readonly ConsultationNote[] | undefined,
  enabled: boolean
): { firstVisitOn: ReadonlyMap<UUID, string> | undefined; noteDue: ReadonlySet<UUID> } {
  const visits = useLiveQuery(
    () => (enabled ? repos.visits.list({ clinicId: clinic.id }) : undefined),
    [clinic.id, enabled]
  );
  const episodes = useLiveQuery(
    () => (enabled ? repos.patientModuleEnrollments.listByClinic(clinic.id, 'consultation_notes') : undefined),
    [clinic.id, enabled]
  );
  const mode = noteRemindersOf(clinic);
  const timeZone = clinicTimezone(clinic);
  const today = clinicToday(clinic);
  const firstVisitOn = useMemo(() => (visits ? firstVisitDates(visits) : undefined), [visits]);
  const noteDue = useMemo(() => {
    const cadenceOf = new Map<UUID, ProgressReviewCadence>();
    for (const e of episodes ?? []) if (e.status === 'active' && e.progressEvery) cadenceOf.set(e.patientId, e.progressEvery);
    return noteDueVisitIds({ mode, visits: visits ?? [], notes, today, timeZone, cadenceOf });
  }, [visits, episodes, notes, mode, today, timeZone]);
  return { firstVisitOn, noteDue };
}
