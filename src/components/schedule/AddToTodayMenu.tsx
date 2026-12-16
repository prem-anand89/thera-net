import { useEffect, useState } from 'react';
import { pillAccent } from '@/components/ui';

/**
 * One "+ Add to queue" button on the Appointments / Walk-ins card when a desk is present: Check in (the patient is here now) or
 * Awaiting (expected later today). Two separate buttons overflowed the Workspace card header on phones.
 */
export function AddToTodayMenu({ onCheckIn, onAwaiting }: { onCheckIn: () => void; onAwaiting: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const pick = (fn: () => void) => {
    setOpen(false);
    fn();
  };
  return (
    <div className="relative ml-auto shrink-0">
      <button
        type="button"
        className={pillAccent}
        aria-label="Add to queue"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="sm:hidden">+ Add ▾</span>
        <span className="hidden sm:inline">+ Add to queue ▾</span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-[70]" onClick={() => setOpen(false)} />
          <div
            role="menu"
            className="absolute right-0 top-full z-[71] mt-1 w-60 rounded-md border border-[var(--border)] bg-[var(--surface)] py-1 shadow-lg"
          >
            <button type="button" role="menuitem" className="block w-full px-3 py-2 text-left hover:bg-[var(--paper)]" onClick={() => pick(onCheckIn)}>
              <span className="block text-sm font-medium text-[var(--ink)]">Check in</span>
              <span className="block text-xs text-[var(--muted)]">The patient is here now</span>
            </button>
            <button type="button" role="menuitem" className="block w-full px-3 py-2 text-left hover:bg-[var(--paper)]" onClick={() => pick(onAwaiting)}>
              <span className="block text-sm font-medium text-[var(--ink)]">Awaiting</span>
              <span className="block text-xs text-[var(--muted)]">Expected later today</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
