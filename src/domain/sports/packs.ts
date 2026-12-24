/**
 * Which packs unlock for an assessment (spec section 3). Pure. Three facts plus one derived fact decide:
 * problem (region / niggle region / check-up), known condition (pathway), the person (athlete profile) and
 * chronicity (suggested only). Tolerates a null patient and payload fields that older rows lack.
 */
import type { AssessmentPayloadV14, RegionKey } from '../assessment/payload';
import { regionsForAreas } from '../assessment/complaintAreas';
import type { AthleteProfile } from '../athleteProfile';
import { isAclPathwayEnabled } from './aclSwitch';

export type PackId = 'region' | 'pathway' | 'checkup' | 'sport' | 'chronic';

export interface UnlockedPack {
  id: PackId;
  label: string;
  /** Where it came from, shown on the Context chip. */
  reason: string;
  /** Suggested (not yet attached or confirmed): pathway from History, chronic from duration. */
  suggested?: boolean;
  /** Region packs: the exam region. One entry per region. */
  region?: RegionKey;
}

/** The only patient fields packs read. Both may be missing on older patients. */
export interface PacksPatient {
  athleteProfile?: Pick<AthleteProfile, 'sport' | 'level'> | null;
  dateOfBirth?: string | null;
}

export interface PacksOptions {
  /** Override the ACL switch (tests). Defaults to `isAclPathwayEnabled()`. */
  aclEnabled?: boolean;
}

export interface PacksResult {
  packs: UnlockedPack[];
  /** What the pathway pack WOULD be when the switch is off (null when it would not unlock, or when it is on). The UI says nothing. */
  withheldPathway: UnlockedPack | null;
}

const ACL_RE = /\b(acl|aclr)\b|anterior cruciate/i;
const looksLikeAcl = (s: unknown): boolean => typeof s === 'string' && ACL_RE.test(s);

/** Nothing in the payload types niggles yet (check-up card, later step); read defensively. */
interface NiggleLike { region?: string }

function regionsOf(p: Partial<AssessmentPayloadV14>): RegionKey[] {
  const out: RegionKey[] = [];
  const add = (r: unknown) => {
    if (typeof r === 'string' && r && !out.includes(r as RegionKey)) out.push(r as RegionKey);
  };
  const cc = p.chiefComplaint;
  if (!p.checkup) {
    // Prefer the areas (they derive the exam region); older notes only have anatomicalRegion.
    for (const r of regionsForAreas(cc?.complaintAreas)) add(r);
    add(cc?.anatomicalRegion);
    for (const sc of cc?.secondaryComplaints ?? []) {
      for (const r of regionsForAreas(sc?.complaintAreas)) add(r);
      add(sc?.region);
    }
  }
  const niggles = (p as { niggles?: NiggleLike[] }).niggles;
  if (Array.isArray(niggles)) for (const n of niggles) add(n?.region);
  return out;
}

function sinceMonths(cc: AssessmentPayloadV14['chiefComplaint'] | undefined): number | null {
  const e = cc?.sinceExact;
  if (e && typeof e.n === 'number') {
    const n = e.to ?? e.n;
    switch (e.unit) {
      case 'days': return n / 30.44;
      case 'weeks': return n / 4.345;
      case 'months': return n;
      case 'years': return n * 12;
    }
  }
  switch (cc?.since) {
    case '3-6 months': return 3.5; // band starts at 3 months: counted as over 3 months
    case '6+ months': return 6;
    case 'Years': return 12;
    case '<1 week': case '1-4 weeks': case '1-3 months': return 0;
    default: return null;
  }
}

function pathwayFromHistory(p: Partial<AssessmentPayloadV14>): string | null {
  const cc = p.chiefComplaint;
  if (looksLikeAcl(cc?.postSurgical?.procedure) || looksLikeAcl(cc?.postSurgical?.surgeryType)) {
    return 'ACL surgery in the complaint';
  }
  for (const s of p.history?.surgeries ?? []) {
    if (looksLikeAcl(s?.procedure) || looksLikeAcl(s?.detail)) return 'ACL surgery in History';
  }
  if (looksLikeAcl(p.impression?.workingDiagnosis)) return 'ACL in the working diagnosis';
  if (looksLikeAcl(cc?.presentingProblem) || (cc?.primaryComplaint ?? []).some(looksLikeAcl)) {
    return 'ACL in the complaint';
  }
  return null;
}

