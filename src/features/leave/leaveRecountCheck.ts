import { repos } from '@/services';
import { leaveService } from '@/services/leaveService';
import { clinicToday } from '@/domain/clinicRegion';
import { closedForPerson } from '@/domain/leave';
import { staleLeave, type StaleLeave } from '@/domain/leaveCalendar';
import type { Interval } from '@/domain/schedule';
import type { Clinic, Therapist } from '@/domain/types';

/** A person whose hours were just saved, with the NEW hours (worked out on the device: the synced copy arrives later). */
export interface HoursChange {
  /** `t:<therapist id>` or `s:<support-staff id>`, as in useLeavePeople. */
  key: string;
  name: string;
  userId: string | null;
  careLocations: Therapist['careLocations'];
  workingOn: (date: string) => Interval[];
}

const WAIT_MS = 5000;

/**
 * Waiting or approved leave of these people that their new hours no longer match. The hours are already saved by now,
 * so this never throws and never holds the screen for long: offline, refused or slow reads as nothing to recount (the
 * Leave tab still flags it). `ownUserId` leaves out that login's own leave (a manager cannot change theirs).
 */
export async function leaveToRecount(clinic: Clinic, changes: readonly HoursChange[], ownUserId: string | null): Promise<StaleLeave[]> {
  const mine = changes.filter((c) => !ownUserId || c.userId !== ownUserId);
  if (mine.length === 0) return [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const read = Promise.all([leaveService.list(clinic.id), repos.clinicClosedDates.listByClinic(clinic.id)]);
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), WAIT_MS);
    });
    const got = await Promise.race([read, late]);
    if (!got) return [];
    const [rows, closedDates] = got;
    const people = mine.map((c) => ({ key: c.key, workingOn: c.workingOn, closedOn: (date: string) => closedForPerson(clinic, c.careLocations, date, closedDates) }));
    return staleLeave(rows, people, clinicToday(clinic));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
