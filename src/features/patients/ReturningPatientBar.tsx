import { Button } from '@/components/Button';
import { pillAccent } from '@/components/ui';
import type { ReturnGap } from '@/domain/episodeOfCare';
import { formatDateDMY } from '@/domain/fiscalYear';

/** Asked once when a patient comes back after a long gap: a new problem must not start from the old one's findings. */
export function ReturningPatientBar({
  gap, busy, onSame, onNew,
}: {
  gap: ReturnGap;
  busy: boolean;
  onSame: () => void;
  onNew: () => void;
}) {
  return (
    <div
      role="group"
      aria-label="Returning patient"
      data-testid="returning-patient-bar"
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border border-[var(--amber)]/35 bg-[var(--amber-light)] px-3.5 py-2.5 text-xs text-[var(--amber-strong)]"
    >
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-sm font-semibold">Same problem or a new one?</p>
        <p>
          Last seen {formatDateDMY(gap.lastSeenOn)}, then a {gap.days}-day break. A new problem starts fresh; earlier notes are kept.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" className={pillAccent} disabled={busy} onClick={onSame}>
          Same problem
        </Button>
        <Button type="button" className={pillAccent} disabled={busy} onClick={onNew}>
          New problem
        </Button>
      </div>
    </div>
  );
}
