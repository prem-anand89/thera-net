/**
 * "Also worth considering" hint line and intake signals.
 *
 * Ported from `clinical-note.html`:
 * - `window.SUGGESTION_RULES` & `window.intakeSignals` (lines 14307–14358)
 * - `evaluateNeuroScreenTrigger` (lines 5464–5485)
 * - `evaluateSportsProfile` (lines 5710–5724)
 * - `renderIntakeStrip` & `STRIP_ORDER` (lines 5238–5255)
 * - Head / Face additions (`hf-facial`, `hf-vest`, lines 17483–17489)
 * - `window.surgeryAtComplaintSite` (lines 17135–17140)
 */
import { activitiesOf } from './catalogs';
import type { AssessmentPayloadV14 } from './payload';

export type SchoolKey = 'fm' | 'vm' | 'cst' | 'nkt' | 'dns';

export interface IntakeSignals {
  sacral: boolean;
  cranial: boolean;
  cranialSymptoms: boolean;
  headFace: boolean;
  spinalSurgery: boolean;
  abdominalSurgery: boolean;
  visceralSymptoms: boolean;
  adherentScar: boolean;
  postSurgical: boolean;
  surgeryAtRegion: boolean;
  chronicOrRecurrent: boolean;
  multiSegment: boolean;
}

export interface SuggestionRule {
  readonly school: 'cst' | 'vm' | 'fm';
  readonly label: string;
  readonly open: string;
  readonly reasons: readonly (readonly [keyof IntakeSignals, string])[];
}

export const SUGGESTION_RULES: readonly SuggestionRule[] = [
  {
    school: 'cst',
    label: 'Craniosacral (CST) Assessment',
    open: 'cst',
    reasons: [
      ['sacral', 'Tailbone or sacral injury recorded'],
      ['cranial', 'Concussion, whiplash or headache recorded'],
      ['headFace', 'Head or face complaint'],
      ['spinalSurgery', 'Epidural or spinal surgery recorded'],
    ],
  },
  {
    school: 'vm',
    label: 'Visceral Assessment',
    open: 'vm',
    reasons: [
      ['abdominalSurgery', 'Abdominal or pelvic surgery recorded'],
      ['visceralSymptoms', 'Several digestive, urinary or pelvic symptoms'],
    ],
  },
  {
    school: 'fm',
    label: 'Fascial Manipulation (FM)',
    open: 'fascial-manipulation',
    reasons: [
      ['multiSegment', 'More than one segment involved'],
      ['adherentScar', 'Adherent scar recorded'],
    ],
  },
];

const DIGESTIVE_CHIPS: ReadonlySet<string> = new Set([
  'Bloating / abdominal discomfort',
  'Nausea',
  'Altered bowel habits',
  'Heartburn / reflux',
  'Pain or fullness after meals',
  'Right upper quadrant discomfort',
]);

const URO_CHIPS: ReadonlySet<string> = new Set([
  'Urinary urgency or frequency',
  'Painful urination',
  'Menstrual irregularity',
  'Pelvic pain',
  'Flank pain',
]);

const HEAD_CHIPS: ReadonlySet<string> = new Set([
  'Headache / migraine',
  'Jaw clenching or grinding',
  'Dizziness / motion intolerance',
  'Light or sound sensitivity',
  'Ringing in the ears',
  'Sinus congestion',
  'Throat tightness / dysphagia',
  'Brain fog / poor concentration',
]);

const SURG_CAT_REGION: Readonly<Record<string, string>> = {
  Knee: 'Knee',
  Hip: 'Hip',
  Shoulder: 'Shoulder',
  Elbow: 'Elbow',
  'Wrist/Hand': 'Wrist / Hand',
  Cervical: 'Cervical Spine',
  Spine: 'Lumbar Spine',
  'Ankle/Foot': 'Ankle / Foot',
};

const SPINE_REGIONS: ReadonlySet<string> = new Set([
  'Cervical Spine',
  'Thoracic Spine',
  'Lumbar Spine',
]);

const NON_SPORT_ACTIVITIES: ReadonlySet<string> = new Set([
  'Recreational Fitness (Walking/Hiking)',
  'Yoga',
  'Gardening / Heavy Yardwork',
  'Dance / Performing Arts',
  'Other',
]);

const STRIP_ORDER: readonly string[] = [
  'trigger-cst',
  'trigger-vm',
  'trigger-fm',
  'neuro-screen',
  'beighton',
  'sports-profile',
];

