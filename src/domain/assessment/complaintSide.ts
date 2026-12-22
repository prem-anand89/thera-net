import type { AssessmentPayloadV14, Side } from './payload';

/** The involved side for findings in `region`: that region's own complaint decides (the chief complaint first, then
 *  a secondary complaint). A region with no complaint of its own follows the chief complaint. */
export function complaintSideFor(
  cc: AssessmentPayloadV14['chiefComplaint'],
  region: string | undefined
): Side | undefined {
  if (!region || region === cc.anatomicalRegion) return cc.side;
  const secondary = (cc.secondaryComplaints ?? []).find((c) => c.region === region);
  return secondary ? secondary.side : cc.side;
}
