/**
 * Complaint areas (owner, 2026-12-02; plan: complaint-areas-implementation-plan.md rev 2).
 *
 * The therapist picks a body group, then the exact area(s) of a complaint. Each area is tied to one Stecco
 * segment, so the sentence, body chart, Objective and (later) the FM segmental assessment all use the same site.
 * The 10 exam regions (`RegionKey`) stay as they are: an area derives its region, and the region still keys the
 * exam suggestions. Pure functions only; no DOM.
 *
 * Rules:
 * - One complaint = a connected run of neighbouring segments, at most 3 distinct segments (areas sharing a
 *   segment count once; radiation destinations count toward the 3 but need not be connected).
 * - Radiating pain: destinations are where it is felt, reached along the body from the main area, never from
 *   one limb into the other. They never open an exam.
 */
import type { ComplaintAreaKey, RegionKey, Side } from './payload';
import { COMPLAINT_AREA_KEYS } from './payload';

export type StecSegment =
  | 'CP' | 'CL' | 'TH' | 'LU' | 'PV'
  | 'SC' | 'HU' | 'CU' | 'CA' | 'DI'
  | 'CX' | 'GE' | 'TA' | 'PE';

export type ComplaintAreaGroup = 'head' | 'trunk' | 'ul' | 'll';

export const COMPLAINT_AREA_GROUPS: readonly { key: ComplaintAreaGroup; label: string }[] = [
  { key: 'head', label: 'Head & neck' },
  { key: 'trunk', label: 'Spine & trunk' },
  { key: 'ul', label: 'Upper limb' },
  { key: 'll', label: 'Lower limb' },
];

export interface ComplaintAreaDef {
  readonly key: ComplaintAreaKey;
  readonly label: string;
  /** Inside a sentence: "right buttock pain". */
  readonly prose: string;
  /** As a radiation destination: "radiating to the buttock". */
  readonly to: string;
  /** Destination on both sides: "radiating to both buttocks". */
  readonly both: string;
  readonly segment: StecSegment;
  /** The exam region it opens; `null` = no exam set (abdomen). */
  readonly region: RegionKey | null;
  readonly group: ComplaintAreaGroup;
}

const A = (
  key: ComplaintAreaKey, label: string, prose: string, to: string, both: string,
  segment: StecSegment, region: RegionKey | null, group: ComplaintAreaGroup,
): ComplaintAreaDef => ({ key, label, prose, to, both, segment, region, group });

/** In body order (head to foot, trunk before limbs); this order also breaks ties when listing. */
export const COMPLAINT_AREAS: Readonly<Record<ComplaintAreaKey, ComplaintAreaDef>> = {
  head: A('head', 'Head', 'head', 'the head', 'the head', 'CP', 'Head / Face', 'head'),
  face: A('face', 'Face / jaw', 'face and jaw', 'the face', 'both sides of the face', 'CP', 'Head / Face', 'head'),
  neck: A('neck', 'Neck', 'neck', 'the neck', 'the neck', 'CL', 'Cervical Spine', 'head'),
  chest: A('chest', 'Chest wall', 'chest wall', 'the chest wall', 'both sides of the chest wall', 'TH', 'Thoracic Spine', 'trunk'),
  upperBack: A('upperBack', 'Upper back', 'upper back', 'the upper back', 'the upper back', 'TH', 'Thoracic Spine', 'trunk'),
  abdomen: A('abdomen', 'Abdomen', 'abdominal', 'the abdomen', 'the abdomen', 'LU', null, 'trunk'),
  lowBack: A('lowBack', 'Low back', 'low back', 'the low back', 'the low back', 'LU', 'Lumbar Spine', 'trunk'),
  pelvis: A('pelvis', 'Pelvis', 'pelvic', 'the pelvis', 'the pelvis', 'PV', 'Hip', 'trunk'),
  sij: A('sij', 'SIJ', 'SIJ', 'the SIJ', 'both SIJs', 'PV', 'Hip', 'trunk'),
  scapula: A('scapula', 'Scapula', 'periscapular', 'the scapular region', 'both scapular regions', 'SC', 'Shoulder', 'ul'),
  shoulder: A('shoulder', 'Shoulder', 'shoulder', 'the shoulder', 'both shoulders', 'HU', 'Shoulder', 'ul'),
  upperArm: A('upperArm', 'Upper arm', 'upper arm', 'the upper arm', 'both upper arms', 'HU', 'Shoulder', 'ul'),
  elbow: A('elbow', 'Elbow', 'elbow', 'the elbow', 'both elbows', 'CU', 'Elbow', 'ul'),
  forearm: A('forearm', 'Forearm', 'forearm', 'the forearm', 'both forearms', 'CU', 'Elbow', 'ul'),
  wrist: A('wrist', 'Wrist', 'wrist', 'the wrist', 'both wrists', 'CA', 'Wrist / Hand', 'ul'),
  hand: A('hand', 'Hand / fingers', 'hand', 'the hand', 'both hands', 'DI', 'Wrist / Hand', 'ul'),
  hip: A('hip', 'Hip', 'hip', 'the hip', 'both hips', 'CX', 'Hip', 'll'),
  groin: A('groin', 'Groin', 'groin', 'the groin', 'both groins', 'CX', 'Hip', 'll'),
  buttock: A('buttock', 'Buttock', 'buttock', 'the buttock', 'both buttocks', 'CX', 'Hip', 'll'),
  thigh: A('thigh', 'Thigh', 'thigh', 'the thigh', 'both thighs', 'CX', 'Hip', 'll'),
  knee: A('knee', 'Knee', 'knee', 'the knee', 'both knees', 'GE', 'Knee', 'll'),
  lowerLeg: A('lowerLeg', 'Lower leg', 'lower leg', 'the lower leg', 'both lower legs', 'TA', 'Ankle / Foot', 'll'),
  ankle: A('ankle', 'Ankle', 'ankle', 'the ankle', 'both ankles', 'TA', 'Ankle / Foot', 'll'),
  foot: A('foot', 'Foot', 'foot', 'the foot', 'both feet', 'PE', 'Ankle / Foot', 'll'),
  heel: A('heel', 'Heel', 'heel', 'the heel', 'both heels', 'PE', 'Ankle / Foot', 'll'),
};

