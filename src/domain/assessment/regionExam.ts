/**
 * Everything one extra exam region holds, taken out together and put back together ("× Lumbar" and its Undo). Each item
 * keeps its place in its list, so Undo restores the lists as they were without undoing anything typed since. Pure.
 */
import { glideJoint } from './glides';
import { inferRegionFromFindingName } from './keyFindings';
import type { AssessmentPayloadV14, ObjectiveV14, RegionKey } from './payload';
import { pinSlug } from './pins';
import { regionPrefix, splitRegionPrefix } from './regionPrefix';

const LISTS = ['rom', 'strength', 'specialTests', 'jointMobility', 'muscleLength', 'observation', 'palpation'] as const;
type ListKey = (typeof LISTS)[number];
type Placed = { at: number; item: unknown };

export interface RegionExam {
  region: RegionKey;
  lists: Partial<Record<ListKey, Placed[]>>;
  pins: { at: number; id: string }[];
  /** How many findings go with the region (stars not counted). */
  count: number;
  /** The joint mobility and muscle length names among them: those cards keep a row on screen after its value goes. */
  scaleNames: string[];
}

/** Which rows are this region's own. Joint mobility and muscle length store no region: only a name that says it counts. */
function belongs(key: ListKey, item: unknown, region: RegionKey, mainNames: ReadonlySet<string>): boolean {
  const r = item as { movement?: string; muscle?: string; test?: string; name?: string; where?: { region?: string } };
  switch (key) {
    case 'rom':
      return Boolean(r.movement?.startsWith(regionPrefix(region)));
    case 'strength':
      return Boolean(r.muscle?.startsWith(regionPrefix(region)));
    case 'specialTests':
      return Boolean(r.test?.startsWith(regionPrefix(region)));
    case 'jointMobility':
    case 'muscleLength':
      return Boolean(r.name) && !mainNames.has(glideJoint(r.name!)) && inferRegionFromFindingName(r.name!) === region;
    default:
      return r.where?.region === region;
  }
}

/** What `region` holds. `mainNames`: the main region's own suggestions, which stay even when their name points elsewhere. */
export function regionExam(p: AssessmentPayloadV14, region: RegionKey, mainNames: ReadonlySet<string> = new Set()): RegionExam {
  const lists: RegionExam['lists'] = {};
  const scaleNames = new Set<string>();
  let count = 0;
  for (const key of LISTS) {
    const placed = ((p.objective[key] ?? []) as unknown[])
      .map((item, at) => ({ at, item }))
      .filter((x) => belongs(key, x.item, region, mainNames));
    if (!placed.length) continue;
    lists[key] = placed;
    count += placed.length;
    if (key === 'jointMobility' || key === 'muscleLength') {
      for (const x of placed) scaleNames.add((x.item as { name: string }).name);
    }
  }
  // A star is named by region and finding. One that a row of another region still answers to stays.
  const slug = pinSlug(region);
  const stays = (kind: string, name: string) => {
    const rows =
      kind === 'rom'
        ? (p.objective.rom ?? []).map((r) => ({ stored: r.movement, region: r.region }))
        : (p.objective.strength ?? []).map((r) => ({ stored: r.muscle, region: r.region }));
    return rows.some(
      (r) => !r.stored.startsWith(regionPrefix(region)) && r.region === region && pinSlug(splitRegionPrefix(r.stored).display) === name
    );
  };
  const pins = (p.pinnedFindingIds ?? [])
    .map((id, at) => ({ at, id }))
    .filter(({ id }) => {
      const [kind = '', reg = '', name = ''] = id.split(':');
      return (kind === 'rom' || kind === 'mmt') && reg === slug && !stays(kind, name);
    });
  return { region, lists, pins, count, scaleNames: [...scaleNames] };
}

function withList(obj: ObjectiveV14, key: ListKey, next: unknown[]): ObjectiveV14 {
  const copy = { ...obj } as Record<string, unknown>;
  if (next.length) copy[key] = next;
  else delete copy[key];
  return copy as unknown as ObjectiveV14;
}

function withPins(p: AssessmentPayloadV14, ids: string[]): AssessmentPayloadV14 {
  const copy = { ...p };
  if (ids.length) copy.pinnedFindingIds = ids;
  else delete copy.pinnedFindingIds;
  return copy;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function withoutRegionExam(p: AssessmentPayloadV14, exam: RegionExam): AssessmentPayloadV14 {
  let objective = p.objective;
  for (const key of LISTS) {
    const gone = exam.lists[key];
    if (gone) objective = withList(objective, key, ((objective[key] ?? []) as unknown[]).filter((i) => !gone.some((g) => same(g.item, i))));
  }
  const next = { ...p, objective };
  return exam.pins.length ? withPins(next, (p.pinnedFindingIds ?? []).filter((id) => !exam.pins.some((x) => x.id === id))) : next;
}

/** Undo: everything back in its place. `pinCap` keeps the limit when other stars were set in the meantime. */
export function withRegionExam(p: AssessmentPayloadV14, exam: RegionExam, pinCap = Infinity): AssessmentPayloadV14 {
  let objective = p.objective;
  for (const key of LISTS) {
    const back = exam.lists[key];
    if (!back) continue;
    const next = [...((objective[key] ?? []) as unknown[])];
    for (const { at, item } of back) if (!next.some((i) => same(i, item))) next.splice(Math.min(at, next.length), 0, item);
    objective = withList(objective, key, next);
  }
  const pins = [...(p.pinnedFindingIds ?? [])];
  for (const { at, id } of exam.pins) if (!pins.includes(id) && pins.length < pinCap) pins.splice(Math.min(at, pins.length), 0, id);
  return withPins({ ...p, objective }, pins);
}
