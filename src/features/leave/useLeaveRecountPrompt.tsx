import { useState, type ReactNode } from 'react';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { useSession } from '@/app/useSession';
import type { StaleLeave } from '@/domain/leaveCalendar';
import { LeaveRecountDialog } from './LeaveRecountDialog';
import { leaveToRecount, type HoursChange } from './leaveRecountCheck';

/**
 * After hours are saved: `await offer(changes, done)`. When leave no longer matches, `dialog` takes over the screen and
 * `done` runs once it closes; otherwise (or with HR off, or for someone who cannot manage leave) `done` runs at once.
 */
export function useLeaveRecountPrompt(): { offer: (changes: readonly HoursChange[], done: () => void) => Promise<void>; dialog: ReactNode } {
  const clinic = useClinic();
  const { canManageHr, isAdmin } = usePermissions();
  const { session } = useSession();
  const [prompt, setPrompt] = useState<{ items: StaleLeave[]; people: readonly HoursChange[]; done: () => void } | null>(null);

  async function offer(changes: readonly HoursChange[], done: () => void) {
    const items = canManageHr ? await leaveToRecount(clinic, changes, isAdmin ? null : session?.user?.id ?? null) : [];
    if (items.length === 0) return done();
    setPrompt({ items, people: changes, done });
  }

  const dialog = prompt ? (
    <LeaveRecountDialog
      items={prompt.items}
      people={prompt.people}
      onClose={() => {
        setPrompt(null);
        prompt.done();
      }}
    />
  ) : null;
  return { offer, dialog };
}
