import type {
  AppointmentRequest,
  EnquiryCloseReason,
  EnquiryContactResult,
  EnquiryKind,
  EnquiryMode,
  EnquiryTopic,
} from './types';
import { ageClass, ageLabel, isPastDay, type AgeClass } from './awaiting';
import { addDays } from './schedule';
import { phoneKey } from './phoneDigits';

/** Rows saved before general enquiries existed have no `kind`: they are appointment requests. */
export function enquiryKind(request: Pick<AppointmentRequest, 'kind'>): EnquiryKind {
  return request.kind ?? 'appointment';
}

export function isAppointmentRequest(request: Pick<AppointmentRequest, 'kind'>): boolean {
  return enquiryKind(request) === 'appointment';
}

export const KIND_LABEL: Record<EnquiryKind, string> = {
  appointment: 'Appointment request',
  general: 'General enquiry',
};

export const MODES: { value: EnquiryMode; label: string }[] = [
  { value: 'walk_in', label: 'Walk-in' },
  { value: 'phone', label: 'Phone' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'social', label: 'Social media' },
];

export function modeLabel(mode: EnquiryMode | null | undefined): string | null {
  return MODES.find((m) => m.value === mode)?.label ?? null;
}

/** What happens to a new enquiry as it is saved: one of these is always chosen, so none is left without an owner. */
export type EnquiryNextStep = 'book' | 'check_in' | 'follow_up' | 'close';

export const TOPICS: { value: EnquiryTopic; label: string }[] = [
  { value: 'fees', label: 'Fees' },
  { value: 'condition_or_service', label: 'Condition or service' },
  { value: 'availability', label: 'Availability' },
  { value: 'other', label: 'Other' },
];

export function topicLabel(topic: EnquiryTopic | null | undefined): string | null {
  return TOPICS.find((t) => t.value === topic)?.label ?? null;
}

/** The close reasons staff can pick, in the order shown. `lapsed` is system-only and not listed. */
export const CLOSE_REASONS: { value: Exclude<EnquiryCloseReason, 'lapsed'>; label: string }[] = [
  { value: 'chose_another_provider', label: 'Chose another provider' },
  { value: 'cost', label: 'Cost' },
  { value: 'timing_or_location', label: 'Timing or location' },
  { value: 'not_suitable', label: 'Not suitable for our services' },
  { value: 'unable_to_contact', label: 'Unable to contact' },
  { value: 'information_only', label: 'Information only' },
  { value: 'duplicate', label: 'Duplicate' },
  { value: 'other', label: 'Other' },
];

/** "Cost", "Closed automatically" (nobody updated it in time), or "Not recorded" for a row closed before reasons existed. */
export function closeReasonLabel(reason: EnquiryCloseReason | null | undefined): string {
  if (!reason) return 'Not recorded';
  if (reason === 'lapsed') return 'Closed automatically';
  return CLOSE_REASONS.find((r) => r.value === reason)?.label ?? 'Not recorded';
}

export const CONTACT_RESULT_LABEL: Record<EnquiryContactResult, string> = {
  spoke: 'Spoke',
  no_reply: 'No answer',
};

/** New = nobody has contacted them yet; Contacted = a result has been recorded. Derived, never stored. */
export type EnquiryStage = 'new' | 'contacted';

export function enquiryStage(request: Pick<AppointmentRequest, 'firstContactAt' | 'lastContactAt' | 'lastContactResult'>): EnquiryStage {
  return request.firstContactAt || request.lastContactAt || request.lastContactResult ? 'contacted' : 'new';
}

/** "Spoke, 2 h ago", or null when there has been no contact. */
export function contactLine(
  request: Pick<AppointmentRequest, 'lastContactResult' | 'lastContactAt'>,
  now: number = Date.now()
): string | null {
  if (!request.lastContactResult) return null;
  const result = CONTACT_RESULT_LABEL[request.lastContactResult];
  return request.lastContactAt ? `${result}, ${ageLabel(request.lastContactAt, now)}` : result;
}

export type FollowUpState = 'overdue' | 'today' | 'upcoming';

/** Where the follow-up date stands against today (both YYYY-MM-DD); null when none is set. */
export function followUpState(request: Pick<AppointmentRequest, 'followUpOn'>, today: string): FollowUpState | null {
  if (!request.followUpOn) return null;
  if (request.followUpOn < today) return 'overdue';
  if (request.followUpOn === today) return 'today';
  return 'upcoming';
}

/** Open rows with a follow-up that is due today or overdue. */
export function countFollowUpsDue(requests: readonly Pick<AppointmentRequest, 'status' | 'followUpOn'>[], today: string): number {
  return requests.filter((r) => r.status === 'pending' && r.followUpOn && r.followUpOn <= today).length;
}

