/**
 * Pure clinical option catalogs, presenting-problem parser, Since-band derivation,
 * empty v1.4 payload factory, and derived-field computation.
 *
 * Ported from `clinical-note.html` (`SURG_CATS`, `SYMPTOM_OPTIONS`, `movementMaps`,
 * `SURGERY_TO_TEMPLATE`, `yellowFlagLabels`, `#pp-suggest`, `#internal-dysfunctions`).
 */
import { psfsMean } from './outcomes/score';
import {
  PAYLOAD_VERSION_V14,
  type AssessmentPayloadV14,
  type ChiefComplaintV14,
  type HeadFaceProblem,
  type NonMechanicalTrigger,
  type RegionKey,
  type Side,
  type SinceBand,
  type SinceUnit,
  type TemplateIdV14,
} from './payload';
import { regionLabel } from './regions';

export interface OptionItem<K extends string = string> {
  readonly key: K;
  readonly label: string;
}

export const SYMPTOM_OPTIONS: readonly OptionItem[] = [
  { key: 'Pain', label: 'Pain' },
  // Opens "Radiates to" once the complaint has areas (complaint-areas plan rev 2).
  { key: 'Radiating pain', label: 'Radiating pain' },
  { key: 'Stiffness', label: 'Stiffness' },
  { key: 'Weakness', label: 'Weakness' },
  { key: 'Instability', label: 'Instability' },
  { key: 'Numbness/tingling', label: 'Numbness' },
  { key: 'Swelling', label: 'Swelling' },
];

export const CARDIO_SYMPTOM_OPTIONS: readonly OptionItem[] = [
  { key: 'Dyspnoea / SOB', label: 'Dyspnoea / SOB' },
  { key: 'Cough', label: 'Cough' },
];

export const HEAD_FACE_PROBLEMS: readonly HeadFaceProblem[] = [
  'Headache',
  'Jaw (TMJ)',
  'Facial palsy',
  'Facial pain / TN',
  'Dizziness / vertigo',
];

export const SIDE_OPTIONS: readonly Side[] = ['Left', 'Right', 'Bilateral', 'N/A'];

const SPINE_REGIONS: ReadonlySet<string> = new Set([
  'Cervical Spine',
  'Thoracic Spine',
  'Lumbar Spine',
]);

/**
 * Side choices for a region: the spine adds Central (owner, 2026-11-27). A side already recorded is always
 * offered, so changing the region never hides the stored value.
 */
export function sideOptionsFor(region: string | undefined, current?: Side): readonly Side[] {
  const base: Side[] = SPINE_REGIONS.has(region ?? '')
    ? ['Left', 'Right', 'Bilateral', 'Central', 'N/A']
    : [...SIDE_OPTIONS];
  if (current && !base.includes(current)) base.splice(base.length - 1, 0, current);
  return base;
}

export const ONSET_OPTIONS: readonly OptionItem<NonNullable<ChiefComplaintV14['onset']>>[] = [
  { key: 'Insidious', label: 'Gradual' },
  { key: 'Sudden', label: 'Injury' },
  { key: 'Post-Surgical', label: 'After surgery' },
  { key: 'Flare-up', label: 'Flare-up' },
];

export type OnsetUiKey =
  | 'Insidious'
  | 'Sudden:Injury'
  | 'Sudden:Medical'
  | 'Post-Surgical'
  | 'Flare-up';

/** Five-chip onset UI (C3): both Injury and Illness / medical store `onset: 'Sudden'` with optional `suddenCause`. */
export const ONSET_UI_OPTIONS: readonly OptionItem<OnsetUiKey>[] = [
  { key: 'Insidious', label: 'Gradual' },
  { key: 'Sudden:Injury', label: 'Injury' },
  { key: 'Sudden:Medical', label: 'Illness / medical' },
  { key: 'Post-Surgical', label: 'After surgery' },
  { key: 'Flare-up', label: 'Flare-up' },
];

