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
      'lenses' | 'history' | 'screening' | 'impression' | 'treatment' | 'hep' | 'plan' | 'template' | 'statements' | 'notes'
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
        statements: { noRedFlagsReviewed: true },
      },
    ),
  },

  J: {
    file: 'J-strength-dynamometer.json',
    payload: makeCase({
      anatomicalRegion: 'Knee',
      side: 'Right',
    }),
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
            },
          ],
          loadManagement: {
            weightBearing: 'WBAT',
            romLimit: '0–110° pain-free',
          },
        },
        hep: {
          exercises: [
            {
              name: 'Quad sets',
              sets: 3,
              reps: 10,
              frequency: 'Daily',
              cue: 'Keep knee straight',
            },
          ],
        },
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
};
