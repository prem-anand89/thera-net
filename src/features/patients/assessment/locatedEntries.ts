// Observation & palpation findings that say where they are (owner plan 2026-12-09, Part 2). Pure helpers: what the
// chips offer, how entries are keyed (one per place), and how they group into tokens. The sentences live in
// `@/domain/assessment/sentences/located`; nothing here changes how old, unlocated entries read or print.
import type {
  FindingSide,
  FindingWhereV14,
  ObjectiveV14,
  RegionKey,
  Side,
} from '@/domain/assessment/payload';
import { REGION_SHORT } from '@/domain/assessment/sentences/located';
import { EDEMA_GRADES, EFFUSION_GRADES, PALP_TEXTURE_CHIPS, SCAR_MOBILITY_GRADES } from './objectiveCatalogs';

export type FindingList = 'observation' | 'palpation';
export type FindingKind =
  | 'effusion'
  | 'bulk'
  | 'edema'
  | 'skin'
  | 'scar'
  | 'deformity'
  | 'tender'
  | 'trigger'
  | 'spasm'
  | 'warmth'
  | 'crepitus'
  | 'texture';

export interface KindSpec {
  kind: FindingKind;
  list: FindingList;
  /** Chip text. */
  label: string;
  /** The chip's accessible name (the names the old pills used, so tests and screen readers keep finding them). */
  ariaLabel: string;
  siteKind: 'muscle' | 'structure' | 'deformity';
  /** True when an entry needs a muscle / structure; otherwise "Add without a site" is offered too. */
  siteRequired: boolean;
  grades?: readonly string[];
  gradeLabel?: string;
  /** Where the grade is stored. Tenderness keeps its I–IV in `severity`. */
  gradeField?: 'grade' | 'severity';
  defaultGrade?: string;
  /** Merged chips (Skin colour, Texture): the picked sub-choice is the stored finding name. */
  subs?: readonly string[];
  finding: string;
}

export const BULK_GRADES = ['Mild atrophy', 'Marked atrophy', 'Hypertrophy'] as const;
export const DEFORMITY_TYPES = ['Correctable', 'Fixed'] as const;
export const TENDER_SEVERITY = ['I', 'II', 'III', 'IV'] as const;
export const TENDER_SEVERITY_HINT: Readonly<Record<string, string>> = {
  I: 'Reports pain',
  II: 'Winces',
  III: 'Winces and withdraws',
  IV: 'Will not allow touch',
};

export const KIND_SPECS: readonly KindSpec[] = [
  { kind: 'effusion', list: 'observation', label: 'Effusion', ariaLabel: 'Joint effusion', siteKind: 'structure', siteRequired: false, grades: EFFUSION_GRADES, gradeLabel: 'Grade', gradeField: 'grade', defaultGrade: 'Mild', finding: 'Joint effusion' },
  { kind: 'bulk', list: 'observation', label: 'Muscle bulk', ariaLabel: 'Muscle bulk', siteKind: 'muscle', siteRequired: true, grades: BULK_GRADES, gradeLabel: 'Grade', gradeField: 'grade', defaultGrade: 'Mild atrophy', finding: 'Muscle bulk' },
  { kind: 'edema', list: 'observation', label: 'Edema', ariaLabel: 'Pitting edema', siteKind: 'structure', siteRequired: false, grades: EDEMA_GRADES, gradeLabel: 'Grade', gradeField: 'grade', defaultGrade: '1+', finding: 'Pitting edema' },
  { kind: 'skin', list: 'observation', label: 'Skin colour', ariaLabel: 'Skin colour', siteKind: 'structure', siteRequired: false, subs: ['Bruising', 'Erythema', 'Discoloration'], finding: 'Bruising' },
  { kind: 'scar', list: 'observation', label: 'Scar', ariaLabel: 'Scarring', siteKind: 'structure', siteRequired: false, grades: SCAR_MOBILITY_GRADES, gradeLabel: 'Mobility', gradeField: 'grade', finding: 'Scarring' },
  { kind: 'deformity', list: 'observation', label: 'Deformity', ariaLabel: 'Deformity', siteKind: 'deformity', siteRequired: true, grades: DEFORMITY_TYPES, gradeLabel: 'Type', gradeField: 'grade', finding: 'Deformity' },
  { kind: 'tender', list: 'palpation', label: 'Tenderness', ariaLabel: 'Tenderness', siteKind: 'structure', siteRequired: true, grades: TENDER_SEVERITY, gradeLabel: 'Grade (optional)', gradeField: 'severity', finding: 'Tenderness' },
  { kind: 'trigger', list: 'palpation', label: 'Trigger points', ariaLabel: 'Trigger points', siteKind: 'muscle', siteRequired: true, finding: 'Trigger points' },
  { kind: 'spasm', list: 'palpation', label: 'Spasm', ariaLabel: 'Muscle spasm', siteKind: 'muscle', siteRequired: true, finding: 'Muscle spasm' },
  { kind: 'warmth', list: 'palpation', label: 'Warmth', ariaLabel: 'Warmth', siteKind: 'structure', siteRequired: false, finding: 'Warmth' },
  { kind: 'crepitus', list: 'palpation', label: 'Crepitus', ariaLabel: 'Crepitus', siteKind: 'structure', siteRequired: false, finding: 'Crepitus' },
  { kind: 'texture', list: 'palpation', label: 'Texture', ariaLabel: 'Texture', siteKind: 'structure', siteRequired: false, subs: PALP_TEXTURE_CHIPS, finding: 'Thickened' },
];

