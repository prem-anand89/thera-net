import { PAYLOAD_VERSION_V14, type AssessmentPayloadV14, type ChiefComplaintV14 } from '../payload';

function makeCase(
  chiefComplaint: ChiefComplaintV14,
  extra: Partial<Pick<AssessmentPayloadV14, 'lenses' | 'template' | 'statements' | 'notes'>> = {},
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
    payload: makeCase({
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
    }),
  },

  B: {
    file: 'B-low-back-leg.json',
    payload: makeCase({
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
    }),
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
      { template: { id: 'postop-tkr', version: 'mvp-1', source: 'auto' } },
    ),
  },

  G: {
    file: 'G-abdominal-surgery-back.json',
    payload: makeCase({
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
    }),
  },

  H: {
    file: 'H-headache.json',
    payload: makeCase({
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
    }),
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
      { template: { id: 'postop-rc', version: 'mvp-1', source: 'auto' } },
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
};
