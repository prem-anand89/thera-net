/** Words for the sports codes a print shows. Pure. */
import type { FatigueProtocol, LandingEntry, LandingFault, LandingQuality } from './types';

const QUALITY: Record<LandingQuality, string> = { good: 'Good', fair: 'Fair', poor: 'Poor' };
const FAULT: Record<LandingFault, string> = { knee_collapse: 'knee collapse', stiff_landing: 'stiff landing', trunk_lean: 'trunk lean' };
const PROTOCOL: Record<FatigueProtocol, string> = {
  post_fitness_test: 'after a fitness test', two_min_block: 'after a 2-minute block', to_7_10_fatigue: 'to 7/10 fatigue', custom: 'own method',
};

export const qualityLabel = (q: LandingQuality): string => QUALITY[q];
/** "after a fitness test"; a word the app does not know is returned as it is. */
export const fatigueLabel = (p: string): string => PROTOCOL[p as FatigueProtocol] ?? p;
/** "fair (knee collapse)", "good", or null with nothing recorded. */
export function landingText(l: LandingEntry | undefined): string | null {
  const faults = (l?.faults ?? []).map((f) => FAULT[f]).filter(Boolean);
  if (!l?.quality) return faults.length ? faults.join(', ') : null;
  return `${l.quality}${faults.length ? ` (${faults.join(', ')})` : ''}`;
}
