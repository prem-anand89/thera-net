/**
 * Where exactly inside a complaint area it hurts (owner, 2026-12-26): "inner side", "joint line", or typed words. Kept
 * per chosen area in `ComplaintSiteV14.areaSpots`. It is what the patient points to; what the therapist finds on
 * palpation stays in Objective (Tenderness). Optional: a note without it reads and prints exactly as before.
 *
 * THE LISTS BELOW ARE FOR A PHYSIO TO CORRECT. Changing a label is safe: a note keeps the words it was saved with.
 */
import { cleanAreas, COMPLAINT_AREAS } from './complaintAreas';
import type { AreaFace, AreaSpot, ComplaintAreaKey, ComplaintSiteV14 } from './payload';

/** Chart order and FM shorthand: an = front, re = back, me = inner, la = outer. */
export const AREA_FACES: readonly AreaFace[] = ['An', 'Re', 'Me', 'La'];
const FACE: Readonly<Record<AreaFace, string>> = { An: 'Front', Re: 'Back', Me: 'Inner side', La: 'Outer side' };
/** Below the elbow "inner" and "outer" depend on how the hand is turned, so the sides are named by finger. */
const HAND_FACE: Readonly<Record<AreaFace, string>> = { An: 'Palm side', Re: 'Back of hand side', Me: 'Little finger side', La: 'Thumb side' };

const PARTS = ['Upper part', 'Middle part', 'Lower part'] as const;
/** Listed under Pelvis (owner, 2026-12-26); it still asks the abdominal questions, see `isAbdominalComplaint`. */
const LOWER_ABDOMEN = 'Lower abdomen';

export interface AreaSpotOptions {
  readonly faces: readonly { key: AreaFace; label: string }[];
  readonly spots: readonly string[];
}
const opt = (keys: readonly AreaFace[], spots: readonly string[] = [], words: Partial<Record<AreaFace, string>> = {}): AreaSpotOptions => ({
  faces: keys.map((key) => ({ key, label: words[key] ?? FACE[key] })),
  spots,
});

export const AREA_SPOT_OPTIONS: Readonly<Record<ComplaintAreaKey, AreaSpotOptions>> = {
  head: opt(['An', 'Re', 'La'], ['Top of the head', 'Behind the eye'], { An: 'Forehead', Re: 'Back of the head', La: 'Temple' }),
  face: opt([], ['Jaw joint', 'Cheek', 'Around the eye', 'Around the ear', 'Chin / lower jaw']),
  neck: opt(['An', 'Re', 'La'], ['Base of the skull', 'Lower neck'], { La: 'Side' }),
  chest: opt(['An', 'La'], ['Breastbone', 'Upper ribs', 'Lower ribs'], { La: 'Side' }),
  upperBack: opt([], ['Along the spine', 'Beside the spine', 'Between the shoulder blades']),
  abdomen: opt([], ['Upper', 'Around the navel', 'Side']),
  lowBack: opt([], ['Along the spine', 'Beside the spine', 'Belt line', 'Flank']),
  pelvis: opt([], [LOWER_ABDOMEN, 'Pubic bone', 'Sacrum', 'Tailbone', 'Pelvic floor']),
  sij: opt([], []),
  scapula: opt([], ['Top', 'Inner border', 'Lower tip', 'Over the blade']),
  shoulder: opt(['An', 'Re', 'La'], ['Top of the shoulder', 'Deep inside']),
  upperArm: opt(['An', 'Re', 'Me', 'La'], PARTS),
  elbow: opt(['An', 'Re', 'Me', 'La'], ['Point of the elbow']),
  forearm: opt(['An', 'Re', 'Me', 'La'], PARTS, HAND_FACE),
  wrist: opt(['An', 'Re', 'Me', 'La'], ['Base of the thumb'], HAND_FACE),
  hand: opt(['An', 'Re'], ['Thumb', 'Index finger', 'Middle finger', 'Ring finger', 'Little finger', 'Fingertips'], { An: 'Palm', Re: 'Back of the hand' }),
  hip: opt(['An', 'Re', 'La'], ['Deep inside']),
  groin: opt([], ['Groin crease', 'Inner thigh attachment']),
  buttock: opt([], ['Upper', 'Lower', 'Deep inside', 'Sit bone']),
  thigh: opt(['An', 'Re', 'Me', 'La'], PARTS),
  knee: opt(['An', 'Re', 'Me', 'La'], ['Kneecap', 'Above the kneecap', 'Below the kneecap', 'Joint line', 'Deep inside']),
  lowerLeg: opt(['An', 'Re', 'Me', 'La'], PARTS, { An: 'Shin', Re: 'Calf' }),
  ankle: opt(['An', 'Re', 'Me', 'La'], ['Achilles tendon', 'Inner ankle bone', 'Outer ankle bone']),
  foot: opt(['An', 'Re', 'Me', 'La'], ['Arch', 'Ball of the foot', 'Big toe', 'Other toes'], { An: 'Top of the foot', Re: 'Sole' }),
  heel: opt(['Re', 'Me', 'La'], ['Under the heel'], { Re: 'Back of the heel' }),
};

