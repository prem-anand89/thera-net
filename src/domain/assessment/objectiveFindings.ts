/**
 * Where an Observation / Palpation / Posture finding can be: the catalogs of muscles, structures, local deformities and
 * posture items, the old posture recognition, and the neuro-hint helper (owner plan 2026-12-09). Pure domain code:
 * `features/patients/assessment/objectiveCatalogs.ts` re-exports these for the editor.
 */
import { regionsForAreas } from './complaintAreas';
import type { AssessmentPayloadV14, FindingSide, ObjectiveV14, RegionKey } from './payload';

/** Muscles you can see waste (not the MMT groups). The editor adds "Other…" after each list. */
export const MUSCLES_BY_REGION: Readonly<Record<string, readonly string[]>> = {
  'Head / Face': ['masseter', 'temporalis'],
  'Cervical Spine': [
    'upper trapezius',
    'sternocleidomastoid',
    'levator scapulae',
    'cervical paraspinals',
  ],
  'Thoracic Spine': ['rhomboids', 'middle trapezius', 'thoracic paraspinals'],
  'Lumbar Spine': ['lumbar paraspinals', 'multifidus', 'quadratus lumborum'],
  Shoulder: [
    'deltoid',
    'supraspinatus',
    'infraspinatus',
    'upper trapezius',
    'lower trapezius',
    'serratus anterior',
    'pectoralis major',
    'biceps',
    'triceps',
  ],
  Elbow: ['biceps', 'triceps', 'brachioradialis', 'forearm flexors', 'forearm extensors'],
  'Wrist / Hand': [
    'thenar eminence',
    'hypothenar eminence',
    'first dorsal interosseous',
    'interossei',
    'forearm flexors',
    'forearm extensors',
  ],
  Hip: ['gluteus maximus', 'gluteus medius', 'quadriceps', 'adductors'],
  Knee: ['quadriceps', 'VMO', 'hamstrings', 'calf'],
  'Ankle / Foot': ['calf (gastrocnemius / soleus)', 'tibialis anterior', 'peronei', 'foot intrinsics'],
};

/** Palpable structures. The knee keeps its four tender sites (patellar tendon, joint line, patellar border, pes anserine). */
export const STRUCTURES_BY_REGION: Readonly<Record<string, readonly string[]>> = {
  'Wrist / Hand': [
    'anatomical snuffbox',
    'scaphoid tubercle',
    'lunate',
    'radial styloid',
    'ulnar styloid',
    'TFCC',
    '1st CMC',
    'radiocarpal joint',
    'dorsal wrist',
    'A1 pulley',
  ],
  Shoulder: [
    'AC joint',
    'bicipital groove',
    'supraspinatus insertion',
    'subacromial space',
    'coracoid',
    'posterior joint line',
  ],
  Elbow: [
    'lateral epicondyle',
    'medial epicondyle',
    'olecranon',
    'radial head',
    'common extensor origin',
  ],
  'Cervical Spine': [
    'spinous processes',
    'facet joints',
    'upper trapezius',
    'levator scapulae',
    'suboccipitals',
  ],
  'Thoracic Spine': ['spinous processes', 'costovertebral joints', 'rhomboids'],
  'Lumbar Spine': [
    'spinous processes',
    'facet joints',
    'SIJ',
    'paraspinals',
    'quadratus lumborum',
  ],
  Hip: ['greater trochanter', 'ASIS', 'ischial tuberosity', 'adductor origin', 'groin'],
  Knee: [
    'Patellar tendon',
    'Joint line',
    'Patellar border',
    'Pes anserine',
    'ITB',
    'quadriceps tendon',
  ],
  'Ankle / Foot': [
    'ATFL',
    'CFL',
    'Achilles',
    'plantar fascia origin',
    'navicular',
    'base of 5th metatarsal',
    'medial malleolus',
    'lateral malleolus',
  ],
  'Head / Face': ['TMJ', 'masseter', 'temporalis'],
};

