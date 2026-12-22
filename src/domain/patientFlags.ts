import type { Appointment } from './types';
import { phoneKey } from './phoneDigits';
import { attendanceLevel, summariseAttendance, type Attendance } from './schedule';

/**
 * Small at-a-glance facts about the patient behind an appointment — shown as
 * pills on Today rows, the phone agenda, History and the details panel. Each
 * one changes what staff do next: welcome a new patient properly, mention the
 * package, collect a balance, or send an extra reminder.
 */
export type PatientFlag =
  | { key: 'new'; label: string }
  | { key: 'package'; label: string }
  | { key: 'balance'; label: string }
  | { key: 'noshow'; label: string; count: number };

export interface PatientFlagContext {
  /** Patients with at least one (non-deleted) visit. */
  patientIdsWithVisits: Set<string>;
  /** Open package per patient: sessions logged so far / package total. */
  packages: Map<string, { logged: number; total: number }>;
  /** Patients with an outstanding invoice. */
  balanceDue: Set<string>;
  /** Recent attendance per patient key (`patientKey`). */
  attendance: Map<string, Attendance>;
  /** Short clinical reason per patient: primary condition, else the latest visit's condition. */
  conditionByPatient: Map<string, string>;
  /** Patient-written notes from public booking requests, by request id. */
  requestNotes: Map<string, string>;
}

/** Patients may be unlinked (public requests): fall back to the phone number without country code. */
export function patientKey(appointment: Pick<Appointment, 'patientId' | 'patientPhone'>): string {
  return appointment.patientId ?? `phone:${phoneKey(appointment.patientPhone)}`;
}

export function patientFlags(appointment: Appointment, ctx: PatientFlagContext | undefined): PatientFlag[] {
  if (!ctx) return [];
  const flags: PatientFlag[] = [];
  const id = appointment.patientId;
  if (!id || !ctx.patientIdsWithVisits.has(id)) flags.push({ key: 'new', label: 'New patient' });
  const pkg = id ? ctx.packages.get(id) : undefined;
  if (pkg) {
    // The session this appointment would be (or was, once its visit is logged).
    const session = appointment.visitId ? pkg.logged : Math.min(pkg.logged + 1, pkg.total);
    flags.push({ key: 'package', label: `Package ${session}/${pkg.total}` });
  }
  if (id && ctx.balanceDue.has(id)) flags.push({ key: 'balance', label: 'Balance due' });
  // Lists and the calendar badge only the cases worth acting on; a single no-show shows on the booking itself.
  const record = ctx.attendance.get(patientKey(appointment));
  const level = record ? attendanceLevel(record) : null;
  if (record && level === 'high') flags.push({ key: 'noshow', label: `${record.noShows} no-shows`, count: record.noShows });
  if (record && level === 'low') flags.push({ key: 'noshow', label: `${record.cancelled} cancelled`, count: record.cancelled });
  return flags;
}

/**
 * Why the patient is coming, in a few words: the clinical condition on file
 * (primary condition, else the latest visit's), else what the patient wrote
 * when booking online — labelled as theirs, since it isn't a diagnosis.
 */
export function appointmentReason(
  appointment: Appointment,
  ctx: PatientFlagContext | undefined
): { text: string; fromPatient: boolean } | null {
  if (!ctx) return null;
  const condition = appointment.patientId ? ctx.conditionByPatient.get(appointment.patientId) : undefined;
  if (condition) return { text: condition, fromPatient: false };
  const note = appointment.requestId ? ctx.requestNotes.get(appointment.requestId) : undefined;
  if (note) return { text: `Patient says: ${note}`, fromPatient: true };
  return null;
}

/**
 * Recent attendance for every patient that appears in a list of appointments. A linked patient's record also takes in
 * bookings made under their phone number before they were linked, and an unlinked booking takes in everything under its
 * number: the same matching as `patientAttendance`, so a calendar dot and the booking panel agree.
 */
export function attendanceByPatient(appointments: Appointment[], now: Date, countryCode?: string): Map<string, Attendance> {
  const byPatient = new Map<string, Appointment[]>();
  const byPhone = new Map<string, Appointment[]>();
  const phonesOf = new Map<string, Set<string>>();
  const add = <T>(map: Map<string, T[]>, key: string, value: T) => {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
  };
  const keys = new Map<string, Appointment>();
  for (const a of appointments) {
    const phone = phoneKey(a.patientPhone, countryCode);
    keys.set(patientKey(a), a);
    if (phone.length >= 7) add(byPhone, phone, a);
    if (!a.patientId) continue;
    add(byPatient, a.patientId, a);
    if (phone.length < 7) continue;
    const phones = phonesOf.get(a.patientId) ?? new Set<string>();
    phones.add(phone);
    phonesOf.set(a.patientId, phones);
  }
  const result = new Map<string, Attendance>();
  for (const [key, sample] of keys) {
    const theirs = sample.patientId
      ? [
          ...(byPatient.get(sample.patientId) ?? []),
          ...[...(phonesOf.get(sample.patientId) ?? [])].flatMap((phone) => (byPhone.get(phone) ?? []).filter((a) => !a.patientId)),
        ]
      : (byPhone.get(phoneKey(sample.patientPhone, countryCode)) ?? []);
    result.set(key, summariseAttendance(theirs, now));
  }
  return result;
}
