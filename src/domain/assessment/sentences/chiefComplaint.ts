import { outcomesFoldText } from '../outcomes';
import type { AssessmentPayloadV14, HeadFaceProblem, RegionKey } from '../payload';
import { cleanAreas } from '../complaintAreas';
import { regionPhrase } from '../regions';
import { sitePhrase } from '../areaSpots';
import { complaintSubject, courseClause, onsetClause, siteCoveredBy } from './complaintSite';
import {
  andList,
  dmy,
  firstEpisodePhrase,
  lowerFirst,
  medicalOnsetPhrase,
  moveWord,
  secondarySentence,
  sentence,
  sinceExactText,
  sinceText,
} from './secondary';

const REGION_WORDS: Readonly<Record<RegionKey, RegExp>> = {
  'Head / Face': /head|face|facial|jaw|tmj/i,
  'Cervical Spine': /neck|cervical/i,
  'Thoracic Spine': /thoracic|upper back|mid.?back|rib/i,
  'Lumbar Spine': /lumbar|low(er)? back|\bback\b/i,
  Shoulder: /shoulder|scapul|rotator|deltoid/i,
  Elbow: /elbow/i,
  'Wrist / Hand': /wrist|hand|finger|thumb|grip/i,
  Hip: /hip|groin|pelvi|glute|buttock/i,
  Knee: /knee|patell/i,
  'Ankle / Foot': /ankle|foot|heel|\btoe|achilles/i,
};

const SIDE_LOWER: Readonly<Record<string, string>> = {
  Left: 'left',
  Right: 'right',
  Bilateral: 'bilateral',
  Central: 'central',
};

const WHERE_PHRASE: Readonly<Record<string, string>> = {
  Chest: 'chest',
  'Upper abdomen': 'upper abdomen',
  'Lower abdomen / pelvis': 'lower abdomen and pelvis',
  'Head & neck': 'head and neck',
};

const EPISODE_PHRASE: Readonly<Record<string, string>> = {
  First: 'the first episode',
  'First episode': 'the first episode',
  Recurrent: 'a recurrent problem',
  Chronic: 'a chronic problem',
};

const TREND_PHRASE: Readonly<Record<string, string>> = {
  Improving: 'improving',
  Stable: 'unchanged',
  Worsening: 'worsening',
  Fluctuating: 'fluctuating',
};

const WHEN_24H: Readonly<Record<string, string>> = {
  AM: 'in the morning',
  PM: 'in the evening',
  Night: 'at night',
};

const NONMECH_WORD: Readonly<Record<string, string>> = {
  'After meals': 'eating',
  'Around menstruation': 'menstruation',
};

const HEAD_FACE_PHRASE: Readonly<Record<HeadFaceProblem, string>> = {
  Headache: 'headache',
  'Jaw (TMJ)': 'jaw (TMJ)',
  'Facial palsy': 'facial palsy',
  'Facial pain / TN': 'facial pain / trigeminal neuralgia',
  'Dizziness / vertigo': 'dizziness / vertigo',
};

type OrganGroupId = 'sys-grp-dig' | 'sys-grp-uro' | 'sys-grp-head' | 'sys-grp-circ';

const SYSTEMIC_GROUP_WORD: Readonly<Record<OrganGroupId, string>> = {
  'sys-grp-dig': 'digestive',
  'sys-grp-uro': 'urinary / pelvic',
  'sys-grp-head': 'head, sinus and jaw',
  'sys-grp-circ': 'circulation and breathing',
};

