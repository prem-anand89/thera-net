import { officeLogins } from './planNumbers';
import { moreOnNextPlan, peopleLabel } from './plans';
import type { PlanTier } from './types';

/**
 * Everyone in a clinic counts once against its plan: a therapist (their login is included), an office login (an admin or
 * manager who does not treat patients), or a front desk login. Therapists: `roster.ts`.
 */

/** The parts of the clinic's plan the login limits need. */
export interface LoginLimits {
  tier: PlanTier;
  enforcementEnabled: boolean;
  loading: boolean;
  /** Every login that is not front desk: the therapists' own and the office logins. */
  maxMembers: number;
  maxTherapists: number | null;
  /** Front desk logins; null = unlimited. */
  maxFrontDesk: number | null;
}
type Member = { role: string; userId?: string | null };
type Treats = { userId?: string | null; active?: boolean };

/** Front desk logins are counted on their own. */
const isDesk = (role: string) => role === 'front_desk';

export function loginsUsed(members: readonly Member[], role: string): number {
  return members.filter((m) => isDesk(m.role) === isDesk(role)).length;
}

/** Logins of people who are neither at the front desk nor an active therapist. */
export function officeLoginsUsed(members: readonly Member[], therapists: readonly Treats[]): number {
  const treats = new Set(therapists.filter((t) => t.active !== false && t.userId).map((t) => t.userId));
  return members.filter((m) => !isDesk(m.role) && !treats.has(m.userId)).length;
}

const officeLimit = (plan: Pick<LoginLimits, 'maxMembers' | 'maxTherapists'>) => officeLogins({ therapists: plan.maxTherapists, otherLogins: plan.maxMembers });

/**
 * Whether the plan has no login left for this role: front desk logins, or all the others together. Never full while the
 * plan is loading, limits are off, or the member list is unknown (the server's trigger `enforce_member_seat_cap` is the
 * authority). One definition for Team, the landing tab and the setup checklist.
 */
export function loginCapReached(plan: LoginLimits, members: readonly Member[] | null | undefined, role: string): boolean {
  if (!plan.enforcementEnabled || plan.loading || !members) return false;
  const max = isDesk(role) ? plan.maxFrontDesk : plan.maxMembers;
  return max !== null && loginsUsed(members, role) >= max;
}

/** Whether an admin or manager who does not treat patients can no longer be added. The invite step checks the same. */
export function officeCapReached(plan: LoginLimits, members: readonly Member[] | null | undefined, therapists: readonly Treats[] | undefined): boolean {
  if (!plan.enforcementEnabled || plan.loading || !members || !therapists) return false;
  const max = officeLimit(plan);
  return max !== null && officeLoginsUsed(members, therapists) >= max;
}

/** Why no login of this kind can be added, and which plan has more. */
export function loginLimitMessage(plan: Pick<LoginLimits, 'tier' | 'maxMembers' | 'maxTherapists' | 'maxFrontDesk'>, kind: 'front_desk' | 'office'): string {
  const desk = kind === 'front_desk';
  const limit = desk ? 'frontDesk' : 'otherLogins';
  const max = desk ? plan.maxFrontDesk : officeLimit(plan);
  const next = moreOnNextPlan(plan.tier, limit);
  const now =
    desk && max === 0
      ? 'Your plan does not include front desk logins.'
      : `Your plan includes ${peopleLabel(limit, max)}${desk ? '' : ', for an admin or manager who does not treat patients'}, and ${max === 1 ? 'it is' : 'they are all'} in use.`;
  return next ? `${now} ${next}.` : now;
}
