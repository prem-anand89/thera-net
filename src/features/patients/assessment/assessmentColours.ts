/**
 * The Assessment editor's colour rules — one meaning per colour, used the same way everywhere
 * (owner, 2026-11-24). Colour is never the only cue: the text and ✓ stay.
 *
 *   concern (rust)  — a concerning finding: red flag Yes, aggravating factors, high pain
 *   caution (amber) — caution: a precaution Yes, caution conditions and allergies, ⚠ symptoms
 *   clear   (moss)  — clear or relieving: "No red flags" confirmed, easing factors, None / NKDA
 *   neutral (teal)  — selected, with no clinical meaning (everything else)
 *
 * Selected states (owner, 2026-11-24): rust, amber and moss are light tints with a coloured border and dark text of the
 * same hue; neutral is a refined muted dark slate-teal (`--teal-mid`) with white text. Deep solid brand teal (`--teal`)
 * stays for primary action buttons only. Selected and unselected chips keep the same size and border width, so toggling
 * never moves anything.
 */
import type { ChartSymptom } from '@/domain/assessment/payload';
import type { FillStrength } from '@/domain/assessment/chartLayers';

export type Tone = 'neutral' | 'caution' | 'concern' | 'clear';

const SELECTED: Record<Tone, string> = {
  neutral: 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white',
  caution: 'border-[var(--amber)] bg-[var(--amber-light)] text-[var(--amber-strong)]',
  concern: 'border-[var(--rust)] bg-[var(--rust-light)] text-[var(--rust)]',
  clear: 'border-[var(--moss)] bg-[var(--moss-light)] text-[var(--moss-strong)]',
};
const UNSELECTED =
  'border-[var(--border)] bg-[var(--paper)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]';

/** Border + background + text classes for a chip or segment button in the given tone. */
export function toneClasses(tone: Tone, selected: boolean): string {
  return selected ? SELECTED[tone] : UNSELECTED;
}

/** Selected pain score colour: 0–3 clear, 4–6 caution, 7–10 concern. */
export function painScoreTone(score: number): Tone {
  return score >= 7 ? 'concern' : score >= 4 ? 'caution' : 'clear';
}

/* ---- Body chart (owner, 2026-11-24): the chart's existing light colours, faded by recency ---- */

/** RGB of each symptom's colour on the chart (the colours the chart already used). */
export const CHART_SYMPTOM_RGB: Readonly<Record<ChartSymptom, readonly [number, number, number]>> = {
  Pain: [244, 63, 94],
  Stiffness: [245, 158, 11],
  Weakness: [20, 184, 166],
  'Numbness/tingling': [99, 102, 241],
  // A steel blue rather than slate, so swelling never reads as the grey surgery / injury ground (owner review 2026-11-24).
  Swelling: [71, 128, 168],
};

/** Fill opacity by recency: today's primary strongest, older past pain faintest. */
export const CHART_STRENGTH_ALPHA: Readonly<Record<FillStrength, number>> = {
  primary: 0.42,
  current: 0.32,
  // Raised from 0.20 / 0.11 so older past pain stays visible on small segments (neck, wrist, ankle).
  recent: 0.23,
  older: 0.16,
};

/** The fill for a segment (drawn with `mix-blend-mode: multiply` over the chart). */
export function chartFill(symptom: ChartSymptom, strength: FillStrength): string {
  const [r, g, b] = CHART_SYMPTOM_RGB[symptom];
  return `rgba(${r}, ${g}, ${b}, ${CHART_STRENGTH_ALPHA[strength]})`;
}

/** Past surgery / injury pattern: muted grey ground with dark lines (single diagonal = surgery, crossed = injury). */
export const CHART_HISTORY = {
  ground: 'rgba(154, 163, 169, 0.28)',
  line: '#3f4a52',
  /** Whole-pattern opacity by recency. */
  opacity: { recent: 0.85, older: 0.55 },
  /** Pattern tile size and line widths, in chart units. */
  tile: 7,
  surgeryLine: 1.8,
  injuryLine: 1.4,
} as const;

/** Primary complaint outline on the chart. */
export const CHART_PRIMARY_OUTLINE = { colour: 'var(--ink)', width: 2 } as const;
/** Key-finding dot. */
export const CHART_FINDING_DOT = { fill: 'var(--ink)', stroke: '#ffffff', radius: 4.2, strokeWidth: 1.6, gap: 10 } as const;
