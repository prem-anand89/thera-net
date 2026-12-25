/**
 * Located Observation / Palpation findings and the Posture row, as sentences (owner plan 2026-12-09).
 *
 * An entry without `where` or `other` is "legacy": it goes through the old code in `objective.ts` word for word.
 * Located entries are one per place, grouped by finding, worst grade first, then side, then catalog order.
 * Print says the side on every entry and shows grades; the fold has no grades, says a shared side once and caps a
 * finding at 3 places ("+N more"). Pure functions over the payload.
 */
import {
  LOCAL_DEFORMITY_BY_REGION,
  MUSCLES_BY_REGION,
  STRUCTURES_BY_REGION,
  extractPostureFindings,
  wastingOutsideComplaint,
} from '../objectiveFindings';
import type { AssessmentPayloadV14, FindingSide, ObjectiveV14, PostureV14 } from '../payload';
import { lowerFirst } from './secondary';

type ObsItem = NonNullable<ObjectiveV14['observation']>[number];
type PalpItem = NonNullable<ObjectiveV14['palpation']>[number];

/** True for an entry that carries a location or is a typed "Other…" finding. */
export function isLocatedItem(item: { where?: unknown; other?: unknown }): boolean {
  return Boolean(item.where || item.other);
}

export const REGION_SHORT: Readonly<Record<string, string>> = {
  'Head / Face': 'face',
  'Cervical Spine': 'neck',
  'Thoracic Spine': 'thoracic spine',
  'Lumbar Spine': 'lumbar spine',
  Shoulder: 'shoulder',
  Elbow: 'elbow',
  'Wrist / Hand': 'wrist',
  Hip: 'hip',
  Knee: 'knee',
  'Ankle / Foot': 'ankle',
};

/** Short names used in print and fold. */
const SITE_SHORT: Readonly<Record<string, string>> = {
  'thenar eminence': 'thenar',
  'hypothenar eminence': 'hypothenar',
};
/** The fold shortens further. */
const SITE_FOLD_SHORT: Readonly<Record<string, string>> = {
  ...SITE_SHORT,
  'anatomical snuffbox': 'snuffbox',
};
/** Names that already say what they are, so "deformity" is not added ("Popeye sign", not "Popeye sign deformity"). */
const NAMED_COMPLETE =
  /deformity|sign|contracture|nodes|drop|winging|limb|shift|hump|asymmetry|deviation|flare|excavatum|carinatum|alta|baja|clavicle|shoulder|tilt|gibbus|toes|bunionette|foot/i;

const DEFORMITY_WORD: Readonly<Record<string, string>> = {
  'dinner fork': 'dinner-fork',
  'swan neck': 'swan-neck',
};

type Cat =
  | 'effusion'
  | 'oedema'
  | 'bruising'
  | 'erythema'
  | 'discoloration'
  | 'scar'
  | 'deformity'
  | 'atrophy'
  | 'hypertrophy'
  | 'tenderness'
  | 'trigger'
  | 'spasm'
  | 'warmth'
  | 'crepitus'
  | 'texture'
  | 'generic'
  | 'other';

const OBS_ORDER: readonly Cat[] = [
  'effusion',
  'oedema',
  'bruising',
  'erythema',
  'discoloration',
  'scar',
  'deformity',
  'atrophy',
  'hypertrophy',
  'generic',
  'other',
];
const PALP_ORDER: readonly Cat[] = [
  'tenderness',
  'trigger',
  'spasm',
  'warmth',
  'crepitus',
  'texture',
  'generic',
  'other',
];

/** Findings whose `where.site` names a muscle or structure (listed as places). The rest are conditions of a place. */
const SITE_CATS: ReadonlySet<Cat> = new Set([
  'atrophy',
  'hypertrophy',
  'tenderness',
  'trigger',
  'spasm',
  'warmth',
  'crepitus',
]);
/** Findings that read "tender R …", "trigger points R …": the verb or noun the fold puts before the places. */
const SITE_LABEL: Readonly<Partial<Record<Cat, { print: string; fold: string }>>> = {
  atrophy: { print: 'Atrophy', fold: 'atrophy' },
  hypertrophy: { print: 'Hypertrophy', fold: 'hypertrophy' },
  tenderness: { print: 'Tenderness', fold: 'tender' },
  trigger: { print: 'Trigger points', fold: 'trigger points' },
  spasm: { print: 'Muscle spasm', fold: 'spasm' },
  warmth: { print: 'Warmth', fold: 'warmth' },
  crepitus: { print: 'Crepitus', fold: 'crepitus' },
};
const CONDITION_LABEL: Readonly<Partial<Record<Cat, string>>> = {
  effusion: 'effusion',
  oedema: 'oedema',
  bruising: 'bruising',
  erythema: 'erythema',
  discoloration: 'discoloration',
  scar: 'scar',
};

