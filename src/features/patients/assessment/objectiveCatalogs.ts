import { HAND_BEHIND_BACK } from '@/domain/assessment/handBehindBack';
import { KALTENBORN_GRADES } from '@/domain/assessment/jointMobilityScale';
import type { RegionKey } from '@/domain/assessment/payload';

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
  'Spasm',
  'Boggy (swelling)',
  'Firm (normal stretch)',
  'Soft (normal)',
] as const;

export const JOINT_MOBILITY_GRADES: readonly string[] = KALTENBORN_GRADES.map((g) => g.value);
export const MUSCLE_LENGTH_GRADES = ['WNL', 'Mildly tight', 'Very tight'] as const;
export const FUNC_SCREEN_GRADES = ['Good', 'Fair', 'Poor'] as const;
export const SPECIAL_TEST_RESULTS = ['Negative', 'Positive', 'Equivocal'] as const;

/** Optional graded results for two knee tests (the stored `grade` on the special-test row). Matched by display name. */
export const SPECIAL_TEST_GRADES: readonly {
  match: RegExp;
  label: string;
  grades: readonly string[];
}[] = [
  { match: /^lachman/i, label: 'Grade', grades: ['0', '1+', '2+', '3+'] },
  { match: /^pivot shift/i, label: 'Grade', grades: ['0', 'Glide', 'Clunk', 'Gross'] },
];
export function gradesForSpecialTest(display: string): readonly string[] | undefined {
  return SPECIAL_TEST_GRADES.find((g) => g.match.test(display.trim()))?.grades;
}

/** Strength tool (sports spec 6.3). Stored value, chip label. */
export const STRENGTH_TOOLS = [
  { key: 'hhd', label: 'HHD' },
  { key: '1rm', label: '1RM-5RM' },
  { key: 'isokinetic', label: 'Isokinetic' },
  { key: 'none', label: 'No equipment' },
] as const;
export const NEURODYNAMICS_RESULTS = ['Negative', 'Positive', 'Equivocal'] as const;

export const OBS_SKIN_CHIPS = ['Bruising', 'Erythema', 'Scarring', 'Discoloration'] as const;
export const SCAR_MOBILITY_GRADES = ['Adherent / Tethered', 'Mobile'] as const;
export const EFFUSION_GRADES = ['Mild', 'Moderate', 'Severe'] as const;
export const MUSCLE_BULK_GRADES = ['Mild atrophy', 'Marked atrophy'] as const;
export const EDEMA_GRADES = ['1+', '2+', '3+', '4+'] as const;

export const TENDERNESS_GRADES = ['Localised', 'Diffuse'] as const;
export const PALP_TEXTURE_CHIPS = ['Thickened', 'Fibrotic', 'Oedematous'] as const;
export const PALP_OTHER_CHIPS = ['Trigger points', 'Muscle spasm', 'Warmth', 'Crepitus'] as const;

// Where findings can be (muscles, structures, local deformities, posture items) and the old posture recognition live in
// the domain so the sentence writers can use them; the editor imports them from here.
export {
  DEFORMITY_BY_REGION,
  LOCAL_DEFORMITY_BY_REGION,
  MUSCLES_BY_REGION,
  POSTURE_GROUPS_FIRST,
  POSTURE_ITEMS,
  STRUCTURES_BY_REGION,
  extractPostureFindings,
  isPostureObservation,
  postureGroupsForRegion,
  wastingOutsideComplaint,
} from '@/domain/assessment/objectiveFindings';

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
  // 'Prone hang' is a heel-height difference in cm (no degrees); 'Extensor lag' is the quad lag in degrees.
  Knee: ['Flexion', 'Extension', 'Extensor lag', 'Prone hang (heel height)'],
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
    'Pivot shift',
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
  'Head / Face': ['Suboccipitals', 'Masseter', 'Temporalis', 'Sternocleidomastoid'],
  'Cervical Spine': ['Upper trapezius', 'Levator scapulae', 'Scalenes', 'Sternocleidomastoid', 'Suboccipitals'],
  'Thoracic Spine': ['Pectoralis minor', 'Pectoralis major', 'Latissimus dorsi'],
  'Lumbar Spine': [
    'Hip flexors (Thomas test)',
    'Hamstrings (90/90)',
    'Quadratus lumborum',
    'Erector spinae',
    "Rectus femoris (Ely's)",
    'Gluteus maximus',
    'Piriformis (FAIR position)',
  ],
  Shoulder: [
    'Pectoralis minor (table-to-acromion distance)',
    'Posterior capsule (cross-body adduction)',
    'Pectoralis major',
    'Latissimus dorsi / teres major',
    'Subscapularis',
    'Upper trapezius',
    'Levator scapulae',
    'Biceps (long head)',
    'Triceps (long head)',
  ],
  Elbow: ['Wrist flexors', 'Wrist extensors', 'Biceps', 'Triceps', 'Pronator teres'],
  'Wrist / Hand': ['Wrist flexors', 'Wrist extensors', 'Finger flexors', 'Finger extensors', 'Hand intrinsics (Bunnell-Littler)'],
  Hip: [
    'Hip flexors (Thomas test)',
    "IT band (Ober's)",
    'Piriformis (FAIR position)',
    'Gluteus maximus',
    'Gluteus medius / minimus',
    'TFL',
    'Hamstrings (90/90)',
    "Rectus femoris (Ely's)",
    'Adductors',
  ],
  Knee: ['Quadriceps', 'Hamstrings', 'Gastrocnemius', 'Soleus', "IT band (Ober's)", 'Hip flexors (Thomas test)', 'Adductors'],
  'Ankle / Foot': [
    'Gastrocnemius / soleus',
    'Plantar fascia (Windlass)',
    'Gastrocnemius (knee straight)',
    'Soleus (knee bent)',
    'Tibialis posterior',
    'Peroneals',
    'Tibialis anterior',
    'Toe flexors (FHL / FDL)',
  ],
};

