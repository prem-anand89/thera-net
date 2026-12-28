import { addDays } from './schedule';
import type { Visit } from './types';

/** A first visit newer than this is too recent to say whether the person came back. */
const COME_BACK_DAYS = 14;

export type CameBackState = 'back' | 'not_back' | 'too_soon';

/**
 * Did a new patient return? The one rule for Numbers › Trends (Enquiries and Referral sources): a second visit or a
 * package counts as coming back; otherwise they are only judged once 14 days have passed since the first visit.
 */
export function cameBackState(
  visits: readonly Pick<Visit, 'packageGroupId' | 'packageTotal'>[],
  firstDay: string,
  today: string
): CameBackState {
  if (visits.length >= 2 || visits.some((v) => v.packageGroupId || (v.packageTotal ?? 0) > 1)) return 'back';
  return firstDay <= addDays(today, -COME_BACK_DAYS) ? 'not_back' : 'too_soon';
}
