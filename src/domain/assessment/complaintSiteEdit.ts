/**
 * Edits to a complaint's areas (complaint-areas plan rev 2, step 3). Pure, so the Chief complaint UI and its tests
 * share one set of rules:
 *  - the main area (first) sets the exam region (`anatomicalRegion` / secondary `region`);
 *  - radiation destinations the new main area cannot reach are dropped, and the radiation side is dropped once it
 *    is no longer asked;
 *  - Head / Face problems follow the head and face areas;
 *  - changing the main region drops aggravating movements the new region does not offer (typed "other" is kept).
 */
import { AGGRAVATING_BY_REGION, bandFromExact } from './catalogs';
import { tidySpots } from './areaSpots';
import { monthsAgo } from './chartLayers';
import {
  cleanAreas,
  COMPLAINT_AREAS,
  derivePrimaryRegion,
  MAX_COMPLAINT_SEGMENTS,
  needsRadiationSide,
  radiationDestinations,
  segmentsOf,
} from './complaintAreas';
import type {
  ChiefComplaintV14,
  ComplaintAreaKey,
  ComplaintSiteV14,
  HeadFaceProblem,
  RegionKey,
  SecondaryComplaintV14,
} from './payload';

const HEAD_PROBLEMS: readonly HeadFaceProblem[] = ['Headache', 'Dizziness / vertigo'];
const FACE_PROBLEMS: readonly HeadFaceProblem[] = ['Jaw (TMJ)', 'Facial palsy', 'Facial pain / TN'];

/** The Head / Face problems the chosen areas offer, in catalogue order. */
export function headFaceProblemsFor(areas: readonly ComplaintAreaKey[], all: readonly HeadFaceProblem[]): HeadFaceProblem[] {
  const head = areas.includes('head');
  const face = areas.includes('face');
  return all.filter((p) => (HEAD_PROBLEMS.includes(p) && head) || (FACE_PROBLEMS.includes(p) && face));
}

/** Can `d` be added as a radiation destination without the complaint passing 3 segments? */
export function canAddDestination(
  areas: readonly ComplaintAreaKey[],
  radiatesTo: readonly ComplaintAreaKey[],
  d: ComplaintAreaKey,
): boolean {
  if (radiatesTo.includes(d)) return true;
  return segmentsOf([...areas, ...radiatesTo, d]).length <= MAX_COMPLAINT_SEGMENTS;
}

/** Keep only destinations the main area can reach; drop the radiation side once it is not asked. */
export function tidyRadiation<T extends ComplaintSiteV14 & { side?: string }>(site: T): T {
  const out = { ...site };
  const areas = cleanAreas(out.complaintAreas);
  const reach = areas.length ? radiationDestinations(areas[0], areas) : [];
  const dests = cleanAreas(out.radiatesTo).filter((d) => reach.includes(d));
  if (dests.length) out.radiatesTo = dests;
  else delete out.radiatesTo;
  if (out.radiationSide && !needsRadiationSide(out)) delete out.radiationSide;
  return out;
}

function keepOffered(list: readonly string[] | undefined, region: RegionKey | ''): string[] {
  const offered = region ? AGGRAVATING_BY_REGION[region] : [];
  return (list ?? []).filter((m) => offered.includes(m));
}

/** The chief complaint with new areas (the first is the main area). */
export function withPrimaryAreas(cc: ChiefComplaintV14, next: readonly ComplaintAreaKey[]): ChiefComplaintV14 {
  const areas = cleanAreas(next);
  const region = derivePrimaryRegion(areas);
  const out: ChiefComplaintV14 = { ...cc, anatomicalRegion: region };
  if (areas.length) out.complaintAreas = areas;
  else delete out.complaintAreas;

  const keptHf = (cc.headFaceProblems ?? []).filter((p) =>
    headFaceProblemsFor(areas, [...HEAD_PROBLEMS, ...FACE_PROBLEMS]).includes(p),
  );
  if (keptHf.length) out.headFaceProblems = keptHf;
  else delete out.headFaceProblems;

  // Clearing the last area keeps them (an accidental ✕ must not lose answers); a new main area drops what it does
  // not offer.
  if (areas.length && region !== (cc.anatomicalRegion ?? '') && cc.painProfile) {
    out.painProfile = { ...cc.painProfile, aggravating: keepOffered(cc.painProfile.aggravating, region) };
  }
  return tidyRadiation(areas.length ? tidySpots(out) : out);
}

/** A secondary complaint with new areas. */
export function withSecondaryAreas(row: SecondaryComplaintV14, next: readonly ComplaintAreaKey[]): SecondaryComplaintV14 {
  const areas = cleanAreas(next);
  const region = derivePrimaryRegion(areas);
  const out: SecondaryComplaintV14 = { ...row };
  if (areas.length) out.complaintAreas = areas;
  else delete out.complaintAreas;
  if (region) out.region = region;
  else delete out.region;
  if (areas.length && region !== (row.region ?? '') && row.aggravating?.length) {
    const kept = keepOffered(row.aggravating, region);
    if (kept.length) out.aggravating = kept;
    else delete out.aggravating;
  }
  return tidyRadiation(areas.length ? tidySpots(out) : out);
}

/** A new secondary complaint holding one area; side and the rest are left for the therapist. */
export function secondaryFromArea(id: string, area: ComplaintAreaKey): SecondaryComplaintV14 {
  const region = COMPLAINT_AREAS[area].region;
  return { id, complaintAreas: [area], ...(region ? { region } : {}) };
}

/**
 * "Make it the primary": the current primary moves to the top of the secondary complaints (areas, side, symptoms,
 * radiation, onset, since and trend, plus a severity from its pain score), and the new primary starts clean on `area`.
 */