interface Entry {
  cat: Cat;
  finding: string;
  grade: string;
  severity?: string;
  side?: FindingSide;
  region?: string;
  site: string;
  digit?: string;
  degrees?: number;
  diffuse: boolean;
  idx: number;
}

function obsCat(item: ObsItem): Cat {
  if (item.other) return 'other';
  const low = item.finding.trim().toLowerCase();
  if (low === 'joint effusion' || low === 'effusion' || low === 'swelling / effusion') return 'effusion';
  if (low === 'muscle bulk' || low === 'muscle wasting' || low === 'wasting')
    return /hypertroph/i.test(item.grade ?? '') ? 'hypertrophy' : 'atrophy';
  if (low === 'pitting edema' || low === 'pitting oedema' || low === 'oedema' || low === 'edema') return 'oedema';
  if (low === 'bruising') return 'bruising';
  if (low === 'erythema') return 'erythema';
  if (low === 'discoloration') return 'discoloration';
  if (low === 'scarring' || low === 'scar mobility') return 'scar';
  if (low === 'deformity') return 'deformity';
  return 'generic';
}

function palpCat(item: PalpItem): Cat {
  if (item.other) return 'other';
  const low = item.finding.trim().toLowerCase();
  if (low === 'tenderness') return 'tenderness';
  if (low === 'trigger points') return 'trigger';
  if (low === 'muscle spasm' || low === 'spasm') return 'spasm';
  if (low === 'warmth') return 'warmth';
  if (low === 'crepitus') return 'crepitus';
  if (low === 'thickened' || low === 'fibrotic' || low === 'oedematous') return 'texture';
  return 'generic';
}

function toEntries(
  items: readonly (ObsItem | PalpItem)[] | undefined,
  catOf: (i: never) => Cat
): Entry[] {
  const out: Entry[] = [];
  (items ?? []).forEach((item, idx) => {
    if (!isLocatedItem(item)) return;
    const finding = item.finding.trim();
    if (!finding) return;
    const cat = (catOf as (i: ObsItem | PalpItem) => Cat)(item);
    out.push({
      cat,
      finding,
      grade: item.grade?.trim() ?? '',
      severity: (item as PalpItem).severity,
      side: item.where?.side,
      region: item.where?.region,
      site: item.where?.site?.trim() ?? '',
      digit: item.where?.digit?.trim() ?? '',
      degrees: item.where?.degrees,
      diffuse: cat === 'tenderness' && /^diffuse$/i.test(item.grade?.trim() ?? ''),
      idx,
    });
  });
  // The same finding at the same site, once with a side and once without, is one finding: the sided one says it.
  const same = (a: Entry, b: Entry) =>
    a.cat === b.cat && a.finding === b.finding && a.grade === b.grade && a.severity === b.severity && a.region === b.region &&
    a.site.toLowerCase() === b.site.toLowerCase() && a.digit === b.digit && a.degrees === b.degrees;
  return out.filter((e) => e.side || !e.site || !out.some((o) => o.side && same(o, e)));
}

const GRADE_ORDER: readonly string[] = [
  // worst first
  'marked atrophy',
  'mild atrophy',
  'hypertrophy',
  'severe',
  'moderate',
  'mild',
  '4+',
  '3+',
  '2+',
  '1+',
  'iv',
  'iii',
  'ii',
  'i',
];
function gradeRank(e: Entry): number {
  const g = (e.cat === 'tenderness' ? (e.severity ?? '') : e.grade).toLowerCase();
  const i = GRADE_ORDER.indexOf(g);
  return i === -1 ? GRADE_ORDER.length : i;
}
const SIDE_RANK: Readonly<Record<string, number>> = { R: 0, L: 1, Both: 2 };

function catalogIndex(e: Entry): number {
  if (!e.region || !e.site) return 999;
  const list =
    e.cat === 'deformity'
      ? LOCAL_DEFORMITY_BY_REGION[e.region]
      : e.cat === 'atrophy' || e.cat === 'hypertrophy' || e.cat === 'trigger' || e.cat === 'spasm'
        ? MUSCLES_BY_REGION[e.region]
        : STRUCTURES_BY_REGION[e.region];
  const i = (list ?? []).findIndex((s) => s.toLowerCase() === e.site.toLowerCase());
  return i === -1 ? 999 : i;
}

