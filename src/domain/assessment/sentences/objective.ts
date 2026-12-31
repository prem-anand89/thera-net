/**
 * Objective section narrative sentence (fold and print).
 *
 * Ported from `clinical-note.html` `findingsSummary()` and `L.section('sec-objective', ...)`
 * (lines 15068–15099). Pure function over `AssessmentPayloadV14`.
 */
import { collectKeyFindings } from '../keyFindings';
import type {
  AssessmentPayloadV14,
  NamedFindingV14,
  ObjectiveV14,
  RomRowV14,
  StrengthRowV14,
} from '../payload';
import {
  locatedObservationFold,
  locatedPalpationFold,
  postureFoldItems,
} from './located';
import { andList, lowerFirst, sentence } from './secondary';

const SKIN_ORDER = ['Bruising', 'Erythema', 'Scarring', 'Discoloration'] as const;
const TEXTURE_ORDER = ['Thickened', 'Fibrotic', 'Oedematous'] as const;
const PALP_FINDINGS_ORDER = ['Trigger points', 'Muscle spasm', 'Warmth', 'Crepitus'] as const;

function sortByDomOrder(items: string[], order: readonly string[]): string[] {
  const rank = (s: string) => {
    const idx = order.findIndex((o) => o.toLowerCase() === s.toLowerCase());
    return idx === -1 ? order.length : idx;
  };
  return items
    .map((val, idx) => ({ val, idx }))
    .sort((a, b) => rank(a.val) - rank(b.val) || a.idx - b.idx)
    .map((x) => x.val);
}

/**
 * Observation and palpation findings as separate lists (print shows them as two rows). Texture words get their
 * noun ("tissue thickened and fibrotic") so they never dangle at the end of a list.
 */
export function findingsParts(obj: ObjectiveV14): { observed: string[]; palpated: string[] } {
  const all = findingsSummary(obj);
  const observedCount = observationCount(obj);
  return { observed: all.slice(0, observedCount), palpated: all.slice(observedCount) };
}

export function findingsSummary(obj: ObjectiveV14): string[] {
  const eff: string[] = [];
  const bulk: string[] = [];
  const oed: string[] = [];
  const skin: string[] = [];
  const scarMob: string[] = [];
  const deform: string[] = [];

  // Located and "Other…" entries are worded by `located.ts`; the old entries keep this code word for word.
  for (const item of obj.observation ?? []) {
    if (item.where || item.other) continue;
    const finding = item.finding.trim();
    const grade = item.grade?.trim() ?? '';
    if (!finding) continue;
    const low = finding.toLowerCase();

    if (low === 'joint effusion' || low === 'effusion' || low === 'swelling / effusion') {
      if (grade) eff.push(`${grade.toLowerCase()} effusion`);
    } else if (low === 'muscle bulk' || low === 'muscle wasting' || low === 'wasting') {
      if (grade) bulk.push(grade.toLowerCase());
    } else if (
      low === 'pitting edema' ||
      low === 'pitting oedema' ||
      low === 'oedema' ||
      low === 'edema'
    ) {
      if (grade) oed.push(`oedema ${grade}`);
    } else if (low === 'scar mobility') {
      if (grade) scarMob.push(`scar ${grade.toLowerCase()}`);
    } else if (SKIN_ORDER.some((s) => s.toLowerCase() === low)) {
      skin.push(low);
      if (low === 'scarring' && grade) scarMob.push(`scar ${grade.toLowerCase()}`);
    } else {
      deform.push(low);
    }
  }

  const tender: string[] = [];
  const texture: string[] = [];
  const palpOther: string[] = [];

  for (const item of obj.palpation ?? []) {
    if (item.where || item.other) continue;
    const finding = item.finding.trim();
    const grade = item.grade?.trim() ?? '';
    if (!finding) continue;
    const low = finding.toLowerCase();

    if (low === 'tenderness') {
      if (grade) {
        const sites = (item.site ?? []).map((s) => s.trim().toLowerCase()).filter(Boolean);
        tender.push(
          `${grade.toLowerCase()} tenderness${sites.length ? ` — ${sites.join(', ')}` : ''}`
        );
      }
    } else if (TEXTURE_ORDER.some((t) => t.toLowerCase() === low)) {
      texture.push(low);
    } else {
      palpOther.push(low);
    }
  }

  const textureSorted = sortByDomOrder(texture, TEXTURE_ORDER);
  return [
    ...eff,
    ...bulk,
    ...oed,
    ...sortByDomOrder(skin, SKIN_ORDER),
    ...scarMob,
    ...deform,
    ...tender,
    ...(textureSorted.length ? [`tissue ${andList(textureSorted)}`] : []),
    ...sortByDomOrder(palpOther, PALP_FINDINGS_ORDER),
  ];
}

/** How many leading entries of `findingsSummary` come from observation (the rest are palpation). */
function observationCount(obj: ObjectiveV14): number {
  return findingsSummary({ ...obj, palpation: [] }).length;
}

export function romRowHasValue(row: RomRowV14): boolean {
  return Boolean(
    row.full ||
    (typeof row.active === 'number' && Number.isFinite(row.active)) ||
    (typeof row.passive === 'number' && Number.isFinite(row.passive)) ||
    (row.endFeel && row.endFeel.trim()) ||
    row.level ||
    row.painful
  );
}