/** Midline segments: painted once, no side. */
export const MIDLINE_SEGMENTS: ReadonlySet<StecSegment> = new Set(['CP', 'CL', 'TH', 'LU', 'PV']);

/** The one segment graph every rule uses (neighbouring Stecco segments). */
const EDGES: readonly (readonly [StecSegment, StecSegment])[] = [
  ['CP', 'CL'], ['CL', 'TH'], ['CL', 'SC'], ['CL', 'HU'], ['TH', 'SC'], ['TH', 'HU'], ['TH', 'LU'],
  ['LU', 'PV'], ['LU', 'CX'], ['PV', 'CX'], ['SC', 'HU'], ['HU', 'CU'], ['CU', 'CA'], ['CA', 'DI'],
  ['CX', 'GE'], ['GE', 'TA'], ['TA', 'PE'],
];
const ADJ: ReadonlyMap<StecSegment, readonly StecSegment[]> = (() => {
  const m = new Map<StecSegment, StecSegment[]>();
  for (const [a, b] of EDGES) {
    m.set(a, [...(m.get(a) ?? []), b]);
    m.set(b, [...(m.get(b) ?? []), a]);
  }
  return m;
})();

export const MAX_COMPLAINT_SEGMENTS = 3;

/** The segments next to `seg` on the one segment graph (FM grid suggestions use it too). */
export const segmentNeighbours = (seg: StecSegment): readonly StecSegment[] => ADJ.get(seg) ?? [];

export function isComplaintAreaKey(x: unknown): x is ComplaintAreaKey {
  return typeof x === 'string' && (COMPLAINT_AREA_KEYS as readonly string[]).includes(x);
}

/** Valid area keys only, first occurrence wins (stored data may hold anything). */
export function cleanAreas(areas: readonly unknown[] | undefined): ComplaintAreaKey[] {
  const out: ComplaintAreaKey[] = [];
  for (const a of areas ?? []) if (isComplaintAreaKey(a) && !out.includes(a)) out.push(a);
  return out;
}

