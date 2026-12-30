import { zoneDifference } from '@/domain/deviceZone';

/** Shown on Schedule and in the booking sheet when this device's clock is not the clinic's. Nothing otherwise. */
export function TimeZoneNotice({ clinic }: { clinic: { timezone?: string | null } }) {
  const diff = zoneDifference(clinic);
  if (!diff) return null;
  return (
    <p role="note" className="rounded-xl bg-[var(--amber-light)] px-3 py-2.5 text-sm text-[var(--amber-strong)]">
      Times here are in {diff.device} time, from this device. Your clinic is on {diff.clinic} time.
    </p>
  );
}