const SYMPTOM_TO_ORGAN_GROUP: Readonly<Record<string, OrganGroupId>> = {
  // Digestive
  'Bloating / abdominal discomfort': 'sys-grp-dig',
  Nausea: 'sys-grp-dig',
  'Altered bowel habits': 'sys-grp-dig',
  'Heartburn / reflux': 'sys-grp-dig',
  'Pain or fullness after meals': 'sys-grp-dig',
  'Right upper quadrant discomfort': 'sys-grp-dig',
  // Urinary / pelvic
  'Urinary urgency or frequency': 'sys-grp-uro',
  'Painful urination': 'sys-grp-uro',
  'Menstrual irregularity': 'sys-grp-uro',
  'Pelvic pain': 'sys-grp-uro',
  'Flank pain': 'sys-grp-uro',
  // Head, sinus & jaw
  'Headache / migraine': 'sys-grp-head',
  'Jaw clenching or grinding': 'sys-grp-head',
  'Dizziness / motion intolerance': 'sys-grp-head',
  'Light or sound sensitivity': 'sys-grp-head',
  'Ringing in the ears': 'sys-grp-head',
  'Sinus congestion': 'sys-grp-head',
  'Throat tightness / dysphagia': 'sys-grp-head',
  'Brain fog / poor concentration': 'sys-grp-head',
  // Circulation & breathing
  'Swollen or heavy limbs': 'sys-grp-circ',
  'Cold hands or feet': 'sys-grp-circ',
  Breathlessness: 'sys-grp-circ',
  'Chest tightness': 'sys-grp-circ',
};

// Systemic detail durations, shortest first. The prototype ranked these against the Since bands (which never
// match), so it picked an arbitrary one and printed "for Weeks"; fixed in the port: the longest wins, lower case.
const DURATION_RANK = ['Days', 'Weeks', 'Months', 'Years'] as const;

function hasInternalLead(p: AssessmentPayloadV14, organSym: boolean): boolean {
  if (!organSym) return false;
  if (!p.chiefComplaint.anatomicalRegion) return true;
  if (!p.lenses?.internal) return false;
  return p.chiefComplaint.lead === 'internal';
}

function yellowSummary(p: AssessmentPayloadV14): string {
  const hits = (p.chiefComplaint.psychosocial ?? [])
    .map(
      (item) =>
        item.label.trim().toLowerCase() + (item.level === 'Significant' ? ' (significant)' : '')
    )
    .filter(Boolean);
  if (hits.length) return 'psychosocial: ' + hits.join(', ');
  return p.statements?.noPsychosocialConcerns ? 'no psychosocial concerns' : '';
}

/** The Chief complaint's phrases, by name — the printed Assessment lays them out as a lead sentence plus labelled rows
 *  (`printModel.ts`); `chiefComplaintSentence` joins them in this order. */
export interface ChiefComplaintParts {
  presenting: string;
  hpi: string;
  course: string;
  headFace: string;
  mechanism: string;
  surgery: string;
  pain: string;
  modifiers: string;
  /** The activities alone (the "most limited activity:" label is the sentence's). */
  limitedActivities: string[];
  limited: string;
  /** The associated (systemic / MSK) line, or "no systemic or associated symptoms reported". */
  associated: string;
  secondaryFold: string;
  psychosocial: string;
  subjectiveNotesStub: string;
  /** Recorded outcome scores, "LEFS 52/80 · PSFS 6.3/10" (fold only; print has its own row). */
  outcomes: string;
}

export function chiefComplaintSentence(p: AssessmentPayloadV14, mode: 'fold' | 'print'): string {
  const x = chiefComplaintParts(p, mode);
  return sentence([
    x.presenting,
    x.hpi,
    x.course,
    x.headFace,
    x.mechanism,
    x.surgery,
    x.pain,
    x.modifiers,
    x.limited,
    x.associated,
    x.secondaryFold,
    x.psychosocial,
    x.subjectiveNotesStub,
    x.outcomes,
  ]);
}

