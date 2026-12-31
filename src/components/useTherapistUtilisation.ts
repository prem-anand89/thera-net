import { useLiveQuery } from 'dexie-react-hooks';
import { repos } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { monthDateRange, type FyMonth } from '@/domain/fiscalYear';
import { minutesOfDay, toLocalDateStr } from '@/domain/schedule';
import { therapistUtilisation, type Utilisation } from '@/domain/utilisation';
import { loadUtilisationVisits } from '@/services/utilisationVisits';
import { loadUtilisationDays, type UtilisationPerson } from '@/services/utilisationDays';
import { usePastHours } from './usePastHours';

/** Per-therapist utilisation for one month, keyed by therapist id. Undefined while loading, when disabled, or for a month that hasn't started. */
export function useTherapistUtilisation(
  month: FyMonth | undefined,
  therapists: UtilisationPerson[] | undefined,
  enabled: boolean
): Map<string, Utilisation> | undefined {
  const clinic = useClinic();
  // Offline, or until they are read, past days go by today's hours.
  const { history } = usePastHours(clinic.id, enabled, JSON.stringify([clinic.closedWeekdays, therapists?.map((t) => [t.id, t.workingHours, t.careLocations])]));
  return useLiveQuery(
    async () => {
      if (!enabled || !month || !therapists?.length) return undefined;
      const { from, to } = monthDateRange(month);
      const now = new Date();
      const today = toLocalDateStr(now);
      if (from > today) return undefined;
      const asOf = today <= to ? { date: today, minutes: minutesOfDay(now.toISOString()) } : undefined;
      const [visits, days] = await Promise.all([
        repos.visits.list({ clinicId: clinic.id, from, to }),
        loadUtilisationDays(clinic, therapists, history, repos),
      ]);
      const slotMinutes = clinic.slotDurationMinutes || 30;
      const inMonth = await loadUtilisationVisits(
        clinic.id,
        visits,
        { from, to },
        slotMinutes,
        repos
      );
      const clinicHours = {
        startHour: clinic.bookingStartHour ?? 9,
        endHour: clinic.bookingEndHour ?? 17,
        operating: clinic.operatingHours ?? null,
      };
      return new Map(
        therapists.map((t) => [
          t.id,
          therapistUtilisation({
            visits: inMonth,
            therapistId: t.id,
            workingHours: t.workingHours,
            from,
            to,
            clinicHours,
            closedDates: [],
            workingOn: days.get(t.id),
            slotMinutes,
            asOf,
          }),
        ])
      );
    },
    [
      clinic,
      history,
      enabled,
      month?.year,
      month?.month,
      therapists,
    ]
  );
}
