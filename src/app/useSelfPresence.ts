import { useEffect, useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { useSession } from '@/app/useSession';
import { usePermissions } from '@/app/usePermissions';
import { useLeavePeople } from '@/features/leave/useLeavePeople';
import { clinicToday } from '@/domain/clinicRegion';
import { shiftTimesToday } from '@/domain/shiftTimes';
import { db } from '@/lib/db';
import { getSupabase } from '@/lib/supabase';

/**
 * A therapist or support-staff member with their own login is marked "in" when they open the app during a working day:
 * `record_self_presence` once per clinic, login and clinic-day (remembered in `db.meta`, set only after the call
 * succeeds so an offline open retries). Never for the shared desk, a day off or a closed day. Errors are swallowed.
 * Must be called inside the clinic context.
 */
export function useSelfPresence(): void {
  const clinic = useClinic();
  const { session } = useSession();
  const { hrOn, isSharedDesk } = usePermissions();
  const people = useLeavePeople(clinic, false, { includeOwnStaff: hrOn && !isSharedDesk });
  const userId = session?.user?.id;
  // Bumped when the app regains focus, so a tab left open past midnight re-checks for the new clinic-day.
  const [wake, setWake] = useState(0);
  const enabled = hrOn && !isSharedDesk && Boolean(userId);

  useEffect(() => {
    if (!enabled) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') setWake((n) => n + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !userId || !people) return;
    const me = people.find((p) => p.userId === userId);
    if (!me) return;
    const now = new Date();
    const { start, end } = shiftTimesToday(me, clinic, now);
    if (!start) return;
    const key = `self-presence:${clinic.id}:${userId}:${clinicToday(clinic, now)}`;
    void (async () => {
      try {
        if ((await db.meta.get(key))?.value) return;
        const supabase = getSupabase();
        if (!supabase) return;
        const { error } = await supabase.rpc('record_self_presence', {
          p_clinic: clinic.id,
          p_scheduled_start: start,
          p_scheduled_end: end,
        });
        if (error) return;
        await db.meta.put({ key, value: '1' });
      } catch {
        // Non-critical: the next open tries again.
      }
    })();
  }, [enabled, userId, people, clinic, wake]);
}

/** Renders nothing; lets the shell run the hook inside the clinic context. */
export function SelfPresence(): null {
  useSelfPresence();
  return null;
}
