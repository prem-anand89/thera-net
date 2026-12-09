import { PAYLOAD_VERSION_V14, type AssessmentPayloadV14, type ChiefComplaintV14 } from '../payload';

const BASE_RED_FLAGS_NO: Readonly<Record<string, 'No'>> = {
  'cancer-weight': 'No',
  'fever-infection': 'No',
  'constant-night-pain': 'No',
  'fracture-risk': 'No',
  'worsening-neuro': 'No',
};

function makeCase(
  chiefComplaint: ChiefComplaintV14,
  extra: Partial<
    Pick<
      AssessmentPayloadV14,
      | 'lenses'
      | 'history'
      | 'screening'
      | 'objective'
      | 'impression'
      | 'treatment'
      | 'hep'
      | 'plan'
      | 'pinnedFindingIds'
      | 'template'
      | 'statements'
      | 'notes'
    >
  > = {},
): AssessmentPayloadV14 {
  return {
    version: PAYLOAD_VERSION_V14,
    noteMode: 'initial',
    enrollmentId: '',
    lenses: { msk: true, neuro: false, cardio: false, internal: false },
    chiefComplaint,
    history: {},
    screening: {},
    objective: {},
    treatment: {},
    hep: {},
    plan: {},
    bodyChart: { marks: [] },
    ...extra,
  };
}

