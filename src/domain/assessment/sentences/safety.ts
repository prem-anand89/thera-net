import { cleanAreas, regionsForAreas } from '../complaintAreas';
import { REGION_KEYS, type AssessmentPayloadV14, type HeadFaceProblem, type RegionKey } from '../payload';
import { formatDateDMY } from '../../fiscalYear';
import { sentence } from './secondary';

export interface RedFlagDef {
  readonly id: string;
  readonly short: string;
  readonly label: string;
  readonly regions: readonly RegionKey[] | null;
  readonly postOp?: boolean;
  readonly problem?: HeadFaceProblem;
}

/** Owner-approved red-flag list (2026-11-23; review sheet sections 4 and 11). */
export const RED_FLAGS: readonly RedFlagDef[] = [
  {
    id: 'cancer-weight',
    short: 'Cancer history / weight loss',
    label: 'History of cancer or unexplained weight loss',
    regions: null,
  },
  {
    id: 'fever-infection',
    short: 'Fever / infection',
    label: 'Fever, night sweats, recent infection or immunosuppression',
    regions: null,
  },
  {
    id: 'constant-night-pain',
    short: 'Constant or night pain',
    label: 'Constant, worsening pain not eased by rest or position (incl. night pain)',
    regions: null,
  },
  {
    id: 'fracture-risk',
    short: 'Fracture risk',
    label: 'Significant trauma, or minor trauma with osteoporosis / long-term steroids',
    regions: null,
  },
  {
    id: 'worsening-neuro',
    short: 'Worsening numbness / weakness',
    label: 'Spreading or worsening numbness or weakness',
    regions: null,
  },
  {
    id: 'cauda-equina',
    short: 'Saddle numbness / bladder or bowel change',
    label: 'Saddle numbness or a new bladder / bowel change',
    regions: ['Lumbar Spine', 'Thoracic Spine', 'Hip'],
  },
  {
    id: 'dvt',
    short: 'Calf swelling (DVT)',
    label: 'Calf pain, swelling or warmth (DVT signs)',
    regions: ['Hip', 'Knee', 'Ankle / Foot'],
    postOp: true,
  },
  {
    id: 'dizziness-diplopia',
    short: 'Dizziness / double vision / drop attacks',
    label: 'Dizziness, double vision, speech / swallowing difficulty or drop attacks',
    regions: ['Head / Face', 'Cervical Spine'],
  },
  {
    id: 'myelopathy',
    short: 'Clumsy hands / unsteady walking',
    label: 'Clumsy or numb hands on both sides, or unsteady gait',
    regions: ['Cervical Spine'],
  },
  {
    id: 'thunderclap',
    short: 'Thunderclap onset',
    label: 'Sudden, severe "thunderclap" headache (worst ever, peaks within a minute)',
    regions: null,
    problem: 'Headache',
  },
  {
    id: 'over-50',
    short: 'New headache over 50',
    label: 'New or changed headache after age 50',
    regions: null,
    problem: 'Headache',
  },
  {
    id: 'fever-stiff-neck',
    short: 'Fever / stiff neck / rash',
    label: 'Fever, neck stiffness or rash with the headache',
    regions: null,
    problem: 'Headache',
  },
  {
    id: 'vision-neuro',
    short: 'Vision loss / weakness / confusion',
    label: 'Vision loss, double vision, weakness, numbness or confusion with the headache',
    regions: null,
    problem: 'Headache',
  },
  {
    id: 'worse-lying-coughing',
    short: 'Worse lying down / coughing / wakes me',
    label: 'Headache worse lying down or with coughing / straining, or waking from sleep',
    regions: null,
    problem: 'Headache',
  },
];

export function lookupRedFlagAnswer(
  redFlags: Record<string, string> | undefined,
  def: RedFlagDef,
): string {
  if (!redFlags) return '';
  return redFlags[def.id] ?? redFlags[def.label] ?? '';
}

