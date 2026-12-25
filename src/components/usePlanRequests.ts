import { useEffect, useState } from 'react';
import { planRequestService, type PlanRequest } from '@/services/planRequestService';

const CHANGED = 'theranet:plan-requested';
/** Tells every open screen that a request was just sent. */
export const announcePlanRequest = () => window.dispatchEvent(new Event(CHANGED));

/** The clinic's unanswered upgrade requests. null while loading; empty when they cannot be read (offline). */
export function usePlanRequests(clinicId: string, enabled: boolean): PlanRequest[] | null {
  const [requests, setRequests] = useState<PlanRequest[] | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let gone = false;
    const load = () =>
      void planRequestService
        .open(clinicId)
        .catch(() => [])
        .then((r) => !gone && setRequests(r));
    load();
    window.addEventListener(CHANGED, load);
    return () => {
      gone = true;
      window.removeEventListener(CHANGED, load);
    };
  }, [clinicId, enabled]);
  return requests;
}
