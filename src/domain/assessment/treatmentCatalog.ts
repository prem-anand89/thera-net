/**
 * Treatment picker rules for the v1.4 Assessment's "Treatment today" block.
 *
 * One list, used by the picker rows, the "+ more" drawers and the search bar.
 * `full` is what is saved in `interventionDosage[].type` and printed; `short`
 * is the on-screen pill label only. Never change a `full` value: old notes
 * keep whatever text they were saved with, and the "already added" check and
 * "Same as last time" match on it.
 */
import type { InterventionDoseV14, AssessmentPayloadV14 } from './payload';

export type TreatmentCategory = InterventionDoseV14['category'];
export type ExerciseGroup =
  'Strength' | 'Mobility' | 'Motor control' | 'Power / sport' | 'Neuro' | 'Cardio';

export interface TreatmentEntry {
  full: string;
  short: string;
  category: TreatmentCategory;
  group?: ExerciseGroup;
  /** Lower-case search words: clinic shorthand and common synonyms. */
  aliases: readonly string[];
}

const M = 'Manual therapy' as const satisfies TreatmentCategory;
const P = 'Modality' as const satisfies TreatmentCategory;
const E = 'Therapeutic exercise' as const satisfies TreatmentCategory;

export const TREATMENT_CATEGORIES: readonly TreatmentCategory[] = [M, P, E];