const isRegion = (r: unknown): r is RegionKey => (REGION_KEYS as readonly unknown[]).includes(r);

/** Every region this note is about: the main one and its extra areas, each secondary complaint and check-up niggle. */
export function redFlagRegions(p: AssessmentPayloadV14): RegionKey[] {
  const cc = p.chiefComplaint;
  const all: unknown[] = [cc.anatomicalRegion, ...regionsForAreas(cc.complaintAreas)];
  for (const c of cc.secondaryComplaints ?? []) all.push(c.region, ...regionsForAreas(c.complaintAreas));
  if (p.checkup) for (const n of p.niggles ?? []) all.push(n.region);
  return [...new Set(all.filter(isRegion))];
}

/** Head pain that is not the main complaint: only the main one can say "Headache", so a second head complaint counts as one. */
function otherHeadPain(p: AssessmentPayloadV14): boolean {
  const second = (p.chiefComplaint.secondaryComplaints ?? []).some((c) => {
    const areas = cleanAreas(c.complaintAreas);
    return areas.length ? areas.includes('head') : c.region === 'Head / Face';
  });
  return second || Boolean(p.checkup && p.niggles?.some((n) => n.region === 'Head / Face'));
}

/** Whether a red flag is asked in this note. One rule for the form, the header, the reminders and the print. */
export function isRedFlagActive(p: AssessmentPayloadV14, def: RedFlagDef, answer: string): boolean {
  if (answer) return true;
  const cc = p.chiefComplaint;
  if (p.screening.redFlagScope === 'all') {
    const regions = redFlagRegions(p);
    if (def.problem) {
      return (regions.includes('Head / Face') && Boolean(cc.headFaceProblems?.includes(def.problem))) || otherHeadPain(p);
    }
    if (!def.regions || def.regions.some((r) => regions.includes(r))) return true;
    return Boolean(
      def.postOp && (cc.onset === 'Post-Surgical' || cc.secondaryComplaints?.some((c) => c.onset === 'Post-Surgical')),
    );
  }
  if (def.problem) {
    return cc.anatomicalRegion === 'Head / Face' && Boolean(cc.headFaceProblems?.includes(def.problem));
  }
  const postOp = cc.onset === 'Post-Surgical';
  if (!def.regions) return true;
  if (cc.anatomicalRegion && def.regions.includes(cc.anatomicalRegion)) return true;
  return Boolean(def.postOp && postOp);
}

/** Lower-cases a disposition action for mid-sentence use but keeps the acronym GP. */
const actionWords = (a: string): string => a.toLowerCase().replace(/^gp\b/, 'GP');

/** The Safety phrases by name — the printed Assessment shows positive red flags as their own callout
 *  (`printModel.ts`); `safetySentence` joins them in this order. */
export interface SafetyParts {
  /** The red-flag phrase: identified flags + action, "No red flags…", incomplete or not recorded. */
  red: string;
  /** Labels of the flags answered Yes (empty when none). */
  positives: string[];
  /** The same flags' short names ("Night / constant pain"), for a compact pill. */
  positivesShort: string[];
  /** Short names of the flags that apply and are not answered. */
  unansweredShort: string[];
  /** Answered, every active flag answered, none Yes. */
  allClear: boolean;
  /** Where red-flag screening stands: a Yes, all No, partly answered, not answered (but other safety items are),
   *  or nothing at all. */
  state: 'positive' | 'clear' | 'incomplete' | 'not-recorded' | 'not-screened';
  /** Answered so far, out of the flags that apply to this note. */
  answered: number;
  applicable: number;
  reviewed: boolean;
  action: string;
  rationale: string;
  advice: string;
  unableToAssess: string;
  bloodThinner: string;
  implants: string;
  pregnancy: string;
}