export function onsetUiKeyOf(
  onset: string | undefined,
  suddenCause: 'Injury' | 'Medical' | undefined
): OnsetUiKey | undefined {
  if (!onset) return undefined;
  if (onset === 'Sudden') return suddenCause === 'Medical' ? 'Sudden:Medical' : 'Sudden:Injury';
  if (onset === 'Insidious' || onset === 'Post-Surgical' || onset === 'Flare-up') return onset;
  return undefined;
}

export const MEDICAL_ONSET_QUICK_PICKS = [
  'Viral illness',
  'Steroid injection',
  'Stroke',
  'Post-partum',
] as const;

export const SINCE_BANDS: readonly OptionItem<SinceBand>[] = [
  { key: '<1 week', label: '<1 wk' },
  { key: '1-4 weeks', label: '1–4 wks' },
  { key: '1-3 months', label: '1–3 mos' },
  { key: '3-6 months', label: '3–6 mos' },
  { key: '6+ months', label: '6+ mos' },
  { key: 'Years', label: 'Years' },
];

export const SINCE_UNITS: readonly SinceUnit[] = ['days', 'weeks', 'months', 'years'];

export const EPISODE_OPTIONS: readonly OptionItem<
  NonNullable<ChiefComplaintV14['episodePattern']>
>[] = [
  { key: 'First', label: 'First' },
  { key: 'Recurrent', label: 'Recurrent' },
  { key: 'Chronic', label: 'Chronic' },
];

export const TREND_OPTIONS: readonly OptionItem<NonNullable<ChiefComplaintV14['trend']>>[] = [
  { key: 'Improving', label: 'Improving' },
  { key: 'Stable', label: 'Stable' },
  { key: 'Worsening', label: 'Worsening' },
];

/** Movements and positions that aggravate Head / Face complaints, keyed by `headFaceProblems` (C2). */
export const HEAD_FACE_AGGRAVATING_BY_PROBLEM: Readonly<Record<HeadFaceProblem, readonly string[]>> = {
  Headache: [
    'Screen time / reading',
    'Desk / sustained posture',
    'Looking down',
    'Neck movement',
    'Coughing / straining',
  ],
  'Jaw (TMJ)': ['Chewing', 'Talking', 'Yawning / wide opening', 'Clenching / grinding'],
  'Dizziness / vertigo': ['Rolling in bed', 'Looking up', 'Quick head turns', 'Standing up'],
  'Facial palsy': ['Eating / drinking', 'Closing eye', 'Smiling / talking', 'Cold wind on face'],
  'Facial pain / TN': ['Chewing', 'Touching face', 'Cold wind on face', 'Talking'],
};

const ALL_HEAD_FACE_AGGRAVATING: readonly string[] = Array.from(
  new Set(HEAD_FACE_PROBLEMS.flatMap((p) => HEAD_FACE_AGGRAVATING_BY_PROBLEM[p]))
);

export const AGGRAVATING_BY_REGION: Readonly<Record<RegionKey, readonly string[]>> = {
  'Head / Face': ALL_HEAD_FACE_AGGRAVATING,
  'Cervical Spine': [
    'Flexion',
    'Extension',
    'Rotation L',
    'Rotation R',
    'Lateral flex',
    'Overhead reach',
  ],
  'Thoracic Spine': ['Flexion', 'Extension', 'Rotation', 'Deep breath', 'Slouched sitting'],
  'Lumbar Spine': [
    'Flexion',
    'Extension',
    'Rotation',
    'Sit→Stand',
    'Bending',
    'Lifting',
    'Prolonged sitting',
    'Prolonged standing',
  ],
  Shoulder: [
    'Flexion',
    'Extension',
    'Abduction',
    'IR',
    'ER',
    'Horizontal adduction',
    'Overhead reach',
    'Behind back',
  ],
  Elbow: ['Flexion', 'Extension', 'Supination', 'Pronation', 'Gripping'],
  'Wrist / Hand': ['Flexion', 'Extension', 'Gripping', 'Pinching', 'Twisting'],
  Hip: ['Flexion', 'Extension', 'Abduction', 'IR', 'ER', 'Squat', 'Sit→Stand', 'Walking', 'Stairs'],
  Knee: [
    'Flexion',
    'Extension',
    'Squat',
    'Stairs ↑',
    'Stairs ↓',
    'Running',
    'Kneeling',
    'Pivoting',
  ],
  'Ankle / Foot': [
    'Dorsiflexion',
    'Plantarflexion',
    'Inversion',
    'Eversion',
    'Walking',
    'Running',
    'Stairs',
  ],
};

