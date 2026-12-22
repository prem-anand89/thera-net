/**
 * Card 3 (MoVe) & Card 6 (Re-check) rules (redesign 2026-12-04, §C / §F).
 * Only stored MoVe rows appear in the list; Card 1, Objective and last-visit items are offered as 1-tap suggestions.
 */
import { NON_MECHANICAL_TRIGGER_OPTIONS } from '../assessment/catalogs';
import { COMPLAINT_AREAS } from '../assessment/complaintAreas';
import { COMPLAINT_AREA_KEYS, type AssessmentPayloadV14, type Response3 } from '../assessment/payload';
import { REGION_TO_SEGMENTS } from '../assessment/bodyChartSegments';
import { splitRegionPrefix } from '../assessment/regionPrefix';
import type { SessionResponse } from '../sessionNote';
import { fmComplaintGroups } from './fmBridge';
import { RESISTED_PREFIX } from './fmMovePlanes';
import type { EarlierVisit } from './fmGrid';
import {
  gradeRank,
  isFmSegment,
  PAIR_TO_PLANE,
  readFm,
  type FmCell,
  type FmModuleV1,
  type FmMoVe,
  type FmOutcome,
  type FmPlane,
  type FmRowSide,
  type FmSegment,
  type FmSymptomTest,
} from './fmPayload';

export interface MoVeRow {
  key: string;
  segment: FmSegment;
  side?: FmRowSide;
  movement: string;
  plane?: FmPlane;
  pre?: number;
  post?: number;
}

export interface MoVeSuggestion {
  segment: FmSegment;
  side?: FmRowSide;
  movement: string;
  source: 'card1' | 'objective' | 'lastVisit';
}

export const moVeKey = (m: { segment: string; side?: string; movement: string }) =>
  `${m.segment}|${m.side ?? ''}|${m.movement.trim().toLowerCase()}`;

const clamp = (n: number) => Math.max(0, Math.min(10, Math.round(n)));

/** The stored MoVe rows only, in stored order. */
export function moVeRows(p: Pick<AssessmentPayloadV14, 'modules'>): MoVeRow[] {
  return (readFm(p)?.moVe ?? []).map((m) => {
    const plane = m.plane ?? (m.pair ? PAIR_TO_PLANE[m.pair] : undefined);
    return {
      key: moVeKey(m),
      segment: m.segment,
      ...(m.side ? { side: m.side } : {}),
      movement: m.movement,
      ...(plane ? { plane } : {}),
      ...(m.pre !== undefined ? { pre: m.pre } : {}),
      ...(m.post !== undefined ? { post: m.post } : {}),
    };
  });
}

/** A region's main joint (Hip → CX, Shoulder → HU, Wrist / Hand → CA), where its movements are tested. */
function segmentForRegion(region: string | undefined, fallback: FmSegment | undefined): FmSegment | undefined {
  const main = region ? (REGION_TO_SEGMENTS as Readonly<Record<string, readonly string[]>>)[region]?.[0] : undefined;
  if (isFmSegment(main)) return main;
  if (region) {
    const areaKey = COMPLAINT_AREA_KEYS.find((k) => COMPLAINT_AREAS[k].region === region);
    if (areaKey) return COMPLAINT_AREAS[areaKey].segment;
  }
  return fallback;
}

function objSide(side: string | undefined): FmRowSide | undefined {
  return side === 'R' || side === 'Right' ? 'Right' : side === 'L' || side === 'Left' ? 'Left' : undefined;
}

/** Where a resisted muscle group is tested: by the muscle when its name says (Hip abductors → CX even under Knee). */
const MUSCLE_SEGMENT: readonly (readonly [RegExp, FmSegment])[] = [
  [/^hip\b/i, 'CX'],
  [/^(wrist|grip)\b/i, 'CA'],
  [/^elbow\b/i, 'CU'],
  [/quadriceps|hamstrings?/i, 'GE'],
  [/calves|calf|dorsi[- ]?flexors?|plantar[- ]?flexors?|invertors?|evertors?/i, 'TA'],
  [/serratus|trapezius|scapular/i, 'SC'],
  [/neck|cervical/i, 'CL'],
  [/thoracic/i, 'TH'],
  [/trunk|core/i, 'LU'],
];

function segmentForMuscle(muscle: string, region: string | undefined, fallback: FmSegment | undefined): FmSegment | undefined {
  const hit = MUSCLE_SEGMENT.find(([pattern]) => pattern.test(muscle));
  return hit ? hit[1] : segmentForRegion(region, fallback);
}

