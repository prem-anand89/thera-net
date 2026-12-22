import { emptyPayload } from '../coreAssessment';
import { PAYLOAD_VERSION_V14, REGION_KEYS, type AssessmentPayloadV14, type RegionKey } from './payload';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** v1.3 region keys had no spaces around the slash; unknown regions are left as they are. */
const REGION_FIXES: Record<string, RegionKey> = { 'Wrist/Hand': 'Wrist / Hand', 'Ankle/Foot': 'Ankle / Foot' };
export function upcastRegion(region: unknown): unknown {
  if (typeof region !== 'string') return region;
  return REGION_FIXES[region] ?? region;
}
export const isRegionKey = (v: unknown): v is RegionKey => REGION_KEYS.includes(v as RegionKey);

const RESPONSE_MAP: Record<string, 'Better' | 'Same' | 'Worse'> = { improved: 'Better', unchanged: 'Same', worse: 'Worse' };

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

function romV13(r: Obj): Obj {
  const { active, passive, painProvoked, ...rest } = r;
  const row: Obj = { ...rest, movement: str(r.movement), unit: r.unit === 'cm' ? 'cm' : 'deg' };
  if (num(active) !== undefined) row.active = num(active);
  if (num(passive) !== undefined) row.passive = num(passive);
  if (painProvoked === true || r.painful === true) row.painful = true;
  return row;
}
function strengthV13(r: Obj): Obj {
  const { movement, grade, ...rest } = r;
  const row: Obj = { ...rest, muscle: str(r.muscle) || str(movement) };
  const g = str(grade).replace('/5', '');
  if (/^[0-5][+-]?$/.test(g)) row.grade = g; // 'not-tested' is dropped (untouched means absent)
  return row;
}
const RESULT_V13: Record<string, string> = { positive: 'Positive', negative: 'Negative', inconclusive: 'Equivocal' };
function testV13(r: Obj): Obj {
  const { testId, result, ...rest } = r;
  const row: Obj = { ...rest, test: str(r.test) || str(testId) };
  const res = str(result);
  row.result = RESULT_V13[res] ?? res;
  if (r.side === 'bilateral') delete row.side;
  return row;
}

/**
 * Reads any stored payload (v1.3 or v1.4) as v1.4. Pure; runs at read time and never
 * backfills stored rows. Never drops data it does not recognise. Every field new in 1.4
 * stays absent (never a default value). Idempotent.
 */
export function upcastToV14(stored: Record<string, unknown>): AssessmentPayloadV14 {
  const base = emptyPayload() as unknown as Obj;
  const out: Obj = { ...base, ...stored };
  const alreadyV14 = stored.version === PAYLOAD_VERSION_V14;

  const cc: Obj = isObj(out.chiefComplaint) ? { ...out.chiefComplaint } : {};
  cc.anatomicalRegion = upcastRegion(cc.anatomicalRegion);
  if (Array.isArray(cc.systemicSymptoms)) {
    cc.systemicSymptoms = (cc.systemicSymptoms as unknown[]).flatMap((x) =>
      x === 'Sinus congestion / throat tightness' ? ['Sinus congestion', 'Throat tightness / dysphagia'] : [x],
    );
  }
  // v1.3 kept pain at the top level (`painProfile`, NRS possibly null, free-text aggravating / easing). v1.4 keeps it in
  // `chiefComplaint.painProfile`; map what has a compatible shape so the derived NRS column survives a re-save. The
  // top-level v1.3 block is left in place (never drop data).
  if (!alreadyV14 && cc.painProfile === undefined && isObj(stored.painProfile)) {
    const pp = stored.painProfile;
    const nrsIn = isObj(pp.nrs) ? pp.nrs : {};
    const nrs: { current?: number; best?: number; worst?: number } = {};
    if (num(nrsIn.current) !== undefined) nrs.current = num(nrsIn.current);
    if (num(nrsIn.best) !== undefined) nrs.best = num(nrsIn.best);
    if (num(nrsIn.worst) !== undefined) nrs.worst = num(nrsIn.worst);
    const mapped: Obj = {
      nrs,
      aggravating: str(pp.aggravating).trim() ? [str(pp.aggravating).trim()] : [],
      easing: str(pp.easing).trim() ? [str(pp.easing).trim()] : [],
    };
    if (pp.pattern === 'constant') mapped.pattern = 'Constant';
    else if (pp.pattern === 'intermittent') mapped.pattern = 'Intermittent';
    if (pp.sleepDisturbed === 'no') mapped.sleepDisturbed = false;
    else if (typeof pp.sleepDisturbed === 'string' && pp.sleepDisturbed) mapped.sleepDisturbed = true;
    const hasAny =
      Object.keys(nrs).length > 0 ||
      (mapped.aggravating as string[]).length > 0 ||
      (mapped.easing as string[]).length > 0 ||
      mapped.pattern !== undefined ||
      mapped.sleepDisturbed !== undefined;
    if (hasAny) cc.painProfile = mapped;
  }
  out.chiefComplaint = cc;

  const treatment: Obj = isObj(out.treatment) ? { ...out.treatment } : {};
  if (!alreadyV14 && isObj(treatment.session)) {
    const session: Obj = { ...treatment.session };
    const r = session.response;
    if (typeof r === 'string' && r in RESPONSE_MAP) session.response = RESPONSE_MAP[r];
    else if (r === 'unclear') delete session.response; // "unclear" has no 1.4 value
    treatment.session = session;
  }
  out.treatment = treatment;

  // v1.3 exam rows have their own shape (strength keyed by `movement`, grades like '4/5', null values, lower-case
  // test results). Convert them so anything reading a v1.4 payload (carry-forward, "last:" values) can trust the
  // row shape. Extra fields are kept.
  if (!alreadyV14 && isObj(out.objective)) {
    const o: Obj = { ...out.objective };
    if (Array.isArray(o.rom)) o.rom = (o.rom as unknown[]).filter(isObj).map(romV13);
    if (Array.isArray(o.strength)) o.strength = (o.strength as unknown[]).filter(isObj).map(strengthV13);
    if (Array.isArray(o.specialTests)) o.specialTests = (o.specialTests as unknown[]).filter(isObj).map(testV13);
    out.objective = o;
  }

  // v1.3 red flags (yes / no / not-assessed over the old 10 items) are read-only history; 1.4 asks fresh each visit.
  if (!alreadyV14 && isObj(out.screening)) {
    const { redFlags, ...rest } = out.screening;
    out.screening = rest;
    if (redFlags !== undefined) {
      out.legacy = { ...(isObj(out.legacy) ? out.legacy : {}), redFlagsV13: redFlags };
    }
  }

  out.version = PAYLOAD_VERSION_V14;
  return out as unknown as AssessmentPayloadV14;
}