const isFace = (x: unknown): x is AreaFace => (AREA_FACES as readonly unknown[]).includes(x);

/** One area's stored answer, valid parts only (stored data may hold anything); undefined when it says nothing. */
export function cleanSpot(raw: unknown): AreaSpot | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as { faces?: unknown; spots?: unknown; other?: unknown };
  const faces = Array.isArray(r.faces) ? AREA_FACES.filter((f) => (r.faces as unknown[]).some((x) => isFace(x) && x === f)) : [];
  const spots = Array.isArray(r.spots) ? [...new Set(r.spots.filter((s): s is string => typeof s === 'string' && Boolean(s.trim())))] : [];
  const other = typeof r.other === 'string' ? r.other : '';
  if (!faces.length && !spots.length && !other.trim()) return undefined;
  return { ...(faces.length ? { faces } : {}), ...(spots.length ? { spots } : {}), ...(other.trim() ? { other } : {}) };
}

/** An abdominal complaint: the Abdomen, or the Pelvis with "Lower abdomen". It opens Systemic symptoms. */
export const isAbdominalComplaint = (site: ComplaintSiteV14): boolean => {
  const areas = cleanAreas(site.complaintAreas);
  return areas.includes('abdomen') || (areas.includes('pelvis') && Boolean(cleanSpot(site.areaSpots?.pelvis)?.spots?.includes(LOWER_ABDOMEN)));
};

/** The complaint with one area's answer set (an empty one is removed). */
export function withAreaSpot<T extends ComplaintSiteV14>(site: T, area: ComplaintAreaKey, spot: AreaSpot | undefined): T {
  const next = { ...(site.areaSpots ?? {}) };
  const clean = cleanSpot(spot);
  if (clean) next[area] = clean;
  else delete next[area];
  const out = { ...site };
  if (Object.keys(next).length) out.areaSpots = next;
  else delete out.areaSpots;
  return out;
}

/** Drops answers for areas the complaint no longer has. */
export function tidySpots<T extends ComplaintSiteV14>(site: T): T {
  if (!site.areaSpots) return site;
  const areas = cleanAreas(site.complaintAreas);
  let out = site;
  for (const k of Object.keys(site.areaSpots) as ComplaintAreaKey[]) if (!areas.includes(k)) out = withAreaSpot(out, k, undefined);
  return out;
}

const lower = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** "inner side, joint line" for one area; '' when nothing is recorded. */
export function spotWords(area: ComplaintAreaKey, raw: unknown): string {
  const spot = cleanSpot(raw);
  if (!spot) return '';
  const named = new Map(AREA_SPOT_OPTIONS[area].faces.map((f) => [f.key, f.label]));
  return [...(spot.faces ?? []).map((f) => named.get(f) ?? FACE[f]), ...(spot.spots ?? []), spot.other?.trim() ?? '']
    .filter(Boolean)
    .map(lower)
    .join(', ');
}

/**
 * For the end of a complaint's wording: "inner side, joint line". Each area is named when there is more than one, or when
 * the pain radiates (so it cannot be read as the place it radiates to): "knee: inner side; lower leg: calf".
 */
export function sitePhrase(site: ComplaintSiteV14, symptoms: readonly string[] = []): string {
  const areas = cleanAreas(site.complaintAreas);
  const parts = areas.map((a) => ({ a, words: spotWords(a, site.areaSpots?.[a]) })).filter((p) => p.words);
  if (!parts.length) return '';
  const name = areas.length > 1 || (symptoms.includes('Radiating pain') && Boolean(site.radiatesTo?.length));
  return parts.map((p) => (name ? `${lower(COMPLAINT_AREAS[p.a].label)}: ${p.words}` : p.words)).join('; ');
}

/** FM chart shorthand for one segment, from the faces of the complaint's areas on it: "an me". '' when none. */
export function fmLocation(site: ComplaintSiteV14, segment: string): string {
  const faces = new Set(
    cleanAreas(site.complaintAreas)
      .filter((a) => COMPLAINT_AREAS[a].segment === segment)
      .flatMap((a) => cleanSpot(site.areaSpots?.[a])?.faces ?? [])
  );
  return AREA_FACES.filter((f) => faces.has(f)).map((f) => f.toLowerCase()).join(' ');
}
