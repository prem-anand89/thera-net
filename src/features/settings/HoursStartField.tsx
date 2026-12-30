import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { inputCls } from '@/components/ui';
import { clinicToday } from '@/domain/clinicRegion';
import { formatDateDMY } from '@/domain/fiscalYear';
import { hoursHistoryService, type HoursStart } from '@/services/hoursHistoryService';

/** How far back new hours can start (the server's limit too). */
const YEAR_DAYS = 366;

/**
 * Does saving hours ask from which day they count? Only where it changes something (attendance is on) and for someone who
 * may change past days: an admin, or a manager. Everyone else's changes count from today.
 */
export function useAsksHoursStart(): boolean {
  return usePermissions().canManageHr;
}

/** "These hours count from": today unless someone picks an earlier day. The Schedule and booking follow new hours at once either way. */
export function HoursStartField({ value, onChange, disabled = false }: { value: string; onChange: (date: string) => void; disabled?: boolean }) {
  const today = clinicToday(useClinic());
  const first = new Date(Date.parse(`${today}T00:00:00Z`) - YEAR_DAYS * 86_400_000).toISOString().slice(0, 10);
  const earlier = hoursStartOk(value, today) && value < today;
  return (
    <label className="block" data-testid="hours-start">
      <span className="mb-1.5 block text-label font-medium text-[var(--muted)]">These hours count from</span>
      <input type="date" className={inputCls} value={value} min={first} max={today} required disabled={disabled} onChange={(e) => onChange(e.target.value)} />
      <span className="mt-1 block text-xs text-[var(--muted)]">
        {earlier ? `Attendance from ${formatDateDMY(value)} is worked out again with these hours. Days before keep the old ones.` : 'In attendance, days before keep the old hours.'}
      </span>
    </label>
  );
}

/** A usable start: a real day, within the last year, not ahead. */
export function hoursStartOk(value: string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value > today) return false;
  return Date.parse(`${today}T00:00:00Z`) - Date.parse(`${value}T00:00:00Z`) <= YEAR_DAYS * 86_400_000;
}

/**
 * After hours were saved: moves their start to `from`. Nothing to do for today (the server already counts them from today).
 * Resolves to what to tell the person when it did not work (`retry` = how to try again); the hours themselves are saved by then.
 */
export async function saveHoursStart(clinic: { id: string; timezone?: string | null }, items: readonly HoursStart[], from: string, retry = 'save again'): Promise<string | null> {
  if (items.length === 0 || from >= clinicToday(clinic)) return null;
  try {
    await hoursHistoryService.setStart(clinic.id, items, from);
    return null;
  } catch (e) {
    const said = e instanceof Error && /Ask an admin|New hours can start/.test(e.message) ? e.message : `Check your connection, then ${retry}.`;
    return `The hours are saved, but attendance counts them from today, not ${formatDateDMY(from)}. ${said}`;
  }
}