export const specFor = (kind: FindingKind): KindSpec => KIND_SPECS.find((s) => s.kind === kind)!;
export const specsFor = (list: FindingList): KindSpec[] => KIND_SPECS.filter((s) => s.list === list);

/** What kind an existing finding name belongs to (null: not one of these chips, e.g. an old posture item). */
export function kindOfFinding(list: FindingList, finding: string): FindingKind | 'other' | null {
  const low = finding.trim().toLowerCase();
  if (list === 'observation') {
    if (['joint effusion', 'effusion', 'swelling / effusion'].includes(low)) return 'effusion';
    if (['muscle bulk', 'muscle wasting', 'wasting'].includes(low)) return 'bulk';
    if (['pitting edema', 'pitting oedema', 'edema', 'oedema'].includes(low)) return 'edema';
    if (['bruising', 'erythema', 'discoloration'].includes(low)) return 'skin';
    if (['scarring', 'scar mobility'].includes(low)) return 'scar';
    if (low === 'deformity') return 'deformity';
    return null;
  }
  if (low === 'tenderness') return 'tender';
  if (low === 'trigger points') return 'trigger';
  if (low === 'muscle spasm' || low === 'spasm') return 'spasm';
  if (low === 'warmth') return 'warmth';
  if (low === 'crepitus') return 'crepitus';
  if (['thickened', 'fibrotic', 'oedematous'].includes(low)) return 'texture';
  return null;
}

type ObsItem = NonNullable<ObjectiveV14['observation']>[number];
type PalpItem = NonNullable<ObjectiveV14['palpation']>[number];
export type FindingItem = ObsItem | PalpItem;

export interface Entry {
  /** Index in the stored list. */
  idx: number;
  kind: FindingKind | 'other';
  item: FindingItem;
  located: boolean;
}

/** The entries of one list that the chips own, in stored order (old unlocated ones included). */
export function entriesOf(obj: ObjectiveV14, list: FindingList): Entry[] {
  const items: readonly FindingItem[] = (list === 'observation' ? obj.observation : obj.palpation) ?? [];
  const out: Entry[] = [];
  items.forEach((item, idx) => {
    const kind = item.other ? 'other' : kindOfFinding(list, item.finding);
    if (!kind) return;
    out.push({ idx, kind, item, located: Boolean(item.where || item.other) });
  });
  return out;
}

/** The old chips' own entries: unlocated, grade-only. They keep showing and printing as before. */
export const isLegacyEntry = (e: Entry): boolean => !e.located;

const norm = (s: string | undefined) => (s ?? '').trim().toLowerCase();

/** One entry per place: the same finding at the same region, side and site is the same entry. */
export function entryKey(item: FindingItem): string {
  const w = item.where;
  return [norm(item.finding), w?.region ?? '', w?.side ?? '', norm(w?.site), norm(w?.digit)].join('|');
}

export function sideFromComplaint(side: Side | undefined): FindingSide | undefined {
  if (side === 'Left') return 'L';
  if (side === 'Right') return 'R';
  if (side === 'Bilateral') return 'Both';
  return undefined;
}

export interface PickContext {
  region?: RegionKey;
  side?: FindingSide;
  grade?: string;
  sub?: string;
  digit?: string;
  degrees?: number;
}

export function buildItem(spec: KindSpec, ctx: PickContext, site?: string, diffuse?: boolean): FindingItem {
  const finding = spec.subs ? (ctx.sub ?? spec.subs[0]!) : spec.finding;
  const where: FindingWhereV14 = {
    ...(ctx.region ? { region: ctx.region } : {}),
    ...(ctx.side ? { side: ctx.side } : {}),
    ...(site ? { site } : {}),
    ...(spec.kind === 'deformity' && ctx.digit ? { digit: ctx.digit } : {}),
    ...(spec.kind === 'deformity' && site && FIXED_FLEXION.test(site) && ctx.degrees ? { degrees: ctx.degrees } : {}),
  };
  const out: FindingItem = { finding, where };
  if (diffuse) return { ...out, grade: 'Diffuse' };
  if (ctx.grade) {
    if (spec.gradeField === 'severity') (out as PalpItem).severity = ctx.grade as PalpItem['severity'];
    else out.grade = ctx.grade;
  }
  return out;
}

