import type { DepartmentHoursOverride, Therapist, WorkingHours } from './types';
import type { StaffShiftSchedule } from './clinicStaff';

/**
 * Hours as they were (`work_hours_history`). Each entry is an OLD value with the first day it no longer applied, so what
 * applied on a day is the entry with the earliest `before` after that day, and with none, the live value.
 */
export interface PastHoursValues {
  clinic: {
    bookingStartHour: number | null;
    bookingEndHour: number | null;
    operatingHours: WorkingHours | null;
    closedWeekdays: number[] | null;
    departmentHours: Partial<Record<'home' | 'ward', DepartmentHoursOverride>> | null;
  };
  therapist: { workingHours: WorkingHours | null; careLocations: Therapist['careLocations'] | null };
  staff: { shiftSchedule: StaffShiftSchedule };
  shift: { startMinute: number; endMinute: number };
}
export type HoursKind = keyof PastHoursValues;

export interface PastHoursEntry<K extends HoursKind = HoursKind> {
  kind: K;
  subjectId: string;
  value: PastHoursValues[K];
  /** YYYY-MM-DD, a clinic day. */
  before: string;
}

export interface HoursHistory {
  /** The old value that applied on `date`, or null when the live one did. */
  on: <K extends HoursKind>(kind: K, subjectId: string, date: string) => PastHoursValues[K] | null;
  /** Shift types with old times (one deleted since is only known here). */
  shiftIds: readonly string[];
}

export function hoursHistory(entries: readonly PastHoursEntry[]): HoursHistory {
  const by = new Map<string, PastHoursEntry[]>();
  for (const e of entries) {
    const key = `${e.kind}:${e.subjectId}`;
    by.set(key, [...(by.get(key) ?? []), e]);
  }
  for (const list of by.values()) list.sort((a, b) => a.before.localeCompare(b.before));
  return {
    on: (kind, subjectId, date) => (by.get(`${kind}:${subjectId}`)?.find((e) => e.before > date)?.value as never) ?? null,
    shiftIds: [...new Set(entries.filter((e) => e.kind === 'shift').map((e) => e.subjectId))],
  };
}

export const NO_HOURS_HISTORY: HoursHistory = hoursHistory([]);

/**
 * Can past days be judged for all of these people? A person says 'loading' or 'failed' while the hours of past days are not
 * known; until they are, a day would be judged by today's hours, so nothing may be counted as absent.
 */
export function pastHoursState(people: readonly { pastHours?: 'loading' | 'failed' }[]): 'ready' | 'loading' | 'failed' {
  return people.find((p) => p.pastHours)?.pastHours ?? 'ready';
}
