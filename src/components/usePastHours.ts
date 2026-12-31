import { useCallback, useEffect, useRef, useState } from 'react';
import { NO_HOURS_HISTORY, hoursHistory, type HoursHistory } from '@/domain/hoursHistory';
import { HOURS_START_CHANGED_EVENT, hoursHistoryService } from '@/services/hoursHistoryService';

/** Hours as they were before each change, read again whenever `changedKey` (the live hours) or a start date changes. */
export function usePastHours(clinicId: string, on: boolean, changedKey: string): { history: HoursHistory; state?: 'loading' | 'failed' } {
  const [got, setGot] = useState<{ clinicId: string; history: HoursHistory; failed: boolean } | null>(null);
  const seq = useRef(0);
  const load = useCallback(() => {
    if (!on) return;
    const mine = ++seq.current;
    hoursHistoryService.list(clinicId).then(
      (entries) => mine === seq.current && setGot({ clinicId, history: hoursHistory(entries), failed: false }),
      () => mine === seq.current && setGot({ clinicId, history: NO_HOURS_HISTORY, failed: true })
    );
  }, [clinicId, on]);
  useEffect(() => {
    load();
    return () => {
      seq.current += 1;
    };
  }, [load, changedKey]);
  useEffect(() => {
    window.addEventListener(HOURS_START_CHANGED_EVENT, load);
    window.addEventListener('online', load);
    return () => {
      window.removeEventListener(HOURS_START_CHANGED_EVENT, load);
      window.removeEventListener('online', load);
    };
  }, [load]);
  if (!on) return { history: NO_HOURS_HISTORY };
  if (got?.clinicId !== clinicId) return { history: NO_HOURS_HISTORY, state: 'loading' };
  return { history: got.history, state: got.failed ? 'failed' : undefined };
}