/** 1-tap MoVe suggestions from Card 1, Objective, and the latest earlier visit (deduped against stored rows). */
export function moVeSuggestions(
  p: Pick<AssessmentPayloadV14, 'chiefComplaint' | 'objective' | 'modules'>,
  earlier: readonly EarlierVisit[] = [],
): MoVeSuggestion[] {
  const stored = moVeRows(p);
  const seen = new Set(stored.map((r) => r.key));
  // A test already in the table is not offered again under another segment (owner, 2026-12-04): same side and name.
  const inTable = new Set(stored.map((r) => `${r.side ?? ''}|${r.movement.trim().toLowerCase()}`));
  const out: MoVeSuggestion[] = [];
  const push = (s: MoVeSuggestion) => {
    const movement = s.movement.trim();
    if (!movement) return;
    const key = moVeKey({ segment: s.segment, side: s.side, movement });
    if (seen.has(key) || inTable.has(`${s.side ?? ''}|${movement.toLowerCase()}`)) return;
    seen.add(key);
    out.push({ ...s, movement });
  };

  const groups = fmComplaintGroups(p);
  const primarySeg = groups.find((g) => g.role === 'SiPa')?.main.segment;

  // 1. Card 1 painful movements
  for (const g of groups) {
    for (const movement of g.painful) {
      push({ segment: g.main.segment, ...(g.main.side ? { side: g.main.side } : {}), movement, source: 'card1' });
    }
  }

  // 2. Objective: painful or limited ROM, positive special tests, positive neurodynamics
  for (const r of p.objective?.rom ?? []) {
    if (!r.painful && r.full !== false) continue;
    // A row taken under another region is stored as "Hip — Flexion": show the bare name, use the prefix's region.
    const { display, region } = splitRegionPrefix(r.movement);
    const seg = segmentForRegion(r.region ?? region, primarySeg);
    if (!seg) continue;
    const side = objSide(r.side);
    push({ segment: seg, ...(side ? { side } : {}), movement: display, source: 'objective' });
  }
  // Resisted strength tests marked painful, named "Resisted <muscle group>" (owner, 2026-12-04).
  for (const r of p.objective?.strength ?? []) {
    if (!r.painful) continue;
    const { display, region } = splitRegionPrefix(r.muscle);
    const seg = segmentForMuscle(display, r.region ?? region, primarySeg);
    if (!seg) continue;
    const side = objSide(r.side);
    push({ segment: seg, ...(side ? { side } : {}), movement: `${RESISTED_PREFIX}${display}`, source: 'objective' });
  }
  for (const t of p.objective?.specialTests ?? []) {
    if (t.result !== 'Positive') continue;
    const { display, region } = splitRegionPrefix(t.test);
    const seg = segmentForRegion(t.region ?? region, primarySeg);
    if (!seg) continue;
    const side = objSide(t.side);
    push({ segment: seg, ...(side ? { side } : {}), movement: display, source: 'objective' });
  }
  for (const n of p.objective?.neurodynamics ?? []) {
    if (!n.value || !/pos/i.test(n.value)) continue;
    const seg = primarySeg;
    if (!seg) continue;
    const side = objSide(n.side);
    push({ segment: seg, ...(side ? { side } : {}), movement: n.name, source: 'objective' });
  }

  // Functional screen tasks (Single-leg squat, Squat / sit-to-stand …) are MoVe tests in themselves; Gait is not.
  for (const f of p.objective?.functionalScreen ?? []) {
    const { display, region } = splitRegionPrefix(f.name);
    const name = display.replace(/\s+(quality|pattern)$/i, '').trim();
    if (!name || /^gait$/i.test(name)) continue;
    const seg = segmentForRegion(region, primarySeg);
    if (!seg) continue;
    const side = objSide(f.side);
    push({ segment: seg, ...(side ? { side } : {}), movement: name, source: 'objective' });
  }

  // 3. Last visit's MoVe rows (caller passes earlier=[] on assessment notes)
  const lastWithMove = [...earlier].reverse().find((v) => v.fm.moVe?.length);
  for (const m of lastWithMove?.fm.moVe ?? []) {
    push({ segment: m.segment, ...(m.side ? { side: m.side } : {}), movement: m.movement, source: 'lastVisit' });
  }

  return out;
}

/** Change after treatment: negative = better (pain went down). */
export const moVeChange = (r: Pick<MoVeRow, 'pre' | 'post'>): number | undefined =>
  r.pre !== undefined && r.post !== undefined ? r.post - r.pre : undefined;

function put(fm: FmModuleV1 | undefined, next: FmMoVe[]): FmModuleV1 {
  const { moVe: _old, ...rest } = fm ?? { version: '1.0' as const };
  void _old;
  return { ...rest, ...(next.length ? { moVe: next } : {}) };
}