function rowText(rows: readonly Record<string, unknown>[] | undefined): string {
  if (!rows?.length) return '';
  const pieces: string[] = [];
  for (const row of rows) {
    for (const v of Object.values(row)) {
      if (typeof v === 'string' && v.trim()) pieces.push(v.trim());
    }
  }
  return pieces.join(' ').toLowerCase();
}

function surgeryAtComplaintSite(p: AssessmentPayloadV14): boolean {
  const cc = p.chiefComplaint;
  if (cc.onset !== 'Post-Surgical') return false;
  const cat = cc.postSurgical?.category ?? '';
  if (!cat) return true;
  const catRegion = SURG_CAT_REGION[cat] ?? '';
  const reg = cc.anatomicalRegion;
  if (!reg) return Boolean(catRegion);
  return Boolean(catRegion) && (catRegion === reg || (cat === 'Spine' && reg === 'Thoracic Spine'));
}

export function intakeSignals(p: AssessmentPayloadV14): IntakeSignals {
  const cc = p.chiefComplaint;
  const h = p.history;
  const surg = rowText(h.surgeries as readonly Record<string, unknown>[] | undefined);
  const trauma = rowText(h.traumas as readonly Record<string, unknown>[] | undefined);
  const painHx = rowText(h.previousPainHistory);
  const pp = (cc.presentingProblem ?? '').toLowerCase();
  const region = cc.anatomicalRegion;
  const postSurg = cc.onset === 'Post-Surgical';
  const cat = postSurg ? (cc.postSurgical?.category ?? '') : '';
  const since = cc.since ?? '';
  const episode = cc.episodePattern ?? '';
  const sys = cc.systemicSymptoms ?? [];

  const visceralCount = sys.filter((s) => DIGESTIVE_CHIPS.has(s) || URO_CHIPS.has(s)).length;
  const cranialSymptoms = sys.some((s) => HEAD_CHIPS.has(s));

  // An adherent scar ticked on a History row counts the same as one found on Observation.
  const pastRows = [...(h.surgeries ?? []), ...(h.traumas ?? [])];
  const adherentScar =
    pastRows.some((r) => r.adherentScar === true) ||
    (p.objective.observation ?? []).some(
      (o) =>
        (o.finding.toLowerCase() === 'scar mobility' || o.finding.toLowerCase() === 'scarring') &&
        o.grade === 'Adherent / Tethered',
    );

  const surgeryAtRegion =
    Boolean(region) && (h.surgeries ?? []).some((s) => typeof s.region === 'string' && s.region === region);

  const multiSegment =
    (cc.secondaryComplaints ?? []).some((sc) => Boolean(sc.region)) ||
    (h.previousPainHistory ?? []).some(
      (r) => typeof r.region === 'string' && r.region !== '' && r.region !== 'Other' && r.region !== region,
    ) ||
    // An old surgery or injury elsewhere that never fully settled (residual issues / still symptomatic).
    pastRows.some(
      (r) =>
        (r.recovery === 'Partial' || r.recovery === 'Ongoing') &&
        typeof r.region === 'string' && r.region !== '' && r.region !== 'Other' && r.region !== region,
    );

  return {
    sacral: /tailbone|sacrum|sacral|coccyx|coccyg/.test(`${pp} ${trauma}`),
    cranial: /concussion|whiplash|headache|migraine|vertigo|dizz|tinnitus|\bjaw|tmj|bruxism/.test(
      `${pp} ${trauma} ${painHx}`,
    ),
    cranialSymptoms,
    headFace: region === 'Head / Face',
    spinalSurgery: /epidural|spinal/.test(surg) || cat === 'Spine' || cat === 'Cervical',
    abdominalSurgery:
      /append|c-?section|caesarean|cesarean|hysterectomy|hernia|cholecyst|laparoscop|laparotomy|colectomy|gallbladder|bowel|abdominal|pelvic|prostat|ovar|uterine/.test(
        surg,
      ) ||
      cat === 'Abdomen' ||
      (h.surgeries ?? []).some((s) => s.area === 'abdomen'),
    visceralSymptoms: visceralCount >= 2,
    adherentScar,
    postSurgical: postSurg,
    surgeryAtRegion,
    chronicOrRecurrent: /6\+ ?months|Years/.test(since) || episode === 'Chronic' || episode === 'Recurrent',
    multiSegment,
  };
}

