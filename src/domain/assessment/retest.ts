/**
 * "Re-test from last assessment" (C7): the ROM movements, strength groups and special tests the previous completed
 * assessment recorded, offered as one-tap suggestions on a re-assessment. A suggestion carries the NAME only (plus the
 * region and whether it is a single-value row): the Objective cards keep added-but-empty rows as local entries, so nothing
 * is written to the payload until a value is entered, and an empty row never prints or counts toward "Objective done".
 * Pure. (Claude, 2026-12-06)
 */
import type { AssessmentPayloadV14, ObjectiveV14, RegionKey } from './payload';
import { splitRegionPrefix } from './regionPrefix';
import { romRowHasValue, strengthRowHasValue } from './sentences/objective';
import { inferRegionFromFindingName } from './keyFindings';
import { isRegionKey } from './upcast';

export type RetestKind = 'rom' | 'strength' | 'test';

export interface RetestItem {
  kind: RetestKind;
  /** The stored row name, including any "<Region> — " prefix, exactly as the card keys its rows. */
  name: string;
  /** Region the row was examined under, when known. */
  region?: RegionKey;
  /** True for a single-value (midline) row, such as spine ROM. */
  single: boolean;
  /** Display name without the region prefix. */
  label: string;
}

export const retestKey = (i: Pick<RetestItem, 'kind' | 'name'>): string => `${i.kind}|${i.name}`;

function regionOf(name: string, rowRegion: RegionKey | undefined): RegionKey | undefined {
  const fromPrefix = splitRegionPrefix(name).region;
  return fromPrefix ?? rowRegion ?? inferRegionFromFindingName(name) ?? undefined;
}

/** Items from `previous` that have data there and are not already rows (with data) in `current`, in the order they were recorded. */
export function retestItems(
  previous: Pick<AssessmentPayloadV14, 'objective'> | null | undefined,
  current: ObjectiveV14
): RetestItem[] {
  const prev = previous?.objective;
  if (!prev) return [];
  const out: RetestItem[] = [];
  const seen = new Set<string>();
  const push = (kind: RetestKind, raw: string, rowRegion: RegionKey | undefined, single: boolean) => {
    const name = raw.trim();
    if (!name) return;
    const key = retestKey({ kind, name });
    if (seen.has(key)) {
      if (single) out.find((i) => retestKey(i) === key)!.single = true;
      return;
    }
    seen.add(key);
    const region = regionOf(name, rowRegion);
    out.push({
      kind,
      name,
      ...(region && isRegionKey(region) ? { region } : {}),
      single,
      label: splitRegionPrefix(name).display,
    });
  };
  for (const r of prev.rom ?? []) if (romRowHasValue(r)) push('rom', r.movement, r.region, r.side === 'Value');
  for (const r of prev.strength ?? []) if (strengthRowHasValue(r)) push('strength', r.muscle, r.region, r.side === 'Value');
  for (const r of prev.specialTests ?? []) if (r.result) push('test', r.test, r.region, !r.side);

  const has = {
    rom: new Set((current.rom ?? []).map((r) => r.movement.trim())),
    strength: new Set((current.strength ?? []).map((r) => r.muscle.trim())),
    test: new Set((current.specialTests ?? []).map((r) => r.test.trim())),
  };
  return out.filter((i) => !has[i.kind].has(i.name));
}