function compare(a: Entry, b: Entry): number {
  return (
    gradeRank(a) - gradeRank(b) ||
    (SIDE_RANK[a.side ?? ''] ?? 3) - (SIDE_RANK[b.side ?? ''] ?? 3) ||
    catalogIndex(a) - catalogIndex(b) ||
    a.idx - b.idx
  );
}

const sidePrefix = (side: FindingSide | undefined): string =>
  side === 'Both' ? 'bilateral ' : side ? `${side} ` : '';
const regionWord = (e: Entry): string => (e.region ? (REGION_SHORT[e.region] ?? e.region.toLowerCase()) : '');

function siteName(e: Entry, shortMap: Readonly<Record<string, string>>): string {
  if (!e.site) return regionWord(e);
  return shortMap[e.site.toLowerCase()] ?? e.site;
}
const deformityName = (e: Entry): string => {
  const site = e.site || e.finding;
  const word = DEFORMITY_WORD[site.toLowerCase()] ?? site;
  return NAMED_COMPLETE.test(word) ? word : `${word} deformity`;
};
const upperFirst = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const place = (e: Entry, shortMap: Readonly<Record<string, string>>): string =>
  `${sidePrefix(e.side)}${siteName(e, shortMap)}`.trim();

function byCat(entries: Entry[], order: readonly Cat[]): [Cat, Entry[]][] {
  return order
    .map((c) => [c, entries.filter((e) => e.cat === c).sort(compare)] as [Cat, Entry[]])
    .filter(([, list]) => list.length > 0);
}

/** Print: a deformity is its own finding per site; other findings share one heading. */
function printGroups(cat: Cat, list: Entry[]): string[] {
  if (cat === 'other') return list.map((e) => `${sidePrefix(e.side)}${e.finding}`.trim());
  if (cat === 'deformity') {
    const sites: string[] = [];
    for (const e of list) if (!sites.includes(deformityName(e).toLowerCase())) sites.push(deformityName(e).toLowerCase());
    return sites.map((s) => {
      const group = list.filter((e) => deformityName(e).toLowerCase() === s);
      const places = group
        .map((e) =>
          `${sidePrefix(e.side)}${e.digit ? e.digit.toLowerCase() : regionWord(e)}${e.degrees ? ` ${e.degrees}°` : ''}${e.grade ? ` (${e.grade.toLowerCase()})` : ''}`.trim()
        )
        .filter(Boolean);
      return `${upperFirst(s)}${places.length ? ` ${places.join(', ')}` : ''}`;
    });
  }
  if (cat === 'atrophy' || cat === 'hypertrophy') {
    // Grouped by grade, worst first: "Atrophy: R thenar (marked); R deltoid, R upper trapezius (mild)".
    const groups: { qual: string; places: string[] }[] = [];
    for (const e of list) {
      const qual = cat === 'atrophy' ? e.grade.replace(/\s*atrophy\s*$/i, '').toLowerCase() : '';
      let g = groups.find((x) => x.qual === qual);
      if (!g) groups.push((g = { qual, places: [] }));
      const p = place(e, SITE_SHORT);
      if (!g.places.includes(p)) g.places.push(p);
    }
    const label = SITE_LABEL[cat]!.print;
    return [
      `${label}: ${groups.map((g) => `${g.places.join(', ')}${g.qual ? ` (${g.qual})` : ''}`).join('; ')}`,
    ];
  }
  if (cat === 'tenderness' || cat === 'trigger' || cat === 'spasm' || cat === 'warmth' || cat === 'crepitus') {
    const diffuse = list.filter((e) => e.diffuse);
    const sited = list.filter((e) => !e.diffuse);
    const out: string[] = diffuse.map((e) => `Diffuse tenderness${place(e, SITE_SHORT) ? ` ${place(e, SITE_SHORT)}` : ''}`);
    if (sited.length) {
      const items = sited.map(
        (e) => `${place(e, SITE_SHORT)}${e.severity ? ` (grade ${e.severity})` : ''}`
      );
      out.push(`${SITE_LABEL[cat]!.print}: ${items.join(', ')}`);
    }
    return out;
  }
  // Conditions and generic findings: "Effusion R wrist (mild)"; several places "Effusion: R wrist (mild), L knee".
  const label = CONDITION_LABEL[cat] ? upperFirst(CONDITION_LABEL[cat]!) : upperFirst(list[0].finding);
  const items = list.map((e) => ({
    place: `${sidePrefix(e.side)}${e.site || regionWord(e)}`.trim(),
    grade: e.grade ? e.grade.toLowerCase() : '',
  }));
  if (items.length === 1)
    return [`${label}${items[0].place ? ` ${items[0].place}` : ''}${items[0].grade ? ` (${items[0].grade})` : ''}`];
  return [`${label}: ${items.map((i) => `${i.place}${i.grade ? ` (${i.grade})` : ''}`.trim()).join(', ')}`];
}

