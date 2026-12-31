/**
 * Pinned measures — findings the therapist pinned (☆) to re-measure at every visit. A pin id is
 * `${kind}:${slug(region)}:${slug(name)}` (`kind` rom / mmt / func); only the id is stored (`pinnedFindingIds`).
 * Moved here from the editor's catalogs so the domain can name pins and read their values (Visit Snapshot).
 */
import type { AssessmentPayloadV14, NamedFindingV14, RomRowV14, StrengthRowV14 } from './payload';
import { extensionText, isKneeExtension } from './kneeExtension';
import { regionLabel } from './regions';
import { splitRegionPrefix } from './regionPrefix';
import { peakOf } from './symmetry';

export type PinKind = 'rom' | 'mmt' | 'func';

export function pinSlug(s: string): string {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function makePinId(kind: PinKind, region: string, name: string): string {
  return `${kind}:${pinSlug(region)}:${pinSlug(name)}`;
}

export interface PinnedMeasure {
  id: string;
  kind: PinKind;
  /** "Knee flexion", "Quadriceps", "Single-leg squat". */
  name: string;
  /** Region label, when the pin's region is known. */
  region?: string;
  /** Today's values: "R 110°* · L 135°", "R 198 N · L 268 N", "Poor"; empty when nothing is recorded yet. */
  value: string;
}

function romValue(row: RomRowV14): string {
  const tag = row.side === 'R' || row.side === 'L' ? `${row.side} ` : '';
  const v = row.full
    ? 'Full'
    : row.level
      ? row.level
      : typeof row.active === 'number' && Number.isFinite(row.active)
      ? isKneeExtension(row) ? extensionText(row.active) : `${row.active}${row.unit === 'cm' ? ' cm' : '°'}`
      : '';
  return v ? `${tag}${v}${row.painful ? '*' : ''}` : '';
}

function mmtValue(row: StrengthRowV14): string {
  const tag = row.side === 'R' || row.side === 'L' ? `${row.side} ` : '';
  const peak = peakOf(row.trials, row.peak);
  const v = peak !== null ? `${peak} ${row.unit ?? 'N'}` : row.grade && !row.gradeHidden ? `${row.grade}/5` : '';
  return v ? `${tag}${v}${row.painful ? '*' : ''}` : '';
}

const SIDE_ORDER = (r: { side?: string }) => (r.side === 'R' ? 0 : r.side === 'L' ? 1 : 2);

/**
 * The pinned measures with readable names and today's values, in pin order. A pin whose finding was since removed
 * still lists by its name (from the id), with no value. Rows without a region are read under the primary region.
 */
export function pinnedMeasures(p: AssessmentPayloadV14): PinnedMeasure[] {
  const primary = p.chiefComplaint.anatomicalRegion || '';
  const obj = p.objective;
  return (p.pinnedFindingIds ?? []).map((id) => {
    const [kindRaw = '', regionSlug = '', nameSlug = ''] = id.split(':');
    const kind = (['rom', 'mmt', 'func'].includes(kindRaw) ? kindRaw : 'rom') as PinKind;
    const matches = <T extends { region?: string }>(rows: readonly T[], nameOf: (r: T) => string) => {
      // A row taken under another region is stored as "<Region> — <Name>"; a pin names the plain name.
      const named = rows.filter((r) => pinSlug(splitRegionPrefix(nameOf(r)).display) === nameSlug);
      const inRegion = named.filter((r) => pinSlug(r.region ?? primary) === regionSlug);
      return inRegion.length ? inRegion : named;
    };
    let name = '';
    let value = '';
    let region = '';
    if (kind === 'rom') {
      const rows = matches(obj.rom ?? [], (r) => r.movement).slice().sort((a, b) => SIDE_ORDER(a) - SIDE_ORDER(b));
      name = splitRegionPrefix(rows[0]?.movement.trim() ?? '').display;
      region = rows[0]?.region ?? '';
      value = rows.map(romValue).filter(Boolean).join(' · ');
    } else if (kind === 'mmt') {
      const rows = matches(obj.strength ?? [], (r) => r.muscle).slice().sort((a, b) => SIDE_ORDER(a) - SIDE_ORDER(b));
      name = splitRegionPrefix(rows[0]?.muscle.trim() ?? '').display;
      region = rows[0]?.region ?? '';
      value = rows.map(mmtValue).filter(Boolean).join(' · ');
    } else {
      const rows = matches<NamedFindingV14 & { region?: string }>(obj.functionalScreen ?? [], (r) => r.name);
      name = rows[0]?.name.trim() ?? '';
      value = (rows[0]?.value ?? '').trim();
    }
    if (!name) {
      // The finding is gone: fall back to the id's own words ("knee-flexion" -> "Knee flexion").
      const words = nameSlug.replace(/-/g, ' ').trim();
      name = words ? words.charAt(0).toUpperCase() + words.slice(1) : id;
    }
    const regionKey = region || primary;
    return {
      id,
      kind,
      name,
      ...(regionKey && pinSlug(regionKey) === regionSlug ? { region: regionLabel(regionKey) } : {}),
      value,
    };
  });
}
