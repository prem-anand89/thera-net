import type { RegionKey } from './payload';

/**
 * Kinetic-chain neighbours: the region directly above and below (owner, 2026-11-28; manual / fascial therapists
 * assess these next). Used for the Objective "Also assess" chips. DRAFT FOR PHYSIO REVIEW.
 */
export const REGION_NEIGHBOURS: Readonly<Record<RegionKey, readonly RegionKey[]>> = {
  'Head / Face': ['Cervical Spine'],
  'Cervical Spine': ['Head / Face', 'Thoracic Spine', 'Shoulder'],
  'Thoracic Spine': ['Cervical Spine', 'Lumbar Spine', 'Shoulder'],
  'Lumbar Spine': ['Thoracic Spine', 'Hip'],
  Shoulder: ['Cervical Spine', 'Thoracic Spine', 'Elbow'],
  Elbow: ['Shoulder', 'Wrist / Hand'],
  'Wrist / Hand': ['Elbow'],
  Hip: ['Lumbar Spine', 'Knee'],
  Knee: ['Hip', 'Ankle / Foot'],
  'Ankle / Foot': ['Knee'],
};

export interface AlsoAssessChip {
  region: RegionKey;
  reason: 'secondary' | 'surgery' | 'injury' | 'pain' | 'neighbour';
}

/** At most `max` chips: secondary complaints, then past surgery / injury / ongoing pain, then neighbours; never the primary or an already-examined region. */
export function alsoAssessChips(args: {
  primary: RegionKey | '';
  secondary: readonly RegionKey[];
  /** Past surgery / injury rows, and past pain episodes that are still ongoing. */
  past: readonly { region: RegionKey; kind: 'surgery' | 'injury' | 'pain' }[];
  examined: readonly string[];
  /** Neighbours from the complaint's areas (`neighbourRegions`); replaces the region table when given. */
  neighbours?: readonly RegionKey[];
  max?: number;
}): AlsoAssessChip[] {
  const skip = new Set<string>([args.primary, ...args.examined]);
  const out: AlsoAssessChip[] = [];
  const add = (region: RegionKey, reason: AlsoAssessChip['reason']) => {
    if (skip.has(region)) return;
    skip.add(region);
    out.push({ region, reason });
  };
  args.secondary.forEach((r) => add(r, 'secondary'));
  args.past.forEach((r) => add(r.region, r.kind));
  if (args.neighbours) args.neighbours.forEach((r) => add(r, 'neighbour'));
  else if (args.primary) REGION_NEIGHBOURS[args.primary].forEach((r) => add(r, 'neighbour'));
  return out.slice(0, args.max ?? 3);
}