/** Local deformities stay in Observation, with a location (stored as `where.site`). */
export const LOCAL_DEFORMITY_BY_REGION: Readonly<Record<string, readonly string[]>> = {
  'Head / Face': ['Facial asymmetry', 'Jaw deviation on opening', 'Nasal deviation'],
  'Cervical Spine': ['Torticollis (head tilt)', 'Lateral shift'],
  'Thoracic Spine': ['Rib hump', 'Gibbus (angular kyphosis)', 'Pectus excavatum', 'Pectus carinatum', 'Rib flare'],
  'Lumbar Spine': ['Lateral shift', 'Step deformity', 'Gibbus (angular kyphosis)'],
  Shoulder: [
    'Squared shoulder',
    'Step deformity (AC joint)',
    'Prominent clavicle',
    'Scapular winging',
    'Popeye sign',
    'Sulcus sign',
  ],
  Elbow: ['Cubitus varus', 'Cubitus valgus', 'Recurvatum', 'Fixed flexion deformity', 'Popeye sign'],
  'Wrist / Hand': [
    'Swan neck',
    'Boutonnière',
    'Mallet finger',
    'Claw hand',
    'Ulnar deviation',
    'Dinner fork',
    'Dupuytren contracture',
    'Heberden / Bouchard nodes',
    'Wrist drop',
    'Z-thumb',
  ],
  Hip: ['Shortened and externally rotated limb', 'Fixed flexion deformity', 'Coxa vara', 'Coxa valga'],
  Knee: [
    'Genu varum',
    'Genu valgum',
    'Genu recurvatum',
    'Fixed flexion deformity',
    'Patella alta',
    'Patella baja',
  ],
  'Ankle / Foot': [
    'Hallux valgus',
    'Hallux rigidus',
    'Claw toes',
    'Hammer toes',
    'Bunionette',
    'Equinus',
    'Clubfoot',
  ],
};

/** The pre-2026-12-09 whole list (local and whole-body mixed). Kept so old notes and the current editor read the same. */
export const DEFORMITY_BY_REGION: Readonly<Record<string, readonly string[]>> = {
  'Head / Face': ['Facial asymmetry', 'Torticollis'],
  'Cervical Spine': ['Torticollis', 'Loss of cervical lordosis', 'Lateral shift'],
  'Thoracic Spine': ['Hyperkyphosis', 'Scoliosis', 'Rib hump'],
  'Lumbar Spine': ['Hyperlordosis', 'Flatback', 'Scoliosis', 'Lateral shift'],
  Shoulder: ['Scapular winging', 'Protracted', 'Elevated', 'Sulcus sign'],
  Elbow: ['Varus (cubitus)', 'Valgus (cubitus)', 'Recurvatum'],
  'Wrist / Hand': ['Ulnar deviation', 'Swan neck', 'Boutonniere', 'Dinner fork (Colles)'],
  Hip: ['Coxa vara', 'Coxa valga', 'Leg length discrepancy (apparent)'],
  Knee: ['Varus', 'Valgus', 'Recurvatum', 'Patella alta/baja'],
  'Ankle / Foot': ['Pes planus (flat foot)', 'Pes cavus (high arch)', 'Hallux valgus'],
};

export interface PostureItemDef {
  name: string;
  /** Asks for R / L / Both and reads "R shoulder elevated". */
  side?: boolean;
  /** A required sub-choice (Pelvic obliquity: R high / L high). */
  subs?: readonly string[];
}
export interface PostureGroupDef {
  group: string;
  items: readonly PostureItemDef[];
}

export const POSTURE_ITEMS: readonly PostureGroupDef[] = [
  {
    group: 'Head & neck',
    items: [
      { name: 'Forward head' },
      { name: 'Torticollis' },
      { name: 'Loss of cervical lordosis' },
      { name: 'Facial asymmetry' },
      { name: 'Head tilt', side: true },
    ],
  },
  {
    group: 'Shoulder & scapula',
    items: [
      { name: 'Protracted shoulders' },
      { name: 'Rounded shoulders' },
      { name: 'Shoulder elevated', side: true },
      { name: 'Shoulder depressed', side: true },
      { name: 'Scapular winging', side: true },
      { name: 'Sulcus sign', side: true },
    ],
  },
  {
    group: 'Spine',
    items: [
      { name: 'Hyperkyphosis' },
      { name: 'Hyperlordosis' },
      { name: 'Flatback' },
      { name: 'Scoliosis' },
      { name: 'Rib hump', side: true },
      { name: 'Lateral shift', side: true },
    ],
  },
  {
    group: 'Pelvis & hips',
    items: [
      { name: 'Anterior pelvic tilt' },
      { name: 'Posterior pelvic tilt' },
      { name: 'Pelvic obliquity', subs: ['R high', 'L high'] },
      { name: 'Coxa vara', side: true },
      { name: 'Coxa valga', side: true },
      { name: 'Leg length discrepancy (apparent)' },
    ],
  },
  {
    group: 'Knees',
    items: [
      { name: 'Genu varum' },
      { name: 'Genu valgum' },
      { name: 'Genu recurvatum', side: true },
      { name: 'Patella alta', side: true },
      { name: 'Patella baja', side: true },
    ],
  },
  {
    group: 'Feet & ankles',
    items: [
      { name: 'Pes planus', side: true },
      { name: 'Pes cavus', side: true },
      { name: 'Toe-in', side: true },
      { name: 'Toe-out', side: true },
      { name: 'Hindfoot valgus', side: true },
      { name: 'Hindfoot varus', side: true },
    ],
  },
];

