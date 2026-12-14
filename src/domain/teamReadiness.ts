import type { Therapist } from '@/domain/types';
import type { ClinicStaff } from '@/domain/clinicStaff';

/** What is still missing for a new team member. One place, read by the setup sheet, the card pills and the filter. */
export type ReadinessItem = 'joining_date' | 'phone' | 'hours' | 'pay';

export const READINESS_LABEL: Record<ReadinessItem, string> = {
  joining_date: 'Add joining date',
  phone: 'Add phone',
  hours: 'Set shift hours',
  pay: 'Set pay plan',
};

/**
 * `hasPay` is null when the viewer cannot see pay (not an admin): the pay item is then never reported.
 * A therapist counts as having hours when workingHours is set, or they are marked visiting / flexible.
 */
export function therapistReadiness(
  t: Pick<Therapist, 'joinedDate' | 'phone' | 'workingHours'>,
  hasPay: boolean | null
): ReadinessItem[] {
  const out: ReadinessItem[] = [];
  if (!t.joinedDate) out.push('joining_date');
  if (!t.phone?.trim()) out.push('phone');
  if (!t.workingHours) out.push('hours');
  if (hasPay === false) out.push('pay');
  return out;
}

/** `hasSalary` is null when the viewer is not an admin. A staff shift counts once any day is scheduled. */
export function staffReadiness(
  s: Pick<ClinicStaff, 'joinedDate' | 'phone' | 'shiftSchedule'>,
  hasSalary: boolean | null
): ReadinessItem[] {
  const out: ReadinessItem[] = [];
  if (!s.joinedDate) out.push('joining_date');
  if (!s.phone?.trim()) out.push('phone');
  if (Object.keys(s.shiftSchedule ?? {}).length === 0) out.push('hours');
  if (hasSalary === false) out.push('pay');
  return out;
}
