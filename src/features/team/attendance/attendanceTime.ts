import { zonedInstant } from '@/domain/shiftTimes';
import { toFriendlyMessage } from '@/lib/errors';

/** The date (YYYY-MM-DD) an instant falls on in the clinic's zone. */
export function wallDate(iso: string | Date, zone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

/** The 24-hour wall-clock time (HH:mm) of an instant in the clinic's zone, for a time input. */
export function wallTime(iso: string | Date, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('hour')}:${get('minute')}`;
}

/** The instant at which the clinic's wall clock reads `date` + `time` (HH:mm); null for an empty or invalid time. */
export function instantAt(date: string, time: string, zone: string): Date | null {
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  if (!m || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return zonedInstant(date, Number(m[1]) * 60 + Number(m[2]), zone);
}

/** "9:30 AM" in the clinic's zone. */
export const clockLabel = (iso: string, zone: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: zone });

/** "21 Dec" in the clinic's zone. */
export const dayLabel = (iso: string, zone: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: zone });

/** A refused change reads as the server's own message ("The end must be after the start."); only a dropped connection is reworded. */
export function serverMessage(e: unknown): string {
  if (e instanceof Error && e.message && !/fetch|network|offline|connection/i.test(e.message)) return e.message;
  return toFriendlyMessage(e);
}
