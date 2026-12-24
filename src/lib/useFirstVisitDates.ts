import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { firstVisitDates } from '@/domain/noteEntry';
import type { UUID } from '@/domain/types';
import { repos } from '@/services';

/**
 * Each patient's first visit date across the whole clinic (any therapist, department or date filter), so a list that
 * loads only some visits still knows which ones are follow-ups. Undefined while loading, or when `enabled` is false.
 */
export function useFirstVisitDates(clinicId: UUID, enabled: boolean): ReadonlyMap<UUID, string> | undefined {
  const visits = useLiveQuery(
    () => (enabled ? repos.visits.list({ clinicId }) : undefined),
    [clinicId, enabled]
  );
  return useMemo(() => (visits ? firstVisitDates(visits) : undefined), [visits]);
}
