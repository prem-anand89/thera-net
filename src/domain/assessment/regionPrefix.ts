/**
 * The "<Region> — <Name>" naming of exam rows entered under another region ("+ Another region", now the merged
 * region switcher inside the ROM / Strength / Special-test cards).
 *
 * A row taken in a region other than the complaint's own is stored with its region in front of its name
 * ("Lumbar Spine — Flexion") and also carries `region`. The prefix keeps two regions' bare names ("Flexion")
 * apart wherever rows are grouped by name (key findings, pins, the editor cards), and every note saved before
 * the merge already has it, so it stays the stored format. One place splits and builds it, so the editor, the
 * print and the pins never parse it differently. (Claude, 2026-11-29)
 */
import { REGION_KEYS, type RegionKey } from './payload';

export const REGION_PREFIX_SEP = ' — ';

function isRegionKeyString(v: string): v is RegionKey {
  return (REGION_KEYS as readonly string[]).includes(v);
}

/** "Lumbar Spine — " for a region, or '' when there is none. */
export function regionPrefix(region: RegionKey | '' | undefined): string {
  return region ? `${region}${REGION_PREFIX_SEP}` : '';
}

/**
 * Splits a stored row name into the name to show and the region it names.
 * Only a real region key counts as a prefix: "Pain — worse on stairs" is a plain name and comes back unchanged.
 */
export function splitRegionPrefix(stored: string): { display: string; region?: RegionKey } {
  const at = stored.indexOf(REGION_PREFIX_SEP);
  if (at > 0) {
    const head = stored.slice(0, at);
    if (isRegionKeyString(head)) {
      return { display: stored.slice(at + REGION_PREFIX_SEP.length), region: head };
    }
  }
  return { display: stored };
}

/**
 * The name to store for a row typed as `display` under `region`: the complaint's own region (and no region) stays
 * bare, any other region gets its prefix. Already-prefixed names are never prefixed twice.
 */
export function storedRowName(
  display: string,
  region: RegionKey | '' | undefined,
  primary: RegionKey | '' | undefined
): string {
  const trimmed = display.trim();
  if (!trimmed) return '';
  if (splitRegionPrefix(trimmed).region) return trimmed;
  if (!region || region === primary) return trimmed;
  return `${regionPrefix(region)}${trimmed}`;
}
