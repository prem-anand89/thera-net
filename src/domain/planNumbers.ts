import type { Paise } from './money';
import type { PlanTier } from './types';

/**
 * Plan prices and limits, as TheraNet's owner has set them (`plan_numbers()` in the database). Nothing is typed in here:
 * `planNumbersService` loads them, and keeps the last ones on the device. Until a device has them once, there are none, and
 * the app then shows no price and no number instead of a guess. What a clinic may do never depends on these: the server
 * checks its own copy, and the app reads the clinic's own row.
 */
export interface TierLimits {
  /** Active therapists (people who treat patients), with or without a login. */
  therapists: number | null;
  /** Front desk logins. */
  frontDesk: number | null;
  /** Every other login together: therapists' own and the office logins. Shown to nobody: see `officeLogins`. */
  otherLogins: number;
  visitsPerMonth: number | null;
  /** HEP: library exercises the clinic can keep (not deleted). */
  exercises: number | null;
  /** HEP: programs with status 'active' at once. Paused, ended and completed ones don't count. */
  activePrograms: number | null;
}
export interface TierNumbers extends TierLimits {
  /** Null for the free plan. The yearly price is per month and paid as twelve of them. */
  monthlyPaise: Paise | null;
  yearlyPerMonthPaise: Paise | null;
}
export interface PlanNumbers {
  /** The yearly price is for clinics that join by this day; null = no end. */
  launchUntil: string | null;
  extraClinicPercent: number;
  plans: Record<PlanTier, TierNumbers>;
}

let current: PlanNumbers | null = null;
const listeners = new Set<() => void>();
export const planNumbers = (): PlanNumbers | null => current;
export function setPlanNumbers(next: PlanNumbers | null): void {
  current = next;
  listeners.forEach((l) => l());
}
export function onPlanNumbers(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
/** A screen that shows prices asks for today's; `planNumbersService` answers. Does nothing before it has started. */
let freshen: () => void = () => {};
export const onFreshenPlanNumbers = (answer: () => void): void => void (freshen = answer);
export const freshenPlanNumbers = (): void => freshen();
/** A plan's limits, or null while the device has none. */
export const tierLimits = (tier: PlanTier): TierLimits | null => current?.plans[tier] ?? null;

/**
 * Everyone counts once: a therapist (their login is included), an office login (an admin or manager who does not treat
 * patients), or a front desk login. The office logins are what is left of the logins after the therapists.
 */
export const officeLogins = (l: Pick<TierLimits, 'therapists' | 'otherLogins'>): number | null => (l.therapists === null ? null : Math.max(0, l.otherLogins - l.therapists));

const numberOrNull = (v: unknown) => v === null || typeof v === 'number';
/** The answer when it has every plan and every number, else null: a half list must never replace a good one. */
export function readPlanNumbers(value: unknown): PlanNumbers | null {
  const v = value as PlanNumbers | null;
  if (!v || typeof v !== 'object' || typeof v.extraClinicPercent !== 'number' || !(v.launchUntil === null || typeof v.launchUntil === 'string')) return null;
  const whole = (['lite', 'solo', 'clinic', 'clinic_plus'] as const).every((t) => {
    const p = v.plans?.[t];
    return p && typeof p.otherLogins === 'number' && [p.monthlyPaise, p.yearlyPerMonthPaise, p.therapists, p.frontDesk, p.visitsPerMonth, p.exercises, p.activePrograms].every(numberOrNull);
  });
  return whole ? v : null;
}