/** Distinct segments of the given areas, in first-seen order. */
export function segmentsOf(areas: readonly ComplaintAreaKey[]): StecSegment[] {
  const out: StecSegment[] = [];
  for (const a of areas) {
    const s = COMPLAINT_AREAS[a].segment;
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

function isConnected(segs: readonly StecSegment[]): boolean {
  if (segs.length <= 1) return true;
  const want = new Set(segs);
  const seen = new Set<StecSegment>([segs[0]]);
  const queue = [segs[0]];
  while (queue.length) {
    const s = queue.shift() as StecSegment;
    for (const n of ADJ.get(s) ?? []) {
      if (want.has(n) && !seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return seen.size === want.size;
}

/** Graph distance between two segments (number of steps). */
function distance(from: StecSegment, to: StecSegment): number {
  if (from === to) return 0;
  const dist = new Map<StecSegment, number>([[from, 0]]);
  const queue = [from];
  while (queue.length) {
    const s = queue.shift() as StecSegment;
    for (const n of ADJ.get(s) ?? []) {
      if (!dist.has(n)) {
        dist.set(n, (dist.get(s) ?? 0) + 1);
        if (n === to) return dist.get(n) as number;
        queue.push(n);
      }
    }
  }
  return Number.POSITIVE_INFINITY;
}

export type AddAreaCheck = { ok: true } | { ok: false; why: 'cap' | 'chain' };

/** Can `candidate` join a complaint that already has `areas` (and `radiatesTo`)? */
export function canAddArea(
  areas: readonly ComplaintAreaKey[],
  radiatesTo: readonly ComplaintAreaKey[],
  candidate: ComplaintAreaKey,
): AddAreaCheck {
  if (areas.includes(candidate) || areas.length === 0) return { ok: true };
  const next = [...areas, candidate];
  const all = segmentsOf([...next, ...radiatesTo.filter((r) => !next.includes(r))]);
  if (all.length > MAX_COMPLAINT_SEGMENTS) return { ok: false, why: 'cap' };
  if (!isConnected(segmentsOf(next))) return { ok: false, why: 'chain' };
  return { ok: true };
}

export type RemoveAreaCheck = { ok: true } | { ok: false; bridge: ComplaintAreaKey };

/** Removing an area that joins the others (e.g. Neck between Head and Shoulder) would split the complaint. */
export function canRemoveArea(areas: readonly ComplaintAreaKey[], k: ComplaintAreaKey): RemoveAreaCheck {
  const rest = areas.filter((a) => a !== k);
  return isConnected(segmentsOf(rest)) ? { ok: true } : { ok: false, bridge: k };
}

/** Segments a radiating complaint can reach from its main segment: along the spine into the limb it joins, or
 *  along a limb; never from one limb into the other. */
const RADIATE_REACH: Readonly<Record<StecSegment, readonly StecSegment[]>> = {
  CP: ['CP', 'CL'],
  CL: ['CL', 'CP', 'TH', 'SC', 'HU', 'CU', 'CA', 'DI'],
  TH: ['TH', 'CL', 'SC', 'HU', 'CU', 'CA', 'DI'],
  LU: ['LU', 'PV', 'CX', 'GE', 'TA', 'PE'],
  PV: ['PV', 'LU', 'CX', 'GE', 'TA', 'PE'],
  SC: ['SC', 'CL', 'TH', 'HU', 'CU', 'CA', 'DI'],
  HU: ['HU', 'SC', 'CL', 'CU', 'CA', 'DI'],
  CU: ['CU', 'HU', 'CA', 'DI'],
  CA: ['CA', 'CU', 'DI'],
  DI: ['DI', 'CA'],
  CX: ['CX', 'PV', 'LU', 'GE', 'TA', 'PE'],
  GE: ['GE', 'CX', 'TA', 'PE'],
  TA: ['TA', 'GE', 'PE'],
  PE: ['PE', 'TA'],
};

/** Where pain from `main` can radiate to, nearest first (limb before trunk at the same distance; for a trunk
 *  main area, the other areas of its own segment come last). `chosen` areas are left out. */
export function radiationDestinations(
  main: ComplaintAreaKey,
  chosen: readonly ComplaintAreaKey[] = [],
): ComplaintAreaKey[] {
  const m = COMPLAINT_AREAS[main].segment;
  const reach = RADIATE_REACH[m];
  const axialMain = MIDLINE_SEGMENTS.has(m);
  const order = COMPLAINT_AREA_KEYS as readonly ComplaintAreaKey[];
  return order
    .filter((k) => k !== main && !chosen.includes(k) && reach.includes(COMPLAINT_AREAS[k].segment))
    .map((k) => {
      const s = COMPLAINT_AREAS[k].segment;
      let d = distance(m, s);
      if (d === 0 && axialMain) d = 99;
      const axial = MIDLINE_SEGMENTS.has(s) ? 1 : 0;
      return { k, key: d * 10 + axial, i: order.indexOf(k) };
    })
    .sort((x, y) => x.key - y.key || x.i - y.i)
    .map((x) => x.k);
}

/** Segments the pain passes through on its way from the complaint's areas to `dest` (shortest route within the
 *  main area's reach), not counting the complaint's own segments or the destination's. Shaded on the chart. */
export function radiationPath(areas: readonly ComplaintAreaKey[], dest: ComplaintAreaKey): StecSegment[] {
  if (!areas.length) return [];
  const reach = new Set(RADIATE_REACH[COMPLAINT_AREAS[areas[0]].segment]);
  const own = segmentsOf(areas);
  const target = COMPLAINT_AREAS[dest].segment;
  if (own.includes(target)) return [];
  const prev = new Map<StecSegment, StecSegment | null>(own.map((s) => [s, null]));
  const queue = [...own];
  while (queue.length) {
    const s = queue.shift() as StecSegment;
    if (s === target) break;
    for (const n of ADJ.get(s) ?? []) {
      if (!prev.has(n) && reach.has(n)) {
        prev.set(n, s);
        queue.push(n);
      }
    }
  }
  if (!prev.has(target)) return [];
  const path: StecSegment[] = [];
  for (let s = prev.get(target) ?? null; s && !own.includes(s); s = prev.get(s) ?? null) path.unshift(s);
  return path;
}

/** A trunk complaint radiating into a limb needs its own side when the complaint side is Central or unset. */
export function needsRadiationSide(c: {
  complaintAreas?: readonly string[];
  radiatesTo?: readonly string[];
  side?: Side | string;
}): boolean {
  const areas = cleanAreas(c.complaintAreas);
  if (!areas.length) return false;
  if (!MIDLINE_SEGMENTS.has(COMPLAINT_AREAS[areas[0]].segment)) return false;
  if (c.side && c.side !== 'Central' && c.side !== 'N/A') return false;
  return cleanAreas(c.radiatesTo).some((k) => !MIDLINE_SEGMENTS.has(COMPLAINT_AREAS[k].segment));
}

/** The exam region of the main area ('' for abdomen or none). */
export function derivePrimaryRegion(areas: readonly unknown[] | undefined): RegionKey | '' {
  const a = cleanAreas(areas);
  return a.length ? (COMPLAINT_AREAS[a[0]].region ?? '') : '';
}

/** Exam regions the complaint's own areas open, main first (never the radiation destinations). */
export function regionsForAreas(areas: readonly unknown[] | undefined): RegionKey[] {
  const out: RegionKey[] = [];
  for (const a of cleanAreas(areas)) {
    const r = COMPLAINT_AREAS[a].region;
    if (r && !out.includes(r)) out.push(r);
  }
  return out;
}

/** "Also assess" neighbours per area (physio-approved, 2026-12-01/02). */
export const AREA_NEIGHBOURS: Readonly<Record<ComplaintAreaKey, readonly ComplaintAreaKey[]>> = {
  head: ['face', 'neck'],
  face: ['head', 'neck'],
  neck: ['head', 'upperBack', 'shoulder', 'scapula'],
  chest: ['upperBack', 'shoulder', 'abdomen'],
  upperBack: ['neck', 'lowBack', 'scapula', 'shoulder'],
  abdomen: ['lowBack', 'chest', 'pelvis'],
  lowBack: ['upperBack', 'sij', 'buttock', 'hip'],
  pelvis: ['lowBack', 'sij', 'hip'],
  sij: ['lowBack', 'buttock', 'hip'],
  scapula: ['neck', 'upperBack', 'shoulder'],
  shoulder: ['scapula', 'elbow', 'neck'],
  upperArm: ['shoulder', 'elbow'],
  elbow: ['shoulder', 'forearm', 'wrist'],
  forearm: ['elbow', 'wrist'],
  wrist: ['forearm', 'hand'],
  hand: ['wrist'],
  hip: ['lowBack', 'sij', 'knee'],
  groin: ['hip', 'pelvis', 'thigh'],
  buttock: ['lowBack', 'sij', 'hip'],
  thigh: ['hip', 'knee'],
  knee: ['hip', 'lowerLeg', 'ankle'],
  lowerLeg: ['knee', 'ankle'],
  ankle: ['lowerLeg', 'foot', 'heel'],
  foot: ['ankle', 'heel'],
  heel: ['ankle', 'foot'],
};

/** Neighbouring exam regions for the complaint's areas, minus regions already open (an Ankle complaint does
 *  not suggest Foot: both open the Ankle / Foot exam). When an area's own neighbours add no new region, the
 *  next ring out is used (Ankle → lower leg → Knee), so a joint above / below is still offered. */
export function neighbourRegions(
  areas: readonly unknown[] | undefined,
  open: readonly string[] = [],
): RegionKey[] {
  const own = cleanAreas(areas);
  const skip = new Set<string>([...open, ...regionsForAreas(own)]);
  const out: RegionKey[] = [];
  const take = (ring: readonly ComplaintAreaKey[]): number => {
    let added = 0;
    for (const n of ring) {
      const r = COMPLAINT_AREAS[n].region;
      if (r && !skip.has(r) && !out.includes(r)) {
        out.push(r);
        added++;
      }
    }
    return added;
  };
  for (const a of own) {
    const ring1 = AREA_NEIGHBOURS[a];
    const before = out.length;
    take(ring1);
    if (out.length === before) {
      const ring2 = ring1.flatMap((n) => AREA_NEIGHBOURS[n]).filter((n) => n !== a && !ring1.includes(n));
      take(ring2);
    }
  }
  return out;
}

export interface FmSeedRow {
  segment: StecSegment;
  /** '' for a midline segment. */
  side: 'Left' | 'Right' | 'Bilateral' | '';
  role: 'SiPa' | 'PaConc';
  main?: boolean;
  radiates?: boolean;
  /** The secondary complaint's id for a PaConc row, so two concurrent complaints on the same segment stay distinct. */
  complaintId?: string;
}

function fmSide(seg: StecSegment, side: string | undefined): FmSeedRow['side'] {
  if (MIDLINE_SEGMENTS.has(seg)) return '';
  return side === 'Left' || side === 'Right' || side === 'Bilateral' ? side : '';
}

interface ComplaintLike {
  id?: string;
  complaintAreas?: readonly unknown[];
  radiatesTo?: readonly unknown[];
  radiationSide?: string;
  side?: string;
}

/** FM Segmental assessment seed (owner, 2026-12-02): every primary-complaint segment is SiPa (main first,
 *  radiation destinations too), every secondary-complaint segment is PaConc. One row per segment and side
 *  (and per secondary complaint id for PaConc). */
export function fmSegmentsForComplaint(
  primary: ComplaintLike & { primaryComplaint?: readonly string[] },
  secondaries: readonly ComplaintLike[] = [],
): FmSeedRow[] {
  const rows: FmSeedRow[] = [];
  const seen = new Set<string>();
  const add = (row: FmSeedRow) => {
    const id = row.role === 'PaConc' ? `${row.segment}|${row.side}|${row.complaintId ?? ''}` : `${row.segment}|${row.side}`;
    if (seen.has(id)) return;
    seen.add(id);
    rows.push(row);
  };
  const pAreas = cleanAreas(primary.complaintAreas);
  pAreas.forEach((a, i) => {
    const seg = COMPLAINT_AREAS[a].segment;
    add({ segment: seg, side: fmSide(seg, primary.side), role: 'SiPa', ...(i === 0 ? { main: true } : {}) });
  });
  if ((primary.primaryComplaint ?? []).includes('Radiating pain')) {
    const radSide = primary.radiationSide ?? primary.side;
    for (const a of cleanAreas(primary.radiatesTo)) {
      const seg = COMPLAINT_AREAS[a].segment;
      add({ segment: seg, side: fmSide(seg, radSide), role: 'SiPa', radiates: true });
    }
  }
  for (const s of secondaries) {
    for (const a of cleanAreas(s.complaintAreas)) {
      const seg = COMPLAINT_AREAS[a].segment;
      add({ segment: seg, side: fmSide(seg, s.side), role: 'PaConc', ...(s.id ? { complaintId: s.id } : {}) });
    }
  }
  return rows;
}

/** What a history row stores when an area is picked: the area, and the exam region derived from it. */
export function historyAreaFields(area: ComplaintAreaKey): { area: ComplaintAreaKey; region?: RegionKey } {
  const region = COMPLAINT_AREAS[area].region;
  return { area, ...(region ? { region } : {}) };
}