/** The posture groups shown first for each region (the rest sit behind "+ More"). */
export const POSTURE_GROUPS_FIRST: Readonly<Record<string, readonly string[]>> = {
  'Head / Face': ['Head & neck', 'Shoulder & scapula', 'Spine'],
  'Cervical Spine': ['Head & neck', 'Shoulder & scapula', 'Spine'],
  'Thoracic Spine': ['Spine', 'Shoulder & scapula', 'Head & neck'],
  'Lumbar Spine': ['Spine', 'Pelvis & hips', 'Knees'],
  Shoulder: ['Shoulder & scapula', 'Head & neck', 'Spine'],
  Elbow: ['Shoulder & scapula', 'Head & neck', 'Spine'],
  'Wrist / Hand': ['Shoulder & scapula', 'Head & neck', 'Spine'],
  Hip: ['Pelvis & hips', 'Spine', 'Knees'],
  Knee: ['Knees', 'Pelvis & hips', 'Feet & ankles'],
  'Ankle / Foot': ['Feet & ankles', 'Knees', 'Pelvis & hips'],
};

/** Posture groups for a region, the region's own first, then the rest in catalog order. */
export function postureGroupsForRegion(region: string): PostureGroupDef[] {
  const first = POSTURE_GROUPS_FIRST[region] ?? [];
  const byName = new Map(POSTURE_ITEMS.map((g) => [g.group, g]));
  const head = first.map((n) => byName.get(n)).filter((g): g is PostureGroupDef => Boolean(g));
  return [...head, ...POSTURE_ITEMS.filter((g) => !first.includes(g.group))];
}

const ALL_POSTURE_FINDINGS: ReadonlySet<string> = new Set([
  ...Object.values(DEFORMITY_BY_REGION)
    .flat()
    .map((item) => item.toLowerCase()),
  ...POSTURE_ITEMS.flatMap((g) => g.items.map((i) => i.name.toLowerCase())),
]);

const SKIN_FINDINGS = ['bruising', 'erythema', 'scarring', 'discoloration'];

const NON_POSTURE_OBS_FINDINGS: ReadonlySet<string> = new Set([
  'joint effusion',
  'effusion',
  'swelling / effusion',
  'muscle bulk',
  'muscle wasting',
  'wasting',
  'pitting edema',
  'pitting oedema',
  'oedema',
  'edema',
  'scar mobility',
  ...SKIN_FINDINGS,
]);

/** True only for posture/alignment items (known regional items or ungraded custom items typed under Posture).
 *  A located entry (`where`) or a typed "Other…" entry is never posture. */
export function isPostureObservation(item: {
  finding: string;
  grade?: string;
  where?: unknown;
  other?: unknown;
}): boolean {
  if (item.where || item.other) return false;
  const low = item.finding.trim().toLowerCase();
  if (!low || NON_POSTURE_OBS_FINDINGS.has(low)) return false;
  if (ALL_POSTURE_FINDINGS.has(low)) return true;
  return !item.grade;
}

export function extractPostureFindings(obj: ObjectiveV14): string[] {
  return (obj.observation ?? [])
    .filter((o) => isPostureObservation(o))
    .map((o) => o.finding.trim())
    .filter(Boolean);
}

const BULK_NAMES = new Set(['muscle bulk', 'muscle wasting', 'wasting']);

/** Muscle wasting recorded outside the complaint's regions: the Neuro-screen hint reads this. */
export function wastingOutsideComplaint(
  p: AssessmentPayloadV14
): { region: RegionKey; site: string; side?: FindingSide }[] {
  const cc = p.chiefComplaint;
  const own = new Set<string>();
  if (cc.anatomicalRegion) own.add(cc.anatomicalRegion);
  for (const r of regionsForAreas(cc.complaintAreas)) own.add(r);
  for (const sc of cc.secondaryComplaints ?? []) if (sc.region) own.add(sc.region);
  const out: { region: RegionKey; site: string; side?: FindingSide }[] = [];
  for (const o of p.objective.observation ?? []) {
    const region = o.where?.region;
    if (!region || own.has(region) || !BULK_NAMES.has(o.finding.trim().toLowerCase())) continue;
    if (!/atrophy/i.test(o.grade ?? '')) continue;
    out.push({ region, site: (o.where?.site ?? '').trim(), side: o.where?.side });
  }
  return out;
}
