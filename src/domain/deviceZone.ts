import { clinicTimezone } from './clinicRegion';

/**
 * The schedule still reads and saves times in the device's own zone. These helpers notice when that is not the clinic's,
 * so the person is told before a time is saved. Zones are compared by the time they show, not by name (Asia/Calcutta and
 * Asia/Kolkata are the same), and for the date in question, because summer time can make two zones differ only part of
 * the year.
 */
const wallClock = (at: Date, timeZone?: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);

/** "Asia/Kolkata" → "Kolkata", "America/New_York" → "New York". */
export function zonePlace(timeZone: string): string {
  return (timeZone.split('/').pop() ?? timeZone).replace(/_/g, ' ');
}

export function deviceTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export interface ZoneDifference {
  /** Where the device's time is, for example "New York". */
  device: string;
  /** Where the clinic's time is, for example "Kolkata". */
  clinic: string;
}

/** The two places when the device and the clinic show different times at `at`; null when they agree. */
export function zoneDifference(clinic: { timezone?: string | null }, at: Date = new Date()): ZoneDifference | null {
  const zone = clinicTimezone(clinic);
  if (wallClock(at) === wallClock(at, zone)) return null;
  return { device: zonePlace(deviceTimezone()), clinic: zonePlace(zone) };
}

/** A moment on the clinic's clock: "Fri, 1 Jan, 8:30 pm". */
export function clinicMoment(clinic: { timezone?: string | null }, at: Date): string {
  return at.toLocaleString('en-IN', { timeZone: clinicTimezone(clinic), weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
}

/** The question asked before an appointment is saved from another zone; null when the clocks agree. */
export function zoneQuestion(clinic: { timezone?: string | null }, at: Date): { title: string; message: string } | null {
  const diff = zoneDifference(clinic, at);
  if (!diff) return null;
  const here = at.toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
  return {
    title: 'Is this the right time?',
    message: `This device is on ${diff.device} time, and the clinic is on ${diff.clinic} time.\n\n${here} here is ${clinicMoment(clinic, at)} at the clinic. That is when the appointment will be.`,
  };
}