/** Fold list of places for one finding: shared side said once, at most 3 places then "+N more". */
function foldPlaces(list: Entry[]): string {
  const names: { side?: FindingSide; name: string }[] = [];
  for (const e of list) {
    const name = siteName(e, SITE_FOLD_SHORT);
    if (!names.some((n) => n.side === e.side && n.name === name)) names.push({ side: e.side, name });
  }
  const sharedSide = names.every((n) => n.side === names[0].side) ? names[0].side : undefined;
  const shown = names.slice(0, 3).map((n) => (sharedSide ? n.name : `${sidePrefix(n.side)}${n.name}`.trim()));
  const body = shown.join(', ');
  const more = names.length > 3 ? `, +${names.length - 3} more` : '';
  return `${sharedSide ? sidePrefix(sharedSide) : ''}${body}${more}`;
}

function foldItems(entries: Entry[], order: readonly Cat[]): string[] {
  const out: string[] = [];
  // Conditions of a place are grouped by place: "R wrist effusion, erythema, dinner-fork deformity".
  const cond = byCat(
    entries.filter((e) => e.cat !== 'other' && (e.diffuse || !SITE_CATS.has(e.cat))),
    order
  );
  const placeGroups: { key: string; head: string; labels: string[] }[] = [];
  for (const [cat, list] of cond) {
    for (const e of list) {
      const label = e.diffuse
        ? 'diffuse tenderness'
        : cat === 'deformity'
          ? deformityName(e).toLowerCase()
          : (CONDITION_LABEL[cat] ?? lowerFirst(e.finding));
      const head = `${sidePrefix(e.side)}${regionWord(e)}`.trim();
      const key = `${e.side ?? ''}|${e.region ?? ''}`;
      let g = placeGroups.find((x) => x.key === key);
      if (!g) placeGroups.push((g = { key, head, labels: [] }));
      if (!g.labels.includes(label)) g.labels.push(label);
    }
  }
  for (const g of placeGroups) out.push(`${g.head ? `${g.head} ` : ''}${g.labels.join(', ')}`);
  for (const [cat, list] of byCat(
    entries.filter((e) => SITE_CATS.has(e.cat) && !e.diffuse),
    order
  )) {
    out.push(`${SITE_LABEL[cat]!.fold} ${foldPlaces(list)}`);
  }
  const others = entries.filter((e) => e.cat === 'other');
  for (const e of others.sort(compare)) out.push(`${sidePrefix(e.side)}${e.finding}`.trim());
  return out;
}

const obsEntries = (obj: ObjectiveV14): Entry[] => toEntries(obj.observation, obsCat as never);
const palpEntries = (obj: ObjectiveV14): Entry[] => toEntries(obj.palpation, palpCat as never);

/** Located Observation entries as print sentences (no full stops): "Effusion R wrist (mild)". */
export function locatedObservationPrint(obj: ObjectiveV14): string[] {
  return byCat(obsEntries(obj), OBS_ORDER).flatMap(([cat, list]) => printGroups(cat, list));
}
/** Located Palpation entries as print sentences. */
export function locatedPalpationPrint(obj: ObjectiveV14): string[] {
  return byCat(palpEntries(obj), PALP_ORDER).flatMap(([cat, list]) => printGroups(cat, list));
}
/** Located Observation entries for the fold sentence: no grades, shared side said once, max 3 places per finding. */
export function locatedObservationFold(obj: ObjectiveV14): string[] {
  return foldItems(obsEntries(obj), OBS_ORDER);
}
export function locatedPalpationFold(obj: ObjectiveV14): string[] {
  return foldItems(palpEntries(obj), PALP_ORDER);
}

// ---------- Posture ----------

function postureFindingText(f: NonNullable<PostureV14['findings']>[number]): string {
  const base = `${f.item.trim()}${f.sub?.trim() ? ` (${f.sub.trim()})` : ''}`;
  return `${f.side ? sidePrefix(f.side) : ''}${f.other ? base : lowerFirst(base)}`.trim();
}

function cleanFindings(p: PostureV14 | undefined): NonNullable<PostureV14['findings']> {
  return (p?.findings ?? []).filter((f) => f.item?.trim());
}

const num = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n);
const fmt = (n: number): string => String(Math.round(n * 10) / 10);

