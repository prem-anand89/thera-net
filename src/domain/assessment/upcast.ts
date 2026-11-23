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