export const FIXED_FLEXION = /fixed flexion/i;

/** Fingers and toes a hand or foot deformity can name. */
export const DIGITS_BY_REGION: Readonly<Record<string, readonly string[]>> = {
  'Wrist / Hand': ['Thumb', 'Index finger', 'Middle finger', 'Ring finger', 'Little finger'],
  'Ankle / Foot': ['Great toe', '2nd toe', '3rd toe', '4th toe', '5th toe'],
};
/** Regions where a fixed flexion deformity is measured in degrees. */
export const DEGREES_REGIONS: ReadonlySet<string> = new Set(['Elbow', 'Hip', 'Knee']);

export interface EntryChange {
  side?: FindingSide | null;
  grade?: string | null;
  digit?: string | null;
  degrees?: number | null;
}

/** Change one stored entry in place (the token editor). Another entry that lands on the same place is merged away. */
export function patchEntry(
  list: readonly FindingItem[],
  idx: number,
  change: EntryChange,
  gradeField: 'grade' | 'severity' = 'grade'
): { list: FindingItem[]; idx: number } {
  const cur = list[idx];
  if (!cur) return { list: [...list], idx };
  const where: FindingWhereV14 = { ...(cur.where ?? {}) };
  const setOrDrop = <K extends 'side' | 'digit' | 'degrees'>(k: K, v: FindingWhereV14[K] | null | undefined) => {
    if (v === undefined) return;
    if (v === null) delete where[k];
    else where[k] = v;
  };
  setOrDrop('side', change.side);
  setOrDrop('digit', change.digit);
  setOrDrop('degrees', change.degrees);
  const next: FindingItem = { ...cur, where };
  if (change.grade !== undefined) {
    const field = gradeField === 'severity' ? 'severity' : 'grade';
    const rec = next as unknown as Record<string, unknown>;
    if (change.grade === null || change.grade === '') delete rec[field];
    else rec[field] = change.grade;
  }
  const key = entryKey(next);
  const merged = list.map((x, i) => (i === idx ? next : x)).filter((x, i) => i === idx || entryKey(x) !== key);
  return { list: merged, idx: merged.indexOf(next) };
}

/** The grade an entry carries, whichever field it lives in. */
export const gradeOf = (item: FindingItem): string =>
  (item as PalpItem).severity ?? item.grade ?? '';

/** Add an entry, or update the grade of the one already at that place. Returns the new list. */
export function upsertEntry(list: readonly FindingItem[] | undefined, item: FindingItem): FindingItem[] {
  const base = list ?? [];
  const key = entryKey(item);
  const at = base.findIndex((x) => entryKey(x) === key);
  if (at === -1) return [...base, item];
  const next = [...base];
  next[at] = item;
  return next;
}

/** Tap on a site chip: off if that place already has this exact grade, else add or update. */
export function toggleEntry(list: readonly FindingItem[] | undefined, item: FindingItem): FindingItem[] {
  const base = list ?? [];
  const key = entryKey(item);
  const at = base.findIndex((x) => entryKey(x) === key);
  if (at !== -1 && gradeOf(base[at]!) === gradeOf(item)) return base.filter((_, i) => i !== at);
  return upsertEntry(base, item);
}

/** True when a place already holds this exact entry (grade included). */
export function isOn(list: readonly FindingItem[] | undefined, item: FindingItem): boolean {
  const key = entryKey(item);
  const found = (list ?? []).find((x) => entryKey(x) === key);
  return Boolean(found) && gradeOf(found!) === gradeOf(item);
}

export interface Token {
  idx: number;
  /** Unique within the list. */
  id: string;
  text: string;
  /** No place or grade: the token shows only its remove button. */
  bare: boolean;
  /** Limb muscle: offers "Measure girth". */
  girth: boolean;
  /** A located entry can be edited in place. */
  editable: boolean;
  kind: FindingKind | 'other';
}
export interface TokenGroup {
  heading: string;
  tokens: Token[];
}

const LIMB_REGIONS: ReadonlySet<string> = new Set(['Shoulder', 'Elbow', 'Wrist / Hand', 'Hip', 'Knee', 'Ankle / Foot']);

function headingOf(e: Entry): string {
  if (e.kind === 'other') return 'Other';
  const f = e.item.finding.trim();
  switch (e.kind) {
    case 'effusion': return 'Effusion';
    case 'bulk': return /hypertroph/i.test(e.item.grade ?? '') ? 'Hypertrophy' : 'Atrophy';
    case 'edema': return 'Edema';
    case 'scar': return 'Scar';
    case 'tender': return 'Tender';
    case 'spasm': return 'Spasm';
    case 'skin':
    case 'texture': return f.charAt(0).toUpperCase() + f.slice(1).toLowerCase();
    default: return f;
  }
}

