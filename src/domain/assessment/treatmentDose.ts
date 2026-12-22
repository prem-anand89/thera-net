/**
 * Dose rules for "Treatment today" (owner, 2026-11-26): exercise lines, the
 * region a treatment was applied to, per-category response, duration and
 * modality setting presets, and which treatments ask for a contraindication
 * check. The editor and the print both read these; never rebuild them on a
 * screen.
 */
import { REGION_KEYS } from './payload';
import type {
  AssessmentPayloadV14,
  ExerciseLineV14,
  InterventionDoseV14,
  RegionKey,
  Response3,
  Side,
  TreatmentSide,
  TreatmentV14,
} from './payload';
import { findTreatment } from './treatmentCatalog';

type Category = InterventionDoseV14['category'];

/* ------------------------------------------------------------ exercise lines */

/** The exercises of an exercise treatment; an older note's single exercise becomes one line. */
export function exerciseLines(d: InterventionDoseV14): ExerciseLineV14[] {
  if (d.exercises?.length) return d.exercises.filter((e) => e.name.trim());
  const name = (d.exercise ?? '').trim();
  if (!name && d.sets === undefined && d.reps === undefined && !(d.load ?? '').trim()) return [];
  return [
    {
      name,
      ...(d.sets !== undefined ? { sets: d.sets } : {}),
      ...(d.reps !== undefined ? { reps: d.reps } : {}),
      ...((d.load ?? '').trim() ? { load: (d.load ?? '').trim() } : {}),
    },
  ];
}

/** "3 × 12, hold 10 s, 5 kg" */
export function exerciseDoseText(e: ExerciseLineV14): string {
  const sets = e.sets !== undefined ? String(e.sets) : '';
  const reps = e.reps !== undefined ? String(e.reps) : '';
  return [
    sets && reps ? `${sets} × ${reps}` : sets ? `${sets} sets` : reps ? `${reps} reps` : '',
    e.hold !== undefined ? `hold ${e.hold} s` : '',
    (e.load ?? '').trim(),
  ]
    .filter(Boolean)
    .join(', ');
}

/* ------------------------------------------------------------ response */

/**
 * A category's response for this visit: the one set in `categoryResponse`, or,
 * on an older note, the per-treatment response when every treatment in that
 * category that has one agrees. Undefined when none or they differ.
 */
export function categoryResponse(tx: TreatmentV14, category: Category): Response3 | undefined {
  const set = tx.categoryResponse?.[category];
  if (set) return set;
  const given = (tx.interventionDosage ?? [])
    .filter((d) => d.category === category && d.response)
    .map((d) => d.response as Response3);
  if (!given.length) return undefined;
  return given.every((r) => r === given[0]) ? given[0] : undefined;
}

/* ------------------------------------------------------------ region */

export const GENERAL_REGION = 'General';

const SIDE_FROM_COMPLAINT: Partial<Record<Side, TreatmentSide>> = {
  Right: 'R',
  Left: 'L',
  Bilateral: 'Both',
};

const LIMB_REGIONS: ReadonlySet<string> = new Set<RegionKey>([
  'Shoulder',
  'Elbow',
  'Wrist / Hand',
  'Hip',
  'Knee',
  'Ankle / Foot',
]);

/** Arms and legs ask for a side; spine, head and General do not. */
export function regionHasSide(region: string | undefined): boolean {
  return Boolean(region && LIMB_REGIONS.has(region));
}

export interface TreatmentPlace {
  region?: string;
  side?: TreatmentSide;
}

/** The main complaint's region and side: what an unset treatment region means. */
export function mainTreatmentPlace(p: AssessmentPayloadV14): TreatmentPlace {
  const region = p.chiefComplaint.anatomicalRegion || undefined;
  const side = p.chiefComplaint.side ? SIDE_FROM_COMPLAINT[p.chiefComplaint.side] : undefined;
  return {
    ...(region ? { region } : {}),
    ...(region && side && regionHasSide(region) ? { side } : {}),
  };
}

/**
 * Region choices for a treatment, in order: the main complaint's region, the
 * secondary complaints' regions, regions examined in Objective, then the rest
 * of the regions head to foot, then General. `inNote` is the length of the
 * first part (shown first; the rest sits behind "Other region…").
 */
export function treatmentRegionOptions(p: AssessmentPayloadV14): {
  options: string[];
  inNote: number;
} {
  const noted: string[] = [];
  const add = (r: string | undefined) => {
    const v = (r ?? '').trim();
    if (v && (REGION_KEYS as readonly string[]).includes(v) && !noted.includes(v)) noted.push(v);
  };
  add(p.chiefComplaint.anatomicalRegion);
  for (const s of p.chiefComplaint.secondaryComplaints ?? []) add(s.region);
  const o = p.objective;
  for (const r of [...(o.rom ?? []), ...(o.strength ?? []), ...(o.specialTests ?? [])])
    add(r.region);
  const rest = REGION_KEYS.filter((r) => !noted.includes(r));
  return { options: [...noted, ...rest, GENERAL_REGION], inNote: noted.length };
}

/** Cardio and whole-body exercise treatments start on General, the rest on the main region (stored unset). */
export function startsOnGeneral(type: string): boolean {
  const t = findTreatment(type);
  return (
    t?.group === 'Cardio' ||
    t?.full === 'Gait training' ||
    t?.full === 'Transfer & bed-mobility training'
  );
}

/** "R knee", "lumbar spine", "general"; typed text from older notes as entered. */
export function placeText(place: TreatmentPlace): string {
  const region = (place.region ?? '').trim();
  if (!region) return '';
  const known = (REGION_KEYS as readonly string[]).includes(region) || region === GENERAL_REGION;
  const name = known ? region.toLowerCase() : region;
  if (!place.side || !regionHasSide(region)) return name;
  return place.side === 'Both' ? `bilateral ${name}` : `${place.side} ${name}`;
}

