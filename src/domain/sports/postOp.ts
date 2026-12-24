/**
 * What a session note asks an ACL patient on top of an ordinary visit: the post-op check in the first 12 weeks after
 * surgery, and how the knee was the morning after the last visit. Both are answers the therapist taps; nothing here
 * blocks or decides. Pure.
 */
import { CONFIGS } from './aclTemplate';
import type { PathwayRecord } from './pathway';
import { effusionRank } from './readMeasure';
import { daysBetween, weeksSinceSurgery } from './time';

export const POST_OP_WEEKS = 12;

/** Rehab under way: not before surgery, and not once the athlete is cleared, has left or was referred back. */
const inRehab = (p: PathwayRecord | null | undefined): p is PathwayRecord =>
  Boolean(p && p.phase >= 1 && (p.status === 'active' || p.status === 'paused'));

/** The safety question also asks the post-op signs: the first 12 weeks after surgery (phases 1 and 2 without a date). */
export function postOpCheckDue(p: PathwayRecord | null | undefined, onDate: string): boolean {
  if (!p || !CONFIGS[p.kind].postOpProtection) return false;
  const weeks = weeksSinceSurgery(p.surgeryDate, onDate)?.weeks;
  if (weeks === undefined) return inRehab(p) && p.phase <= 2;
  // By the date, not the phase: surgery may have happened before anyone moved the pathway on from pre-op.
  return weeks >= 0 && weeks < POST_OP_WEEKS && !['cleared', 'discharged', 'referred_back'].includes(p.status);
}

/** Longer ago than this, nobody remembers the morning after. */
export const MORNING_AFTER_DAYS = 14;

export type MorningAfter = 'fine' | 'settled' | 'sore';

export const MORNING_AFTER_OPTIONS: { value: MorningAfter; label: string }[] = [
  { value: 'fine', label: 'Knee was fine' },
  { value: 'settled', label: 'Sore, settled within a day' },
  { value: 'sore', label: 'Still sore or swollen' },
];

/** For the session log, in clinical words. */
export const MORNING_AFTER_PRINT: Record<MorningAfter, string> = {
  fine: 'no knee soreness or swelling',
  settled: 'knee soreness settled within 24 hours',
  sore: 'knee soreness or swelling beyond 24 hours',
};

export function morningAfterDue(p: PathwayRecord | null | undefined, daysAgo: number | undefined): boolean {
  return inRehab(p) && daysAgo !== undefined && daysAgo >= 1 && daysAgo <= MORNING_AFTER_DAYS;
}

/** Swelling recorded within two weeks that is 2+ or more, or has gone up since the time before (readings oldest first). */
export function swellingUp(readings: readonly { date: string; value?: number }[], today: string): boolean {
  const graded = readings.filter((r): r is { date: string; value: number } => r.value !== undefined);
  const last = graded.at(-1);
  const ago = last && daysBetween(last.date, today);
  if (!last || ago === null || ago === undefined || ago > MORNING_AFTER_DAYS) return false;
  const before = graded.filter((r) => r.date < last.date).at(-1);
  return last.value >= effusionRank('2+')! || (before !== undefined && last.value > before.value);
}
