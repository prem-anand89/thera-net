/**
 * Session-note measures added by hand (Objective → "+ ROM", "+ Strength / MMT"…). The name must say what was measured
 * and on which side ("Knee flexion (R)", not "ROM"): it is what the note, the print and the next session's "Last" show,
 * and "Last" is matched on it, so a vague name would compare a knee with a shoulder.
 */
import type { RegionKey } from './assessment/payload';

export type MeasureKind = 'rom' | 'strength' | 'functional' | 'balance' | 'tone' | 'special';
export type MeasureSide = 'R' | 'L' | 'both';

export const MEASURE_SIDES: readonly { value: MeasureSide; label: string }[] = [
  { value: 'R', label: 'Right' },
  { value: 'L', label: 'Left' },
  { value: 'both', label: 'Both' },
];

const REGION_PREFIX: Readonly<Record<RegionKey, string>> = {
  'Head / Face': '',
  'Cervical Spine': 'Cervical',
  'Thoracic Spine': 'Thoracic',
  'Lumbar Spine': 'Lumbar',
  Shoulder: 'Shoulder',
  Elbow: 'Elbow',
  'Wrist / Hand': 'Wrist',
  Hip: 'Hip',
  Knee: 'Knee',
  'Ankle / Foot': 'Ankle',
};

/** Muscle groups listed under a joint without naming it ("Flexors" under Shoulder). */
const NEEDS_JOINT = /^(flexors|extensors|abductors|adductors|(external|internal) rotators|dorsiflexors|plantarflexors|invertors|evertors)\b/i;
/** Listed under both the knee and the ankle. */
const NEEDS_JOINT_TEST = new Set(['Anterior drawer']);

/** The item already carries its side ("Rotation (L)"), so none is asked for or added. */
export const namesOwnSide = (item: string): boolean => /\((L|R)\)$/.test(item);

const isMidline = (region: RegionKey | ''): boolean => region === 'Head / Face' || region.endsWith('Spine');

/** Whether a side must be chosen first. Functional and balance tests are often done on both legs, so theirs is optional. */
export function needsSide(kind: MeasureKind, region: RegionKey | '', item = ''): boolean {
  if (namesOwnSide(item)) return false;
  if (kind === 'tone') return true;
  return (kind === 'rom' || kind === 'strength' || kind === 'special') && !isMidline(region);
}

function withJoint(region: RegionKey | '', item: string): string {
  const joint = region ? REGION_PREFIX[region] : '';
  return joint ? `${joint} ${item.charAt(0).toLowerCase()}${item.slice(1)}` : item;
}

/** `listed` = picked from the region's list; a typed item is taken as written, since the person names the joint. */
export function measureName(opts: {
  kind: MeasureKind;
  region: RegionKey | '';
  item: string;
  side: MeasureSide | null;
  listed: boolean;
}): string {
  const { kind, region, side, listed } = opts;
  const item = opts.item.trim();
  if (!item) return '';
  let name = item;
  if (kind === 'rom' && listed) name = withJoint(region, item);
  if (kind === 'strength') {
    if (listed && NEEDS_JOINT.test(item)) name = withJoint(region, item);
    if (!/strength/i.test(name)) name = `${name} strength`;
  }
  if (kind === 'special' && listed && NEEDS_JOINT_TEST.has(item) && region) {
    name = `${item}, ${REGION_PREFIX[region].toLowerCase()}`;
  }
  if (kind === 'tone') name = `Tone (MAS): ${item.charAt(0).toLowerCase()}${item.slice(1)}`;
  if (!side || namesOwnSide(item)) return name;
  return `${name} (${side})`;
}

/** Prone hang is a heel-height difference in cm; jaw movements are measured in different ways, so theirs is left open. */
export function measureUnit(kind: MeasureKind, region: RegionKey | '', item: string): string {
  if (kind === 'strength') return '/5';
  if (kind !== 'rom' || region === 'Head / Face') return '';
  return /prone hang/i.test(item) ? 'cm' : '°';
}
