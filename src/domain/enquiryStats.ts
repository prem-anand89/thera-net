import type { Appointment, AppointmentRequest } from './types';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export type EnquiryPeriodDays = 30 | 90;

export interface EnquiryStats {
  received: number;
  booked: number;
  attended: number;
  closed: number;
  open: number;
  /** Open and received more than 24 h ago. */
  openOver24h: number;
  /** Open, by how long ago they were received. */
  openByAge: { today: number; oneToTwoDays: number; threeToSevenDays: number; overSevenDays: number };
  /** Median of (appointment created - request created) for booked requests; null when there are none. */
  medianToBookedMs: number | null;
  bookedBySource: { online: number; staff: number; notRecorded: number };
}

/**
 * Counts for the Numbers "Enquiries" card, from requests received in the last `days` days (by `createdAt`).
 * Pure: `now` is passed in. Booked = status confirmed; Attended = that request's linked appointment is `arrived`.
 */
export function enquiryStats(
  requests: readonly AppointmentRequest[],
  appointments: readonly Appointment[],
  days: EnquiryPeriodDays,
  now: number
): EnquiryStats {
  const since = now - days * DAY_MS;
  const inPeriod = requests.filter((r) => {
    const t = new Date(r.createdAt).getTime();
    return t >= since && t <= now;
  });
  const apptByRequest = new Map<string, Appointment>();
  for (const a of appointments) if (a.requestId) apptByRequest.set(a.requestId, a);

  const stats: EnquiryStats = {
    received: inPeriod.length,
    booked: 0,
    attended: 0,
    closed: 0,
    open: 0,
    openOver24h: 0,
    openByAge: { today: 0, oneToTwoDays: 0, threeToSevenDays: 0, overSevenDays: 0 },
    medianToBookedMs: null,
    bookedBySource: { online: 0, staff: 0, notRecorded: 0 },
  };
  const waits: number[] = [];

  for (const r of inPeriod) {
    const age = now - new Date(r.createdAt).getTime();
    if (r.status === 'pending') {
      stats.open += 1;
      if (age > DAY_MS) stats.openOver24h += 1;
      const d = Math.floor(age / DAY_MS);
      if (d < 1) stats.openByAge.today += 1;
      else if (d <= 2) stats.openByAge.oneToTwoDays += 1;
      else if (d <= 7) stats.openByAge.threeToSevenDays += 1;
      else stats.openByAge.overSevenDays += 1;
    } else if (r.status === 'declined') {
      stats.closed += 1;
    } else if (r.status === 'confirmed') {
      stats.booked += 1;
      if (r.source === 'online') stats.bookedBySource.online += 1;
      else if (r.source === 'staff') stats.bookedBySource.staff += 1;
      else stats.bookedBySource.notRecorded += 1;
      const appt = apptByRequest.get(r.id);
      if (appt) {
        if (appt.status === 'arrived') stats.attended += 1;
        const wait = new Date(appt.createdAt).getTime() - new Date(r.createdAt).getTime();
        if (Number.isFinite(wait) && wait >= 0) waits.push(wait);
      }
    }
  }
  stats.medianToBookedMs = median(waits);
  return stats;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** "42 min", "5 h", "3 days"; an en dash when there is nothing to measure. */
export function formatWait(ms: number | null): string {
  if (ms == null || !Number.isFinite(ms)) return '–';
  if (ms < HOUR_MS) return `${Math.max(1, Math.round(ms / 60_000))} min`;
  if (ms < 2 * DAY_MS) return `${Math.round(ms / HOUR_MS)} h`;
  return `${Math.round(ms / DAY_MS)} days`;
}