export const EASING_OPTIONS = ['Rest', 'Ice', 'Heat', 'Movement', 'Meds'] as const;

/** Aggravating factor chips for a region; Head / Face filters by `headFaceProblems` (deduped union, all when empty). */
export function aggravatingOptionsFor(
  region: RegionKey,
  headFaceProblems?: readonly HeadFaceProblem[]
): readonly string[] {
  if (region !== 'Head / Face') return AGGRAVATING_BY_REGION[region] ?? [];
  const problems = headFaceProblems?.length ? headFaceProblems : HEAD_FACE_PROBLEMS;
  return Array.from(new Set(problems.flatMap((p) => HEAD_FACE_AGGRAVATING_BY_PROBLEM[p] ?? [])));
}

export interface NonMechanicalTriggerOption {
  readonly label: Exclude<NonMechanicalTrigger, 'Stress or long screen time'>;
  /** True when the trigger can be reproduced and scored 0–10 in the room (used by FM Card 6 symptom tests). */
  readonly testable?: true;
}

export const NON_MECHANICAL_TRIGGER_OPTIONS: readonly NonMechanicalTriggerOption[] = [
  { label: 'After meals' },
  { label: 'Deep breathing', testable: true },
  { label: 'Lying flat', testable: true },
  { label: 'Around menstruation' },
  { label: 'Stress' },
  { label: 'Poor sleep' },
  { label: 'Skipped meals / dehydration' },
  { label: 'Weather / cold / AC' },
];

export const NON_MECHANICAL_TRIGGERS: readonly NonMechanicalTriggerOption['label'][] =
  NON_MECHANICAL_TRIGGER_OPTIONS.map((t) => t.label);

export const WORSE_TIME_OPTIONS = ['AM', 'PM', 'Night'] as const;

export const INTERNAL_LOCATIONS = [
  'Chest',
  'Upper abdomen',
  'Lower abdomen / pelvis',
  'Head & neck',
] as const;

export interface SystemicSymptomOption {
  readonly label: string;
  readonly redFlag?: boolean;
}

export interface SystemicGroup {
  readonly id: 'general' | 'dig' | 'uro' | 'head' | 'circ';
  readonly label: string;
  readonly items: readonly SystemicSymptomOption[];
}

export const SYSTEMIC_GROUPS: readonly SystemicGroup[] = [
  {
    id: 'general',
    label: 'General / energy',
    items: [
      { label: 'Unexplained fatigue' },
      { label: 'Unexplained weight change', redFlag: true },
      { label: 'Night sweats', redFlag: true },
      { label: 'Excessive thirst' },
      { label: 'Palpitations', redFlag: true },
    ],
  },
  {
    id: 'dig',
    label: 'Digestive',
    items: [
      { label: 'Bloating / abdominal discomfort' },
      { label: 'Nausea' },
      { label: 'Altered bowel habits' },
      { label: 'Heartburn / reflux' },
      { label: 'Pain or fullness after meals' },
      { label: 'Right upper quadrant discomfort' },
    ],
  },
  {
    id: 'uro',
    label: 'Urinary / pelvic',
    items: [
      { label: 'Urinary urgency or frequency' },
      { label: 'Painful urination', redFlag: true },
      { label: 'Menstrual irregularity' },
      { label: 'Pelvic pain' },
      { label: 'Flank pain', redFlag: true },
    ],
  },
  {
    id: 'head',
    label: 'Head, sinus & jaw',
    items: [
      { label: 'Headache / migraine' },
      { label: 'Jaw clenching or grinding' },
      { label: 'Dizziness / motion intolerance' },
      { label: 'Light or sound sensitivity' },
      { label: 'Ringing in the ears' },
      { label: 'Sinus congestion' },
      { label: 'Throat tightness / dysphagia' },
      { label: 'Brain fog / poor concentration' },
    ],
  },
  {
    id: 'circ',
    label: 'Circulation & breathing',
    items: [
      { label: 'Swollen or heavy limbs' },
      { label: 'Cold hands or feet' },
      { label: 'Breathlessness', redFlag: true },
      { label: 'Chest tightness', redFlag: true },
    ],
  },
];

