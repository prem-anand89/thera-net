/**
 * Figures that can exist at all, for the results the ACL goals read (owner, 2026-12-25). Not goals and not cut-offs: those
 * are in aclTemplate.ts. A figure outside its range is a typing slip, so it is refused where it is typed and, when an
 * older note or another card holds one, it is not read as a result (`readMeasure.ts`). Pure.
 */
export interface PlausibleRange { min: number; max: number }

const RANGES: Readonly<Record<string, PlausibleRange>> = {
  'knee.flex.rom': { min: 0, max: 160 },
  // Stored as the joint angle: 60 short of straight to 15 past it.
  'knee.ext.rom': { min: -60, max: 15 },
  'acl.rsi': { min: 0, max: 100 },
  tsk11: { min: 11, max: 44 },
};

export const plausibleRange = (measureId: string): PlausibleRange | undefined => RANGES[measureId];

export function isPlausible(measureId: string, value: number): boolean {
  const r = RANGES[measureId];
  return !r || (value >= r.min && value <= r.max);
}
