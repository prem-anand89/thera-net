/**
 * Areas a patient is already known to be treated for when no completed note names them: from unfinished notes, and from
 * the condition typed on the visits ("ORIF rt shoulder", "Knee and Back Pain"). Only offered as one-tap choices in a
 * session note, never selected or saved by themselves: the words are free text, so the therapist confirms. Pure.
 */
import { COMPLAINT_AREAS } from './assessment/complaintAreas';
import type { ComplaintAreaKey } from './assessment/payload';
import { areaHasSides, problemFor, problemList } from './problems';
import type { ConsultationNote } from './types';

export interface RecordedArea {
  area: ComplaintAreaKey;
  /** Missing when the area has sides and the record does not say which: ask. */
  side?: 'Left' | 'Right' | 'Bilateral';
  key: string;
  label: string;
  /** Recorded before this visit, so treating it today is not a new problem. */
  earlier: boolean;
}

/** First match wins within one part of the text, so the specific wording comes before the general one. */
const WORDS: readonly (readonly [RegExp, ComplaintAreaKey])[] = [
  [/\binter ?-?scapula|\bupper back\b|\bthoracic\b|\bmid ?back\b/, 'upperBack'],
  [/\bscapula/, 'scapula'],
  [/\bshoulders?\b|\brotator cuff\b/, 'shoulder'],
  [/\btennis elbow\b|\bgolfer'?s elbow\b|\belbows?\b/, 'elbow'],
  [/\bwrists?\b|\bcarpal tunnel\b/, 'wrist'],
  [/\bhands?\b|\bfingers?\b|\bthumbs?\b/, 'hand'],
  [/\bforearms?\b/, 'forearm'],
  [/\bknees?\b|\bacl|\bpcl|\btkr\b|\bmenisc|\bpatell/, 'knee'],
  [/\bheels?\b|\bplantar\b/, 'heel'],
  [/\bankles?\b|\bachill/, 'ankle'],
  [/\bfoot\b|\bfeet\b|\btoes?\b/, 'foot'],
  [/\bglut|\bbuttocks?\b|\bpiriformis\b/, 'buttock'],
  [/\bgroins?\b|\badductor/, 'groin'],
  [/\bhips?\b|\bthr\b/, 'hip'],
  [/\bthighs?\b|\bfemur\b|\bhamstring|\bquadriceps\b|\bit ?band\b|\bitb\b/, 'thigh'],
  [/\bcalf\b|\bcalves\b|\bshins?\b|\btibia|\blegs?\b/, 'lowerLeg'],
  [/\bpelvi/, 'pelvis'],
  [/\bneck\b|\bcervical\b/, 'neck'],
  [/\bjaw\b|\btmj\b|\bbell'?s palsy\b|\bfacial\b/, 'face'],
  [/\bheadaches?\b|\bmigr|\bvertigo\b/, 'head'],
  [/\bribs?\b|\bchest\b/, 'chest'],
  // "Back pain" with nothing more is nearly always the low back; the therapist sees the label before tapping it.
  [/\bback\b|\blba\b|\blbp\b|\blumbar\b|\bsciatic/, 'lowBack'],
  [/\bsij?\b|\bsacro ?-?iliac\b/, 'sij'],
  // Last: hips and ankles have impingement too, so it means the shoulder only when no area is named (and never a nerve's).
  [/^(?!.*\bnerve\b).*\bimpingement\b/, 'shoulder'],
];

function sideIn(text: string): RecordedArea['side'] {
  if (/\bbil\b|\bbilateral\b|\bboth\b|\bb\/l\b/.test(text)) return 'Bilateral';
  const left = /\bleft\b|\blt\b|\bl\b/.test(text);
  const right = /\bright\b|\brt\b|\br\b/.test(text);
  return left === right ? undefined : left ? 'Left' : 'Right';
}

export function areasInText(text: string | null | undefined): Omit<RecordedArea, 'earlier'>[] {
  const out: Omit<RecordedArea, 'earlier'>[] = [];
  for (const part of (text ?? '').toLowerCase().split(/[,;+&]|\band\b|\bwith\b/)) {
    // Where pain spreads to is not what is being treated ("Back pain radiating to right LL").
    const own = part.split(/\bradiat|\breferr/)[0];
    const area = WORDS.find(([re]) => re.test(own))?.[1];
    if (!area) continue;
    const side = areaHasSides(area) ? sideIn(own) : undefined;
    const p = problemFor(area, side);
    if (!out.some((x) => x.key === p.key)) out.push({ area, ...(side ? { side } : {}), ...p });
  }
  return out;
}

const MAX_SHOWN = 5;

/** Newest first. Leaves out areas in `known` (the problem list), and a side-less area once one of its sides is there. */
export function recordedAreas(opts: {
  /** Unfinished notes other than the open one. */
  drafts: readonly ConsultationNote[];
  /** Visit conditions, newest first; `earlier` = from before this visit. */
  conditions: readonly { text: string | null | undefined; earlier: boolean }[];
  /** This patient has been seen before this visit. */
  seenBefore: boolean;
  known: readonly string[];
}): RecordedArea[] {
  const fromDrafts = problemList(opts.drafts.map((n) => ({ ...n, status: 'completed' as const }))).map((p) => {
    const [area, side] = p.key.split(':') as [ComplaintAreaKey, RecordedArea['side']];
    return { area, ...(side ? { side } : {}), key: p.key, label: p.label, earlier: opts.seenBefore };
  });
  const all: RecordedArea[] = [
    ...fromDrafts.filter((p) => p.area in COMPLAINT_AREAS),
    ...opts.conditions.flatMap((c) => areasInText(c.text).map((a) => ({ ...a, earlier: c.earlier }))),
  ];
  const byKey = new Map<string, RecordedArea>();
  for (const a of all) {
    const seen = byKey.get(a.key);
    if (!seen) byKey.set(a.key, a);
    else if (a.earlier) seen.earlier = true;
  }
  const keys = [...opts.known, ...byKey.keys()];
  return [...byKey.values()]
    .filter((a) => !opts.known.includes(a.key) && (needsSide(a) ? !keys.some((k) => k.startsWith(`${a.area}:`)) : true))
    .slice(0, MAX_SHOWN);
}

export const needsSide = (a: Pick<RecordedArea, 'area' | 'side'>): boolean => areaHasSides(a.area) && !a.side;