function pair(v: { R?: number; L?: number } | undefined, unit: string, signed = false): string {
  if (!v) return '';
  const f = (n: number) => `${signed && n > 0 ? '+' : ''}${fmt(n)}${unit}`;
  const parts = [num(v.R) ? `R ${f(v.R)}` : '', num(v.L) ? `L ${f(v.L)}` : ''].filter(Boolean);
  return parts.join(', ');
}

function legLength(label: string, v: { R?: number; L?: number } | undefined): string {
  if (!v || !num(v.R) || !num(v.L)) {
    const one = pair(v, ' cm');
    return one ? `${label}: ${one}` : '';
  }
  const diff = Math.round((v.L - v.R) * 10) / 10;
  if (diff === 0) return `${label}: equal`;
  return `${label}: ${diff > 0 ? 'R' : 'L'} shorter by ${fmt(Math.abs(diff))} cm`;
}

/** True when the Posture row has something to say (a "Standing / Sitting" choice alone is not content). */
export function postureHasContent(p: PostureV14 | undefined): boolean {
  if (!p) return false;
  const m = p.measures ?? {};
  return Boolean(
    p.normal ||
      cleanFindings(p).length ||
      [m.legTrue, m.legApparent, m.fpi, m.navicularDrop, m.qAngle, m.scapularDistance].some(
        (v) => v && (num(v.R) || num(v.L))
      ) ||
      num(m.cva) ||
      m.legShortSide
  );
}

/** Print sentences (no full stops) for the Posture row. */
export function posturePrintSentences(p: PostureV14 | undefined): string[] {
  if (!p || !postureHasContent(p)) return [];
  const out: string[] = [];
  const findings = cleanFindings(p);
  const plain = findings.filter((f) => !f.other).map(postureFindingText);
  const typed = findings.filter((f) => f.other).map(postureFindingText);
  const listed = [plain.join(', '), ...typed].filter(Boolean).join('; ');
  const body = p.normal
    ? listed
      ? `within normal limits except ${listed}`
      : 'within normal limits'
    : listed;
  if (body) out.push(p.seen ? `${p.seen}: ${body}` : upperFirst(body));
  const m = p.measures ?? {};
  const measures = [
    pair(m.scapularDistance, ' cm') && `Scapular distance ${pair(m.scapularDistance, ' cm')}`,
    num(m.cva) && `CVA ${fmt(m.cva)}°`,
    pair(m.fpi, '', true) && `FPI ${pair(m.fpi, '', true)}`,
    pair(m.navicularDrop, ' mm') && `Navicular drop ${pair(m.navicularDrop, ' mm')}`,
    pair(m.qAngle, '°') && `Q-angle ${pair(m.qAngle, '°')}`,
  ].filter(Boolean);
  if (measures.length) out.push(measures.join('; '));
  const legs = [legLength('Leg length', m.legTrue), legLength('Apparent leg length', m.legApparent)].filter(
    Boolean
  );
  if (legs.length) out.push(legs.join('; '));
  else if (m.legShortSide) out.push(`Leg length: ${m.legShortSide} leg shorter`);
  return out;
}

/** Fold: the findings only (no measures, no typed text), "forward head, protracted shoulders, R shoulder elevated". */
export function postureFoldItems(p: PostureV14 | undefined): string[] {
  if (!p) return [];
  const plain = cleanFindings(p)
    .filter((f) => !f.other)
    .map(postureFindingText);
  if (plain.length) return plain;
  return p.normal ? ['within normal limits'] : [];
}

/** Posture findings for the Impression "Observed" line: only when the therapist marked them relevant. */
export function relevantPostureItems(p: PostureV14 | undefined): string[] {
  if (!p?.relevant) return [];
  return cleanFindings(p).map(postureFindingText);
}

/**
 * The Impression "Observed" line: old posture items from Observation (as before), posture marked relevant, wasting
 * outside the complaint region, then movement faults.
 */
export function impressionObservedLine(
  p: AssessmentPayloadV14,
  movementFaults: string
): string {
  const posture = [...extractPostureFindings(p.objective), ...relevantPostureItems(p.objective.posture)];
  const wasting = wastingOutsideComplaint(p);
  const wastingText = wasting.length
    ? `wasting outside complaint region (${foldPlaces(
        wasting.map((w, idx) => ({
          cat: 'atrophy' as Cat,
          finding: 'Muscle bulk',
          grade: '',
          side: w.side,
          region: w.region,
          site: w.site,
          diffuse: false,
          idx,
        }))
      )})`
    : '';
  return [posture.length ? posture.join(', ') : '', wastingText, movementFaults]
    .filter(Boolean)
    .join(' · ');
}
