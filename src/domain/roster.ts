import { moreOnNextPlan, peopleLabel } from './plans';
import type { PlanTier, Therapist } from './types';

type Row = Pick<Therapist, 'active'>;

/** Active therapists: everyone who treats patients, with or without a login. The number the plan's limit is about. */
export function therapistsUsed(therapists: readonly Row[]): number {
  return therapists.filter((t) => t.active !== false).length;
}

/**
 * Whether one more active therapist (new, or switched back on) would go past the plan's limit. `exceptId` is the person
 * being saved, so they are not counted twice. `max` null = no limit. Mirrors the server trigger `enforce_roster_cap`,
 * which stays the authority; this is here so the app refuses with a plain message before a rejected write can get stuck
 * in the sync queue.
 */
export function therapistAddBlocked(therapists: readonly (Row & { id: string })[], max: number | null, exceptId?: string): boolean {
  return max !== null && therapistsUsed(therapists.filter((t) => t.id !== exceptId)) >= max;
}

/** More active therapists than the plan includes, for instance after moving to a smaller plan. */
export function therapistsOverLimit(therapists: readonly Row[], max: number | null): boolean {
  return max !== null && therapistsUsed(therapists) > max;
}

/** Why no therapist can be added, and which plan has more (when the tier is given). */
export function therapistLimitMessage(max: number, tier?: PlanTier): string {
  const next = tier ? moreOnNextPlan(tier, 'therapists') : '';
  return `Your plan includes ${peopleLabel('therapists', max)}.${next ? ` ${next}.` : ''} To add another, upgrade or stop treating patients for someone.`;
}
