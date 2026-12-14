import type { Clinic, ShiftTemplate, Therapist, UUID } from './types';

export const STAFF_ROLE_KINDS = ['front_desk', 'manager', 'housekeeping', 'attendant', 'other'] as const;
export type StaffRoleKind = (typeof STAFF_ROLE_KINDS)[number];

export const STAFF_ROLE_LABELS: Record<StaffRoleKind, string> = {
  front_desk: 'Front desk',
  manager: 'Operations manager',
  housekeeping: 'Housekeeping',
  attendant: 'Attendant',
  other: 'Other',
};

export function staffRoleLabel(roleKind: string): string {
  if ((STAFF_ROLE_KINDS as readonly string[]).includes(roleKind)) {
    return STAFF_ROLE_LABELS[roleKind as StaffRoleKind];
  }
  const cleaned = roleKind.replace(/[_-]+/g, ' ').trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : 'Staff';
}

export const STAFF_WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type StaffWeekdayKey = (typeof STAFF_WEEKDAY_KEYS)[number];

export const WEEKDAY_NUM_TO_STAFF_KEY: Record<number, StaffWeekdayKey> = {
  1: 'mon',
  2: 'tue',
  3: 'wed',
  4: 'thu',
  5: 'fri',
  6: 'sat',
  0: 'sun',
};

export type StaffDayShift =
  | { kind: 'template'; templateId: string }
  | { kind: 'custom'; startMinute: number; endMinute: number }
  | { kind: 'off' };

export type StaffShiftSchedule = Partial<Record<StaffWeekdayKey, StaffDayShift>>;

export interface ClinicStaff {
  id: UUID;
  clinicId: UUID;
  userId: UUID | null;
  name: string;
  roleKind: StaffRoleKind;
  phone: string | null;
  joinedDate: string | null;
  shiftSchedule: StaffShiftSchedule;
  active: boolean;
  deleted: boolean;
  updatedAt: string;
}

const normalizeName = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Checks whether a proposed support staff / salary payee name collides with an active
 * clinical therapist (who is already paid in Numbers › Payouts and rostered in `therapists`).
 */
export function clashesWithActiveTherapist<T extends Pick<Therapist, 'name' | 'active'>>(
  staffName: string,
  therapists: readonly T[]
): T | null {
  const target = normalizeName(staffName);
  if (!target) return null;
  for (const t of therapists) {
    if (t.active === false) continue;
    if (normalizeName(t.name) === target) return t;
  }
  return null;
}

function clinicDefaultDayMinutes(clinic: Pick<Clinic, 'bookingStartHour' | 'bookingEndHour' | 'operatingHours'>, weekdayNum: number): number {
  const oh = clinic.operatingHours?.[String(weekdayNum) as keyof NonNullable<Clinic['operatingHours']>];
  if (oh && oh.length > 0) {
    return oh.reduce((sum, [start, end]) => sum + Math.max(0, end - start), 0);
  }
  const start = (clinic.bookingStartHour ?? 9) * 60;
  const end = (clinic.bookingEndHour ?? 17) * 60;
  return Math.max(0, end - start);
}

/**
 * Summarizes a non-clinical staff member's weekly scheduled hours, sharing the clinic's
 * ShiftTemplate catalog and clinic opening hours fallback without touching `therapist_shift_assignments`.
 */
export function staffWeeklyHours(
  schedule: StaffShiftSchedule | null | undefined,
  templates: readonly ShiftTemplate[],
  clinic: Pick<Clinic, 'bookingStartHour' | 'bookingEndHour' | 'closedWeekdays' | 'operatingHours'>
): { totalHours: number; activeDays: number; usesClinicDefault: boolean } {
  const closed = new Set(clinic.closedWeekdays ?? []);
  const templateById = new Map(templates.map((t) => [t.id, t]));
  const safeSchedule = schedule ?? {};

  let totalMinutes = 0;
  let activeDays = 0;
  let hasExplicitDay = false;

  for (const weekdayNum of [1, 2, 3, 4, 5, 6, 0]) {
    if (closed.has(weekdayNum)) continue;
    const key = WEEKDAY_NUM_TO_STAFF_KEY[weekdayNum];
    const entry = safeSchedule[key];
    if (entry) {
      hasExplicitDay = true;
      if (entry.kind === 'off') continue;
      if (entry.kind === 'custom') {
        const mins = Math.max(0, entry.endMinute - entry.startMinute);
        if (mins > 0) {
          totalMinutes += mins;
          activeDays += 1;
        }
        continue;
      }
      if (entry.kind === 'template') {
        const tpl = templateById.get(entry.templateId);
        if (tpl) {
          const mins = Math.max(0, tpl.endMinute - tpl.startMinute - (tpl.breakDurationMinutes ?? 0));
          if (mins > 0) {
            totalMinutes += mins;
            activeDays += 1;
          }
          continue;
        }
      }
    }
    const defaultMins = clinicDefaultDayMinutes(clinic, weekdayNum);
    if (defaultMins > 0) {
      totalMinutes += defaultMins;
      activeDays += 1;
    }
  }

  return {
    totalHours: Math.round((totalMinutes / 60) * 10) / 10,
    activeDays,
    usesClinicDefault: !hasExplicitDay,
  };
}

/** Active support staff names currently assigned to a shift template (for Shift types "Used by …"). */
export function staffTemplateUsageNames(templateId: string, staffList: readonly ClinicStaff[]): string[] {
  const names: string[] = [];
  for (const s of staffList) {
    if (!s.active || s.deleted) continue;
    const entries = Object.values(s.shiftSchedule ?? {});
    if (entries.some((e) => e?.kind === 'template' && e.templateId === templateId)) {
      names.push(s.name);
    }
  }
  return names;
}