/** Updates Pre, Post, or FM plane on a stored MoVe row (null clears the field). */
export function setMoVe(
  fm: FmModuleV1 | undefined,
  row: Pick<MoVeRow, 'segment' | 'side' | 'movement'>,
  patch: { pre?: number | null; post?: number | null; plane?: FmPlane | null },
): FmModuleV1 {
  const key = moVeKey(row);
  const cur = fm?.moVe ?? [];
  const idx = cur.findIndex((m) => moVeKey(m) === key);
  const old = idx >= 0 ? cur[idx] : undefined;
  const next: FmMoVe = {
    ...(old ?? { segment: row.segment, ...(row.side ? { side: row.side } : {}), movement: row.movement.trim() }),
  };
  delete next.pair;
  if ('pre' in patch) {
    if (patch.pre == null) delete next.pre;
    else next.pre = clamp(patch.pre);
  }
  if ('post' in patch) {
    if (patch.post == null) delete next.post;
    else next.post = clamp(patch.post);
  }
  if ('plane' in patch) {
    if (patch.plane == null) delete next.plane;
    else next.plane = patch.plane;
  }
  const list = idx >= 0 ? cur.map((m, i) => (i === idx ? next : m)) : [...cur, next];
  return put(fm, list);
}

/** Adds one MoVe row if not already present. */
export function addMoVe(
  fm: FmModuleV1 | undefined,
  m: { segment: FmSegment; side?: FmRowSide; movement: string; plane?: FmPlane },
): FmModuleV1 {
  const movement = m.movement.trim();
  if (!movement) return fm ?? { version: '1.0' };
  const key = moVeKey({ ...m, movement });
  const cur = fm?.moVe ?? [];
  if (cur.some((x) => moVeKey(x) === key)) return fm ?? { version: '1.0' };
  return put(fm, [
    ...cur,
    { segment: m.segment, ...(m.side ? { side: m.side } : {}), ...(m.plane ? { plane: m.plane } : {}), movement },
  ]);
}

/** Adds several suggestions at once (deduped against existing rows). */
export function addMoVes(
  fm: FmModuleV1 | undefined,
  list: readonly Pick<MoVeSuggestion, 'segment' | 'side' | 'movement'>[],
): FmModuleV1 {
  let out = fm ?? { version: '1.0' as const };
  for (const item of list) out = addMoVe(out, item);
  return out;
}

export const removeMoVe = (fm: FmModuleV1 | undefined, key: string): FmModuleV1 =>
  put(fm, (fm?.moVe ?? []).filter((m) => moVeKey(m) !== key));

export interface EditMoVeResult {
  fm: FmModuleV1;
  /** 'duplicate' when another row already has that segment + side + movement; 'empty' when movement is blank. */
  blocked?: 'duplicate' | 'empty';
}

/**
 * Edits a stored MoVe row's segment, side, or movement name in place without losing plane, pre, or post.
 * Refuses blank names and collisions with another existing row.
 */
export function editMoVeIdentity(
  fm: FmModuleV1 | undefined,
  oldKey: string,
  patch: { segment?: FmSegment; side?: FmRowSide | null; movement?: string },
): EditMoVeResult {
  const cur = fm?.moVe ?? [];
  const idx = cur.findIndex((m) => moVeKey(m) === oldKey);
  if (idx < 0) return { fm: fm ?? { version: '1.0' } };
  const old = cur[idx];
  const nextMovement = patch.movement !== undefined ? patch.movement.trim() : old.movement;
  if (!nextMovement) return { fm: fm ?? { version: '1.0' }, blocked: 'empty' };
  const nextSegment = patch.segment ?? old.segment;
  const nextSide = 'side' in patch ? (patch.side ?? undefined) : old.side;
  const nextKey = moVeKey({ segment: nextSegment, side: nextSide, movement: nextMovement });
  if (cur.some((m, i) => i !== idx && moVeKey(m) === nextKey)) {
    return { fm: fm ?? { version: '1.0' }, blocked: 'duplicate' };
  }
  const updated: FmMoVe = {
    ...old,
    segment: nextSegment,
    movement: nextMovement,
  };
  if (nextSide) updated.side = nextSide;
  else delete updated.side;
  return { fm: put(fm, cur.map((m, i) => (i === idx ? updated : m))) };
}

/** Sets or clears overall post-session pain 0–10 (`fm.postVrs`). */
export function setPostVrs(fm: FmModuleV1 | undefined, v: number | null): FmModuleV1 {
  const { postVrs: _old, ...rest } = fm ?? { version: '1.0' as const };
  void _old;
  return v == null ? rest : { ...rest, postVrs: clamp(v) };
}

/** Sets or clears the outcome since last FM treatment (`fm.sinceLast`). */
export function setSinceLast(fm: FmModuleV1 | undefined, v: FmOutcome | null): FmModuleV1 {
  const { sinceLast: _old, ...rest } = fm ?? { version: '1.0' as const };
  void _old;
  return v == null ? rest : { ...rest, sinceLast: v };
}

