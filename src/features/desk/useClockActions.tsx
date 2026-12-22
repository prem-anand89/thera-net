import { useCallback, useState, type ReactNode } from 'react';
import { useSelfAttendance } from '@/app/SelfAttendance';
import { ConfirmDialog } from '@/components/ui';

/**
 * The one place a person clocks themselves in or out from the header chip, the account menu and the banner, so the
 * day-off confirm and the busy/error behaviour are identical everywhere. Render `confirm` once next to the buttons.
 */
export function useClockActions(): {
  clockIn: () => void;
  clockOut: (at?: 'now' | 'scheduled_end') => void;
  busy: boolean;
  error: string | null;
  confirm: ReactNode;
} {
  const sa = useSelfAttendance();
  const [asking, setAsking] = useState(false);
  const { dayOff, open, clockIn: doClockIn, clockOut: doClockOut } = sa;

  const clockIn = useCallback(() => {
    // Only a day off, and only when not already in, asks first; a working day clocks in at once.
    if (dayOff && !open) setAsking(true);
    else void doClockIn();
  }, [dayOff, open, doClockIn]);
  const clockOut = useCallback((at: 'now' | 'scheduled_end' = 'now') => void doClockOut(at), [doClockOut]);

  const confirm = (
    <ConfirmDialog
      open={asking}
      title="Clock in on your day off?"
      message="It is your day off. This will count toward comp off once an admin approves it."
      confirmLabel="Clock in"
      cancelLabel="Cancel"
      onConfirm={() => {
        setAsking(false);
        void doClockIn();
      }}
      onCancel={() => setAsking(false)}
    />
  );
  return { clockIn, clockOut, busy: sa.busy, error: sa.error, confirm };
}
