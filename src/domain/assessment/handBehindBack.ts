/** Hand behind back is recorded as the highest point the thumb reaches, not in degrees. */
export const HAND_BEHIND_BACK = 'Hand behind back';
/** Lowest first. */
export const BACK_LEVELS = [
  'Greater trochanter', 'Buttock', 'Sacrum', 'L5', 'L4', 'L3', 'L2', 'L1',
  'T12', 'T11', 'T10', 'T9', 'T8', 'T7', 'T6', 'T5', 'T4', 'T3',
] as const;

export const isLevelMovement = (movement: string): boolean => /hand behind back/i.test(movement);

/** "R 4 levels lower", "equal"; null unless both sides have a level. */
export function levelDifference(r: string | undefined, l: string | undefined): string | null {
  const at = (v: string | undefined) => (BACK_LEVELS as readonly string[]).indexOf(v ?? '');
  const a = at(r);
  const b = at(l);
  if (a < 0 || b < 0) return null;
  const gap = Math.abs(a - b);
  return gap === 0 ? 'equal' : `${a < b ? 'R' : 'L'} ${gap} level${gap === 1 ? '' : 's'} lower`;
}
