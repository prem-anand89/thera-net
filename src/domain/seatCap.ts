import { moreOnNextPlan, peopleLabel } from './plans';
import type { PlanTier } from './types';

/** The parts of the clinic's plan the login limits need. */
export interface LoginLimits {
  tier: PlanTier;
  enforcementEnabled: boolean;
  loading: boolean;
  /** Logins that are not front desk. */
  maxMembers: number;
  /** Front desk logins; null = unlimited. */
  maxFrontDesk: number | null;
}

/** Front desk logins are counted on their own; admins, therapists and managers are counted together. */
const isDesk = (role: string) => role === 'front_desk';

export function loginsUsed(members: readonly { role: string }[], role: string): number {
  return members.filter((m) => isDesk(m.role) === isDesk(role)).length;
}

/**
 * Whether the plan has no login left for this role. Never full while the plan is loading, limits are off, or the member
 * list is unknown (the server's trigger `enforce_member_seat_cap` is the authority). One definition for Team, the
 * landing tab and the setup checklist.
 */
export function loginCapReached(plan: LoginLimits, members: readonly { role: string }[] | null | undefined, role: string): boolean {
  if (!plan.enforcementEnabled || plan.loading || !members) return false;
  const max = isDesk(role) ? plan.maxFrontDesk : plan.maxMembers;
  return max !== null && loginsUsed(members, role) >= max;
}

/** Why no login of this kind can be added, and which plan has more. */
export function loginLimitMessage(plan: Pick<LoginLimits, 'tier' | 'maxMembers' | 'maxFrontDesk'>, role: string): string {
  const desk = isDesk(role);
  const max = desk ? plan.maxFrontDesk : plan.maxMembers;
  const next = moreOnNextPlan(plan.tier, desk ? 'frontDesk' : 'otherLogins');
  const now =
    desk && max === 0
      ? 'Your plan does not include front desk logins.'
      : `Your plan includes ${peopleLabel(desk ? 'frontDesk' : 'otherLogins', max)}, and ${max === 1 ? 'it is' : 'they are all'} in use.`;
  return next ? `${now} ${next}.` : now;
}