export const PSYCHOSOCIAL_ITEMS = [
  'Fear-avoidance beliefs',
  'Catastrophizing',
  'Low mood / high distress',
  'Low expectation of recovery',
  'Work / compensation issues',
  'Passive coping style',
] as const;

export const OCCUPATION_OPTIONS: readonly OptionItem[] = [
  { key: 'Desk / Office', label: 'Desk / office' },
  { key: 'Manual / Trade', label: 'Manual / trade' },
  { key: 'Driving / Transport', label: 'Driving' },
  { key: 'Healthcare', label: 'Healthcare' },
  { key: 'Homemaker', label: 'Homemaker' },
  { key: 'Teaching / Standing', label: 'Teaching / standing' },
  { key: 'Retail / Business', label: 'Retail / business' },
  { key: 'Athlete / Coach', label: 'Athlete / coach' },
  { key: 'Student', label: 'Student' },
  { key: 'Retired', label: 'Retired' },
  { key: 'Other', label: 'Other' },
];

export const SPORT_LEVEL_OPTIONS: readonly { key: 'Recreational' | 'Competitive'; label: string }[] = [
  { key: 'Recreational', label: 'Recreational' },
  { key: 'Competitive', label: 'Competitive' },
];

export const ACTIVITY_GROUPS: readonly { label: string; options: readonly string[] }[] = [
  {
    label: 'Sports',
    options: [
      'Cricket',
      'Badminton',
      'Football (Soccer)',
      'Field Hockey',
      'Kabaddi',
      'Kho Kho',
      'Table Tennis',
      'Tennis',
      'Pickleball',
      'Padel',
      'Squash',
      'Volleyball',
      'Throwball',
      'Handball',
      'Basketball',
      'Ultimate Frisbee',
      'Running / Athletics',
      'Swimming',
      'Cycling',
      'Wrestling',
      'Boxing',
      'Martial arts (MMA / Karate / Taekwondo / Kalaripayattu)',
      'Gym / Weight Training',
      'CrossFit / Functional / HIIT',
      'Powerlifting / Weightlifting',
      'Pilates / Calisthenics',
      'Golf',
      'Skating',
      'Trekking / Hiking',
      'Archery / Shooting',
      'Chess',
      'Esports / Gaming',
    ],
  },
  {
    label: 'Other physical activity',
    options: [
      'Recreational Fitness (Walking/Hiking)',
      'Yoga',
      'Gardening / Heavy Yardwork',
      'Dance / Performing Arts',
      'Classical / Folk dance',
    ],
  },
];

