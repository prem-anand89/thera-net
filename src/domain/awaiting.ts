import type { Appointment, AppointmentRequest } from './types';
import { minutesOfDay, toLocalDateStr } from './schedule';
import { timeOfDayFor, type WaitlistOpening } from './waitlistMatch';
import { phoneKey } from './phoneDigits';

/** Pending only, in the order staff should work them: oldest first, but entries whose day has passed sink to the bottom. */
export function awaitingOrder(requests: AppointmentRequest[], today: string): AppointmentRequest[] {
  const byAge = (a: AppointmentRequest, b: AppointmentRequest) => a.createdAt.localeCompare(b.createdAt);
  const pending = requests.filter((r) => r.status === 'pending');
  const current = pending.filter((r) => !isPastDay(r, today)).sort(byAge);
  const past = pending.filter((r) => isPastDay(r, today)).sort(byAge);
  return [...current, ...past];
}

/** Its preferred day has gone by. It stays on the list (still bookable); only Close removes it. */
export function isPastDay(request: Pick<AppointmentRequest, 'preferredDate'>, today: string): boolean {
  return Boolean(request.preferredDate) && request.preferredDate! < today;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export type AgeClass = 'normal' | 'amber' | 'rust';

/** How overdue an open request is by when it was received: over 24 h amber, over 3 days rust, else normal. */
export function ageClass(createdAt: string, now: number = Date.now()): AgeClass {
  const age = now - new Date(createdAt).getTime();
  if (age > 3 * DAY_MS) return 'rust';
  if (age > DAY_MS) return 'amber';
  return 'normal';
}

/** "12 min ago", "27 h ago", "3 days ago". */
export function ageLabel(createdAt: string, now: number = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - new Date(createdAt).getTime()) / 60_000));
  if (minutes < 60) return `${minutes || 1} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} days ago`;
}

/** How many open (pending) requests were received more than `hours` hours before `now`. */
export function countOpenOverHours(requests: Pick<AppointmentRequest, 'status' | 'createdAt'>[], hours: number, now: number = Date.now()): number {
  return requests.filter((r) => r.status === 'pending' && now - new Date(r.createdAt).getTime() > hours * HOUR_MS).length;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dayOf(isoDate: string): Date {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** "Fri, 6 Nov, morning", "Any day", or "Preferred date passed (3 Nov)" once the day has passed. */
export function awaitingWants(request: AppointmentRequest, today: string): string {
  if (request.preferredDate && isPastDay(request, today)) {
    const [, m, d] = request.preferredDate.split('-').map(Number);
    return `Preferred date passed (${d} ${MONTHS[m - 1]})`;
  }
  const day = request.preferredDate
    ? dayOf(request.preferredDate).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
    : 'Any day';
  const part = request.preferredTimeOfDay && request.preferredTimeOfDay !== 'any' ? request.preferredTimeOfDay : undefined;
  return [day, part, request.preferredTimeText].filter(Boolean).join(', ');
}

/**
 * The WhatsApp for someone with an open enquiry. It must not promise one: it only says they are noted and will be
 * called. The "confirmed" message stays with the booking (BookedStrip). When the last call was not answered it says so
 * and asks them to reply.
 */
export function awaitingMessage(input: { patientName: string; clinicName: string; kind?: 'appointment' | 'general'; missedCall?: boolean }): string {
  if (input.missedCall) {
    return `Hi ${input.patientName}, this is ${input.clinicName}. We tried to call you about your enquiry. Please reply here or call us when it suits you.`;
  }
  if (input.kind === 'general') {
    return `Hi ${input.patientName}, this is ${input.clinicName}. Thank you for getting in touch. We will call you shortly.`;
  }
  return `Hi ${input.patientName}, this is ${input.clinicName}. We've noted your request for an appointment and will call you as soon as a time is free.`;
}

/** Quiet, never blocking: this number already has an open enquiry, or already has an upcoming appointment. */
export function awaitingDuplicateNotes(
  phone: string,
  pending: AppointmentRequest[],
  appointments: Appointment[],
  now: Date = new Date(),
  zone?: string,
  countryCode?: string
): string[] {
  const digits = phoneKey(phone, countryCode);
  if (digits.length < 7) return [];
  const notes: string[] = [];
  const waiting = pending.find((r) => r.status === 'pending' && phoneKey(r.phone, countryCode) === digits);
  if (waiting) {
    const added = new Date(waiting.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(zone ? { timeZone: zone } : {}) });
    notes.push(`${waiting.name} already has an open enquiry (added ${added}).`);
  }
  const upcoming = appointments
    .filter((a) => phoneKey(a.patientPhone, countryCode) === digits && (a.status === 'confirmed' || a.status === 'rescheduled') && new Date(a.scheduledAt).getTime() > now.getTime())
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0];
  if (upcoming) {
    const when = new Date(upcoming.scheduledAt).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', ...(zone ? { timeZone: zone } : {}) });
    notes.push(`${upcoming.patientName} already has an appointment on ${when}.`);
  }
  return notes;
}

/**
 * "Already booked for Fri, 6 Nov, 9:30 AM": this person's next upcoming appointment, matched by phone. Shown on the
 * Enquiries row so staff don't mistake a booking they can see on the calendar for the awaiting entry itself.
 */
export function bookedNoteFor(request: Pick<AppointmentRequest, 'phone'>, appointments: Appointment[], now: Date = new Date(), zone?: string, countryCode?: string): string | null {
  const digits = phoneKey(request.phone, countryCode);
  if (digits.length < 7) return null;
  const next = appointments
    .filter((a) => phoneKey(a.patientPhone, countryCode) === digits && (a.status === 'confirmed' || a.status === 'rescheduled') && new Date(a.scheduledAt).getTime() > now.getTime())
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0];
  if (!next) return null;
  const when = new Date(next.scheduledAt).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', ...(zone ? { timeZone: zone } : {}) });
  return `Already booked for ${when}`;
}

/** "Appointment Fri, 6 Nov, 9:30 am" for a booked enquiry, or null when its appointment is not on this device. */
export function bookedAppointmentLabel(request: Pick<AppointmentRequest, 'appointmentId'>, appointments: Pick<Appointment, 'id' | 'scheduledAt'>[], zone?: string): string | null {
  const appointment = request.appointmentId ? appointments.find((a) => a.id === request.appointmentId) : undefined;
  if (!appointment) return null;
  const when = new Date(appointment.scheduledAt).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', ...(zone ? { timeZone: zone } : {}) });
  return `Appointment ${when}`;
}

/** The slot an appointment frees when it is cancelled or moved away: its day, therapist and part of the day. */
export function openingFor(appointment: Pick<Appointment, 'scheduledAt' | 'therapistId'>): WaitlistOpening {
  return {
    date: toLocalDateStr(new Date(appointment.scheduledAt)),
    therapistId: appointment.therapistId ?? null,
    timeOfDay: timeOfDayFor(minutesOfDay(appointment.scheduledAt)),
  };
}