/**
 * Re-check's Response on a session note is the note's own `sessionResponse` (Eased / Unchanged / Aggravated), never a
 * second copy: Better ↔ eased, Same ↔ unchanged, Worse ↔ aggravated. An assessment keeps `treatment.session.response`.
 */
export const RESPONSE_TO_SESSION: Readonly<Record<Response3, SessionResponse>> = {
  Better: 'eased',
  Same: 'unchanged',
  Worse: 'aggravated',
};
export const responseFromSession = (r: SessionResponse | null | undefined): Response3 | undefined =>
  r === 'eased' ? 'Better' : r === 'unchanged' ? 'Same' : r === 'aggravated' ? 'Worse' : undefined;

/** The pain score Re-check's "Overall pain after" is read against; no `date` means it was recorded today. */
export interface PainReference {
  value: number;
  date?: string;
}

/** Today's pain when recorded, else the last one recorded earlier in the episode (with its date), else nothing. */
export function painReference(
  today: number | null | undefined,
  last?: { value: number; date: string },
): PainReference | undefined {
  if (typeof today === 'number') return { value: today };
  return last ? { value: last.value, date: last.date } : undefined;
}

/** Quick-pick within-session symptom tests offered on Card 6 when an Int row is present. */
export const FM_SYMPTOM_TEST_QUICK_PICKS = [
  'Abdominal pressure',
  'Swallowing',
  'Bending forward',
] as const;

const TESTABLE_TRIGGERS = new Set<string>(
  NON_MECHANICAL_TRIGGER_OPTIONS.filter((o) => o.testable).map((o) => o.label),
);

/**
 * 1-tap Card 6 symptom-test suggestions: Core non-mechanical triggers marked `testable`,
 * followed by quick picks (Abdominal pressure, Swallowing, Bending forward), deduped against stored rows.
 */
export function symptomTestSuggestions(
  p: Pick<AssessmentPayloadV14, 'chiefComplaint' | 'modules'>,
): string[] {
  const seen = new Set(
    (readFm(p)?.symptomTests ?? []).map((s) => s.label.trim().toLowerCase()),
  );
  const out: string[] = [];
  const push = (label: string) => {
    const clean = label.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };
  for (const trig of p.chiefComplaint.painProfile?.aggravatingNonMechanical ?? []) {
    if (TESTABLE_TRIGGERS.has(trig)) push(trig);
  }
  for (const pick of FM_SYMPTOM_TEST_QUICK_PICKS) push(pick);
  return out;
}

function putSymptomTests(fm: FmModuleV1 | undefined, list: FmSymptomTest[]): FmModuleV1 {
  const { symptomTests: _old, ...rest } = fm ?? { version: '1.0' as const };
  void _old;
  return list.length ? { ...rest, symptomTests: list } : rest;
}

export function addSymptomTest(fm: FmModuleV1 | undefined, label: string): FmModuleV1 {
  const clean = label.trim();
  if (!clean) return fm ?? { version: '1.0' };
  const cur = fm?.symptomTests ?? [];
  if (cur.some((s) => s.label.trim().toLowerCase() === clean.toLowerCase())) {
    return fm ?? { version: '1.0' };
  }
  return putSymptomTests(fm, [...cur, { label: clean }]);
}

export function setSymptomTest(
  fm: FmModuleV1 | undefined,
  label: string,
  patch: { pre?: number | null; post?: number | null },
): FmModuleV1 {
  const key = label.trim().toLowerCase();
  const cur = fm?.symptomTests ?? [];
  const next = cur.map((s) => {
    if (s.label.trim().toLowerCase() !== key) return s;
    const out: FmSymptomTest = { ...s };
    if ('pre' in patch) {
      if (patch.pre == null) delete out.pre;
      else out.pre = clamp(patch.pre);
    }
    if ('post' in patch) {
      if (patch.post == null) delete out.post;
      else out.post = clamp(patch.post);
    }
    return out;
  });
  return putSymptomTests(fm, next);
}

export function removeSymptomTest(fm: FmModuleV1 | undefined, label: string): FmModuleV1 {
  const key = label.trim().toLowerCase();
  return putSymptomTests(
    fm,
    (fm?.symptomTests ?? []).filter((s) => s.label.trim().toLowerCase() !== key),
  );
}

export const symptomTestChange = (s: { pre?: number; post?: number }): number | undefined =>
  s.pre !== undefined && s.post !== undefined ? s.post - s.pre : undefined;

/** Summary counts for Card 6 Palpatory re-check (no new stored data — reads existing `cell.post`). */
export function palpationRecheckSummary(treated: readonly FmCell[]): {
  total: number;
  regraded: number;
  eased: number;
} {
  let regraded = 0;
  let eased = 0;
  for (const c of treated) {
    if (!c.post) continue;
    regraded += 1;
    if (c.grade && gradeRank(c.post) < gradeRank(c.grade)) eased += 1;
  }
  return { total: treated.length, regraded, eased };
}