export function chiefComplaintParts(
  p: AssessmentPayloadV14,
  mode: 'fold' | 'print'
): ChiefComplaintParts {
  const full = mode === 'print';
  const cc = p.chiefComplaint;

  const key = cc.anatomicalRegion || '';
  const pp = (cc.presentingProblem ?? '').trim();
  const sideRaw = cc.side ?? '';
  const side = SIDE_LOWER[sideRaw] ?? '';
  const symptoms = (cc.primaryComplaint ?? []).map((s) => lowerFirst(s.trim())).filter(Boolean);

  const covered = Boolean(pp && key && REGION_WORDS[key as RegionKey]?.test(pp));
  const sideAdj =
    side && !/\b(right|left|bilateral|both|central|midline)\b/i.test(pp)
      ? side === 'bilateral' || side === 'central'
        ? `${side} `
        : `${side}-sided `
      : '';
  const place = key ? regionPhrase(key, sideRaw) : side;

  let subject = covered
    ? (sideAdj + (symptoms.length ? andList(symptoms) : 'symptoms')).trim()
    : place
      ? place + (symptoms.length ? ' ' + andList(symptoms) : ' complaint')
      : andList(symptoms);

  // Systemic & internal complaint lead logic
  const sysRaw = (cc.systemicSymptoms ?? []).map((s) => s.trim()).filter(Boolean);
  const sysL = sysRaw.map(lowerFirst);
  const organSym = sysRaw.some((s) => s in SYMPTOM_TO_ORGAN_GROUP);
  const iLead = Boolean(sysL.length && hasInternalLead(p, organSym));
  const mskAlso =
    iLead && (place || symptoms.length)
      ? 'associated ' +
        (place
          ? place + (symptoms.length ? ' ' + andList(symptoms) : ' complaint')
          : andList(symptoms))
      : '';

  const whereTxt = (cc.internalLocation ?? []).map((x) => WHERE_PHRASE[x] ?? lowerFirst(x));
  const whereOf = whereTxt.length ? ` (${andList(whereTxt)})` : '';
  if (iLead) subject = andList(sysL) + whereOf;

  // Onset & duration
  const onsetKey = cc.onset ?? '';
  const ago =
    cc.sinceExact && cc.sinceExact.n > 0
      ? sinceExactText(cc.sinceExact.n, cc.sinceExact.unit || 'days', cc.sinceExact.to, cc.sinceExact.approx)
      : sinceText(cc.since);
  const agoTxt = ago ? `${ago} ago` : '';
  const firstEpTxt =
    // A first episode has no earlier start: a value kept from before the pattern changed is not printed.
    cc.episodePattern !== 'First'
      ? firstEpisodePhrase(cc.firstEpisode, cc.firstEpisodeAsOf, p.chiefComplaintCarried?.from)
      : '';
  const isMedicalSudden = onsetKey === 'Sudden' && cc.suddenCause === 'Medical';
  const medicalClause = isMedicalSudden ? medicalOnsetPhrase(cc.mechanism, cc.injuryDate) : '';
  const began =
    onsetKey === 'Insidious'
      ? ['gradually', agoTxt]
      : onsetKey === 'Sudden'
        ? ['suddenly', agoTxt]
        : onsetKey === 'Post-Surgical'
          ? [agoTxt, 'following surgery']
          : onsetKey === 'Flare-up'
            ? [agoTxt, 'as a flare-up']
            : [agoTxt];
  const beganTxt = began.filter(Boolean).join(' ');
  const hpiBase = isMedicalSudden
    ? [covered ? '' : subject, medicalClause].filter(Boolean).join('; ')
    : beganTxt
      ? `${subject || 'The problem'} began ${beganTxt}`
      : covered
        ? ''
        : subject;
  const hpi = [hpiBase, firstEpTxt].filter(Boolean).join('; ');

  // Course
  const epi = cc.episodePattern ? (EPISODE_PHRASE[cc.episodePattern] ?? '') : '';
  const trend = cc.trend ? (TREND_PHRASE[cc.trend] ?? '') : '';
  const course =
    epi && trend
      ? `this is ${epi} and is ${trend}`
      : epi
        ? `this is ${epi}`
        : trend
          ? `it is ${trend}`
          : '';

  // Mechanism / surgery
  const moi = (cc.mechanism ?? '').trim();
  const tDate = dmy(cc.injuryDate);
  const sType = (cc.postSurgical?.surgeryType ?? cc.postSurgical?.procedure ?? '').trim();
  const sDate = dmy(cc.postSurgical?.surgeryDate);

  // Pain profile
  const ppf = cc.painProfile;
  const pain = ppf?.nrs.current;
  const best = ppf?.nrs.best;
  const worst = ppf?.nrs.worst;
  const bw =
    full && (best !== undefined || worst !== undefined)
      ? [best !== undefined ? `best ${best}` : '', worst !== undefined ? `worst ${worst}` : '']
          .filter(Boolean)
          .join(', ')
      : '';
  const when24 = full ? (ppf?.worseTimeOfDay ?? []).map((x) => WHEN_24H[x] ?? x.toLowerCase()) : [];
  const sleep = full
    ? ppf?.sleepDisturbed === true
      ? 'disturbing sleep'
      : ppf?.sleepDisturbed === false
        ? 'not disturbing sleep'
        : ''
    : '';
  const painRest = [
    full && ppf?.pattern ? ppf.pattern.toLowerCase() : '',
    when24.length ? `worse ${andList(when24)}` : '',
    sleep,
  ];
  const painLine = [
    pain !== undefined ? `pain is ${pain}/10${bw ? ` (${bw})` : ''}` : bw ? `pain: ${bw}` : '',
    ...painRest,
  ]
    .filter(Boolean)
    .join(', ');

  const list = (items: readonly string[]): string =>
    !full && items.length > 3 ? `${items.slice(0, 3).join(', ')} and more` : andList(items);

  // Non-mechanical triggers: with MSK leading + organ symptoms, route into the associated internal sentence
  const nmW = (ppf?.aggravatingNonMechanical ?? []).map((x) => NONMECH_WORD[x] ?? lowerFirst(x));
  const nmToInternal = !iLead && organSym;
  const aggOther = (ppf?.aggravatingOther ?? '').trim();
  const agg = (ppf?.aggravating ?? [])
    .map(moveWord)
    .concat(nmToInternal ? [] : nmW, aggOther ? [aggOther] : []);
  const ease = (ppf?.easing ?? []).map(moveWord);
  const mods = [
    agg.length ? `aggravated by ${list(agg)}` : '',
    ease.length ? `eased by ${list(ease)}` : '',
  ]
    .filter(Boolean)
    .join('; ');

  // Associated internal complaint sentence
  const grpIds: OrganGroupId[] = [];
  for (const s of sysRaw) {
    const g = SYMPTOM_TO_ORGAN_GROUP[s];
    if (g && !grpIds.includes(g)) grpIds.push(g);
  }
  const gw = grpIds.length === 1 ? `${SYSTEMIC_GROUP_WORD[grpIds[0]]} symptoms` : 'symptoms';
  const detailBySym = new Map((cc.systemicDetail ?? []).map((d) => [d.symptom, d.duration]));
  const durs = sysRaw
    .map((s) => detailBySym.get(s) ?? '')
    .filter((d): d is NonNullable<typeof d> & string => Boolean(d));
  const longest = durs
    .slice()
    .sort(
      (x, y) =>
        DURATION_RANK.indexOf(y as (typeof DURATION_RANK)[number]) -
        DURATION_RANK.indexOf(x as (typeof DURATION_RANK)[number])
    )[0];
  const relV = cc.systemicRelation;
  const assoc = sysL.length
    ? `associated ${gw}: ${andList(sysL)}${whereOf}${longest ? ` for ${longest.toLowerCase()}` : ''}${
        nmToInternal && nmW.length ? `, worse with ${andList(nmW)}` : ''
      }${
        relV === 'linked'
          ? '; possibly linked to the main complaint'
          : relV === 'separate'
            ? '; separate from the main complaint'
            : ''
      }`
    : '';

  // Head / face sub-problems (only while region === 'Head / Face')
  const hfP =
    key === 'Head / Face'
      ? (cc.headFaceProblems ?? []).map((x) => HEAD_FACE_PHRASE[x] ?? x.toLowerCase())
      : [];

  // Limited activities
  const limited = (cc.limitedActivities ?? []).map((a) => a.trim()).filter(Boolean);
  const limitedTxt = limited.length
    ? `most limited ${limited.length > 1 ? 'activities' : 'activity'}: ${andList(limited)}`
    : '';

  const subjNotes = (p.notes?.subjective ?? '').trim();

  const base: ChiefComplaintParts = {
    presenting: pp ? `presenting problem: ${pp}` : '',
    hpi,
    course,
    headFace: hfP.length ? `head and face problem: ${andList(hfP)}` : '',
    mechanism:
      !isMedicalSudden && (moi || tDate)
        ? `mechanism of injury: ${[moi, tDate ? `on ${tDate}` : ''].filter(Boolean).join(', ')}`
        : '',
    surgery: sType
      ? `surgery: ${[sType, sDate].filter(Boolean).join(', ')}`
      : sDate
        ? `surgery date: ${sDate}`
        : '',
    pain: painLine,
    modifiers: mods,
    limitedActivities: limited,
    limited: limitedTxt,
    associated: iLead
      ? mskAlso
      : assoc || (cc.systemicNoneReported ? 'no systemic or associated symptoms reported' : ''),
    secondaryFold: !full ? secondarySentence(p, 'fold') : '',
    psychosocial: yellowSummary(p),
    subjectiveNotesStub: !full && subjNotes ? 'subjective notes added' : '',
    outcomes: !full ? outcomesFoldText(p.outcomes) : '',
  };

  // Complaint areas (2026-12-02): notes that record areas get the clinical framing. Notes without areas return
  // `base` unchanged, so older and signed notes reprint word for word.
  const areas = cleanAreas(cc.complaintAreas);
  if (!areas.length) return base;
  const syms = cc.primaryComplaint ?? [];
  const hfInSubject = areas.includes('head') || areas.includes('face');
  const subj = complaintSubject(cc, syms, hfInSubject ? (cc.headFaceProblems ?? []) : []);
  const where = sitePhrase(cc, syms);
  const subjAt = [subj, where && `(${where})`].filter(Boolean).join(' ');
  // The typed words already say the area: only the exact place is left to add.
  const lead = iLead ? andList(sysL) + whereOf : siteCoveredBy(pp, cc, syms) ? (where ? `felt at: ${where}` : '') : subjAt;
  const painy = syms.includes('Pain') || syms.includes('Radiating pain');
  const painNew = painy
    ? [
        pain !== undefined ? `pain ${pain}/10 (NRS${bw ? `; ${bw}` : ''})` : bw ? `pain: ${bw}` : '',
        ...painRest,
      ]
        .filter(Boolean)
        .join(', ')
    : '';
  const firstEpNew =
    // A first episode has no earlier start: a value kept from before the pattern changed is not printed.
    cc.episodePattern !== 'First'
      ? firstEpisodePhrase(cc.firstEpisode, cc.firstEpisodeAsOf, p.chiefComplaintCarried?.from)
      : '';
  return {
    ...base,
    presenting: pp,
    hpi: [
      lead,
      isMedicalSudden ? medicalClause : onsetClause(cc.onset, cc.since, cc.sinceExact),
      firstEpNew,
      courseClause(cc.episodePattern, cc.trend),
    ]
      .filter(Boolean)
      .join('; '),
    course: '',
    headFace: hfInSubject ? '' : base.headFace,
    pain: painNew,
    associated: iLead ? (subj ? `associated ${subjAt}` : '') : base.associated,
  };
}