export const TREATMENT_CATALOG: readonly TreatmentEntry[] = [
  {
    full: 'Joint mobilisation',
    short: 'Joint mob',
    category: M,
    aliases: ['mob', 'mobilization', 'maitland', 'mulligan', 'mwm'],
  },
  {
    full: 'Manipulation',
    short: 'Manipulation',
    category: M,
    aliases: ['hvla', 'thrust', 'manip'],
  },
  {
    full: 'MFR',
    short: 'MFR',
    category: M,
    aliases: ['myofascial', 'release', 'soft tissue', 'stm'],
  },
  {
    full: 'Taping/KT',
    short: 'Taping / KT',
    category: M,
    aliases: ['kt', 'kinesio', 'tape', 'taping'],
  },
  { full: 'Dry needling', short: 'Dry needling', category: M, aliases: ['dn', 'needling'] },
  {
    full: 'Fascial Manipulation (FM)',
    short: 'Fascial Manip. (FM)',
    category: M,
    aliases: ['fm', 'stecco'],
  },
  {
    full: 'Visceral Manipulation (VM)',
    short: 'Visceral (VM)',
    category: M,
    aliases: ['vm', 'visceral'],
  },
  {
    full: 'Craniosacral Therapy (CST)',
    short: 'Craniosacral (CST)',
    category: M,
    aliases: ['cst', 'craniosacral'],
  },
  { full: 'PNF', short: 'PNF', category: M, aliases: ['proprioceptive neuromuscular'] },
  {
    full: 'Muscle Energy Technique (METs)',
    short: 'METs',
    category: M,
    aliases: ['met', 'mets', 'muscle energy'],
  },
  {
    full: 'Neurodynamic mobilization',
    short: 'Neurodynamics',
    category: M,
    aliases: ['neural', 'slider', 'tensioner', 'nerve'],
  },
  {
    full: 'Canalith repositioning (Epley / Semont / Lempert)',
    short: 'Canalith repositioning',
    category: M,
    aliases: ['epley', 'semont', 'lempert', 'bppv'],
  },

  {
    full: 'Heat/ice',
    short: 'Heat / ice',
    category: P,
    aliases: ['hot pack', 'moist heat', 'cryo', 'ice', 'cold', 'heat'],
  },
  {
    full: 'Laser',
    short: 'Laser',
    category: P,
    aliases: ['lllt', 'hilt', 'photobiomodulation', 'cold laser'],
  },
  { full: 'Shockwave', short: 'Shockwave', category: P, aliases: ['eswt', 'shock'] },
  { full: 'TENS', short: 'TENS', category: P, aliases: [] },
  { full: 'IFC', short: 'IFC', category: P, aliases: ['ift', 'interferential'] },
  { full: 'Ultrasound', short: 'Ultrasound', category: P, aliases: ['us', 'ust'] },
  {
    full: 'SWD (shortwave diathermy)',
    short: 'SWD',
    category: P,
    aliases: ['swd', 'shortwave', 'diathermy'],
  },
  {
    full: 'Traction / spinal decompression',
    short: 'Traction / decompression',
    category: P,
    aliases: ['traction', 'cervical traction', 'lumbar traction', 'decompression'],
  },
  {
    full: 'NMES',
    short: 'NMES',
    category: P,
    aliases: ['ems', 'faradic', 'electrical stimulation', 'fes'],
  },
  {
    full: 'Pneumatic Compression',
    short: 'Pneumatic compression',
    category: P,
    aliases: ['ipc', 'compression pump'],
  },
  {
    full: 'Matrix Rhythm Therapy (MRT)',
    short: 'Matrix Rhythm (MRT)',
    category: P,
    aliases: ['mrt', 'matrix', 'matrix rhythm'],
  },
  {
    full: 'PEMF (pulsed electromagnetic field)',
    short: 'PEMF',
    category: P,
    aliases: ['pemf', 'magnetotherapy', 'magnetic', 'pulsed electromagnetic'],
  },
  {
    full: 'TECAR (diathermy)',
    short: 'TECAR',
    category: P,
    aliases: ['tecar', 'cret', 'radiofrequency', 'rf', 'capacitive', 'resistive'],
  },
  {
    full: 'Infrared (IR)',
    short: 'Infrared (IR)',
    category: P,
    aliases: ['ir', 'infrared', 'heat lamp'],
  },
  {
    full: 'Microcurrent',
    short: 'Microcurrent',
    category: P,
    aliases: ['mens', 'micro current', 'microcurrent therapy'],
  },
  {
    full: 'Theragun',
    short: 'Theragun',
    category: P,
    aliases: ['theragun', 'percussion', 'massage gun', 'percussive', 'vibration'],
  },
  {
    full: 'Hydrotherapy',
    short: 'Hydrotherapy',
    category: P,
    aliases: ['hydro', 'whirlpool', 'aquatic', 'pool'],
  },

  {
    full: 'Strengthening (general)',
    short: 'Strengthening',
    category: E,
    group: 'Strength',
    aliases: ['strength', 'resisted'],
  },
  {
    full: 'Eccentric loading',
    short: 'Eccentric',
    category: E,
    group: 'Strength',
    aliases: ['ecc', 'eccentric'],
  },
  {
    full: 'Isometric loading',
    short: 'Isometric',
    category: E,
    group: 'Strength',
    aliases: ['iso', 'isometric', 'static'],
  },
  {
    full: 'Closed-chain',
    short: 'Closed-chain',
    category: E,
    group: 'Strength',
    aliases: ['cke', 'closed chain'],
  },
  {
    full: 'Open-chain',
    short: 'Open-chain',
    category: E,
    group: 'Strength',
    aliases: ['oke', 'open chain'],
  },
  { full: 'Stretching', short: 'Stretching', category: E, group: 'Mobility', aliases: ['stretch'] },
  {
    full: 'ROM exercises',
    short: 'ROM',
    category: E,
    group: 'Mobility',
    aliases: ['range', 'arom', 'aarom', 'prom'],
  },
  {
    full: 'Neuromuscular re-education',
    short: 'NM re-education',
    category: E,
    group: 'Motor control',
    aliases: ['nmr'],
  },
  {
    full: 'Motor control/stabilization',
    short: 'Motor control',
    category: E,
    group: 'Motor control',
    aliases: ['core', 'stabilisation', 'stability'],
  },
  {
    full: 'Proprioception/balance training',
    short: 'Balance / proprio',
    category: E,
    group: 'Motor control',
    aliases: ['balance', 'proprioception', 'wobble'],
  },
  {
    full: 'Plyometric',
    short: 'Plyometric',
    category: E,
    group: 'Power / sport',
    aliases: ['plyo', 'jump'],
  },
  {
    full: 'Agility/change-of-direction',
    short: 'Agility',
    category: E,
    group: 'Power / sport',
    aliases: ['cod', 'change of direction'],
  },
  {
    full: 'Sport-specific/return-to-activity drills',
    short: 'Sport-specific drills',
    category: E,
    group: 'Power / sport',
    aliases: ['rts', 'return to sport'],
  },
  {
    full: 'Gait training',
    short: 'Gait',
    category: E,
    group: 'Neuro',
    aliases: ['walking', 'ambulation'],
  },
  {
    full: 'Transfer & bed-mobility training',
    short: 'Transfers',
    category: E,
    group: 'Neuro',
    aliases: ['bed mobility', 'sit to stand', 'transfer'],
  },
  {
    full: 'Task-specific / ADL training',
    short: 'ADL / task-specific',
    category: E,
    group: 'Neuro',
    aliases: ['adl', 'functional'],
  },
  {
    full: 'Tone / spasticity management',
    short: 'Tone',
    category: E,
    group: 'Neuro',
    aliases: ['spasticity', 'tone'],
  },
  {
    full: 'Cueing & dual-task training',
    short: 'Cueing / dual-task',
    category: E,
    group: 'Neuro',
    aliases: ['dual task', 'cue'],
  },
  {
    full: 'Mirror therapy / CIMT',
    short: 'Mirror / CIMT',
    category: E,
    group: 'Neuro',
    aliases: ['cimt', 'mirror', 'constraint'],
  },
  {
    full: 'Vestibular rehabilitation (VOR / habituation)',
    short: 'Vestibular rehab',
    category: E,
    group: 'Neuro',
    aliases: ['vor', 'gaze', 'habituation', 'dizziness', 'vestibular'],
  },
  {
    full: 'Facial neuromuscular re-education',
    short: 'Facial re-education',
    category: E,
    group: 'Neuro',
    aliases: ['bell', 'facial'],
  },
  {
    full: 'Aerobic conditioning',
    short: 'Aerobic',
    category: E,
    group: 'Cardio',
    aliases: ['cycle', 'treadmill', 'endurance', 'cardio'],
  },
  {
    full: 'Breathing exercises',
    short: 'Breathing',
    category: E,
    group: 'Cardio',
    aliases: ['dbe', 'diaphragmatic', 'spirometry'],
  },
  {
    full: 'Airway clearance techniques',
    short: 'Airway clearance',
    category: E,
    group: 'Cardio',
    aliases: ['chest physio', 'percussion', 'postural drainage'],
  },
  { full: 'ACBT', short: 'ACBT', category: E, group: 'Cardio', aliases: ['active cycle'] },
  {
    full: 'PEP / oscillatory PEP',
    short: 'PEP / OPEP',
    category: E,
    group: 'Cardio',
    aliases: ['flutter', 'acapella', 'opep'],
  },
  {
    full: 'Huff / FET',
    short: 'Huff / FET',
    category: E,
    group: 'Cardio',
    aliases: ['fet', 'forced expiration'],
  },
];

