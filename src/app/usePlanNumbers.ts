import { useEffect, useSyncExternalStore } from 'react';
import { freshenPlanNumbers, onPlanNumbers, planNumbers, type PlanNumbers } from '@/domain/planNumbers';

/** For a screen that shows prices or limits: it asks for today's, and shows them as soon as they arrive. */
export function usePlanNumbers(): PlanNumbers | null {
  useEffect(freshenPlanNumbers, []);
  return useSyncExternalStore(onPlanNumbers, planNumbers);
}
