import type { Therapist, UUID } from './types';

export const STAFF_ROLE_KINDS = ['front_desk', 'manager', 'housekeeping', 'attendant', 'other'] as const;
export type StaffRoleKind = (typeof STAFF_ROLE_KINDS)[number];

export const STAFF_ROLE_LABELS: Record<StaffRoleKind, string> = {
  front_desk: 'Front desk',
  manager: 'Operations',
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

