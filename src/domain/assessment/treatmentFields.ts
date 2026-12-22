import type { RegionKey } from './payload';

/**
 * Which dose fields each manual-therapy technique shows by default (owner, 2026-11-28). Uses existing
 * `InterventionDoseV14` fields only; nothing is hidden once it has a value. DRAFT FOR PHYSIO REVIEW.
 */
export type DoseField = 'grade' | 'duration' | 'location' | 'parameters' | 'contraindications';

export const JOINT_MOB_TECHNIQUES = [
  'Maitland',
  'Mulligan (MWM)',
  'SNAG',
  'Kaltenborn',
  'HVT (thrust)',
  'Other',
] as const;

export const MANUAL_TECHNIQUE_FIELDS: Readonly<Record<string, readonly DoseField[]>> = {
  'Joint mobilisation': ['grade', 'location', 'duration', 'parameters'],
  Manipulation: ['location', 'contraindications'],
  'Taping/KT': ['parameters', 'location'],
  'Dry needling': ['location', 'parameters', 'contraindications'],
  MFR: ['location', 'duration'],
  'Fascial Manipulation (FM)': ['location', 'duration'],
  'Muscle Energy Technique (METs)': ['location', 'duration'],
};
const DEFAULT_MANUAL_FIELDS: readonly DoseField[] = ['location', 'duration'];

export function manualFieldsFor(technique: string): readonly DoseField[] {
  return MANUAL_TECHNIQUE_FIELDS[technique] ?? DEFAULT_MANUAL_FIELDS;
}

/** Exercise dose quick fills. */
export const EXERCISE_PRESETS: readonly {
  label: string;
  sets: number;
  reps?: number;
  hold?: number;
}[] = [
  { label: '3×10', sets: 3, reps: 10 },
  { label: '3×12', sets: 3, reps: 12 },
  { label: '3×15', sets: 3, reps: 15 },
  { label: '3×30s hold', sets: 3, hold: 30 },
];

/** Load-management fields shown by default per region group (owner, 2026-11-28; Lift cap folded into Restrictions & precautions 2026-12-08). */
export type LoadField =
  | 'weightBearing'
  | 'romLimit'
  | 'brace'
  | 'restrictions'
  | 'sling'
  | 'motionPermission';

export type RegionGroup = 'lower' | 'upper' | 'spine' | 'other';

export function regionGroup(region: string): RegionGroup {
  if (region === 'Hip' || region === 'Knee' || region === 'Ankle / Foot') return 'lower';
  if (region === 'Shoulder' || region === 'Elbow' || region === 'Wrist / Hand') return 'upper';
  if (region === 'Cervical Spine' || region === 'Thoracic Spine' || region === 'Lumbar Spine')
    return 'spine';
  return 'other';
}

export const LOAD_FIELDS_BY_GROUP: Readonly<Record<RegionGroup, readonly LoadField[]>> = {
  lower: ['weightBearing', 'romLimit', 'brace', 'restrictions'],
  upper: ['motionPermission', 'sling', 'romLimit', 'restrictions'],
  spine: ['brace', 'restrictions'],
  other: ['restrictions'],
};

const ALL_LOAD_FIELDS: readonly LoadField[] = [
  'weightBearing',
  'romLimit',
  'brace',
  'sling',
  'motionPermission',
  'restrictions',
];

/** No region chosen yet → every field (narrowed once a region is set; review 2026-11-28). */
export function loadFieldsFor(region: RegionKey | string): readonly LoadField[] {
  if (!region.trim()) return ALL_LOAD_FIELDS;
  return LOAD_FIELDS_BY_GROUP[regionGroup(region)];
}
