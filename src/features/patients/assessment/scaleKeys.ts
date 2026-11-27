import { KALTENBORN_GRADES } from '@/domain/assessment/jointMobilityScale';

export interface ScaleKeyRow {
  readonly label: string;
  readonly text: string;
}

/** Kaltenborn 0–6 accessory joint mobility scale key (owner, 2026-11-28). */
export const KALTENBORN_SCALE_KEY: readonly ScaleKeyRow[] = KALTENBORN_GRADES.map((g) => ({
  label: g.value,
  text: g.short.toLowerCase() === g.words.toLowerCase() ? g.short : `${g.short} — ${g.words}`,
}));

/** Standard MRC 0–5 manual muscle testing scale key. */
export const MMT_SCALE_KEY: readonly ScaleKeyRow[] = [
  { label: '0', text: 'none' },
  { label: '1', text: 'flicker' },
  { label: '2', text: 'movement without gravity' },
  { label: '3', text: 'against gravity' },
  { label: '4', text: 'against some resistance' },
  { label: '5', text: 'normal' },
];

/** Deep tendon reflex 0–4+ grading key. */
export const REFLEX_SCALE_KEY: readonly ScaleKeyRow[] = [
  { label: '0', text: 'absent' },
  { label: '1+', text: 'reduced' },
  { label: '2+', text: 'normal' },
  { label: '3+', text: 'brisk' },
  { label: '4+', text: 'very brisk with clonus' },
];

/** Maitland mobilisation I–V treatment grading key. */
export const MAITLAND_SCALE_KEY: readonly ScaleKeyRow[] = [
  { label: 'I', text: 'small amplitude early range' },
  { label: 'II', text: 'large amplitude within range' },
  { label: 'III', text: 'large amplitude into resistance' },
  { label: 'IV', text: 'small amplitude into resistance' },
  { label: 'V', text: 'small-amplitude thrust at end range' },
];
