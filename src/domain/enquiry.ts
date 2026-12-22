import type {
  AppointmentRequest,
  EnquiryCloseReason,
  EnquiryContactResult,
  EnquiryKind,
  EnquiryTopic,
} from './types';
import { ageLabel, isPastDay } from './awaiting';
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

/** "Cost", "Lapsed", or "Not recorded" for a row closed before reasons existed. */
export function closeReasonLabel(reason: EnquiryCloseReason | null | undefined): string {
  if (!reason) return 'Not recorded';
  if (reason === 'lapsed') return 'Lapsed';
  return CLOSE_REASONS.find((r) => r.value === reason)?.label ?? 'Not recorded';
}

export const CONTACT_RESULT_LABEL: Record<EnquiryContactResult, string> = {
  spoke: 'Spoke to them',
  no_reply: 'No reply',
};

/** New = nobody has contacted them yet; Contacted = a result has been recorded. Derived, never stored. */
export type EnquiryStage = 'new' | 'contacted';

export function enquiryStage(request: Pick<AppointmentRequest, 'firstContactAt' | 'lastContactAt' | 'lastContactResult'>): EnquiryStage {
  return request.firstContactAt || request.lastContactAt || request.lastContactResult ? 'contacted' : 'new';
}

/** "Spoke to them, 2 h ago", or null when there has been no contact. */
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

/** Which action leads a row: Book for an appointment request, Contacted for a general enquiry. */
export function primaryAction(request: Pick<AppointmentRequest, 'kind'>): 'book' | 'contacted' {
  return enquiryKind(request) === 'general' ? 'contacted' : 'book';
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
 * Needs a person now: a follow-up that is due or overdue, or a New enquiry nobody has contacted for over 24 h.
 * This is what the Workspace tile, the card's header chip and the nav badge count (not age alone).
 */
export function needsAttention(
  request: Pick<AppointmentRequest, 'status' | 'followUpOn' | 'createdAt' | 'firstContactAt' | 'lastContactAt' | 'lastContactResult'>,
  today: string,
  now: number = Date.now()
): boolean {
  if (request.status !== 'pending') return false;
  if (request.followUpOn && request.followUpOn <= today) return true;
  return enquiryStage(request) === 'new' && now - new Date(request.createdAt).getTime() > DAY_MS;
}

export function countNeedsAttention(
  requests: readonly Pick<AppointmentRequest, 'status' | 'followUpOn' | 'createdAt' | 'firstContactAt' | 'lastContactAt' | 'lastContactResult'>[],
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

/** Open list order: needs-attention rows first, then the rest, past-day rows last; oldest first within each. */
export function workOrder<T extends Pick<AppointmentRequest, 'status' | 'followUpOn' | 'createdAt' | 'firstContactAt' | 'lastContactAt' | 'lastContactResult' | 'preferredDate'>>(
  requests: readonly T[],
  today: string,
  now: number = Date.now()
): T[] {
  const byAge = (a: T, b: T) => a.createdAt.localeCompare(b.createdAt);
  const rows = requests.filter((r) => r.status === 'pending');
  const rank = (r: T) => (isPastDay(r, today) ? 2 : needsAttention(r, today, now) ? 0 : 1);
  return [...rows].sort((a, b) => rank(a) - rank(b) || byAge(a, b));
}