export const EXERCISE_GROUP_ORDER: readonly ExerciseGroup[] = [
  'Strength',
  'Mobility',
  'Motor control',
  'Power / sport',
  'Neuro',
  'Cardio',
];

const BY_FULL = new Map(TREATMENT_CATALOG.map((t) => [t.full.toLowerCase(), t]));
const CATALOG_INDEX = new Map(TREATMENT_CATALOG.map((t, i) => [t.full, i]));

export function findTreatment(full: string): TreatmentEntry | undefined {
  return BY_FULL.get(full.trim().toLowerCase());
}

/** On-screen label: the short name for a listed treatment, else the typed text. */
export function treatmentLabel(full: string): string {
  return findTreatment(full)?.short ?? full;
}

export const ROW_SIZE = 4;

export const ROW_SIZE_BY_CATEGORY: Readonly<Record<TreatmentCategory, number>> = {
  [M]: 4,
  [P]: 6,
  [E]: 4,
};

export const DEFAULT_ROWS: Readonly<Record<TreatmentCategory, readonly string[]>> = {
  [M]: ['Joint mobilisation', 'MFR', 'Taping/KT', 'Dry needling'],
  [P]: ['Heat/ice', 'Laser', 'Shockwave', 'TENS', 'IFC', 'Ultrasound'],
  [E]: [
    'Strengthening (general)',
    'ROM exercises',
    'Stretching',
    'Proprioception/balance training',
  ],
};

