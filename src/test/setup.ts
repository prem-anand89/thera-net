import { setPlanNumbers } from '@/domain/planNumbers';
import { startingPlanNumbers } from './planNumbers';

// Every test starts as a device that has the plan numbers. A test about not having them calls `setPlanNumbers(null)`.
setPlanNumbers(startingPlanNumbers());
