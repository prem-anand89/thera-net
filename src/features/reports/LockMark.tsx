/** A small mark beside a month whose therapist pay is locked: its figures are the saved record, not a live sum. */
export function LockMark() {
  return (
    <span className="ml-1.5 inline-flex items-center rounded bg-[var(--paper)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]" title="Pay locked: these figures are the saved record">
      Locked
    </span>
  );
}
