import { useEffect, useState } from 'react';
import { useEntitlements } from '@/app/useEntitlements';
import { attendanceService } from '@/services/attendanceService';
import { leaveService } from '@/services/leaveService';
import type { Clinic } from '@/domain/types';

const REFRESH_MS = 5 * 60 * 1000;

/** Fired by the Leave screens after a change, so the pending badge updates at once instead of at the next refresh. */
export const LEAVE_CHANGED_EVENT = 'thera:leave-changed';

/**
 * Whether the Team item shows (an admin or manager, HR on for the clinic) and how many leave requests wait for a
 * decision. The count is a server read, refreshed on a slow timer and when the window regains focus; offline or on an
 * error it reads 0 rather than a stale number.
 */
export function useTeamLeaveNav(clinic: Clinic | undefined, role: string): { show: boolean; pending: number; waiting: number; total: number } {
  const entitlements = useEntitlements(clinic?.id ?? '');
  const show = Boolean(clinic) && (role === 'admin' || role === 'manager') && Boolean(clinic?.hrEnabled) && entitlements.can('hr');
  const [pending, setPending] = useState(0);
  // Attendance items waiting on an admin or manager (fix requests, checks, mismatches, comp-off); the Attendance tab's badge.
  const [waiting, setWaiting] = useState(0);
  const clinicId = clinic?.id;

  useEffect(() => {
    if (!show || !clinicId) {
      setPending(0);
      setWaiting(0);
      return;
    }
    let cancelled = false;
    const refresh = () => {
      leaveService
        .pendingCount(clinicId)
        .then((n) => {
          if (!cancelled) setPending(n);
        })
        .catch(() => {
          if (!cancelled) setPending(0);
        });
      attendanceService
        .waiting(clinicId)
        .then((n) => {
          if (!cancelled) setWaiting(n);
        })
        .catch(() => {
          if (!cancelled) setWaiting(0);
        });
    };
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    window.addEventListener('focus', refresh);
    window.addEventListener(LEAVE_CHANGED_EVENT, refresh);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener(LEAVE_CHANGED_EVENT, refresh);
    };
  }, [show, clinicId]);

  return { show, pending, waiting, total: pending + waiting };
}
