import { btnSecondary } from '@/components/ui';

export interface LoggedTodayVisit {
  id: string;
  therapistName: string | null;
}

/**
 * Shown on Log visit when the chosen patient already has a visit logged on the date being entered. Names who logged
 * it but never a time (a visit's created-at is when it synced, not when it happened). Open that visit goes to the
 * existing visit (add treatments, change the bill); the other button says the second visit is intended.
 */
export function AlreadyLoggedBanner({
  patientName,
  visits,
  onOpen,
  onSecondVisit,
}: {
  patientName: string;
  visits: LoggedTodayVisit[];
  onOpen: (visitId: string) => void;
  onSecondVisit: () => void;
}) {
  if (visits.length === 0) return null;
  const first = visits[0];
  const who = first.therapistName ? ` by ${first.therapistName}` : '';
  return (
    <div role="status" className="space-y-2 rounded-lg bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--amber-strong)]">
      <p className="font-medium">
        {patientName} already has {visits.length === 1 ? 'a visit' : `${visits.length} visits`} logged today{who}.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnSecondary} onClick={() => onOpen(first.id)}>
          Open that visit
        </button>
        <button type="button" className={btnSecondary} onClick={onSecondVisit}>
          This is a second visit
        </button>
      </div>
    </div>
  );
}