export function strengthRowHasValue(row: StrengthRowV14): boolean {
  const hasGrade = !row.gradeHidden && Boolean(row.grade);
  const hasPeak = typeof row.peak === 'number' && Number.isFinite(row.peak) && row.peak > 0;
  const hasTrials = Boolean(
    row.trials?.some((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)
  );
  return Boolean(hasGrade || hasPeak || hasTrials || row.painful);
}

function countDistinctWithValue<T>(
  rows: readonly T[] | undefined,
  nameOf: (row: T) => string,
  hasValue: (row: T) => boolean
): number {
  const names = new Set<string>();
  for (const row of rows ?? []) {
    const name = nameOf(row).trim();
    if (name && hasValue(row)) names.add(name);
  }
  return names.size;
}

function namedHasValue(row: NamedFindingV14): boolean {
  return Boolean(row.value && row.value.trim());
}

function hasAnyDeepValue(val: unknown): boolean {
  if (val == null) return false;
  if (typeof val === 'string') return val.trim() !== '';
  if (typeof val === 'number') return Number.isFinite(val);
  if (typeof val === 'boolean') return val;
  if (Array.isArray(val)) return val.some(hasAnyDeepValue);
  if (typeof val === 'object')
    return Object.values(val as Record<string, unknown>).some(hasAnyDeepValue);
  return false;
}

function plural(k: number, one: string, many: string): string {
  return k ? `${k} ${k === 1 ? one : many}` : '';
}

/**
 * Movement faults, under the task they were seen in (owner, 2026-11-25): "single-leg squat: R dynamic knee valgus,
 * trunk lean; gait: antalgic". Not in the prototype. One wording for the printed sentence and the Impression's
 * "Observed" line.
 */
export function movementFaultsText(rows: readonly NamedFindingV14[] | undefined): string {
  return (rows ?? [])
    .map((r) => {
      const faults = (r.faults ?? [])
        .filter((f) => f.fault.trim())
        .map(
          (f) =>
            `${f.side && f.side !== 'Bilateral' ? `${f.side} ` : f.side === 'Bilateral' ? 'bilateral ' : ''}${lowerFirst(f.fault.trim())}`
        );
      return faults.length && r.name.trim()
        ? `${lowerFirst(r.name.trim())}: ${faults.join(', ')}`
        : '';
    })
    .filter(Boolean)
    .join('; ');
}

export function objectiveSentence(p: AssessmentPayloadV14, mode: 'fold' | 'print'): string {
  // Fold and print are the same sentence except the examination notes (print carries their text).
  const obj = p.objective;
  const f = findingsSummary(obj);
  const kf = collectKeyFindings(p)
    .filter((i) => i.kind === 'rom' || i.kind === 'mmt' || i.kind === 'test')
    .map((i) => i.phrase)
    .filter((x): x is string => Boolean(x));

  const romCount = countDistinctWithValue(obj.rom, (r) => r.movement, romRowHasValue);
  const mmtCount = countDistinctWithValue(obj.strength, (r) => r.muscle, strengthRowHasValue);
  const testCount = countDistinctWithValue(
    obj.specialTests,
    (r) => r.test,
    (r) => Boolean(r.result)
  );
  const otherCount =
    countDistinctWithValue(obj.jointMobility, (r) => r.name, namedHasValue) +
    countDistinctWithValue(obj.muscleLength, (r) => r.name, (r) => namedHasValue(r) || Boolean(r.note?.trim())) +
    countDistinctWithValue(obj.functionalScreen, (r) => r.name, namedHasValue);

  const counted = [
    plural(romCount, 'movement', 'movements'),
    plural(mmtCount, 'muscle group', 'muscle groups'),
    plural(testCount, 'special test', 'special tests'),
    plural(
      countDistinctWithValue(obj.neurodynamics, (r) => r.name, namedHasValue),
      'neurodynamic test',
      'neurodynamic tests'
    ),
    plural(otherCount, 'other item', 'other items'),
  ].filter(Boolean);

  const lead = kf.length
    ? `key findings: ${kf.length > 4 ? `${kf.slice(0, 4).join('; ')}; and ${kf.length - 4} more` : kf.join('; ')}`
    : '';

  const neuroRecorded = hasAnyDeepValue(obj.neuroScreen);
  const screened = Boolean(p.statements?.screenedNoOtherDeficits);
  const notesText = (p.notes?.objective ?? '').trim();
  const hasNotes = Boolean(notesText);
  const faultText = movementFaultsText(obj.functionalScreen);
  const locatedObserved = locatedObservationFold(obj);
  const locatedPalpated = locatedPalpationFold(obj);
  const postureItems = postureFoldItems(obj.posture);
  const observedAll = [f.length ? andList(f.map(lowerFirst)) : '', ...locatedObserved].filter(Boolean);

  return sentence([
    lead,
    observedAll.length ? `observed: ${observedAll.join('; ')}` : '',
    locatedPalpated.length ? `palpation: ${locatedPalpated.join('; ')}` : '',
    postureItems.length ? `posture: ${postureItems.join(', ')}` : '',
    counted.length ? `recorded: ${andList(counted)}${kf.length ? '' : '; nothing flagged'}` : '',
    neuroRecorded ? 'neuro screen recorded' : '',
    screened ? 'screened — no other deficits' : '',
    faultText ? `movement faults — ${faultText}` : '',
    // The printed note carries the therapist's own words (owner, 2026-11-25); the short fold keeps the stub.
    hasNotes
      ? mode === 'print'
        ? `examination notes: ${notesText}`
        : 'examination notes added'
      : '',
  ]);
}
