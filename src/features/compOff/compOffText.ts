import type { CompOffSummary } from '@/services/compOffService';

/** "1.5 days", "1 day", "0 days". */
export function compOffDays(n: number): string {
  const v = Math.round(n * 10) / 10;
  return `${v} ${v === 1 ? 'day' : 'days'}`;
}

/** "12 Mar" for a clinic day (YYYY-MM-DD); the day is already a clinic date, so it is never shifted by a zone. */
export function compOffDate(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return day;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** "Expires 12 Mar: 0.5", or null when nothing is due to expire. */
export function expiringLine(s: Pick<CompOffSummary, 'expiringNext'>): string | null {
  return s.expiringNext ? `Expires ${compOffDate(s.expiringNext.date)}: ${Math.round(s.expiringNext.amount * 10) / 10}` : null;
}
