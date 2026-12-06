import { KALTENBORN_GRADES } from '@/domain/assessment/jointMobilityScale';
import type { ObjectiveV14, RegionKey } from '@/domain/assessment/payload';

export const PIN_CAP = 6;

export const SPINE_REGIONS: ReadonlySet<string> = new Set([
  'Cervical Spine',
  'Thoracic Spine',
  'Lumbar Spine',
]);

export function sidesForRegion(region: string): readonly ('R' | 'L')[] | readonly ['Value'] {
  return SPINE_REGIONS.has(region) ? (['Value'] as const) : (['R', 'L'] as const);
}

/** Pin ids live in the domain (`pins.ts`), which also names pins for the Visit Snapshot. */
export { makePinId, pinSlug } from '@/domain/assessment/pins';

export function isImplausibleDeg(val: number | undefined): boolean {
  return typeof val === 'number' && Number.isFinite(val) && (val < -40 || val > 200);
}

export function isImplausibleForce(val: number | undefined, unit: 'N' | 'kg' | 'lb' = 'N'): boolean {
  if (typeof val !== 'number' || !Number.isFinite(val)) return false;
  if (val <= 0) return true;
  if (unit === 'kg') return val > 200;
  if (unit === 'lb') return val > 450;
  return val > 2000;
}

export const END_FEEL_OPTIONS = [
  'Capsular',
  'Bony',
  'Springy block',
  'Empty (pain)',
  'Muscular',
] as const;

export const JOINT_MOBILITY_GRADES: readonly string[] = KALTENBORN_GRADES.map((g) => g.value);
export const MUSCLE_LENGTH_GRADES = ['WNL', 'Mildly tight', 'Very tight'] as const;
export const FUNC_SCREEN_GRADES = ['Good', 'Fair', 'Poor'] as const;
export const SPECIAL_TEST_RESULTS = ['Negative', 'Positive', 'Equivocal'] as const;
export const NEURODYNAMICS_RESULTS = ['Negative', 'Positive', 'Equivocal'] as const;

export const OBS_SKIN_CHIPS = ['Bruising', 'Erythema', 'Scarring', 'Discoloration'] as const;
export const SCAR_MOBILITY_GRADES = ['Adherent / Tethered', 'Mobile'] as const;
export const EFFUSION_GRADES = ['Mild', 'Moderate', 'Severe'] as const;
export const MUSCLE_BULK_GRADES = ['Mild atrophy', 'Marked atrophy'] as const;
export const EDEMA_GRADES = ['1+', '2+', '3+', '4+'] as const;

export const TENDERNESS_GRADES = ['Localised', 'Diffuse'] as const;
export const PALP_TEXTURE_CHIPS = ['Thickened', 'Fibrotic', 'Oedematous'] as const;
export const PALP_OTHER_CHIPS = ['Trigger points', 'Muscle spasm', 'Warmth', 'Crepitus'] as const;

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

const ALL_POSTURE_FINDINGS: ReadonlySet<string> = new Set(
  Object.values(DEFORMITY_BY_REGION)
    .flat()
    .map((item) => item.toLowerCase()),
);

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
  ...OBS_SKIN_CHIPS.map((s) => s.toLowerCase()),
]);