export function promoteAreaToPrimary(cc: ChiefComplaintV14, area: ComplaintAreaKey, id: string): ChiefComplaintV14 {
  const oldAreas = cleanAreas(cc.complaintAreas);
  const oldNrs = cc.painProfile?.nrs;
  const movedNrs: SecondaryComplaintV14['nrs'] =
    oldNrs && (oldNrs.current !== undefined || oldNrs.worst !== undefined)
      ? {
          ...(oldNrs.current !== undefined ? { current: oldNrs.current } : {}),
          ...(oldNrs.worst !== undefined ? { worst: oldNrs.worst } : {}),
        }
      : undefined;
  const trend = cc.trend;
  const moved: SecondaryComplaintV14 = tidyRadiation({
    id,
    ...(oldAreas.length ? { complaintAreas: oldAreas } : {}),
    ...(cc.areaSpots ? { areaSpots: cc.areaSpots } : {}),
    ...(cc.anatomicalRegion ? { region: cc.anatomicalRegion } : {}),
    ...(cc.side ? { side: cc.side } : {}),
    ...(cc.primaryComplaint?.length ? { symptoms: [...cc.primaryComplaint] } : {}),
    ...(cc.radiatesTo?.length ? { radiatesTo: [...cc.radiatesTo] } : {}),
    ...(cc.radiationSide ? { radiationSide: cc.radiationSide } : {}),
    ...(cc.onset ? { onset: cc.onset } : {}),
    ...(cc.suddenCause ? { suddenCause: cc.suddenCause } : {}),
    ...(cc.mechanism ? { mechanism: cc.mechanism } : {}),
    ...(cc.injuryDate ? { injuryDate: cc.injuryDate } : {}),
    ...(cc.since ? { since: cc.since } : {}),
    ...(cc.sinceExact ? { sinceExact: cc.sinceExact } : {}),
    ...(cc.firstEpisode ? { firstEpisode: cc.firstEpisode } : {}),
    ...(cc.firstEpisodeAsOf ? { firstEpisodeAsOf: cc.firstEpisodeAsOf } : {}),
    ...(trend ? { trend } : {}),
    ...(movedNrs ? { nrs: movedNrs } : {}),
    ...(cc.painProfile?.aggravating.length ? { aggravating: [...cc.painProfile.aggravating] } : {}),
    ...(cc.painProfile?.aggravatingOther ? { aggravatingOther: cc.painProfile.aggravatingOther } : {}),
    ...(cc.painProfile?.easing.length ? { easing: [...cc.painProfile.easing] } : {}),
  });
  const hasOld = Boolean(oldAreas.length || cc.anatomicalRegion);
  const next: ChiefComplaintV14 = {
    ...cc,
    secondaryComplaints: hasOld ? [moved, ...(cc.secondaryComplaints ?? [])] : cc.secondaryComplaints,
  };
  for (const k of [
    'areaSpots',
    'side',
    'primaryComplaint',
    'radiatesTo',
    'radiationSide',
    'headFaceProblems',
    'painProfile',
    'onset',
    'suddenCause',
    'since',
    'sinceExact',
    'firstEpisode',
    'firstEpisodeAsOf',
    'sinceDerivedFrom',
    'episodePattern',
    'trend',
    'mechanism',
    'injuryDate',
    'postSurgical',
  ] as const) {
    delete next[k];
  }
  return withPrimaryAreas(next, [area]);
}

/** Region → its one obvious area (regions that cover several areas are left for the therapist to pick). */
const OBVIOUS_AREA: Readonly<Partial<Record<RegionKey, ComplaintAreaKey>>> = {
  'Head / Face': 'head',
  'Cervical Spine': 'neck',
  'Thoracic Spine': 'upperBack',
  'Lumbar Spine': 'lowBack',
  Shoulder: 'shoulder',
  Elbow: 'elbow',
  Knee: 'knee',
};

/** The area a body-chart tap on a region means: a region with one obvious area, else its first area (Hip → hip). */
export function areaForRegion(region: string): ComplaintAreaKey | undefined {
  const r = region as RegionKey;
  return (
    OBVIOUS_AREA[r] ??
    (r === 'Hip' ? 'hip' : r === 'Wrist / Hand' ? 'wrist' : r === 'Ankle / Foot' ? 'ankle' : undefined)
  );
}

/**
 * "Still present — add as a secondary complaint?": a secondary complaint from an ongoing past-pain row. Region, side
 * and Since come from the row; the area is set only when the region has one obvious area.
 */
export function secondaryFromPainRow(
  id: string,
  row: { region?: string; area?: string; side?: string; date?: string },
  today: string,
): SecondaryComplaintV14 {
  const out: SecondaryComplaintV14 = { id };
  const region = row.region as RegionKey | undefined;
  const picked = cleanAreas([(row as { area?: string }).area])[0];
  if (picked) {
    // The row names its area: use it as is (its exam region is derived).
    out.complaintAreas = [picked];
    const r = COMPLAINT_AREAS[picked].region;
    if (r) out.region = r;
  } else if (region && region in AGGRAVATING_BY_REGION) {
    out.region = region;
    const area = OBVIOUS_AREA[region];
    if (area) out.complaintAreas = [area];
  }
  if (row.side === 'Left' || row.side === 'Right' || row.side === 'Bilateral') out.side = row.side;
  const months = monthsAgo(row.date, today);
  if (Number.isFinite(months) && months >= 1) {
    out.since = months >= 24 ? 'Years' : bandFromExact(months, 'months');
  }
  return out;
}
