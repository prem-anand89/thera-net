import type { FindingTone } from './jointMobilityScale';

/**
 * Neurological screen rules shared by the editor and the print (review 2026-11-28, H6). Myotomes keep full MRC
 * 0–5 (owner: a weak / absent label is not enough to grade a nerve injury).
 */
export type NeuroGroup = 'dermatomes' | 'myotomes' | 'reflexes';

export function neuroTone(group: NeuroGroup, value: string | undefined): FindingTone {
  const v = (value ?? '').trim();
  if (!v) return 'neutral';
  if (group === 'dermatomes') {
    if (v === 'Absent') return 'concern';
    if (v === 'Normal') return 'neutral';
    return 'caution';
  }
  if (group === 'myotomes') {
    const n = parseInt(v, 10);
    if (Number.isNaN(n) || n >= 5) return 'neutral';
    return n === 4 ? 'caution' : 'concern';
  }
  if (v === '2+') return 'neutral';
  if (v === '0' || v === '4+') return 'concern';
  return 'caution';
}

/** Upper motor neurone signs offered for spine regions (H6.4). Stored as `objective.neuroScreen.umn`. */
export const UMN_SIGNS = ["Hoffmann's", 'Babinski', 'Ankle clonus'] as const;
export type UmnResult = 'Negative' | 'Positive';
export type UmnSigns = Partial<Record<string, { R?: UmnResult; L?: UmnResult }>>;

export const UMN_REGIONS: ReadonlySet<string> = new Set([
  'Cervical Spine',
  'Thoracic Spine',
  'Lumbar Spine',
]);

/** Beighton score 0–9 (H5). The key lists the manoeuvres and the usual cut-offs; the print states only the score. */
export const BEIGHTON_KEY: readonly { label: string; text: string }[] = [
  { label: '2', text: '5th finger passive extension > 90° (1 each side)' },
  { label: '2', text: 'Thumb passively to the forearm (1 each side)' },
  { label: '2', text: 'Elbow hyperextension > 10° (1 each side)' },
  { label: '2', text: 'Knee hyperextension > 10° (1 each side)' },
  { label: '1', text: 'Palms flat on the floor, knees straight' },
  { label: '≥', text: 'Generalised hypermobility usually ≥ 6 children, ≥ 5 adults, ≥ 4 over 50' },
];

export function isBeightonScore(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 9;
}