/** Which action is the filled one on a row: Book for an appointment request, Update for a general enquiry. */
export function primaryAction(request: Pick<AppointmentRequest, 'kind'>): 'book' | 'update' {
  return enquiryKind(request) === 'general' ? 'update' : 'book';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "29 Dec" from a YYYY-MM-DD date. */
export function shortDay(isoDate: string): string {
  const [, m, d] = isoDate.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

type ContactFields = Pick<AppointmentRequest, 'followUpOn' | 'firstContactAt' | 'lastContactAt' | 'lastContactResult'>;

type WantedDay = Partial<Pick<AppointmentRequest, 'preferredDate'>>;

/** Asked for today or tomorrow (or a day already gone) and nobody has contacted them: it can't wait for the 24 h rule. */
export function wantedSoon(request: ContactFields & WantedDay, today: string): boolean {
  return Boolean(request.preferredDate) && request.preferredDate! <= addDays(today, 1) && !request.followUpOn && enquiryStage(request) === 'new';
}

/** The status words on an open row, which say what to do next rather than what was done. */
export function enquiryStatus(
  request: ContactFields & WantedDay,
  today: string
): { label: string; tone: 'new' | 'quiet' | 'due' | 'overdue' } {
  const contacted = enquiryStage(request) === 'contacted';
  if (wantedSoon(request, today)) {
    const day = request.preferredDate!;
    if (day < today) return { label: `Wanted ${shortDay(day)}, not contacted`, tone: 'overdue' };
    return { label: day === today ? 'Wants today' : 'Wants tomorrow', tone: 'due' };
  }
  switch (followUpState(request, today)) {
    case 'overdue':
      return { label: `Overdue since ${shortDay(request.followUpOn!)}`, tone: 'overdue' };
    case 'today':
      return { label: 'Follow-up today', tone: 'due' };
    case 'upcoming':
      return { label: `Follow-up ${shortDay(request.followUpOn!)}`, tone: 'quiet' };
    default:
      return contacted ? { label: 'No follow-up date', tone: 'quiet' } : { label: 'New', tone: 'new' };
  }
}

/**
 * The colour of an open row's stripe. Age only matters while nobody has dealt with it: once there is a reminder the
 * reminder decides (quiet until it is due), and a contacted row left without one is quiet.
 */
export function rowUrgency(request: ContactFields & WantedDay & Pick<AppointmentRequest, 'createdAt'>, today: string, now: number = Date.now()): AgeClass {
  if (wantedSoon(request, today)) return request.preferredDate! < today ? 'rust' : 'amber';
  const followUp = followUpState(request, today);
  if (followUp) return followUp === 'overdue' ? 'rust' : followUp === 'today' ? 'amber' : 'normal';
  return enquiryStage(request) === 'new' ? ageClass(request.createdAt, now) : 'normal';
}

export interface EnquiryAlert {
  /** Nobody has contacted them yet. */
  fresh: number;
  /** The reminder is for today or earlier. */
  callsDue: number;
  total: number;
}

/**
 * What the Schedule badge and the bell count: enquiries nobody has contacted yet (from the moment they arrive, so a new
 * online request is never silent) and calls that are due. People already spoken to, with a later reminder, do not count.
 */
export function enquiryAlerts(requests: readonly (ContactFields & Pick<AppointmentRequest, 'status'>)[], today: string): EnquiryAlert {
  let fresh = 0;
  let callsDue = 0;
  for (const r of requests) {
    if (r.status !== 'pending') continue;
    if (r.followUpOn) callsDue += r.followUpOn <= today ? 1 : 0;
    else if (enquiryStage(r) === 'new') fresh += 1;
  }
  return { fresh, callsDue, total: fresh + callsDue };
}

/** "2 new enquiries, 1 call due"; empty when there is nothing. */
export function enquiryAlertLabel({ fresh, callsDue }: EnquiryAlert): string {
  const parts: string[] = [];
  if (fresh > 0) parts.push(`${fresh} new ${fresh === 1 ? 'enquiry' : 'enquiries'}`);
  if (callsDue > 0) parts.push(`${callsDue} enquiry ${callsDue === 1 ? 'call' : 'calls'} due`);
  return parts.join(', ');
}

/** Search on the full page: name, phone digits, what they asked, any note, and the Source. */
export function matchesEnquirySearch(request: AppointmentRequest, query: string, source: string | null, countryCode?: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const words = [request.name, request.notes, topicLabel(request.topic), request.lastContactNote, request.closedNote, source];
  if (words.some((text) => text?.toLowerCase().includes(q))) return true;
  const digits = q.replace(/\D/g, '');
  return digits.length >= 3 && phoneKey(request.phone, countryCode).includes(phoneKey(digits, countryCode));
}

export type EnquiryTab = 'open' | 'booked' | 'closed';

export function enquiryTab(request: Pick<AppointmentRequest, 'status'>): EnquiryTab {
  if (request.status === 'confirmed') return 'booked';
  if (request.status === 'declined') return 'closed';
  return 'open';
}

/** Rows for a tab: Open oldest first (the order staff work them); Booked and Closed newest first. */
export function enquiriesForTab<T extends Pick<AppointmentRequest, 'status' | 'createdAt' | 'closedAt' | 'updatedAt'>>(
  requests: readonly T[],
  tab: EnquiryTab
): T[] {
  const rows = requests.filter((r) => enquiryTab(r) === tab);
  if (tab === 'open') return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const when = (r: T) => r.closedAt ?? r.updatedAt ?? r.createdAt;
  return rows.sort((a, b) => when(b).localeCompare(when(a)));
}

/** The Referral source on the newest enquiry from this phone number, to carry over to the new patient record. */
export function enquirySourceFor(
  requests: readonly Pick<AppointmentRequest, 'phone' | 'createdAt' | 'referringSourceId' | 'closedReason'>[],
  phone: string | null | undefined,
  countryCode?: string
): string | null {
  const key = phoneKey(phone, countryCode);
  if (key.length < 7) return null;
  const newest = requests
    .filter((r) => r.referringSourceId && r.closedReason !== 'duplicate' && phoneKey(r.phone, countryCode) === key)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return newest?.referringSourceId ?? null;
}

/**
 * The open appointment request this phone number already has, if any: when staff book from the calendar for someone who
 * asked online, that enquiry should be marked booked rather than left open. The oldest wins. Short numbers never match.
 */
export function linkableEnquiry<T extends Pick<AppointmentRequest, 'status' | 'kind' | 'phone' | 'createdAt'>>(
  requests: readonly T[],
  phone: string | null | undefined,
  countryCode?: string
): T | null {
  const key = phoneKey(phone, countryCode);
  if (key.length < 7) return null;
  const matches = requests
    .filter((r) => r.status === 'pending' && enquiryKind(r) === 'appointment' && phoneKey(r.phone, countryCode) === key)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return matches[0] ?? null;
}

const DAY_MS = 24 * 3_600_000;

/**
 * Needs a person now: a follow-up that is due or overdue, a New enquiry for today or tomorrow, or one nobody has contacted for over 24 h (a later
 * reminder keeps it quiet until then). This is what the Workspace tile, the card's header chip and the Needs attention
 * filter count (not age alone). The Schedule badge and the bell use `enquiryAlerts`, which also counts fresh ones.
 */
export function needsAttention(
  request: Pick<AppointmentRequest, 'status' | 'followUpOn' | 'createdAt' | 'firstContactAt' | 'lastContactAt' | 'lastContactResult'> & WantedDay,
  today: string,
  now: number = Date.now()
): boolean {
  if (request.status !== 'pending') return false;
  if (wantedSoon(request, today)) return true;
  if (request.followUpOn) return request.followUpOn <= today;
  return enquiryStage(request) === 'new' && now - new Date(request.createdAt).getTime() > DAY_MS;
}

export function countNeedsAttention(
  requests: readonly (Pick<AppointmentRequest, 'status' | 'followUpOn' | 'createdAt' | 'firstContactAt' | 'lastContactAt' | 'lastContactResult'> & WantedDay)[],
  today: string,
  now: number = Date.now()
): number {
  return requests.filter((r) => needsAttention(r, today, now)).length;
}

/**
 * Mirrors the server: reopening a row the nightly sweep would close again at once. The server then sets the
 * follow-up three days out; the client sends that date explicitly so the sheet can say so.
 */
export function reopenWouldLapse(
  request: Pick<AppointmentRequest, 'preferredDate' | 'createdAt'>,
  today: string
): boolean {
  const base = request.preferredDate ? addDays(request.preferredDate, 7) : addDays(request.createdAt.slice(0, 10), 30);
  return today >= base;
}

/** The follow-up date to send on Reopen: three days out when the row would lapse again at once, else null (server default). */
export function reopenFollowUp(request: Pick<AppointmentRequest, 'preferredDate' | 'createdAt'>, today: string): string | null {
  return reopenWouldLapse(request, today) ? addDays(today, 3) : null;
}

/**
 * Open list order: people nobody has contacted whose day is today, tomorrow or gone (soonest day first), the other
 * needs-attention rows, then the rest, and past-day rows already dealt with last; oldest first within each.
 */
export function workOrder<T extends Pick<AppointmentRequest, 'status' | 'followUpOn' | 'createdAt' | 'firstContactAt' | 'lastContactAt' | 'lastContactResult' | 'preferredDate'>>(
  requests: readonly T[],
  today: string,
  now: number = Date.now()
): T[] {
  const byAge = (a: T, b: T) => a.createdAt.localeCompare(b.createdAt);
  const rows = requests.filter((r) => r.status === 'pending');
  const rank = (r: T) => (wantedSoon(r, today) ? 0 : isPastDay(r, today) ? 3 : needsAttention(r, today, now) ? 1 : 2);
  const byDay = (a: T, b: T) => (rank(a) === 0 ? a.preferredDate!.localeCompare(b.preferredDate!) : 0);
  return [...rows].sort((a, b) => rank(a) - rank(b) || byDay(a, b) || byAge(a, b));
}