/** Canonical activity list for a chief complaint: prefers `activities`, falls back to legacy `activity` (C5). */
export function activitiesOf(
  cc: Pick<ChiefComplaintV14, 'activity' | 'activities'> | undefined
): string[] {
  if (!cc) return [];
  const raw = cc.activities?.length ? cc.activities : cc.activity ? [cc.activity] : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = item.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

/** Keeps `activities` and legacy `activity` (first item) in step on save (C5). */
export function withActivities(list: readonly string[]): {
  activities?: string[];
  activity?: string;
} {
  const clean = activitiesOf({ activities: [...list] });
  if (!clean.length) return { activities: undefined, activity: undefined };
  return { activities: clean, activity: clean[0] };
}

export interface SurgeryCategory {
  readonly key: string;
  readonly label: string;
  readonly region: RegionKey | '';
  readonly procs: readonly string[];
}

export const SURG_CATS: readonly SurgeryCategory[] = [
  {
    key: 'Knee',
    label: 'Knee',
    region: 'Knee',
    procs: [
      'Total Knee Replacement (TKR)',
      'ACL Reconstruction',
      'Other Ligament Reconstruction (PCL / MCL)',
      'Meniscus Repair',
      'Meniscectomy',
      'Patellar Stabilisation (MPFL)',
      'Knee Fracture Fixation',
      'Other…',
    ],
  },
  {
    key: 'Hip',
    label: 'Hip',
    region: 'Hip',
    procs: [
      'Total Hip Replacement (THR)',
      'Hemiarthroplasty (Bipolar)',
      'Hip Arthroscopy',
      'Hip Fracture Fixation (DHS / PFN)',
      'Other…',
    ],
  },
  {
    key: 'Shoulder',
    label: 'Shoulder',
    region: 'Shoulder',
    procs: [
      'Rotator Cuff Repair',
      'Bankart / SLAP Repair',
      'Latarjet',
      'Total Shoulder Replacement',
      'Proximal Humerus / Clavicle Fixation',
      'Other…',
    ],
  },
  {
    key: 'Elbow',
    label: 'Elbow',
    region: 'Elbow',
    procs: ['Elbow Fracture Fixation', 'Distal Biceps / Tendon Repair', 'Other…'],
  },
  {
    key: 'Wrist/Hand',
    label: 'Wrist / Hand',
    region: 'Wrist / Hand',
    procs: [
      'Distal Radius / Hand Fracture Fixation',
      'Flexor Tendon Repair',
      'Carpal Tunnel Release',
      'Other…',
    ],
  },
  {
    key: 'Cervical',
    label: 'Cervical spine',
    region: 'Cervical Spine',
    procs: ['ACDF', 'Cervical Disc Replacement', 'Cervical Decompression', 'Other…'],
  },
  {
    key: 'Spine',
    label: 'Thoracolumbar spine',
    region: 'Lumbar Spine',
    procs: ['Lumbar Discectomy', 'Laminectomy / Decompression', 'Spinal Fusion', 'Other…'],
  },
  {
    key: 'Ankle/Foot',
    label: 'Ankle / Foot',
    region: 'Ankle / Foot',
    procs: [
      'Achilles Tendon Repair',
      'Ankle Fracture Fixation',
      'Ankle Ligament Reconstruction',
      'Hallux / Bunion Correction',
      'Other…',
    ],
  },
  {
    key: 'Chest',
    label: 'Chest',
    region: '',
    procs: ['CABG', 'Valve Surgery', 'Thoracotomy / Lung Resection', 'Other…'],
  },
  {
    key: 'Abdomen',
    label: 'Abdomen / Pelvis',
    region: '',
    procs: ['Hernia Repair', 'C-section', 'Hysterectomy', 'Laparotomy', 'Appendectomy', 'Other…'],
  },
  {
    key: 'Neuro',
    label: 'Neuro',
    region: '',
    procs: ['Craniotomy', 'Spinal Cord Decompression / Tumour Removal', 'Nerve Repair', 'Other…'],
  },
  {
    key: 'Other',
    label: 'Other',
    region: '',
    procs: ['Amputation', 'Other…'],
  },
];

export const SURGERY_TO_TEMPLATE: Readonly<Record<string, TemplateIdV14>> = {
  'Total Knee Replacement (TKR)': 'postop-tkr',
  'ACL Reconstruction': 'postop-acl',
  'Total Hip Replacement (THR)': 'postop-thr',
  'Rotator Cuff Repair': 'postop-rc',
  'Bankart / SLAP Repair': 'postop-labral',
  'Lumbar Discectomy': 'postop-lumbar',
  'Achilles Tendon Repair': 'postop-achilles',
};

export const TEMPLATE_LABELS: Readonly<Record<TemplateIdV14, { name: string; region: RegionKey }>> =
  {
    'postop-tkr': { name: 'Post-op TKR', region: 'Knee' },
    'postop-acl': { name: 'Post-op ACL Reconstruction', region: 'Knee' },
    'postop-thr': { name: 'Post-op THR', region: 'Hip' },
    'postop-rc': { name: 'Post-op Rotator Cuff Repair', region: 'Shoulder' },
    'postop-labral': { name: 'Post-op Bankart / SLAP Repair', region: 'Shoulder' },
    'postop-lumbar': { name: 'Post-op Lumbar Discectomy', region: 'Lumbar Spine' },
    'postop-achilles': { name: 'Post-op Achilles Repair', region: 'Ankle / Foot' },
  };

export function surgRegionOf(catKey: string): RegionKey | '' {
  const found = SURG_CATS.find((c) => c.key === catKey);
  return found ? found.region : '';
}

export function surgCategoryForRegion(region: RegionKey | ''): string {
  if (!region) return '';
  if (region === 'Thoracic Spine') return 'Spine';
  return SURG_CATS.find((c) => c.region === region)?.key ?? '';
}

export function surgeryCategoryMatchesRegion(catKey: string, region: RegionKey | ''): boolean {
  const catReg = surgRegionOf(catKey);
  return (
    Boolean(catReg) && (catReg === region || (catKey === 'Spine' && region === 'Thoracic Spine'))
  );
}

export function isSurgeryAtComplaintSite(cc: ChiefComplaintV14): boolean {
  if (cc.onset !== 'Post-Surgical') return false;
  const cat = cc.postSurgical?.category ?? '';
  if (!cat) return true;
  if (!cc.anatomicalRegion) return Boolean(surgRegionOf(cat));
  return surgeryCategoryMatchesRegion(cat, cc.anatomicalRegion);
}

/** Converts an exact duration (`n` + `unit`) into one of the six canonical `SinceBand`s (spec 3.1). */
export function bandFromExact(n: number, unit: SinceUnit): SinceBand {
  const days =
    unit === 'days' ? n : unit === 'weeks' ? n * 7 : unit === 'months' ? n * 30 : n * 365;
  if (days < 7) return '<1 week';
  if (days <= 28) return '1-4 weeks';
  if (days <= 90) return '1-3 months';
  if (days <= 180) return '3-6 months';
  if (days < 365) return '6+ months';
  return 'Years';
}

export interface DerivedSince {
  since: SinceBand;
  sinceExact: { n: number; unit: SinceUnit; approx?: true };
  readout: string;
}

function toLocalMidnight(today: Date | string): Date {
  if (typeof today === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(today.trim());
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  const d = today instanceof Date ? today : new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/**
 * Derives natural-unit `sinceExact` + `since` band from a full (`YYYY-MM-DD`) or partial (`YYYY-MM`, `YYYY`)
 * date relative to `today` (Date or clinic YYYY-MM-DD string) (C12).
 * - Full date: exact day; includes ` · week N` when < 180 days.
 * - Year + month: mid-month (day 15, clamped to day 1 if same month); `approx: true`, no post-op week.
 * - Year only: mid-year (Jul 1), `approx: true`; returns null in the current year so Since is typed instead.
 */
export function deriveSinceFromIsoDate(
  isoDate: string,
  today: Date | string = new Date()
): DerivedSince | null {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(isoDate.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = m[2] ? Number(m[2]) : null;
  const day = m[3] ? Number(m[3]) : null;
  const end = toLocalMidnight(today);

  let start: Date;
  let approx = false;
  if (month !== null && day !== null) {
    start = new Date(year, month - 1, day);
  } else if (month !== null) {
    approx = true;
    start = new Date(year, month - 1, 15);
    if (start > end && year === end.getFullYear() && month - 1 === end.getMonth()) {
      start = new Date(year, month - 1, 1);
    }
  } else {
    if (year >= end.getFullYear()) return null;
    approx = true;
    start = new Date(year, 6, 1); // July 1 (mid-year)
  }

  const diffDays = Math.floor((end.getTime() - start.getTime()) / 86_400_000);
  if (diffDays < 0 || !Number.isFinite(diffDays)) return null;

  let n: number;
  let unit: SinceUnit;
  if (diffDays < 14) {
    n = Math.max(1, diffDays);
    unit = 'days';
  } else if (diffDays < 84) {
    n = Math.round(diffDays / 7);
    unit = 'weeks';
  } else if (diffDays < 365) {
    n = Math.round(diffDays / 30);
    unit = 'months';
  } else {
    n = Math.round(diffDays / 365);
    unit = 'years';
  }

  const labelUnit = n === 1 ? unit.replace(/s$/, '') : unit;
  const postOpWeek =
    !approx && diffDays >= 0 && diffDays < 180
      ? ` · week ${Math.max(1, Math.ceil((diffDays + 1) / 7))}`
      : '';
  return {
    since: bandFromExact(n, unit),
    sinceExact: approx ? { n, unit, approx: true } : { n, unit },
    readout: `${approx ? '≈ ' : ''}${n} ${labelUnit} ago${postOpWeek}`,
  };
}

export interface PresentingSuggestion {
  kind: 'region' | 'side' | 'onset' | 'since';
  val: string;
  label: string;
}

const PP_REGION_RULES: readonly (readonly [RegionKey, RegExp])[] = [
  ['Lumbar Spine', /\b(low(er)?[ -]?back|lumbar|backache|back pain|sciatica|lbp)\b/i],
  [
    'Thoracic Spine',
    /\b(thoracic|upper back|mid[ -]?back|between (the )?shoulder ?blades|ribs?)\b/i,
  ],
  ['Cervical Spine', /\b(neck|cervical|whiplash)\b/i],
  ['Head / Face', /\b(head|headaches?|face|facial|jaw|tmj|temple|migraine)\b/i],
  ['Shoulder', /\b(shoulders?|rotator cuff|scapula|frozen shoulder)\b/i],
  ['Elbow', /\b(elbows?|tennis elbow|golfer'?s elbow)\b/i],
  ['Wrist / Hand', /\b(wrists?|hands?|fingers?|thumbs?|carpal)\b/i],
  ['Hip', /\b(hips?|groin|buttock|gluteal|sacroiliac|sij|pelvi[sc])\b/i],
  ['Knee', /\b(knees?|patella|kneecap|acl|menisc\w*)\b/i],
  ['Ankle / Foot', /\b(ankles?|foot|feet|heels?|achilles|toes?|plantar)\b/i],
];

const PP_SIDE_RULES: readonly (readonly [Side, RegExp])[] = [
  ['Bilateral', /\b(both|bilateral|bilat)\b/i],
  ['Right', /\b(?:[Rr]ight|RIGHT|[Rr]t|R)\b/],
  ['Left', /\b(?:[Ll]eft|LEFT|[Ll]t|L)\b/],
];

const PP_ONSET_RULES: readonly (readonly [
  NonNullable<ChiefComplaintV14['onset']>,
  string,
  RegExp,
])[] = [
  [
    'Post-Surgical',
    'After surgery',
    /\b(surgery|operat\w*|post[- ]?op|replacement|repair|reconstruction|tkr|thr|arthroscop\w*|fixation|fused|fusion)\b/i,
  ],
  [
    'Sudden',
    'Injury',
    /\b(fell|fall|injur\w*|sprain\w*|twist\w*|accident|collision|tackle\w*|tore|tear|landed|slipped|trauma|hit by|pulled|whiplash|rta|rolled)\b/i,
  ],
  ['Flare-up', 'Flare-up', /\b(flare[- ]?up|flared|again|recurr\w*|another episode)\b/i],
  ['Insidious', 'Gradual', /\b(gradual\w*|slowly|no (injury|trauma)|insidious|came on)\b/i],
];

const PP_UNIT_MAP: Readonly<Record<string, SinceUnit>> = {
  d: 'days',
  day: 'days',
  days: 'days',
  w: 'weeks',
  wk: 'weeks',
  wks: 'weeks',
  week: 'weeks',
  weeks: 'weeks',
  m: 'months',
  mo: 'months',
  mos: 'months',
  month: 'months',
  months: 'months',
  y: 'years',
  yr: 'years',
  yrs: 'years',
  year: 'years',
  years: 'years',
};

const WORD_NUM: Readonly<Record<string, number>> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
};

/**
 * Parses the presenting-problem text and offers Region / Side / Onset / Since
 * as one-tap suggestions (nothing is stored until tapped; prototype `#pp-suggest`).
 */
export function parsePresentingProblem(text: string): PresentingSuggestion[] {
  const t = text || '';
  const out: PresentingSuggestion[] = [];

  let best: { key: RegionKey; idx: number } | null = null;
  for (const [key, re] of PP_REGION_RULES) {
    const m = re.exec(t);
    if (m && (!best || m.index < best.idx)) {
      best = { key, idx: m.index };
    }
  }
  if (best) out.push({ kind: 'region', val: best.key, label: regionLabel(best.key) });

  for (const [side, re] of PP_SIDE_RULES) {
    if (re.test(t)) {
      out.push({ kind: 'side', val: side, label: side });
      break;
    }
  }

  for (const [onset, label, re] of PP_ONSET_RULES) {
    if (re.test(t)) {
      out.push({ kind: 'onset', val: onset, label });
      break;
    }
  }

  const d =
    /\b(\d{1,3})\s*(days?|d|wks?|weeks?|w|mos?|months?|m|yrs?|years?|y)\b/i.exec(t) ??
    /\b(a|an|one|two|three|four|five|six)\s+(days?|weeks?|months?|years?)\b/i.exec(t);
  if (d) {
    const n = WORD_NUM[d[1].toLowerCase()] ?? parseInt(d[1], 10);
    const u = PP_UNIT_MAP[d[2].toLowerCase()];
    if (n > 0 && u) {
      out.push({
        kind: 'since',
        val: `${n}|${u}`,
        label: `${n} ${n === 1 ? u.replace(/s$/, '') : u}`,
      });
    }
  } else if (/\b(for|since|over) (many |several |a few )?years\b/i.test(t)) {
    out.push({ kind: 'since', val: 'Years', label: 'years' });
  }

  return out;
}

/** Untouched v1.4 Assessment payload (every optional field absent, never pre-filled as "normal"). */
export function emptyPayloadV14(
  enrollmentId = '',
  noteMode: 'initial' | 'followup' = 'initial'
): AssessmentPayloadV14 {
  return {
    version: PAYLOAD_VERSION_V14,
    noteMode,
    enrollmentId,
    lenses: { msk: true, neuro: false, cardio: false, internal: false },
    chiefComplaint: { anatomicalRegion: '' },
    history: {},
    screening: { redFlagScope: 'all' },
    objective: {},
    treatment: {},
    hep: {},
    plan: {},
    bodyChart: { marks: [] },
  };
}

/** Scalar indices mirrored onto `consultation_notes` columns on save (for dashboards / trends). */
export function computeDerivedFieldsV14(payload: AssessmentPayloadV14): {
  nrsScore: number | null;
  psfsMean: number | null;
  redFlagCount: number;
  yellowConcernCount: number;
} {
  const nrs = payload.chiefComplaint.painProfile?.nrs.current;
  const nrsScore = typeof nrs === 'number' && Number.isFinite(nrs) ? nrs : null;
  const redFlagCount = Object.values(payload.screening.redFlags ?? {}).filter(
    (v) => v === 'Yes'
  ).length;
  const yellowConcernCount = (payload.chiefComplaint.psychosocial ?? []).length;
  const psfs = psfsMean(payload.outcomes?.find((o) => o.id === 'psfs'));
  return { nrsScore, psfsMean: psfs, redFlagCount, yellowConcernCount };
}
