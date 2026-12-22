import type { DeskSession } from '@/services/deskService';

/**
 * Whether the desk should ask the person at it about their ended shift. `ask` once the scheduled end plus the buffer
 * has passed, unless they tapped "Still here" and that snooze is still running. No scheduled end: never asks.
 */
export function endOfShiftState(session: Pick<DeskSession, 'scheduledEndAt' | 'snoozedUntil'>, now: Date, bufferMin: number): 'quiet' | 'ask' {
  if (!session.scheduledEndAt) return 'quiet';
  const t = now.getTime();
  if (t <= new Date(session.scheduledEndAt).getTime() + bufferMin * 60_000) return 'quiet';
  if (session.snoozedUntil && t <= new Date(session.snoozedUntil).getTime()) return 'quiet';
  return 'ask';
}
