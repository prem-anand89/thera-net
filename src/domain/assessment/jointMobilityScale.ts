/**
 * Joint mobility (accessory motion) scale — Kaltenborn 0–6 (owner, 2026-11-28, "option D"): the therapist taps a
 * number; the print shows number + words. Old notes stored Maitland-style I–IV; those are never remapped and read
 * exactly as before.
 */
export interface MobilityGrade {
  readonly value: string; // stored value
  readonly short: string; // chip caption / key
  readonly words: string; // print wording
}

export const KALTENBORN_GRADES: readonly MobilityGrade[] = [
  { value: '0', short: 'Ankylosed', words: 'ankylosed (no movement)' },
  { value: '1', short: 'Considerable hypo', words: 'considerable hypomobility' },
  { value: '2', short: 'Slight hypo', words: 'slight hypomobility' },
  { value: '3', short: 'Normal', words: 'normal' },
  { value: '4', short: 'Slight hyper', words: 'slight hypermobility' },
  { value: '5', short: 'Considerable hyper', words: 'considerable hypermobility' },
  { value: '6', short: 'Unstable', words: 'unstable (hypermobility with instability)' },
];

const LEGACY = new Set(['I', 'II', 'III', 'IV']);

export function isLegacyMobilityGrade(value: string | undefined): boolean {
  return LEGACY.has((value ?? '').trim());
}

/** "grade 2 — slight hypomobility"; a legacy "III" or anything else is returned as typed. */
export function jointMobilityText(value: string | undefined): string {
  const v = (value ?? '').trim();
  if (!v) return '';
  const hit = KALTENBORN_GRADES.find((g) => g.value === v);
  if (hit) return `grade ${hit.value} — ${hit.words}`;
  return v;
}

export type FindingTone = 'clear' | 'neutral' | 'caution' | 'concern';

/**
 * One colour rule for editor and print (review 2026-11-28, H4): 3 normal → clear; 2 / 4 slight (often normal
 * variation) → neutral; 1 / 5 considerable → caution; 0 ankylosed / 6 unstable → concern. Legacy I–IV and free
 * text → neutral.
 */
export function mobilityTone(value: string | undefined): FindingTone {
  switch ((value ?? '').trim()) {
    case '3':
      return 'clear';
    case '1':
    case '5':
      return 'caution';
    case '0':
    case '6':
      return 'concern';
    default:
      return 'neutral';
  }
}