function gradeText(e: Entry): string {
  const item = e.item;
  const g = gradeOf(item);
  if (!g) return '';
  if (e.kind === 'bulk') return /hypertroph/i.test(g) ? '' : g.replace(/\s*atrophy/i, '').toLowerCase();
  if (e.kind === 'tender') return /^diffuse$/i.test(g) ? 'diffuse' : (g === 'Localised' ? '' : g);
  return g.toLowerCase();
}

function placeText(e: Entry): string {
  const w = e.item.where;
  const side = w?.side ? (w.side === 'Both' ? 'Both' : w.side) : '';
  const legacySites = (e.item as PalpItem).site?.length ? (e.item as PalpItem).site!.join(', ') : '';
  const place = w?.site?.trim() || legacySites || (w?.region ? (REGION_SHORT[w.region] ?? w.region.toLowerCase()) : '');
  const extra = [w?.digit ? w.digit.toLowerCase() : '', w?.degrees ? `${w.degrees}°` : ''].filter(Boolean).join(' ');
  return [side, place, extra].filter(Boolean).join(' ');
}

export function groupTokens(entries: readonly Entry[]): TokenGroup[] {
  const groups: TokenGroup[] = [];
  for (const e of entries) {
    const heading = headingOf(e);
    let g = groups.find((x) => x.heading === heading);
    if (!g) {
      g = { heading, tokens: [] };
      groups.push(g);
    }
    const place = e.kind === 'other' ? [e.item.finding, placeText(e)].filter(Boolean).join(' · ') : placeText(e);
    const grade = e.kind === 'other' ? '' : gradeText(e);
    const raw = [place, grade].filter(Boolean).join(' · ');
    const text = raw || 'noted';
    g.tokens.push({
      idx: e.idx,
      id: `${e.idx}`,
      text,
      bare: !raw,
      editable: e.located,
      kind: e.kind,
      girth: e.kind === 'bulk' && Boolean(e.item.where?.region && LIMB_REGIONS.has(e.item.where.region)),
    });
  }
  return groups;
}

/** Regions a finding can be placed in without tapping "Other ▾": the primary region and the open exam regions. */
export function examinedRegions(primary: RegionKey | '', secondary: readonly RegionKey[]): RegionKey[] {
  return [...(primary ? [primary] : []), ...secondary.filter((r) => r !== primary)];
}

/* ---- Last visit carry-forward (plan Part 3) ---- */

export interface CarryItem {
  /** Unique within the strip. */
  id: string;
  list: FindingList | 'posture';
  /** Short wording for the strip and the Pick list ("atrophy R thenar eminence · marked"). */
  label: string;
  item?: FindingItem;
}

/** Last visit's observation, palpation and posture, one item per entry (older unlocated entries included). */
export function carryItemsOf(prev: ObjectiveV14 | undefined): CarryItem[] {
  if (!prev) return [];
  const out: CarryItem[] = [];
  for (const list of ['observation', 'palpation'] as const) {
    const entries = entriesOf(prev, list);
    for (const g of groupTokens(entries)) {
      for (const t of g.tokens) {
        const e = entries.find((x) => x.idx === t.idx)!;
        out.push({ id: `${list}:${t.idx}`, list, label: `${g.heading.toLowerCase()} ${t.text}`.trim(), item: e.item });
      }
    }
  }
  if (prev.posture && (prev.posture.normal || prev.posture.findings?.length)) {
    const p = prev.posture;
    const names = (p.findings ?? []).map((f) => (f.side ? `${f.item} ${f.side}` : f.item));
    out.push({ id: 'posture', list: 'posture', label: `posture: ${p.normal && !names.length ? 'normal' : names.join(', ')}` });
  }
  return out;
}

/** Copy the chosen items into the current objective, skipping any already there. Posture comes over only when empty. */
export function applyCarry(
  cur: ObjectiveV14,
  prev: ObjectiveV14 | undefined,
  items: readonly CarryItem[]
): ObjectiveV14 {
  let next = cur;
  for (const list of ['observation', 'palpation'] as const) {
    const add = items.filter((i) => i.list === list && i.item).map((i) => i.item!);
    if (!add.length) continue;
    const have = new Set((next[list] ?? []).map(entryKey));
    const fresh = add.filter((i) => !have.has(entryKey(i)));
    if (fresh.length) next = { ...next, [list]: [...(next[list] ?? []), ...fresh] } as ObjectiveV14;
  }
  if (items.some((i) => i.list === 'posture') && prev?.posture && !next.posture) {
    next = { ...next, posture: prev.posture };
  }
  return next;
}
