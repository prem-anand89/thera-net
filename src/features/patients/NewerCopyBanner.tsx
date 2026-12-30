import { Button } from '@/components/Button';
import type { ConsultationNote } from '@/domain/types';
import { formatDateDM } from '@/domain/fiscalYear';
import { dateInZone } from '@/domain/assessment/clinicalPicture';

/** Shown when the note was changed on another device while it is open here. Saving waits until one copy is chosen. */
export function NewerCopyBanner({
  newer,
  hasChanges,
  zone,
  onOpen,
  onKeepMine,
}: {
  newer: ConsultationNote;
  /** Something typed here is not saved yet. */
  hasChanges: boolean;
  /** The clinic's zone; without one, the device's own. */
  zone?: string;
  onOpen: () => void;
  onKeepMine: () => void;
}) {
  const at = new Date(newer.updatedAt);
  const when = Number.isNaN(at.getTime())
    ? ''
    : ` on ${formatDateDM(dateInZone(at, zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone))} at ${at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zone })}`;
  return (
    <div
      role="alert"
      data-testid="newer-copy-banner"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--amber)] bg-[var(--amber-light)] px-3.5 py-2.5 text-sm text-[var(--ink)]"
    >
      <span className="min-w-0 flex-1 basis-60">
        <strong>This note was changed on another device{when}.</strong>{' '}
        {hasChanges
          ? 'What you typed here since is not saved. Opening the newer copy drops it; keeping yours replaces the other copy.'
          : 'You are looking at the older copy.'}
      </span>
      <span className="flex flex-wrap gap-2">
        <Button
          type="button"
          onClick={onOpen}
          className="rounded-lg bg-[var(--teal)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--teal-strong)]"
        >
          Open the newer copy
        </Button>
        {hasChanges && (
          <Button
            type="button"
            onClick={onKeepMine}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--teal)]"
          >
            Keep mine
          </Button>
        )}
      </span>
    </div>
  );
}