export const GOLDEN_CASES: Readonly<Record<string, { file: string; payload: AssessmentPayloadV14 }>> = {
  A: {
    file: 'A-knee-pain.json',
    payload: makeCase(
      {
        presentingProblem: 'Right knee pain on stairs after starting running',
        anatomicalRegion: 'Knee',
        side: 'Right',
        primaryComplaint: ['Pain'],
        onset: 'Insidious',
        since: '1-4 weeks',
        episodePattern: 'First',
        painProfile: {
          nrs: { current: 5, worst: 7 },
          aggravating: ['Stairs ↓'],
          easing: ['Rest'],
        },
        limitedActivities: ['Running 5 km'],
      },
      {
        screening: {
          redFlags: { ...BASE_RED_FLAGS_NO, dvt: 'No' },
          redFlagBulkNegative: true,
          bloodThinner: { yes: false },
        },
        objective: {
          rom: [
            { movement: 'Flexion', side: 'R', active: 120, painful: true, unit: 'deg' },
            { movement: 'Flexion', side: 'L', active: 140, unit: 'deg' },
          ],
          strength: [
            { muscle: 'Quadriceps', side: 'R', grade: '4' },
            { muscle: 'Quadriceps', side: 'L', grade: '5' },
          ],
          specialTests: [{ test: "Lachman's", result: 'Negative' }],
        },
        statements: { noRedFlagsReviewed: true },
        impression: { workingDiagnosis: 'Patellofemoral pain' },
        treatment: {
          interventionDosage: [{ category: 'Therapeutic exercise', type: 'Strengthening (general)' }],
        },
        plan: {
          goals: [{ description: 'Return to 5 km runs', term: 'Short-term', status: 'Active' }],
        },
      },
    ),
  },

  B: {
    file: 'B-low-back-leg.json',
    payload: makeCase(
      {
        presentingProblem: 'Low back pain with tingling down the left leg for 3 months',
        anatomicalRegion: 'Lumbar Spine',
        side: 'Left',
        primaryComplaint: ['Pain', 'Numbness/tingling'],
        onset: 'Insidious',
        since: '1-3 months',
        painProfile: {
          nrs: { current: 6 },
          aggravating: ['Flexion'],
          easing: [],
        },
      },
      {
        screening: {
          redFlags: { ...BASE_RED_FLAGS_NO, 'cauda-equina': 'No' },
          redFlagBulkNegative: true,
        },
        objective: {
          rom: [{ movement: 'Flexion', side: 'Value', active: 30, unit: 'deg' }],
          specialTests: [{ test: 'Straight leg raise', result: 'Positive' }],
        },
        statements: { noRedFlagsReviewed: true },
        impression: { workingDiagnosis: 'Lumbar radiculopathy, left S1' },
        treatment: { interventionDosage: [{ category: 'Manual therapy', type: 'Joint mobilisation' }] },
      },
    ),
  },

  C: {
    file: 'C-postop-tkr.json',
    payload: makeCase(
      {
        presentingProblem: 'Post op right TKR',
        anatomicalRegion: 'Knee',
        side: 'Right',
        primaryComplaint: ['Pain', 'Swelling'],
        onset: 'Post-Surgical',
        postSurgical: {
          category: 'Knee',
          procedure: 'Total Knee Replacement (TKR)',
        },
        since: '1-4 weeks',
        painProfile: {
          nrs: { current: 3 },
          aggravating: [],
          easing: [],
        },
      },
      {
        template: { id: 'postop-tkr', version: 'mvp-1', source: 'auto' },
        screening: {
          redFlags: { ...BASE_RED_FLAGS_NO, dvt: 'No' },
          redFlagBulkNegative: true,
        },
        objective: {
          rom: [
            { movement: 'Flexion', side: 'R', active: 80, unit: 'deg' },
            { movement: 'Flexion', side: 'L', active: 140, unit: 'deg' },
            { movement: 'Extension', side: 'R', active: -5, unit: 'deg' },
            { movement: 'Extension', side: 'L', active: 0, unit: 'deg' },
          ],
        },
        statements: { noRedFlagsReviewed: true },
        treatment: {
          interventionDosage: [
            { category: 'Modality', type: 'Heat/ice' },
            { category: 'Therapeutic exercise', type: 'ROM exercises' },
          ],
        },
      },
    ),
  },

  G: {
    file: 'G-abdominal-surgery-back.json',
    payload: makeCase(
      {
        presentingProblem: 'Central low back pain worse after meals and on bending',
        anatomicalRegion: 'Lumbar Spine',
        primaryComplaint: ['Pain'],
        onset: 'Insidious',
        since: '6+ months',
        episodePattern: 'Chronic',
        painProfile: {
          nrs: { current: 5 },
          aggravating: [],
          easing: [],
          aggravatingNonMechanical: ['After meals'],
        },
        systemicSymptoms: ['Bloating / abdominal discomfort', 'Heartburn / reflux'],
      },
      {
        history: {
          surgeries: [{ date: '2019-03', region: 'Other', detail: 'C-section', adherentScar: true }],
        },
        screening: {
          redFlags: { ...BASE_RED_FLAGS_NO, 'cauda-equina': 'No' },
          redFlagBulkNegative: true,
        },
        statements: { noRedFlagsReviewed: true },
      },
    ),
  },

  H: {
    file: 'H-headache.json',
    payload: makeCase(
      {
        presentingProblem: 'Left-sided headache for 3 weeks',
        anatomicalRegion: 'Head / Face',
        headFaceProblems: ['Headache'],
        side: 'Left',
        primaryComplaint: ['Pain'],
        onset: 'Insidious',
        since: '1-4 weeks',
        painProfile: {
          nrs: { current: 6 },
          aggravating: [],
          easing: [],
        },
      },
      {
        screening: {
          redFlags: { 'worse-lying-coughing': 'Yes' },
        },
        objective: {
          rom: [{ movement: 'Rotation (L)', side: 'R', active: 45, unit: 'deg' }],
          specialTests: [{ test: 'Cervical flexion–rotation test (C1–C2)', result: 'Positive' }],
        },
      },
    ),
  },

  I: {
    file: 'I-postop-rotator-cuff.json',
    payload: makeCase(
      {
        presentingProblem: 'Left shoulder, 5 weeks after rotator cuff repair',
        anatomicalRegion: 'Shoulder',
        side: 'Left',
        primaryComplaint: ['Pain'],
        onset: 'Post-Surgical',
        postSurgical: {
          category: 'Shoulder',
          procedure: 'Rotator Cuff Repair',
        },
        since: '1-4 weeks',
        painProfile: {
          nrs: { current: 4 },
          aggravating: [],
          easing: [],
        },
      },
      {
        template: { id: 'postop-rc', version: 'mvp-1', source: 'auto' },
        screening: {
          redFlags: { ...BASE_RED_FLAGS_NO, dvt: 'No' },
          redFlagBulkNegative: true,
        },
        objective: {
          rom: [{ movement: 'Flexion', side: 'L', active: 70, unit: 'deg' }],
        },
        statements: { noRedFlagsReviewed: true },
      },
    ),
  },

  J: {
    file: 'J-strength-dynamometer.json',
    payload: makeCase(
      {
        anatomicalRegion: 'Knee',
        side: 'Right',
      },
      {
        objective: {
          strength: [
            {
              muscle: 'Quadriceps',
              side: 'R',
              grade: '4',
              painful: true,
              peak: 182,
              trials: [180, 182, 178],
              unit: 'N',
              method: 'make',
              position: 'seated, knee 90°',
            },
            {
              muscle: 'Quadriceps',
              side: 'L',
              grade: '5',
              peak: 241,
              trials: [240, 241],
              unit: 'N',
              method: 'make',
              position: 'seated, knee 90°',
            },
          ],
        },
      },
    ),
  },

  K: {
    file: 'K-internal-complaint.json',
    payload: makeCase({
      presentingProblem: 'Bloating and constipation for 2 months',
      anatomicalRegion: '',
      systemicSymptoms: ['Bloating / abdominal discomfort'],
      internalLocation: ['Lower abdomen / pelvis'],
    }),
  },

  L: {
    file: 'L-full-record.json',
    payload: makeCase(
      {
        presentingProblem: 'Right knee ache after long walks',
        anatomicalRegion: 'Knee',
        side: 'Right',
        primaryComplaint: ['Pain'],
        onset: 'Insidious',
        since: '1-3 months',
        painProfile: {
          nrs: { current: 5 },
          aggravating: [],
          easing: [],
        },
      },
      {
        history: {
          surgeries: [
            {
              date: '2021-05',
              region: 'Knee',
              side: 'Right',
              detail: 'Meniscectomy',
              recovery: 'Full',
              adherentScar: true,
            },
          ],
          traumas: [
            {
              date: '2018',
              region: 'Ankle / Foot',
              side: 'Left',
              detail: 'Ankle sprain',
              recovery: 'Partial',
            },
          ],
          previousPainHistory: [
            {
              date: '2023-09',
              region: 'Shoulder',
              side: 'Left',
              status: 'Ongoing intermittent',
            },
          ],
          medicalConditions: ['Hypertension'],
          medications: 'NSAIDs, Amlodipine 5 mg',
          allergies: 'Adhesive / Tape, Penicillin',
          family: [{ relation: 'Parent', condition: 'Osteoarthritis' }],
          smoking: 'Former',
          alcohol: 'Occasional',
        },
        screening: {
          redFlags: {
            ...BASE_RED_FLAGS_NO,
            'constant-night-pain': 'Yes',
            dvt: 'No',
          },
          redFlagBulkNegative: true,
          disposition: {
            action: 'GP / specialist contact',
            rationale: 'Night pain waking patient; GP notified and gentle ROM proceeded',
            advice: 'Seek urgent review if fever or swelling develops',
          },
          bloodThinner: { yes: true, details: 'Aspirin 75 mg' },
          implants: { yes: true, details: 'Dental implant' },
        },
        impression: {
          workingDiagnosis: 'Medial compartment knee osteoarthritis',
          irritability: 'Moderate',
          prognosis: 'Favorable',
          precautions: 'Avoid deep loaded flexion',
          reasoning: 'Joint-line tenderness and morning stiffness favour OA; night pain warrants GP review',
        },
        treatment: {
          session: { response: 'Better' },
          interventionDosage: [
            {
              category: 'Manual therapy',
              type: 'Joint mobilisation',
              grade: 'III',
              duration: '5 mins',
              response: 'Better',
            },
            {
              category: 'Therapeutic exercise',
              type: 'Strengthening (general)',
              exercises: [
                {
                  name: 'Quad sets',
                  sets: 3,
                  reps: 10,
                  home: { frequency: 'Daily', cue: 'Keep knee straight' },
                },
              ],
            },
          ],
          loadManagement: {
            weightBearing: 'WBAT',
            romLimit: '0–110° pain-free',
          },
        },
        hep: {},
        plan: {
          goals: [
            {
              description: 'Walk 30 minutes without pain',
              measureBaseline: 'NPRS 5/10',
              target: 'NPRS 2/10',
              targetDate: '2027-01-15',
              term: 'Short-term',
              status: 'Active',
            },
          ],
          phase: 'Subacute',
          frequencyPerWeek: 2,
          durationWeeks: 6,
          nextReview: '2026-12-10',
          criteria: 'Progress to stairs when walking 30 min with pain <=2/10',
          education: ['Load progression', 'HEP'],
          nextVisitMemo: 'Re-check knee flexion ROM and GP feedback',
        },
      },
    ),
  },

  M: {
    file: 'M-alternate-paths.json',
    payload: makeCase(
      {
        anatomicalRegion: 'Shoulder',
        side: 'Left',
        primaryComplaint: ['Stiffness'],
        onset: 'Insidious',
        since: '3-6 months',
      },
      {
        statements: { noRelevantHistory: true },
        screening: { bloodThinner: { yes: false } },
        impression: { irritability: 'Low' },
        plan: {
          phase: 'Discharge',
          dischargeReason: 'Goals met',
          goals: [
            {
              description: 'Reach overhead comfortably',
              term: 'Long-term',
              status: 'Revised',
              reason: 'Target met early; moved to maintenance',
            },
          ],
        },
      },
    ),
  },

  N: {
    file: 'N-objective-wide.json',
    payload: makeCase(
      {
        anatomicalRegion: 'Knee',
        side: 'Right',
        primaryComplaint: ['Numbness/tingling'],
        onset: 'Insidious',
      },
      {
        objective: {
          observation: [
            { finding: 'Joint effusion', grade: 'Moderate' },
            { finding: 'Muscle bulk', grade: 'Mild atrophy' },
            { finding: 'Bruising' },
          ],
          palpation: [
            { finding: 'Tenderness', grade: 'Localised', site: ['Joint line'] },
            { finding: 'Warmth' },
            { finding: 'Trigger points' },
          ],
          rom: [
            {
              movement: 'Flexion',
              side: 'R',
              active: 110,
              passive: 120,
              endFeel: 'Capsular',
              painful: true,
              unit: 'deg',
            },
            { movement: 'Flexion', side: 'L', full: true, unit: 'deg' },
            { movement: 'Extension', side: 'R', active: -15, unit: 'deg' },
            { movement: 'Extension', side: 'L', active: 0, unit: 'deg' },
          ],
          strength: [
            { muscle: 'Quadriceps', side: 'R', grade: '4-' },
            { muscle: 'Quadriceps', side: 'L', grade: '5' },
            { muscle: 'Hamstrings', side: 'R', gradeHidden: true, peak: 20, trials: [18, 20, 19], unit: 'kg' },
            { muscle: 'Hamstrings', side: 'L', gradeHidden: true, peak: 27, trials: [26, 25, 27], unit: 'kg' },
            { muscle: 'Hip abductors', side: 'R', grade: '4', peak: 140, unit: 'N' },
            { muscle: 'Hip abductors', side: 'L', grade: '5', peak: 180, unit: 'N' },
          ],
          specialTests: [
            { test: "McMurray's", result: 'Positive' },
            { test: "Lachman's", result: 'Equivocal' },
          ],
          jointMobility: [
            { name: 'Tibiofemoral', side: 'R', value: 'II' },
            { name: 'Tibiofemoral', side: 'L', value: 'III' },
          ],
          muscleLength: [
            { name: 'Hamstrings', side: 'R', value: 'Very tight' },
            { name: 'Hamstrings', side: 'L', value: 'WNL' },
          ],
          functionalScreen: [{ name: 'Single-leg squat quality', value: 'Poor' }],
          neuroScreen: {
            dermatomes: { L4: { R: 'Reduced', L: 'Normal' } },
            myotomes: { 'L4 — Ankle dorsiflexors': { R: '4', L: '5' } },
            reflexes: { 'Patellar (L3–4)': { R: '1+', L: '2+' } },
          },
        },
        pinnedFindingIds: ['rom:knee:flexion'],
        statements: { screenedNoOtherDeficits: true },
        notes: { objective: 'Patient guarded on right knee flexion.' },
      },
    ),
  },
};

