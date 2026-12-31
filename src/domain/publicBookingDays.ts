import { addDays, clinicIntervals, workingIntervals, type ClinicHoursInput } from './schedule';
import type { LeaveLookup } from './leave';
import type { WorkingHours } from './types';

export const CLINIC_TIMEZONE = 'Asia/Kolkata';

/**
 * Returns the current date and minutes-since-midnight in clinic time (the clinic's own time zone, Asia/Kolkata by default).
 * Ensures booking decisions remain pinned to the clinic's clock even when opened
 * by traveling patients across time zones.
 */
export function clinicNow(date: Date = new Date(), timeZone: string = CLINIC_TIMEZONE): { dateIso: string; minutes: number } {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const dateIso = `${get('year')}-${get('month')}-${get('day')}`;
  const hours = parseInt(get('hour'), 10) % 24;
  const minutes = parseInt(get('minute'), 10);
  return { dateIso, minutes: hours * 60 + minutes };
}

export type PublicDayStatus =
  | 'past'
  | 'closed'
  | 'holiday'
  | 'far'
  | 'therapistOff'
  | 'available';

export interface GetDayStatusOptions {
  dateIso: string;
  todayIso: string;
  nowMinutes?: number;
  closedWeekdays: number[];
  closedDates: { date: string; label?: string }[];
  bookableTherapists: { id: string; name?: string }[];
  preferredTherapistId?: string | null;
  therapistHours?: Record<string, WorkingHours> | null;
  /** Approved leave from the booking availability; a therapist on leave all day counts as off. */
  therapistLeave?: LeaveLookup;
  clinicHours: ClinicHoursInput;
  slotDurationMinutes?: number;
  bookingWindowDays?: number;
}

/**
 * Classifies a calendar date for the public booking page.
 * Pure function: avoids flaky mocks and handles all edge cases cleanly.
 */
export function getDayStatus(options: GetDayStatusOptions): PublicDayStatus {
  const {
    dateIso,
    todayIso,
    nowMinutes,
    closedWeekdays,
    closedDates,
    bookableTherapists,
    preferredTherapistId,
    therapistHours,
    therapistLeave,
    clinicHours,
    slotDurationMinutes = 30,
    bookingWindowDays = 90,
  } = options;

  if (dateIso < todayIso) return 'past';
  if (dateIso > addDays(todayIso, bookingWindowDays)) return 'far';

  const dayOfWeek = new Date(`${dateIso}T00:00:00`).getDay();
  if (closedWeekdays.includes(dayOfWeek)) return 'closed';
  if (closedDates.some((cd) => cd.date === dateIso)) return 'holiday';

  // Clinician availability: if preferred or all bookable therapists are off,
  // the day is off regardless of whether it is today or a future date.
  if (preferredTherapistId) {
    const hours = therapistHours?.[preferredTherapistId];
    const leave = therapistLeave?.(preferredTherapistId, dateIso) ?? [];
    if ((hours || leave.length > 0) && workingIntervals(hours, dateIso, clinicHours, leave).length === 0) {
      return 'therapistOff';
    }
  } else if (bookableTherapists.length > 0) {
    // Under "First available", off only if ALL bookable therapists are off
    const allOff = bookableTherapists.every((t) => {
      const hours = therapistHours?.[t.id] ?? null;
      const leave = therapistLeave?.(t.id, dateIso) ?? [];
      // A therapist without custom hours uses clinic hours, which are open (unless they are on leave)
      if (!hours && leave.length === 0) return false;
      return workingIntervals(hours, dateIso, clinicHours, leave).length === 0;
    });
    if (allOff) return 'therapistOff';
  }

  // Today is over: if today, check if any bookable slot starts after nowMinutes
  if (dateIso === todayIso && nowMinutes !== undefined) {
    const isTherapistRelevant = (therapistId: string) =>
      !preferredTherapistId || preferredTherapistId === therapistId;

    const relevantTherapists = bookableTherapists.filter((t) => isTherapistRelevant(t.id));

    let maxLatestSlot = 0;
    const candidates = relevantTherapists.length > 0 ? relevantTherapists : [{ id: '' }];
    for (const t of candidates) {
      const hours = t.id ? therapistHours?.[t.id] : null;
      const leave = t.id ? therapistLeave?.(t.id, dateIso) ?? [] : [];
      const intervals = hours || leave.length > 0
        ? workingIntervals(hours, dateIso, clinicHours, leave)
        : clinicIntervals(clinicHours, dateIso);
      for (const interval of intervals) {
        if (interval.end > maxLatestSlot) maxLatestSlot = interval.end;
      }
    }

    if (maxLatestSlot === 0 || nowMinutes >= maxLatestSlot - slotDurationMinutes) {
      return 'past';
    }
  }

  return 'available';
}