const PATHWAY_LABEL = 'ACL pathway';

function compute(payload: Partial<AssessmentPayloadV14>, patient: PacksPatient | null | undefined, aclOn: boolean): PacksResult {
  const packs: UnlockedPack[] = [];

  for (const region of regionsOf(payload)) {
    packs.push({ id: 'region', label: region, reason: 'From the complaint', region });
  }

  let pathway: UnlockedPack | null = null;
  const rec = payload.pathway;
  if (rec) {
    pathway = { id: 'pathway', label: PATHWAY_LABEL, reason: `Attached, phase ${rec.phase}` };
  } else {
    const why = pathwayFromHistory(payload);
    if (why) pathway = { id: 'pathway', label: PATHWAY_LABEL, reason: `${why} (suggested)`, suggested: true };
  }
  let withheldPathway: UnlockedPack | null = null;
  if (pathway) {
    if (aclOn) packs.push(pathway);
    else withheldPathway = pathway;
  }

  if (payload.checkup) packs.push({ id: 'checkup', label: 'Check-up', reason: 'No problem: check-up' });

  const sport = patient?.athleteProfile?.sport?.trim();
  if (sport) packs.push({ id: 'sport', label: sport, reason: 'Athlete profile' });

  const months = sinceMonths(payload.chiefComplaint);
  const recurrent = payload.chiefComplaint?.episodePattern === 'Recurrent' || payload.chiefComplaint?.episodePattern === 'Chronic';
  if (!payload.checkup && ((months !== null && months > 3) || recurrent)) {
    packs.push({
      id: 'chronic',
      label: 'Chronic',
      reason: months !== null && months > 3 ? 'Present for more than 3 months' : 'Recurrent course',
      suggested: true,
    });
  }
  return { packs, withheldPathway };
}

/** Same as `unlockedPacks` plus the pathway pack the switch is withholding. */
/** The id stored in `packsDismissed`: a region pack is dismissed per region ("region:Knee"); the bare id dismisses all. */
export function packKey(p: UnlockedPack): string {
  return p.region ? `${p.id}:${p.region}` : p.id;
}

export function unlockedPacksDetailed(
  payload: Partial<AssessmentPayloadV14> | null | undefined,
  patient: PacksPatient | null | undefined,
  previous?: Partial<AssessmentPayloadV14> | null,
  opts: PacksOptions = {},
): PacksResult {
  // The switch stops new pathways; one already attached always shows.
  const aclOn = opts.aclEnabled ?? (isAclPathwayEnabled() || !!payload?.pathway);
  const dismissed = new Set(payload?.packsDismissed ?? []);
  const now = compute(payload ?? {}, patient, aclOn);
  const packs = [...now.packs];
  let withheld = now.withheldPathway;

  if (previous) {
    // Re-assessment: the same packs as last time (what last time dismissed stays gone).
    const last = compute(previous, patient, aclOn);
    for (const pk of last.packs.filter((x) => x.id !== 'checkup' && !(previous.packsDismissed ?? []).some((d) => d === x.id || d === packKey(x)))) {
      if (!packs.some((x) => x.id === pk.id && x.region === pk.region)) {
        packs.push({ ...pk, reason: 'Same as last time' });
      }
    }
    withheld ??= last.withheldPathway;
  }

  const keep = (x: UnlockedPack) => !dismissed.has(x.id) && !dismissed.has(packKey(x));
  return { packs: packs.filter(keep), withheldPathway: withheld && keep(withheld) ? withheld : null };
}

export function unlockedPacks(
  payload: Partial<AssessmentPayloadV14> | null | undefined,
  patient: PacksPatient | null | undefined,
  previous?: Partial<AssessmentPayloadV14> | null,
  opts: PacksOptions = {},
): UnlockedPack[] {
  return unlockedPacksDetailed(payload, patient, previous, opts).packs;
}