/**
 * Located findings and posture (owner plan 2026-12-09, the approved mock-up's sentence board). Not in `GOLDEN_CASES`:
 * the prototype has no export of it, so its expected strings are asserted in `located.golden.test.ts`.
 * R wrist is the main complaint; Shoulder and Cervical Spine are also examined.
 */
export const GOLDEN_LOCATED_CASE: AssessmentPayloadV14 = makeCase(
  {
    presentingProblem: 'Right wrist pain after a fall',
    anatomicalRegion: 'Wrist / Hand',
    side: 'Right',
    primaryComplaint: ['Pain'],
    secondaryComplaints: [
      { id: 's1', region: 'Shoulder' },
      { id: 's2', region: 'Cervical Spine' },
    ],
  },
  {
    objective: {
      observation: [
        { finding: 'Joint effusion', grade: 'Mild', where: { region: 'Wrist / Hand', side: 'R' } },
        { finding: 'Erythema', where: { region: 'Wrist / Hand', side: 'R', site: 'dorsal wrist' } },
        { finding: 'Deformity', where: { region: 'Wrist / Hand', side: 'R', site: 'Dinner fork' } },
        {
          finding: 'Muscle bulk',
          grade: 'Mild atrophy',
          where: { region: 'Shoulder', side: 'R', site: 'deltoid' },
        },
        {
          finding: 'Muscle bulk',
          grade: 'Marked atrophy',
          where: { region: 'Wrist / Hand', side: 'R', site: 'thenar eminence' },
        },
        {
          finding: 'Muscle bulk',
          grade: 'Mild atrophy',
          where: { region: 'Cervical Spine', side: 'R', site: 'upper trapezius' },
        },
      ],
      palpation: [
        {
          finding: 'Tenderness',
          where: { region: 'Cervical Spine', side: 'R', site: 'upper trapezius' },
        },
        {
          finding: 'Tenderness',
          severity: 'II',
          where: { region: 'Wrist / Hand', side: 'R', site: 'anatomical snuffbox' },
        },
        {
          finding: 'Trigger points',
          where: { region: 'Cervical Spine', side: 'R', site: 'upper trapezius' },
        },
        {
          finding: 'Trigger points',
          where: { region: 'Cervical Spine', side: 'R', site: 'levator scapulae' },
        },
      ],
      posture: {
        normal: true,
        seen: 'Standing',
        findings: [
          { item: 'Forward head' },
          { item: 'Protracted shoulders' },
          { item: 'Shoulder elevated', side: 'R' },
          { item: 'head held in slight R rotation and side-flexion', other: true },
        ],
        measures: {
          scapularDistance: { R: 11, L: 9 },
          cva: 48,
          legTrue: { R: 82.1, L: 83.3 },
        },
        relevant: true,
      },
    },
  },
);
