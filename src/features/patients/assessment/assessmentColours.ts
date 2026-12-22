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

/*
 * Selected vs unselected must be told apart at a glance (owner, 2026-12-03: the Safety pills were hard to read). The old
 * tints were only 1.06–1.14 : 1 against the unselected chip, so a 1px border carried it alone. Now: a stronger tint
 * (about 1.2–1.3 : 1), the same border plus an inset ring of the same colour (2px in all, with no change in size, so
 * toggling never moves anything), and unselected text a step lighter than the selected text.
 */
const SELECTED: Record<Tone, string> = {
  neutral: 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white',
  caution: 'border-[var(--amber)] bg-[#f0dcb4] text-[var(--amber-strong)] ring-1 ring-inset ring-[var(--amber)]',
  concern: 'border-[var(--rust)] bg-[#ecd0c2] text-[var(--rust-text)] ring-1 ring-inset ring-[var(--rust)]',
  clear: 'border-[var(--moss)] bg-[#d3e4cc] text-[var(--moss-strong)] ring-1 ring-inset ring-[var(--moss)]',
};
const UNSELECTED =
  'border-[var(--border)] bg-[var(--paper)] text-[#5c6469] hover:border-[var(--teal)] hover:text-[var(--ink)]';

/** Border + background + text classes for a chip or segment button in the given tone. */
export function toneClasses(tone: Tone, selected: boolean): string {
  return selected ? SELECTED[tone] : UNSELECTED;
}

/** Selected pain score colour: 0–3 clear, 4–6 caution, 7–10 concern. */
export function painScoreTone(score: number): Tone {
  return score >= 7 ? 'concern' : score >= 4 ? 'caution' : 'clear';
}

/* ---- Body chart (owner, 2026-11-25): Option A calm clinical palette, faded by recency ---- */

/** RGB of each symptom's colour on the chart (muted clinical palette matching slate-teal & warm paper). */
export const CHART_SYMPTOM_RGB: Readonly<Record<ChartSymptom, readonly [number, number, number]>> = {
  Pain: [198, 78, 70],
  Stiffness: [208, 146, 52],
  Weakness: [68, 148, 138],
  'Numbness/tingling': [118, 108, 178],
  Swelling: [71, 128, 168],
};

/** Fill opacity by recency: today's primary strongest, older past pain faintest. */
export const CHART_STRENGTH_ALPHA: Readonly<Record<FillStrength, number>> = {
  primary: 0.44,
  current: 0.32,
  recent: 0.22,
  older: 0.15,
};

/**
 * The fill for a segment (drawn inside a `mix-blend-mode: multiply` SVG group over the white-backed chart).
 * Pre-composited against white at opacity 1 so overlaying segments (e.g. Scapula over Thoracic) and shared
 * borders never double-blend or intensify colour, while all anatomical lines stay crisp through multiply.
 */
export function chartFill(symptom: ChartSymptom, strength: FillStrength): string {
  const [r, g, b] = CHART_SYMPTOM_RGB[symptom];
  const a = CHART_STRENGTH_ALPHA[strength];
  const mix = (c: number) => Math.round(255 * (1 - a) + c * a);
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

/** Past surgery / injury pattern: muted grey ground with fine dark lines (single diagonal = surgery, crossed = injury). */
export const CHART_HISTORY = {
  ground: 'rgba(154, 163, 169, 0.20)',
  line: '#526066',
  /** Whole-pattern opacity by recency. */
  opacity: { recent: 0.85, older: 0.55 },
  /** Pattern tile size and line widths, in chart units. */
  tile: 8.5,
  surgeryLine: 1.15,
  injuryLine: 1.0,
} as const;

/** Key-finding compact count pill (one badge per segment, never stacked). */
export const CHART_FINDING_BADGE = {
  radius: 7.2,
  strokeWidth: 1.6,
  significant: { fill: 'var(--ink)', text: '#ffffff', stroke: '#ffffff' },
  // Same as significant: every key finding is worth noticing, and the white badge was nearly invisible on the chart
  // (Claude review 2026-11-25). The split is kept only as a data attribute.
  routine: { fill: 'var(--ink)', text: '#ffffff', stroke: '#ffffff' },
} as const;

/* ---- FM palpation grid (prototype colours, kept): grade 1 grey → 2 / 2+ amber → 3 / 3+ rust; 0 (abolished) moss ---- */
export const PV_GRADE_CLS: Readonly<Record<string, string>> = {
  g0: 'bg-[var(--moss-light)] text-[var(--moss-strong)]',
  g1: 'bg-[#F4F5F7] text-[#374151]',
  g2: 'bg-[#FEF3C7] text-[#78350F]',
  g3: 'bg-[#FDE68A] text-[#92400E]',
  g4: 'bg-[#FEE2E2] text-[#991B1B]',
  g5: 'bg-[#FECACA] text-[#7F1D1D] font-bold',
};
