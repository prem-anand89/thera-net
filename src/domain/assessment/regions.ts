import type { RegionKey, Side } from './payload';

export interface RegionOption {
  readonly key: RegionKey;
  readonly label: string;
}

export const REGION_OPTIONS: readonly RegionOption[] = [
  { key: 'Head / Face', label: 'Head / Face' },
  { key: 'Cervical Spine', label: 'Cervical Spine' },
  { key: 'Thoracic Spine', label: 'Thoracic Spine' },
  { key: 'Lumbar Spine', label: 'Lumbar Spine' },
  { key: 'Shoulder', label: 'Shoulder / Scapula' },
  { key: 'Elbow', label: 'Elbow' },
  { key: 'Wrist / Hand', label: 'Wrist / Hand' },
  { key: 'Hip', label: 'Hip / Pelvis' },
  { key: 'Knee', label: 'Knee' },
  { key: 'Ankle / Foot', label: 'Ankle / Foot' },
];

export function regionLabel(key: string): string {
  const found = REGION_OPTIONS.find((r) => r.key === key);
  return found ? found.label : key;
}

/** How a region reads inside a sentence ("right shoulder", not "Right Shoulder / Scapula"). */
export const REGION_PROSE: Readonly<Record<RegionKey, string>> = {
  'Head / Face': 'head and face',
  'Cervical Spine': 'cervical spine',
  'Thoracic Spine': 'thoracic spine',
  'Lumbar Spine': 'lumbar spine',
  Shoulder: 'shoulder',
  Elbow: 'elbow',
  'Wrist / Hand': 'wrist and hand',
  Hip: 'hip',
  Knee: 'knee',
  'Ankle / Foot': 'ankle and foot',
};

const SIDE_WORD: Readonly<Record<string, string>> = {
  Left: 'left',
  Right: 'right',
  Bilateral: 'bilateral',
  Central: 'central',
  left: 'left',
  right: 'right',
  bilateral: 'bilateral',
};

const AXIAL_REGIONS: ReadonlySet<string> = new Set([
  'Head / Face',
  'Cervical Spine',
  'Thoracic Spine',
  'Lumbar Spine',
]);

/**
 * Side + region as a sentence phrase:
 * - Limbs: "right knee"
 * - Midline / axial regions: "right-sided lumbar spine" (bilateral stays "bilateral lumbar spine")
 * - 'Other' (history rows) is not a body region and is left out.
 */
export function regionPhrase(key: string, side?: Side | string): string {
  const w =
    key === 'Other'
      ? ''
      : (REGION_PROSE[key as RegionKey] ?? regionLabel(key).toLowerCase());
  const sd = side ? (SIDE_WORD[side] ?? '') : '';
  const axial = AXIAL_REGIONS.has(key);
  const sidePart = sd ? (axial && sd !== 'bilateral' && sd !== 'central' ? `${sd}-sided` : sd) : '';
  return [sidePart, w].filter(Boolean).join(' ');
}