export interface SuggestionItem {
  key: string;
  label: string;
  sub: string;
}

/**
 * Returns the structured clinical hint items in strip display order (`STRIP_ORDER`).
 * Used by ObjectiveSection to render readable, dismissible/actionable hint rows.
 */
export function hintItems(
  p: AssessmentPayloadV14,
  schoolsOn: Record<SchoolKey, boolean>
): SuggestionItem[] {
  const sig = intakeSignals(p);
  const cc = p.chiefComplaint;
  const items: SuggestionItem[] = [];

  for (const rule of SUGGESTION_RULES) {
    if (!schoolsOn[rule.school]) continue;
    const hit = rule.reasons.find(([signalKey]) => sig[signalKey]);
    if (hit) {
      items.push({ key: `trigger-${rule.school}`, label: rule.label, sub: hit[1] });
    }
  }

  // Neurological screen trigger (lines 5464–5485)
  const spineRegion = SPINE_REGIONS.has(cc.anatomicalRegion);
  const postOpHere = surgeryAtComplaintSite(p);
  const pc = cc.primaryComplaint ?? [];
  const numbnessSel = !postOpHere && pc.includes('Numbness/tingling');
  const weaknessSel = !postOpHere && pc.includes('Weakness') && (spineRegion || numbnessSel);
  const neuroOn = Boolean(p.lenses?.neuro);
  const conds = p.history.medicalConditions ?? [];
  const pastCond = (c: string) => p.history.conditionDetails?.[c]?.status === 'Past';
  const neuroCondition = conds.some((c) => c === 'Neurological' && !pastCond(c));
  if (!neuroOn && (weaknessSel || numbnessSel)) {
    items.push({
      key: 'neuro-screen',
      label: 'Neurological screen',
      sub: 'myotomes/dermatomes/reflexes · in Objective',
    });
  } else if (!neuroOn && neuroCondition) {
    items.push({
      key: 'neuro-screen',
      label: 'Neurological screen',
      sub: 'neurological condition recorded · in Objective',
    });
  }
  // Hypermobility recorded in History: offer the Beighton score unless one is already entered.
  if (conds.some((c) => /^hypermobility/i.test(c) && !pastCond(c)) && p.objective.beighton === undefined) {
    items.push({
      key: 'beighton',
      label: 'Beighton score',
      sub: 'hypermobility recorded · in Objective',
    });
  }

  // Sports profile trigger (lines 5710–5724) — reads through activitiesOf (C5)
  const acts = activitiesOf(cc);
  if (acts.some((a) => a !== 'None / not active' && !NON_SPORT_ACTIVITIES.has(a))) {
    items.push({
      key: 'sports-profile',
      label: 'Added: Sports Profile',
      sub: 'sport-specific intake',
    });
  }

  // Head / Face additions (lines 17483–17489)
  if (cc.anatomicalRegion === 'Head / Face') {
    const problems = cc.headFaceProblems ?? [];
    if (problems.includes('Facial palsy')) {
      items.push({
        key: 'hf-facial',
        label: 'Facial palsy (Sunnybrook grading)',
        sub: 'in the Neuro assessment',
      });
    }
    if (problems.includes('Dizziness / vertigo')) {
      items.push({
        key: 'hf-vest',
        label: 'Vestibular assessment',
        sub: 'Dix-Hallpike, head impulse and others · in the Neuro assessment',
      });
    }
  }

  return items
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      const x = STRIP_ORDER.indexOf(a.item.key);
      const y = STRIP_ORDER.indexOf(b.item.key);
      return (x < 0 ? 99 : x) - (y < 0 ? 99 : y) || a.idx - b.idx;
    })
    .map((entry) => entry.item);
}

/**
 * Renders the "Also worth considering" strip text, matching `export.hints` and `hintsSchoolsOn`
 * from `clinical-note.html` (`clean(strip.textContent)`). Returns `''` when nothing shows.
 */
export function hintLine(p: AssessmentPayloadV14, schoolsOn: Record<SchoolKey, boolean>): string {
  const sorted = hintItems(p, schoolsOn);
  if (!sorted.length) return '';

  const show = sorted.slice(0, 3);
  const more = sorted.length - show.length;

  const raw =
    'Also worth considering' +
    show.map((s) => `${s.label}${s.sub}✕`).join('') +
    (more > 0 ? `+${more} more` : '');

  return raw.replace(/\s+/g, ' ').trim();
}
