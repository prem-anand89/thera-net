import { closedForPerson, leaveLookup } from '@/domain/leave';
import type { HoursHistory } from '@/domain/hoursHistory';
import { workingIntervals, type Interval } from '@/domain/schedule';
import type { Clinic, Therapist } from '@/domain/types';
import { treatedTherapists } from '@/domain/visitLines';
import type { Repos } from '@/repositories/types';

/** The time a therapist was there to work on a date: [] on a day off, a closed day, full leave, or before / after their time here. */
export type WorkingOn = (date: string) => Interval[];
export type UtilisationPerson = Pick<Therapist, 'id' | 'workingHours' | 'careLocations' | 'joinedDate' | 'active'>;

/**
 * The hours utilisation divides by, for each person: their shift hours as they were on that day (`history`), less approved
 * leave and the closed days of the department(s) they work in. Their time here starts on the joining date, else on their
 * first logged visit, and for someone who has left it ends with their last one.
 */
export async function loadUtilisationDays(
  clinic: Clinic,
  people: readonly UtilisationPerson[],
  history: HoursHistory,
  repos: Pick<Repos, 'visits' | 'visitItems' | 'therapistLeaveDays' | 'clinicClosedDates'>
): Promise<Map<string, WorkingOn>> {
  const [visits, items, leaveDays, closedDates] = await Promise.all([
    repos.visits.list({ clinicId: clinic.id }),
    repos.visitItems.listByClinic(clinic.id, { from: '0001-01-01', to: '9999-12-31' }),
    repos.therapistLeaveDays.listByClinic(clinic.id),
    repos.clinicClosedDates.listByClinic(clinic.id),
  ]);
  const onLeave = leaveLookup(leaveDays.map((d) => ({ therapistId: d.therapistId, date: d.leaveDate, part: d.halfDay })));

  const itemsByVisit = new Map<string, typeof items>();
  for (const i of items) itemsByVisit.set(i.visitId, [...(itemsByVisit.get(i.visitId) ?? []), i]);
  const seen = new Map<string, { first: string; last: string }>();
  for (const v of visits) {
    const there = treatedTherapists(itemsByVisit.get(v.id) ?? [], v.therapistId);
    if (v.sharedTherapistId) there.add(v.sharedTherapistId);
    for (const id of there) {
      const s = seen.get(id);
      if (!s) seen.set(id, { first: v.visitDate, last: v.visitDate });
      else {
        if (v.visitDate < s.first) s.first = v.visitDate;
        if (v.visitDate > s.last) s.last = v.visitDate;
      }
    }
  }

  return new Map(
    people.map((p) => {
      const start = p.joinedDate ?? seen.get(p.id)?.first;
      const end = p.active === false ? seen.get(p.id)?.last : undefined;
      const workingOn: WorkingOn = (date) => {
        if (!start || date < start || (p.active === false && (!end || date > end))) return [];
        const was = history.on('therapist', p.id, date);
        const clinicThen = { ...clinic, ...history.on('clinic', clinic.id, date) } as Clinic;
        if (closedForPerson(clinicThen, (was ?? p).careLocations, date, closedDates)) return [];
        // Hours set for the first time say nothing about the days before, so they are the best guess for those too.
        const hours = was?.workingHours ?? p.workingHours;
        if (!hours) return [];
        return workingIntervals(hours, date, { startHour: 0, endHour: 0 }, onLeave(p.id, date));
      };
      return [p.id, workingOn];
    })
  );
}