export const NEURO_EXERCISE_ROW: readonly string[] = [
  'Gait training',
  'Transfer & bed-mobility training',
  'Task-specific / ADL training',
  'Tone / spasticity management',
];

export const CARDIO_EXERCISE_ROW: readonly string[] = [
  'Aerobic conditioning',
  'Breathing exercises',
  'Airway clearance techniques',
  'ACBT',
];

/** A therapist needs this many of their own assessments before rows follow their habits. */
export const USUAL_MIN_NOTES = 10;
/** Only the therapist's most recent notes count, so habits can change. */
export const USUAL_LOOKBACK = 50;

export type RowSource = 'default' | 'usual' | 'neuro' | 'cardio';
export interface TreatmentRow {
  category: TreatmentCategory;
  items: string[];
  source: RowSource;
}

/** Fixed list order; typed (custom) treatments go after listed ones, A–Z. */
function catalogOrder(a: string, b: string): number {
  const ia = CATALOG_INDEX.get(a) ?? Number.POSITIVE_INFINITY;
  const ib = CATALOG_INDEX.get(b) ?? Number.POSITIVE_INFINITY;
  if (ia !== ib) return ia - ib;
  return a.localeCompare(b);
}

/**
 * Per category, the therapist's most-used treatments from their own past
 * assessments, counted once per note. Ties break by the fixed list order.
 * Returns null until the therapist has `USUAL_MIN_NOTES` notes with treatments.
 * Pass the therapist's own v1.4 payloads, newest first.
 */
export function usualTreatments(
  payloads: readonly Pick<AssessmentPayloadV14, 'treatment'>[]
): Record<TreatmentCategory, string[]> | null {
  const recent = payloads
    .filter((p) => (p.treatment?.interventionDosage?.length ?? 0) > 0)
    .slice(0, USUAL_LOOKBACK);
  if (recent.length < USUAL_MIN_NOTES) return null;
  const counts: Record<TreatmentCategory, Map<string, number>> = {
    [M]: new Map(),
    [P]: new Map(),
    [E]: new Map(),
  };
  for (const p of recent) {
    const seen = new Set<string>();
    for (const d of p.treatment?.interventionDosage ?? []) {
      const listed = findTreatment(d.type);
      const name = listed?.full ?? d.type.trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      const cat = listed?.category ?? d.category;
      counts[cat].set(name, (counts[cat].get(name) ?? 0) + 1);
    }
  }
  const out = {} as Record<TreatmentCategory, string[]>;
  for (const cat of TREATMENT_CATEGORIES) {
    out[cat] = [...counts[cat].entries()]
      .sort((a, b) => b[1] - a[1] || catalogOrder(a[0], b[0]))
      .slice(0, ROW_SIZE_BY_CATEGORY[cat])
      .map(([name]) => name);
  }
  return out;
}

/**
 * The three picker rows. The Neuro lens (or else the Cardio lens) replaces the
 * Exercise row; Manual and Modality rows never change with a lens. "Your usual"
 * fills a row only when that category has a full row of habits; shown items
 * are always in the fixed list order so pills keep their place.
 */
export function treatmentRows(opts: {
  usual: Record<TreatmentCategory, string[]> | null;
  neuro?: boolean;
  cardio?: boolean;
}): TreatmentRow[] {
  return TREATMENT_CATEGORIES.map((category) => {
    if (category === E && opts.neuro) {
      return { category, items: [...NEURO_EXERCISE_ROW], source: 'neuro' as const };
    }
    if (category === E && opts.cardio) {
      return { category, items: [...CARDIO_EXERCISE_ROW], source: 'cardio' as const };
    }
    const habits = opts.usual?.[category] ?? [];
    if (habits.length >= ROW_SIZE_BY_CATEGORY[category]) {
      return { category, items: [...habits].sort(catalogOrder), source: 'usual' as const };
    }
    return { category, items: [...DEFAULT_ROWS[category]], source: 'default' as const };
  });
}

