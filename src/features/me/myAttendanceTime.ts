import { zonedInstant } from '@/domain/shiftTimes';

/** The clinic-zone month "YYYY-MM" after or before `ym` (delta +1 or -1). */
export function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const idx = y * 12 + (m - 1) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

/** The instants at which the month starts and ends on the clinic's wall clock (never the device's). At most 31 days. */
export function monthBounds(ym: string, zone: string): { from: Date; to: Date } {
  return { from: zonedInstant(`${ym}-01`, 0, zone), to: zonedInstant(`${shiftMonth(ym, 1)}-01`, 0, zone) };
}

/** "December 2026". */
export function monthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** "7h 40m", "40m", "8h". */
export function formatHours(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}