/** True only for posture/alignment items (known regional items or ungraded custom items typed under Posture). */
export function isPostureObservation(item: { finding: string; grade?: string }): boolean {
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

export const TENDER_SITES_BY_REGION: Readonly<Record<string, readonly string[]>> = {
  Knee: ['Patellar tendon', 'Joint line', 'Patellar border', 'Pes anserine'],
};

export const ROM_BY_REGION: Readonly<Record<string, readonly string[]>> = {
  'Head / Face': [
    'Mouth opening (depression)',
    'Mouth closing (elevation)',
    'Lateral deviation (L)',
    'Lateral deviation (R)',
    'Protrusion',
    'Retrusion',
  ],
  'Cervical Spine': [
    'Flexion',
    'Extension',
    'Lateral flexion (L)',
    'Lateral flexion (R)',
    'Rotation (L)',
    'Rotation (R)',
  ],
  'Thoracic Spine': ['Flexion', 'Extension', 'Rotation (L)', 'Rotation (R)'],
  'Lumbar Spine': [
    'Flexion',
    'Extension',
    'Lateral flexion (L)',
    'Lateral flexion (R)',
    'Rotation (L)',
    'Rotation (R)',
  ],
  Shoulder: [
    'Flexion',
    'Abduction',
    'External rotation',
    'Internal rotation',
    'Extension',
    'Horizontal adduction',
  ],
  Elbow: ['Flexion', 'Extension', 'Pronation', 'Supination'],
  'Wrist / Hand': ['Flexion', 'Extension', 'Radial deviation', 'Ulnar deviation'],
  Hip: ['Flexion', 'Extension', 'Abduction', 'Adduction', 'Internal rotation', 'External rotation'],
  Knee: ['Flexion', 'Extension', 'Extensor lag'],
  'Ankle / Foot': ['Dorsiflexion', 'Plantarflexion', 'Inversion', 'Eversion'],
};

export const MMT_BY_REGION: Readonly<Record<string, readonly string[]>> = {
  'Head / Face': ['Masseter', 'Temporalis'],
  'Cervical Spine': ['Deep neck flexors', 'Cervical extensors', 'Upper trapezius'],
  'Thoracic Spine': ['Thoracic extensors', 'Scapular stabilizers'],
  'Lumbar Spine': ['Core / trunk flexors', 'Trunk extensors', 'Hip flexors'],
  Shoulder: [
    'Flexors',
    'Abductors (deltoid)',
    'External rotators (cuff)',
    'Internal rotators',
    'Supraspinatus',
    'Serratus anterior',
    'Lower trapezius',
  ],
  Elbow: ['Elbow flexors', 'Elbow extensors', 'Wrist flexors', 'Wrist extensors'],
  'Wrist / Hand': ['Wrist flexors', 'Wrist extensors', 'Grip strength'],
  Hip: ['Hip flexors', 'Hip extensors (glutes)', 'Hip abductors', 'Hip adductors'],
  Knee: ['Quadriceps', 'Hamstrings', 'Hip abductors', 'Hip external rotators', 'Calves'],
  'Ankle / Foot': ['Dorsiflexors', 'Plantarflexors (gastroc/soleus)', 'Invertors', 'Evertors'],
};

export const SPECIAL_TESTS_BY_REGION: Readonly<Record<string, readonly string[]>> = {
  'Head / Face': [
    'Cervical Flexion–Rotation Test',
    'Cranial Nerves (Screen)',
    'TMJ Click/Crepitus (Palpation)',
    'Dix-Hallpike',
  ],
  'Cervical Spine': [
    "Spurling's",
    'Cervical distraction',
    'Shoulder abduction relief',
    'Cervical artery screen (history, BP, cranial nerves)',
  ],
  'Thoracic Spine': ["Adam's forward bend"],
  'Lumbar Spine': ['SLR', 'Slump test', "Kemp's (quadrant) test"],
  Shoulder: [
    "Neer's",
    'Hawkins-Kennedy',
    "Empty can (Jobe's)",
    'Apprehension',
    'Relocation',
    'ER lag',
    'Drop arm',
    'Belly press',
    'Lift-off',
    'Scapular Assistance (SAT)',
    'Scapular Retraction (SRT)',
  ],
  Elbow: ["Cozen's", "Mill's", 'Resisted wrist extension'],
  'Wrist / Hand': ["Phalen's", "Tinel's (wrist)", "Finkelstein's"],
  // SIJ: the five provocation tests one by one (no separate "cluster" row; older notes keep theirs) + FABER.
  Hip: [
    'FABER',
    'Scour test',
    'FADIR',
    'Trendelenburg',
    'SIJ distraction',
    'Thigh thrust',
    'SIJ compression',
    'Sacral thrust',
    "Gaenslen's",
  ],
  Knee: [
    "McMurray's",
    "Lachman's",
    'Anterior drawer',
    'Valgus stress',
    'Varus stress',
    'Decline squat',
    'Patellar glide / apprehension',
  ],
  'Ankle / Foot': ['Anterior drawer', 'Talar tilt', 'Thompson test', 'Windlass test'],
};

export const JOINT_MOBILITY_BY_REGION: Readonly<Record<string, readonly string[]>> = {
  'Head / Face': ['TMJ Bilateral', 'C0-C1 (Occiput)'],
  'Cervical Spine': [
    'Atlanto-occipital',
    'C1-C2',
    'Mid-cervical facets',
    'Cervicothoracic junction',
  ],
  'Thoracic Spine': ['Costovertebral joints', 'Thoracic facets'],
  'Lumbar Spine': ['Lumbar facets', 'Sacroiliac joint'],
  Shoulder: ['Glenohumeral', 'Acromioclavicular', 'Sternoclavicular', 'Scapulothoracic'],
  Elbow: ['Radiohumeral', 'Proximal radioulnar'],
  'Wrist / Hand': ['Radiocarpal', 'Intercarpal', '1st CMC'],
  Hip: ['Hip joint (femoroacetabular)'],
  Knee: ['Tibiofemoral', 'Patellofemoral'],
  'Ankle / Foot': ['Talocrural', 'Subtalar', 'Midtarsal'],
};

export const MUSCLE_LENGTH_BY_REGION: Readonly<Record<string, readonly string[]>> = {
  'Head / Face': ['Suboccipitals', 'Masseter', 'Temporalis'],
  'Cervical Spine': ['Upper trapezius', 'Levator scapulae', 'Scalenes'],
  'Thoracic Spine': ['Pectoralis minor', 'Pectoralis major'],
  'Lumbar Spine': ['Hip flexors (Thomas test)', 'Hamstrings (90/90)'],
  Shoulder: ['Pectoralis minor', 'Posterior capsule (cross-body adduction)'],
  Elbow: ['Wrist flexors', 'Wrist extensors'],
  'Wrist / Hand': ['Wrist flexors', 'Wrist extensors'],
  Hip: ['Hip flexors (Thomas test)', "IT band (Ober's)", 'Piriformis (FAIR position)'],
  Knee: ['Quadriceps', 'Hamstrings', 'Gastrocnemius'],
  'Ankle / Foot': ['Gastrocnemius / soleus', 'Plantar fascia (Windlass)'],
};

export const FUNC_SCREEN_BY_REGION: Readonly<Record<string, readonly string[]>> = {
  'Lumbar Spine': ['Squat pattern', 'Hip hinge quality'],
  Shoulder: ['Overhead reach pattern'],
  Hip: ['Squat / sit-to-stand quality'],
  Knee: ['Single-leg squat quality'],
  'Ankle / Foot': ['Single-leg balance'],
};

export const FAULTS_SINGLE_LEG_SQUAT = [
  'Dynamic knee valgus',
  'Pelvic drop',
  'Trunk lean',
  'Hip hike',
  'Arch collapse',
  'Reduced depth',
] as const;

export const FAULTS_SQUAT = [
  'Heel rise',
  'Knee valgus',
  'Forward trunk lean',
  'Lumbar flexion at depth',
  'Weight shift',
  'Asymmetry',
] as const;

export const FAULTS_SINGLE_LEG_STANCE = [
  'Pelvic drop (Trendelenburg)',
  'Trunk lean',
  'Hip hike',
  'Excessive sway',
] as const;

export const FAULTS_GAIT = [
  'Antalgic',
  'Trendelenburg',
  'Reduced push-off',
  'Early heel rise',
  'Circumduction',
  'Steppage',
  'Reduced arm swing',
  'Wide base',
  'Shuffling',
] as const;

export const FAULTS_OVERHEAD_REACH = [
  'Scapular dyskinesis',
  'Early upper-trap elevation',
  'Trunk lean',
  'Reduced thoracic extension',
] as const;

/** Task-specific movement fault suggestions for Functional screening rows. */
export function faultsForTask(taskName: string): readonly string[] {
  const low = taskName.trim().toLowerCase();
  if (!low) return [];
  if (low.includes('single-leg squat') || low.includes('single leg squat') || low.includes('step-down') || low.includes('step down')) {
    return FAULTS_SINGLE_LEG_SQUAT;
  }
  if (low.includes('single-leg stance') || low.includes('single leg stance') || low.includes('single-leg balance') || low.includes('single leg balance')) {
    return FAULTS_SINGLE_LEG_STANCE;
  }
  if (low.includes('squat')) {
    return FAULTS_SQUAT;
  }
  if (low === 'gait' || low.includes('gait')) {
    return FAULTS_GAIT;
  }
  if (low.includes('overhead reach')) {
    return FAULTS_OVERHEAD_REACH;
  }
  return [];
}

/** Movement-fault wording — the Objective sentence writer's own, so the editor and print cannot drift. */
export { movementFaultsText as formatMovementFaults } from '@/domain/assessment/sentences/objective';

export const ALL_NEURODYNAMIC_TESTS = [
  'S-NDT (SLR)',
  'S-NDT (Crossed SLR)',
  'S-NDT (Slump)',
  'M-NDT (median bias)',
  'R-NDT (radial bias)',
  'U-NDT (ulnar bias)',
  'PKB — femoral nerve bias',
] as const;

export const NEURODYNAMICS_BY_REGION: Readonly<Record<string, readonly string[]>> = {
  'Head / Face': ALL_NEURODYNAMIC_TESTS,
  'Cervical Spine': ['M-NDT (median bias)', 'R-NDT (radial bias)', 'U-NDT (ulnar bias)'],
  'Thoracic Spine': ['M-NDT (median bias)'],
  'Lumbar Spine': [
    'S-NDT (SLR)',
    'S-NDT (Crossed SLR)',
    'S-NDT (Slump)',
    'PKB — femoral nerve bias',
  ],
  Shoulder: ['M-NDT (median bias)', 'R-NDT (radial bias)', 'U-NDT (ulnar bias)'],
  Elbow: ['M-NDT (median bias)', 'R-NDT (radial bias)', 'U-NDT (ulnar bias)'],
  'Wrist / Hand': ['M-NDT (median bias)', 'R-NDT (radial bias)', 'U-NDT (ulnar bias)'],
  Hip: ['S-NDT (SLR)', 'PKB — femoral nerve bias'],
  Knee: ['S-NDT (SLR)', 'PKB — femoral nerve bias'],
  'Ankle / Foot': ['S-NDT (SLR)'],
};

export function ndtManeuversForTest(testName: string): readonly string[] {
  if (testName.startsWith('S-NDT') || testName.startsWith('PKB')) {
    return ['Ankle dorsiflexion added', 'Cervical flexion added', 'Other'];
  }
  return [
    'Contralateral cervical lateral flexion',
    'Ipsilateral shoulder girdle depression',
    'Ipsilateral shoulder girdle elevation',
    'Other',
  ];
}

export const NEURO_SCREEN_CONFIG = {
  cervical: {
    dermatomes: ['C5', 'C6', 'C7', 'C8', 'T1'],
    myotomes: [
      'C5 — Elbow flexors',
      'C6 — Wrist extensors',
      'C7 — Elbow extensors',
      'C8 — Finger flexors',
      'T1 — Finger abductors',
    ],
    reflexes: ['Biceps (C5–6)', 'Triceps (C7)', 'Brachioradialis (C6)'],
  },
  lumbar: {
    dermatomes: ['L2', 'L3', 'L4', 'L5', 'S1', 'S2'],
    myotomes: [
      'L2 — Hip flexors',
      'L3 — Knee extensors',
      'L4 — Ankle dorsiflexors',
      'L5 — Great toe extensors',
      'S1 — Ankle plantarflexors/evertors',
      'S2 — Knee flexors',
    ],
    reflexes: ['Patellar (L3–4)', 'Achilles (S1–2)'],
  },
} as const;

export const DERMATOME_POOL: readonly string[] = [
  ...NEURO_SCREEN_CONFIG.cervical.dermatomes,
  ...NEURO_SCREEN_CONFIG.lumbar.dermatomes,
];
export const MYOTOME_POOL: readonly string[] = [
  ...NEURO_SCREEN_CONFIG.cervical.myotomes,
  ...NEURO_SCREEN_CONFIG.lumbar.myotomes,
];
export const REFLEX_POOL: readonly string[] = [
  ...NEURO_SCREEN_CONFIG.cervical.reflexes,
  ...NEURO_SCREEN_CONFIG.lumbar.reflexes,
];

export function neuroScreenGroupForRegion(region: string): 'cervical' | 'lumbar' | null {
  if (region === 'Cervical Spine' || region === 'Shoulder') return 'cervical';
  if (
    region === 'Lumbar Spine' ||
    region === 'Hip' ||
    region === 'Knee' ||
    region === 'Ankle / Foot'
  ) {
    return 'lumbar';
  }
  return null;
}

export const SECONDARY_REGION_OPTIONS: readonly RegionKey[] = [
  'Cervical Spine',
  'Thoracic Spine',
  'Lumbar Spine',
  'Shoulder',
  'Elbow',
  'Wrist / Hand',
  'Hip',
  'Knee',
  'Ankle / Foot',
];
