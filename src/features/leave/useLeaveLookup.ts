import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos } from '@/services';
import { leaveLookup, type LeaveLookup } from '@/domain/leave';

/**
 * Approved leave for the Schedule and the staff booking sheet, read from the pulled `therapist_leave_days` store.
 * Before the first pull (or with HR off) there is no leave, so it reads as "nobody is away".
 */
export function useLeaveLookup(clinicId: string): LeaveLookup {
  const days = useLiveQuery(() => repos.therapistLeaveDays.listByClinic(clinicId), [clinicId]);
  return useMemo(() => leaveLookup((days ?? []).map((d) => ({ therapistId: d.therapistId, date: d.leaveDate, part: d.halfDay }))), [days]);
}
