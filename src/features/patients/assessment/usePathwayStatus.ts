import { useMemo } from 'react';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import type { EpisodeNote } from '@/domain/sports/episode';
import { buildPathwayStatus, type PathwayStatus } from '@/domain/sports/pathwayStatus';

/**
 * The gate context, built once (see `domain/sports/pathwayStatus.ts`). Every sports screen reads gate results, the phase
 * summary and the involved side from here; the context is never built anywhere else.
 */
export function usePathwayStatus(
  payload: AssessmentPayloadV14,
  episode: readonly EpisodeNote[],
  onDate: string,
): PathwayStatus {
  return useMemo(() => buildPathwayStatus({ payload, episode, onDate }), [payload, episode, onDate]);
}
