import { useEffect, useRef, useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { useSelfAttendance } from '@/app/SelfAttendance';
import { clinicTimezone } from '@/domain/clinicRegion';
import { pillSmNeutral } from '@/components/ui';
import { formatClinicTime } from './deskTime';
import { useClockActions } from './useClockActions';

/** A compact clock pill in the header for people with their own login: one tap to clock in, a small menu to clock out. */
export function ClockChip() {
  const { eligible, deskPinOnly, open } = useSelfAttendance();
  if (!eligible || (deskPinOnly && !open)) return null;
  return <ClockChipInner />;
}

function ClockChipInner() {
  const clinic = useClinic();
  const { open } = useSelfAttendance();
  const { clockIn, clockOut, busy, error, confirm } = useClockActions();
  const [menu, setMenu] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const since = open ? formatClinicTime(open.startedAt, clinicTimezone(clinic)) : '';

  // The menu stays open while clocking out so a failure shows its reason; it closes once the person is out.
  useEffect(() => {
    if (!open) setMenu(false);
  }, [open]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setMenu(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  // Shared pill shape. 44px tall on phones; below 400px only the dot and the short word show.
  const chip =
    'flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold disabled:opacity-60 desktop:min-h-0 desktop:py-1';

  return (
    <div ref={rootRef} className="relative shrink-0" data-testid="clock-chip">
      {open ? (
        <button
          type="button"
          className={`${chip} border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]`}
          aria-expanded={menu}
          aria-haspopup="menu"
          onClick={() => setMenu((m) => !m)}
        >
          <span aria-hidden="true" data-state="in" className="h-2 w-2 shrink-0 rounded-full bg-[var(--teal)]" />
          <span className="min-[400px]:hidden group-data-[tight3]/hdr:inline">In</span>
          <span className="hidden min-[400px]:inline group-data-[tight3]/hdr:hidden">In {since}</span>
        </button>
      ) : (
        <button
          type="button"
          className={`${chip} border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--paper)]`}
          aria-label="Clock in"
          title="Clock in"
          disabled={busy}
          onClick={clockIn}
        >
          <span aria-hidden="true" data-state="out" className="h-2 w-2 shrink-0 rounded-full bg-[var(--muted)]" />
          <span className="group-data-[tight3]/hdr:hidden">Clock in</span>
          <svg aria-hidden="true" className="hidden h-4 w-4 group-data-[tight3]/hdr:block" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <circle cx="8" cy="8" r="6" />
            <path d="M8 4.5V8l2.5 1.5" />
          </svg>
        </button>
      )}
      {menu && open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-40 mt-1 w-56 space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 shadow-lg"
        >
          <p className="text-sm text-[var(--ink)]">In since {since}</p>
          {error && <p className="text-xs text-[var(--rust)]">{error}</p>}
          <button
            type="button"
            role="menuitem"
            className={`${pillSmNeutral} min-h-[44px] w-full justify-center desktop:min-h-0`}
            disabled={busy}
            onClick={() => {
              clockOut();
            }}
          >
            Clock out
          </button>
        </div>
      )}
      {!open && error && (
        <p role="alert" className="absolute right-0 top-full z-40 mt-1 w-56 rounded-lg border border-[var(--rust)] bg-[var(--surface)] p-2 text-xs text-[var(--rust)]">
          {error}
        </p>
      )}
      {confirm}
    </div>
  );
}