/**
 * What a row's "+ more" lists: the rest of that category, never what the row
 * already shows. For Exercise, groups come in order with lens groups first and
 * the Neuro / Cardio groups last when their lens is off.
 */
export function moreTreatments(
  row: TreatmentRow,
  opts: { neuro?: boolean; cardio?: boolean } = {}
): { group?: ExerciseGroup; items: string[] }[] {
  const shown = new Set(row.items);
  const rest = TREATMENT_CATALOG.filter((t) => t.category === row.category && !shown.has(t.full));
  if (row.category !== E) return rest.length ? [{ items: rest.map((t) => t.full) }] : [];
  const lensGroups: ExerciseGroup[] = [];
  if (opts.neuro) lensGroups.push('Neuro');
  if (opts.cardio) lensGroups.push('Cardio');
  const tail: ExerciseGroup[] = ['Neuro', 'Cardio'];
  const order = [
    ...lensGroups,
    ...EXERCISE_GROUP_ORDER.filter((g) => !lensGroups.includes(g) && !tail.includes(g)),
    ...tail.filter((g) => !lensGroups.includes(g)),
  ];
  return order
    .map((group) => ({ group, items: rest.filter((t) => t.group === group).map((t) => t.full) }))
    .filter((g) => g.items.length > 0);
}

export interface TreatmentSearchResult {
  hits: TreatmentEntry[];
  /** Offer "+ Add '<text>'" when no listed name matches the query exactly. */
  offerCustom: string | null;
}

/**
 * Search by full name, short name or alias. Matches at the start of a word
 * rank first. Typed treatments the therapist has used before are not listed;
 * the custom offer covers them.
 */
export function searchTreatments(query: string, limit = 6): TreatmentSearchResult {
  const raw = query.trim();
  const q = raw.toLowerCase();
  if (!q) return { hits: [], offerCustom: null };
  const scored: { t: TreatmentEntry; score: number }[] = [];
  for (const t of TREATMENT_CATALOG) {
    const names = [t.full.toLowerCase(), t.short.toLowerCase()];
    let score = -1;
    if (names.includes(q) || t.aliases.includes(q)) score = 0;
    else if (t.aliases.some((a) => a.startsWith(q)) || names.some((n) => wordStarts(n, q)))
      score = 1;
    else if (names.some((n) => n.includes(q))) score = 2;
    if (score >= 0) scored.push({ t, score });
  }
  scored.sort((a, b) => a.score - b.score || catalogOrder(a.t.full, b.t.full));
  const exact = TREATMENT_CATALOG.some(
    (t) => t.full.toLowerCase() === q || t.short.toLowerCase() === q
  );
  return {
    hits: scored.slice(0, limit).map((s) => s.t),
    offerCustom: exact ? null : raw.charAt(0).toUpperCase() + raw.slice(1),
  };
}

function wordStarts(text: string, q: string): boolean {
  return text.split(/[\s/()&,-]+/).some((w) => w.startsWith(q));
}

/**
 * "Same as last time": the previous assessment's treatments not already added,
 * with their dose details copied and the per-treatment response cleared (a
 * response belongs to the visit it was recorded on).
 */
export function sameAsLastTime(
  previous: readonly InterventionDoseV14[] | undefined,
  current: readonly InterventionDoseV14[] | undefined
): InterventionDoseV14[] {
  const have = new Set((current ?? []).map((d) => d.type.trim().toLowerCase()));
  const out: InterventionDoseV14[] = [];
  for (const d of previous ?? []) {
    const key = d.type.trim().toLowerCase();
    if (!key || have.has(key)) continue;
    have.add(key);
    const copy: InterventionDoseV14 = { ...d };
    delete copy.response;
    out.push(copy);
  }
  return out;
}