/**
 * When the front desk is next there to answer a request sent now: null while the clinic is open, else the next day and
 * time it opens (within two weeks). Closed weekdays, holidays and a midday closure count.
 */
export function nextClinicOpening(options: {
  todayIso: string;
  nowMinutes: number;
  closedWeekdays: number[];
  closedDates: { date: string }[];
  clinicHours: ClinicHoursInput;
}): { dateIso: string; minutes: number } | null {
  const { todayIso, nowMinutes, closedWeekdays, closedDates, clinicHours } = options;
  for (let i = 0; i <= 14; i++) {
    const dateIso = addDays(todayIso, i);
    if (closedWeekdays.includes(new Date(`${dateIso}T00:00:00`).getDay()) || closedDates.some((d) => d.date === dateIso)) continue;
    const intervals = clinicIntervals(clinicHours, dateIso);
    if (i === 0) {
      if (intervals.some((x) => nowMinutes >= x.start && nowMinutes < x.end)) return null;
      const later = intervals.find((x) => x.start > nowMinutes);
      if (later) return { dateIso, minutes: later.start };
    } else if (intervals.length > 0) return { dateIso, minutes: intervals[0].start };
  }
  return null;
}

export type NormalizedPhoneResult =
  | { valid: true; normalized: string; stored: string }
  | { valid: false; error: string };

/**
 * Validates and normalizes phone number input based on selected country code.
 * Ensures leading 0 is stripped and standardized "+<code> <digits>" formatting is returned for storage.
 */
export function normalizeAndValidatePhone(countryCode: string, phone: string): NormalizedPhoneResult {
  const trimmed = phone.trim();
  if (!trimmed) return { valid: false, error: 'Phone number is required.' };

  if (countryCode === '+91') {
    let digits = trimmed.replace(/[\s\-()]/g, '');
    // If patient pasted with +91 or 91 prefix
    if (digits.startsWith('+91')) digits = digits.slice(3);
    else if (digits.startsWith('91') && digits.length === 12) digits = digits.slice(2);
    // Strip leading zero
    if (digits.startsWith('0')) digits = digits.slice(1);

    if (!/^\d{10}$/.test(digits)) {
      return { valid: false, error: 'Enter a valid 10-digit mobile number.' };
    }
    return { valid: true, normalized: digits, stored: `+91 ${digits}` };
  }

  if (!countryCode) {
    if (!trimmed.startsWith('+')) {
      return { valid: false, error: 'Include country code with + (e.g. +971...).' };
    }
    const digits = trimmed.slice(1).replace(/[\s\-()]/g, '');
    if (!/^\d{8,15}$/.test(digits)) {
      return { valid: false, error: 'Enter a valid phone number with country code (e.g. +971...).' };
    }
    return { valid: true, normalized: `+${digits}`, stored: `+${digits}` };
  }

  let digits = trimmed.replace(/[\s\-()]/g, '');
  if (digits.startsWith(countryCode)) digits = digits.slice(countryCode.length);
  const bareCode = countryCode.replace(/\D/g, '');
  if (bareCode && digits.startsWith(bareCode) && digits.length - bareCode.length >= 7) {
    digits = digits.slice(bareCode.length);
  }
  if (digits.startsWith('0') && digits.length > 6) digits = digits.slice(1);

  if (!/^\d{6,15}$/.test(digits)) {
    return { valid: false, error: 'Enter a valid phone number (6–15 digits).' };
  }
  return { valid: true, normalized: digits, stored: `${countryCode} ${digits}` };
}

/**
 * Validates patient phone input based on selected country code.
 */
export function validatePhone(countryCode: string, phone: string): string | null {
  const res = normalizeAndValidatePhone(countryCode, phone);
  return res.valid ? null : res.error;
}

/**
 * Validates email if provided (since email is optional).
 */
export function validateEmail(email: string): string | null {
  const trimmed = email.trim();
  if (!trimmed) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return 'Enter a valid email address (e.g. name@example.com).';
  }
  return null;
}
