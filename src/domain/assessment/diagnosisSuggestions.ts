import type { AssessmentPayloadV14, RegionKey } from './payload';

/**
 * Working-diagnosis chips (owner, 2026-11-28): shown only while the field is empty; a tap fills the editable box,
 * never written automatically. Plain condition name, no side. DRAFT FOR PHYSIO REVIEW — common MSK presentations only.
 */
export const REGION_DIAGNOSES: Readonly<Record<RegionKey, readonly string[]>> = {
  'Head / Face': [
    'Temporomandibular joint dysfunction',
    'Cervicogenic headache',
    'Tension-type headache',
  ],
  'Cervical Spine': [
    'Mechanical neck pain',
    'Cervical radiculopathy',
    'Cervicogenic headache',
    'Whiplash-associated disorder',
  ],
  'Thoracic Spine': [
    'Thoracic facet joint pain',
    'Costovertebral joint dysfunction',
    'Postural thoracic pain',
  ],
  'Lumbar Spine': [
    'Non-specific low back pain',
    'Lumbar radiculopathy',
    'Lumbar facet joint pain',
    'Sacroiliac joint pain',
  ],
  Shoulder: [
    'Subacromial pain',
    'Rotator cuff tendinopathy',
    'Adhesive capsulitis',
    'Glenohumeral instability',
  ],
  Elbow: [
    'Lateral epicondylalgia',
    'Medial epicondylalgia',
    'Cubital tunnel syndrome',
    'Post-traumatic elbow stiffness',
  ],
  'Wrist / Hand': [
    'De Quervain tenosynovitis',
    'Carpal tunnel syndrome',
    'Triangular fibrocartilage complex injury',
    'Thumb CMC osteoarthritis',
  ],
  Hip: [
    'Greater trochanteric pain syndrome',
    'Femoroacetabular impingement',
    'Hip osteoarthritis',
    'Hamstring tendinopathy',
  ],
  Knee: [
    'Patellofemoral pain',
    'Knee osteoarthritis',
    'Patellar tendinopathy',
    'Meniscal injury',
    'ACL injury',
  ],
  'Ankle / Foot': [
    'Lateral ankle sprain',
    'Achilles tendinopathy',
    'Achilles tendon rupture',
    'Plantar heel pain',
    'Chronic ankle instability',
  ],
};

/** A positive special test floats its diagnosis to the front. Substring match on the test name, lower case. */
const TEST_TO_DIAGNOSIS: ReadonlyArray<{ test: string; region: RegionKey; diagnosis: string }> = [
  { test: 'cozen', region: 'Elbow', diagnosis: 'Lateral epicondylalgia' },
  { test: 'mill', region: 'Elbow', diagnosis: 'Lateral epicondylalgia' },
  { test: 'golfer', region: 'Elbow', diagnosis: 'Medial epicondylalgia' },
  { test: 'finkelstein', region: 'Wrist / Hand', diagnosis: 'De Quervain tenosynovitis' },
  { test: 'phalen', region: 'Wrist / Hand', diagnosis: 'Carpal tunnel syndrome' },
  { test: 'tinel', region: 'Wrist / Hand', diagnosis: 'Carpal tunnel syndrome' },
  { test: 'hawkins', region: 'Shoulder', diagnosis: 'Subacromial pain' },
  { test: 'neer', region: 'Shoulder', diagnosis: 'Subacromial pain' },
  { test: 'lachman', region: 'Knee', diagnosis: 'ACL injury' },
  { test: 'anterior drawer', region: 'Knee', diagnosis: 'ACL injury' },
  { test: 'mcmurray', region: 'Knee', diagnosis: 'Meniscal injury' },
  { test: 'thessaly', region: 'Knee', diagnosis: 'Meniscal injury' },
  { test: 'slump', region: 'Lumbar Spine', diagnosis: 'Lumbar radiculopathy' },
  { test: 'straight leg', region: 'Lumbar Spine', diagnosis: 'Lumbar radiculopathy' },
  { test: 'spurling', region: 'Cervical Spine', diagnosis: 'Cervical radiculopathy' },
  { test: 'thompson', region: 'Ankle / Foot', diagnosis: 'Achilles tendon rupture' },
];

/** "After ACL reconstruction" once the pathway or the complaint says it has been done; null otherwise. */
function afterAclSurgery(p: AssessmentPayloadV14): string | null {
  if (p.pathway) {
    // Without a note date the status decides: "planned" until the pathway is moved on from pre-op.
    if (p.pathway.kind === 'nonop' || (p.pathway.phase === 0 && p.pathway.status === 'planned_surgery')) return null;
    return p.pathway.kind === 'revision' ? 'After revision ACL reconstruction' : 'After ACL reconstruction';
  }
  return p.chiefComplaint.onset === 'Post-Surgical' && p.chiefComplaint.postSurgical?.procedure === 'ACL Reconstruction' ? 'After ACL reconstruction' : null;
}

export function diagnosisChips(p: AssessmentPayloadV14, max = 5): string[] {
  const region = p.chiefComplaint.anatomicalRegion as RegionKey | '';
  if (!region || !REGION_DIAGNOSES[region]) return [];
  const base = REGION_DIAGNOSES[region];
  const positives = (p.objective.specialTests ?? [])
    .filter((s) => /^pos/i.test(s.result ?? ''))
    .map((s) => s.test.toLowerCase());
  const hits = TEST_TO_DIAGNOSIS.filter(
    (m) => m.region === region && positives.some((name) => name.includes(m.test))
  ).map((m) => m.diagnosis);
  // After the operation the injury is no longer the diagnosis.
  const operated = region === 'Knee' ? afterAclSurgery(p) : null;
  const names = [...(operated ? [operated] : []), ...hits, ...base].filter((d) => !(operated && d === 'ACL injury'));
  return [...new Set(names)].slice(0, max);
}