/** A region chosen from the buttons (a region key or General), not typed text from an older note. */
export function isPickedPlace(region: string): boolean {
  return (REGION_KEYS as readonly string[]).includes(region) || region === GENERAL_REGION;
}

function samePlace(a: TreatmentPlace, b: TreatmentPlace): boolean {
  return (a.region ?? '') === (b.region ?? '') && (a.side ?? '') === (b.side ?? '');
}

/**
 * Whether the print should name regions: only when some treatment or exercise
 * was applied somewhere other than the main complaint's region. When it does,
 * every item names its region (an unset one prints as the main region).
 */
export function treatmentRegionsDiffer(p: AssessmentPayloadV14): boolean {
  const main = mainTreatmentPlace(p);
  for (const d of p.treatment.interventionDosage ?? []) {
    // Typed region text on older notes prints on its own; it does not switch on region naming.
    if (d.region && isPickedPlace(d.region) && !samePlace({ region: d.region, side: d.side }, main))
      return true;
    for (const e of d.exercises ?? []) {
      if (
        e.region &&
        isPickedPlace(e.region) &&
        !samePlace({ region: e.region, side: e.side }, main)
      )
        return true;
    }
  }
  return false;
}

/** Where a treatment (or one of its exercises) was applied, with unset regions resolved. */
export function resolvedPlace(
  p: AssessmentPayloadV14,
  d: InterventionDoseV14,
  e?: ExerciseLineV14
): TreatmentPlace {
  if (e?.region) return { region: e.region, side: e.side };
  if (d.region) return { region: d.region, side: d.side };
  return mainTreatmentPlace(p);
}

/* ------------------------------------------------------------ presets */

export const DURATION_PRESETS: readonly string[] = ['5 min', '10 min', '15 min', '20 min'];

export interface SettingGroup {
  label: string;
  options: readonly string[];
}
export interface ModalitySettings {
  groups: readonly SettingGroup[];
  /** Hint for what is still typed in the Parameters box. */
  typedHint?: string;
}

/** Tap-to-fill modality settings (owner approved, 2026-11-26; simplified 2026-12-07). They write into the typed Parameters text. */
export const MODALITY_SETTINGS: Readonly<Record<string, ModalitySettings>> = {
  'Heat/ice': { groups: [{ label: 'Type', options: ['Hot pack', 'Ice pack', 'Contrast'] }] },
  Laser: {
    groups: [{ label: 'Type', options: ['Low-level', 'High-intensity (HILT)'] }],
    typedHint: 'dose, e.g. 4 J/cm²',
  },
  Shockwave: {
    groups: [{ label: 'Type', options: ['Radial', 'Focused'] }],
    typedHint: 'shocks and bar, e.g. 2000 shocks, 2 bar',
  },
  TENS: { groups: [{ label: 'Mode', options: ['Conventional', 'Acupuncture-like', 'Burst'] }] },
  IFC: {
    groups: [{ label: 'Beat', options: ['80–150 Hz', '1–10 Hz'] }],
  },
  Ultrasound: {
    groups: [
      { label: 'Mode', options: ['Continuous', 'Pulsed 20%'] },
      { label: 'Frequency', options: ['1 MHz', '3 MHz'] },
    ],
    typedHint: 'intensity, e.g. 1.0 W/cm²',
  },
  'SWD (shortwave diathermy)': {
    groups: [
      { label: 'Mode', options: ['Continuous', 'Pulsed'] },
      { label: 'Dose', options: ['Dose I', 'Dose II', 'Dose III', 'Dose IV'] },
    ],
  },
  'Traction / spinal decompression': {
    groups: [
      { label: 'Area', options: ['Cervical', 'Lumbar'] },
      { label: 'Mode', options: ['Intermittent', 'Static'] },
    ],
    typedHint: '% body weight, e.g. 10% BW',
  },
  'TECAR (diathermy)': {
    groups: [{ label: 'Mode', options: ['Capacitive', 'Resistive'] }],
    typedHint: 'mode and power',
  },
  'PEMF (pulsed electromagnetic field)': {
    groups: [],
    typedHint: 'intensity and programme',
  },
  'Matrix Rhythm Therapy (MRT)': {
    groups: [],
    typedHint: 'programme',
  },
};

/**
 * Tap a setting: replaces another option of the same group in the Parameters
 * text, removes it when tapped again, otherwise appends it (", " separated).
 * Anything typed stays.
 */
export function toggleSetting(
  parameters: string | undefined,
  group: SettingGroup,
  option: string
): string {
  const parts = (parameters ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  const had = parts.includes(option);
  const kept = parts.filter((x) => !group.options.includes(x));
  if (!had) kept.push(option);
  return kept.join(', ');
}

export function settingSelected(parameters: string | undefined, option: string): boolean {
  return (parameters ?? '')
    .split(',')
    .map((x) => x.trim())
    .includes(option);
}

/* ------------------------------------------------------------ contraindications */

const CHECKED_MANUAL = new Set(['Manipulation', 'Dry needling']);

/** Every modality, Manipulation, Dry needling, and Joint mobilisation with HVT (thrust) asks "Contraindications checked". */
export function asksContraindicationCheck(
  d: Pick<InterventionDoseV14, 'category' | 'type' | 'technique'>
): boolean {
  if (d.category === 'Modality') return true;
  const full = findTreatment(d.type)?.full ?? d.type;
  if (full === 'Joint mobilisation' && d.technique === 'HVT (thrust)') return true;
  return CHECKED_MANUAL.has(full);
}