/** The Safety card's header: a Yes, or green only once every red flag that applies is answered No. */
export function safetyHeaderState(p: AssessmentPayloadV14): 'concern' | 'clear' | undefined {
  const s = p.screening;
  if (Object.values(s.redFlags ?? {}).includes('Yes')) return 'concern';
  if (s.redFlagScope) return safetyParts(p, 'fold').allClear ? 'clear' : undefined;
  // Notes completed before that rule keep the tick alone.
  return p.statements?.noRedFlagsReviewed || s.redFlagBulkNegative ? 'clear' : undefined;
}

export function safetySentence(p: AssessmentPayloadV14, mode: 'fold' | 'print'): string {
  const x = safetyParts(p, mode);
  return sentence([
    x.red,
    x.rationale ? `rationale: ${x.rationale}` : '',
    x.advice ? `advice given: ${x.advice}` : '',
    x.unableToAssess,
    x.bloodThinner,
    x.implants,
    x.pregnancy,
  ]);
}

export function safetyParts(p: AssessmentPayloadV14, mode: 'fold' | 'print'): SafetyParts {
  const full = mode === 'print';
  const s = p.screening;
  const rfMap = s.redFlags as Record<string, string> | undefined;

  const notConfirmed = (on: string | undefined) => (on ? `, recorded ${formatDateDMY(on)}, not confirmed again` : '');
  const active = RED_FLAGS.map((def) => {
    const val = lookupRedFlagAnswer(rfMap, def);
    return { def, val };
  }).filter(({ def, val }) => isRedFlagActive(p, def, val));

  const yes = active.filter((x) => x.val === 'Yes');
  const unk = active.filter((x) => x.val === 'Unknown');
  const answered = active.filter((x) => Boolean(x.val)).length;

  const action = s.disposition?.action ?? '';
  const bt = s.bloodThinner;
  const imp = s.implants;
  const preg = s.pregnancy;
  const anyOther = bt !== undefined || imp !== undefined || preg !== undefined;

  const reviewed = Boolean(p.statements?.noRedFlagsReviewed || s.redFlagBulkNegative);

  let red = '';
  if (yes.length) {
    red =
      `Red flag${yes.length > 1 ? 's' : ''} identified: ` +
      yes.map((x) => x.def.label.toLowerCase()).join('; ') +
      (action ? ` — ${actionWords(action)}` : '');
  } else if (active.length && answered === active.length) {
    red = 'No red flags' + (reviewed ? ', reviewed with patient' : '');
  } else if (answered) {
    red = `Red flag screening incomplete (${answered} of ${active.length} answered)`;
  } else if (anyOther) {
    red = 'Red flag screening not recorded';
  }

  const btNote = (bt?.details ?? '').trim();
  const impNote = (imp?.details ?? '').trim();

  const rationale = full && yes.length ? (s.disposition?.rationale ?? '').trim() : '';
  const advice = full && yes.length ? (s.disposition?.advice ?? '').trim() : '';

  return {
    red,
    positives: yes.map((x) => x.def.label),
    positivesShort: yes.map((x) => x.def.short),
    unansweredShort: active.filter((x) => !x.val).map((x) => x.def.short),
    allClear: !yes.length && active.length > 0 && answered === active.length,
    state: yes.length
      ? 'positive'
      : active.length && answered === active.length
        ? 'clear'
        : answered
          ? 'incomplete'
          : anyOther
            ? 'not-recorded'
            : 'not-screened',
    answered,
    applicable: active.length,
    reviewed,
    action,
    rationale,
    advice,
    unableToAssess: unk.length ? `${unk.length} unable to assess` : '',
    bloodThinner:
      bt !== undefined ? (bt.yes ? `on a blood thinner${btNote ? ` (${btNote})` : ''}${notConfirmed(s.unconfirmed?.bloodThinner)}` : 'not on a blood thinner') : '',
    implants:
      imp !== undefined
        ? imp.yes
          ? `has an implant or pacemaker${impNote ? ` (${impNote})` : ''}${notConfirmed(s.unconfirmed?.implants)}`
          : 'no implants or pacemaker'
        : '',
    pregnancy: preg === 'Yes' ? 'currently pregnant' : '',
  };
}
