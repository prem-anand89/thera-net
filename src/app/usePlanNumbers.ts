import { useSyncExternalStore } from 'react';
import { onPlanNumbers, planNumbers, type PlanNumbers } from '@/domain/planNumbers';

/** For a screen that shows prices or limits: it shows them as soon as they arrive. */
export const usePlanNumbers = (): PlanNumbers | null => useSyncExternalStore(onPlanNumbers, planNumbers);