/** Offered behind "+ more", so the first view stays as short as before. Knee-to-wall and fingertip-to-floor are distances in cm. */
export const ROM_MORE_BY_REGION: Readonly<Record<string, readonly string[]>> = {
  'Cervical Spine': ['Upper cervical flexion (nod)', 'Protraction', 'Retraction'],
  'Thoracic Spine': ['Lateral flexion (L)', 'Lateral flexion (R)'],
  'Lumbar Spine': ['Fingertip to floor (cm)'],
  Shoulder: [HAND_BEHIND_BACK, 'External rotation at 90° abduction', 'Internal rotation at 90° abduction', 'Scaption'],
  'Wrist / Hand': ['MCP flexion', 'PIP flexion', 'DIP flexion', 'Thumb abduction', 'Thumb flexion (MCP)', 'Thumb flexion (IP)'],
  Knee: ['Tibial internal rotation', 'Tibial external rotation'],
  'Ankle / Foot': ['Knee to wall (cm)', 'Great toe extension', 'Great toe flexion'],
};

export const MMT_MORE_BY_REGION: Readonly<Record<string, readonly string[]>> = {
  'Head / Face': ['Facial muscles', 'Pterygoids'],
  'Cervical Spine': ['Sternocleidomastoid', 'Side flexors', 'Rotators'],
  'Thoracic Spine': ['Middle trapezius / rhomboids', 'Lower trapezius', 'Trunk rotators'],
  'Lumbar Spine': ['Trunk side flexors', 'Trunk rotators', 'Hip extensors (glutes)', 'Hip abductors'],
  Shoulder: ['Extensors', 'Adductors', 'Upper trapezius', 'Middle trapezius / rhomboids', 'Biceps', 'Triceps'],
  Elbow: ['Pronators', 'Supinators', 'Grip strength'],
  'Wrist / Hand': ['Finger flexors', 'Finger extensors', 'Finger abductors (interossei)', 'Thumb abductors', 'Thumb opposition', 'Pinch strength'],
  Hip: ['Hip internal rotators', 'Hip external rotators', 'Gluteus medius', 'Hamstrings', 'Quadriceps'],
  Knee: ['Hip extensors (glutes)', 'Hip adductors', 'Soleus (knee bent)'],
  'Ankle / Foot': ['Tibialis posterior', 'Soleus (knee bent)', 'Great toe extensors', 'Toe flexors', 'Foot intrinsics'],
};

export const SPECIAL_TESTS_MORE_BY_REGION: Readonly<Record<string, readonly string[]>> = {
  'Lumbar Spine': ['Crossed SLR', 'Prone instability test', 'Passive lumbar extension'],
  Shoulder: ["Speed's", "O'Brien's", 'Cross-body adduction', 'Sulcus sign', 'Painful arc'],
  Elbow: ["Golfer's elbow test", 'UCL test (elbow valgus)', 'LCL test (elbow varus)', "Tinel's (elbow)", 'Hook test'],
  'Wrist / Hand': ['Scaphoid shift (Watson)', 'TFCC compression', 'Thumb CMC grind', "Allen's", 'Durkan compression'],
  Hip: ['Adductor squeeze', 'Log roll', "Ober's", 'Puranen-Orava test', 'Single-leg stance 30 s'],
  Knee: ['Posterior drawer', 'Thessaly', 'Joint line tenderness', 'Noble compression'],
  'Ankle / Foot': ['Squeeze test (syndesmosis)', 'External rotation stress (syndesmosis)', 'Calcaneal squeeze', 'Single-leg heel raise'],
};

/** Why a movement is short, as the therapist judges it. More than one can apply. */
export const LIMITED_BY_OPTIONS = ['Pain', 'Spasm / guarding', 'Muscle tightness', 'Joint stiffness', 'Contracture', 'Swelling', 'Weakness', 'Bony block'] as const;

export const FUNC_SCREEN_BY_REGION: Readonly<Record<string, readonly string[]>> = {
  'Lumbar Spine': ['Squat pattern', 'Hip hinge quality'],
  Shoulder: ['Overhead reach pattern', 'Scapular control (arm raise)'],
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

export const FAULTS_SCAPULAR_CONTROL = [
  'Dyskinesis type I',
  'Dyskinesis type II',
  'Dyskinesis type III',
  'Winging',
  'Early upper-trap elevation',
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
  if (low.includes('scapular control')) {
    return FAULTS_SCAPULAR_CONTROL;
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
  if (region === 'Cervical Spine' || region === 'Shoulder' || region === 'Elbow' || region === 'Wrist / Hand') return 'cervical';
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
