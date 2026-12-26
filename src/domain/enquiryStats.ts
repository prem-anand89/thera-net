import type { Appointment, AppointmentRequest } from './types';
import { CLOSE_REASONS, closeReasonLabel, enquiryKind } from './enquiry';

const NOT_RECORDED = 'Not recorded';
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export type EnquiryPeriodDays = 30 | 90;

/** The headline counts for one kind of enquiry (a general question can never be booked, so it is counted on its own). */
export interface KindStats {
  received: number;
  booked: number;
  attended: number;
  closed: number;
  open: number;
}

export interface EnquiryStats {
  /** The same counts split by kind: appointment requests and general enquiries. */
  byKind: { appointment: KindStats; general: KindStats };
  received: number;
  booked: number;
  attended: number;
  closed: number;
  open: number;
  /** Open and received more than 24 h ago. */
  openOver24h: number;
  /** Open, by how long ago they were received. */
  openByAge: { today: number; oneToTwoDays: number; threeToSevenDays: number; overSevenDays: number };
  /** Open with a follow-up date before today (needs `today`; 0 when it is not given). */
  followUpsOverdue: number;
  /** Median of (first contact - received) over rows that were contacted; null when none. */
  medianFirstContactMs: number | null;
  /** Median of (appointment created - request created) for booked requests; null when there are none. */
  medianToBookedMs: number | null;
  /** Booked by origin: the public booking page or staff. */
  bookedBySource: { online: number; staff: number; notRecorded: number };
  /** Booked, by the clinic's Referral source name (from `referringSourceId`), most first; "Not recorded" when none. */
  bookedByReferralSource: { label: string; count: number }[];
  /** Closed, by reason, in the reason-list order, then Closed automatically, then Not recorded (rows closed before reasons existed). Zero rows are left out. */
  closedByReason: { label: string; count: number }[];
}

/**
 * Counts for the Numbers "Enquiries" card, from requests received in the last `days` days (by `createdAt`).
 * Pure: `now` is passed in. Booked = status confirmed; Attended = that request's linked appointment is `arrived`.
 */
export function enquiryStats(
  requests: readonly AppointmentRequest[],
  appointments: readonly Appointment[],
  days: EnquiryPeriodDays,
  now: number,
  sources: readonly { id: string; name: string }[] = [],
  today?: string
): EnquiryStats {
  const stats = computeStats(requests, appointments, days, now, sources, today);
  const kindStats = (kind: 'appointment' | 'general'): KindStats => {
    const s = computeStats(requests.filter((r) => enquiryKind(r) === kind), appointments, days, now, sources, today);
    return { received: s.received, booked: s.booked, attended: s.attended, closed: s.closed, open: s.open };
  };
  stats.byKind = { appointment: kindStats('appointment'), general: kindStats('general') };
  return stats;
}

function computeStats(
  requests: readonly AppointmentRequest[],
  appointments: readonly Appointment[],
  days: EnquiryPeriodDays,
  now: number,
  /** The clinic's Referral sources (active or not), to name `referringSourceId`. */
  sources: readonly { id: string; name: string }[] = [],
  /** The clinic's today (YYYY-MM-DD), to count overdue follow-ups. */
  today?: string
): EnquiryStats {
  const since = now - days * DAY_MS;
  const inPeriod = requests.filter((r) => {
    const t = new Date(r.createdAt).getTime();
    return t >= since && t <= now;
  });
  const apptByRequest = new Map<string, Appointment>();
  for (const a of appointments) if (a.requestId) apptByRequest.set(a.requestId, a);

  const zero: KindStats = { received: 0, booked: 0, attended: 0, closed: 0, open: 0 };
  const stats: EnquiryStats = {
    byKind: { appointment: { ...zero }, general: { ...zero } },
    received: inPeriod.length,
    booked: 0,
    attended: 0,
    closed: 0,
    open: 0,
    openOver24h: 0,
    openByAge: { today: 0, oneToTwoDays: 0, threeToSevenDays: 0, overSevenDays: 0 },
    followUpsOverdue: 0,
    medianFirstContactMs: null,
    medianToBookedMs: null,
    bookedBySource: { online: 0, staff: 0, notRecorded: 0 },
    bookedByReferralSource: [],
    closedByReason: [],
  };
  const sourceName = new Map(sources.map((x) => [x.id, x.name]));
  const bySource = new Map<string, number>();
  const byReason = new Map<string, number>();
  const waits: number[] = [];
  const firstContacts: number[] = [];

  for (const r of inPeriod) {
    const age = now - new Date(r.createdAt).getTime();
    if (r.firstContactAt) {
      const gap = new Date(r.firstContactAt).getTime() - new Date(r.createdAt).getTime();
      if (Number.isFinite(gap) && gap >= 0) firstContacts.push(gap);
    }
    if (r.status === 'pending') {
      stats.open += 1;
      if (today && r.followUpOn && r.followUpOn < today) stats.followUpsOverdue += 1;
      if (age > DAY_MS) stats.openOver24h += 1;
      const d = Math.floor(age / DAY_MS);
      if (d < 1) stats.openByAge.today += 1;
      else if (d <= 2) stats.openByAge.oneToTwoDays += 1;
      else if (d <= 7) stats.openByAge.threeToSevenDays += 1;
      else stats.openByAge.overSevenDays += 1;
    } else if (r.status === 'declined') {
      stats.closed += 1;
      const reason = r.closedReason ?? 'not_recorded';
      byReason.set(reason, (byReason.get(reason) ?? 0) + 1);
    } else if (r.status === 'confirmed') {
      stats.booked += 1;
      if (r.source === 'online') stats.bookedBySource.online += 1;
      else if (r.source === 'staff') stats.bookedBySource.staff += 1;
      else stats.bookedBySource.notRecorded += 1;
      const referral = (r.referringSourceId && sourceName.get(r.referringSourceId)) || NOT_RECORDED;
      bySource.set(referral, (bySource.get(referral) ?? 0) + 1);
      const appt = apptByRequest.get(r.id);
      if (appt) {
        if (appt.status === 'arrived') stats.attended += 1;
        const wait = new Date(appt.createdAt).getTime() - new Date(r.createdAt).getTime();
        if (Number.isFinite(wait) && wait >= 0) waits.push(wait);
      }
    }
  }
  stats.medianToBookedMs = median(waits);
  stats.medianFirstContactMs = median(firstContacts);
  stats.bookedByReferralSource = [...bySource].map(([label, count]) => ({ label, count })).sort(
    (a, b) => (a.label === NOT_RECORDED ? 1 : 0) - (b.label === NOT_RECORDED ? 1 : 0) || b.count - a.count || a.label.localeCompare(b.label)
  );
  stats.closedByReason = [...CLOSE_REASONS.map((x) => x.value), 'lapsed', 'not_recorded']
    .filter((key) => (byReason.get(key) ?? 0) > 0)
    .map((key) => ({ label: key === 'not_recorded' ? closeReasonLabel(null) : closeReasonLabel(key as never), count: byReason.get(key)! }));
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
