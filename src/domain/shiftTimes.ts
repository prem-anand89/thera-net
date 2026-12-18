import { clinicTimezone, clinicToday } from './clinicRegion';
import type { Clinic } from './types';
import type { LeavePerson } from '@/features/leave/useLeavePeople';

/** The zone's offset from UTC, in minutes, at an instant. */
function zoneOffsetMin(zone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60000);
}

/** The instant at which the wall clock in `zone` reads `date` (YYYY-MM-DD) + `minutes` after midnight. */
export function zonedInstant(date: string, minutes: number, zone: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const naive = Date.UTC(y, m - 1, d, 0, minutes);
  let guess = naive - zoneOffsetMin(zone, new Date(naive)) * 60000;
  guess = naive - zoneOffsetMin(zone, new Date(guess)) * 60000;
  return new Date(guess);
}

/**
 * Today's first start and last end for a person, as ISO instants, with "today" and the wall-clock times both read in
 * the clinic's own zone (never the device's). Both null when the person is off or the clinic is closed today.
 */
export function shiftTimesToday(person: LeavePerson, clinic: Clinic, now: Date): { start: string | null; end: string | null } {
  const zone = clinicTimezone(clinic);
  const today = clinicToday(clinic, now);
  if (person.closedOn(today)) return { start: null, end: null };
  const intervals = person.workingOn(today);
  if (intervals.length === 0) return { start: null, end: null };
  const first = Math.min(...intervals.map((i) => i.start));
  const last = Math.max(...intervals.map((i) => i.end));
  return { start: zonedInstant(today, first, zone).toISOString(), end: zonedInstant(today, last, zone).toISOString() };
}

/** The same as {@link shiftTimesToday} for any date (YYYY-MM-DD), read in the clinic's zone. */
export function shiftTimesForDate(person: LeavePerson, clinic: Clinic, date: string): { start: string | null; end: string | null } {
  if (person.closedOn(date)) return { start: null, end: null };
  const intervals = person.workingOn(date);
  if (intervals.length === 0) return { start: null, end: null };
  const zone = clinicTimezone(clinic);
  const first = Math.min(...intervals.map((i) => i.start));
  const last = Math.max(...intervals.map((i) => i.end));
  return { start: zonedInstant(date, first, zone).toISOString(), end: zonedInstant(date, last, zone).toISOString() };
}
