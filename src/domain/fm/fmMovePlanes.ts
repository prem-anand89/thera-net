/**
 * Owner-approved plane table (2026-12-04).
 * Explicit segment + movement lookup for dashed "Suggest: <plane>" chips in Card 3 (MoVe).
 * No global fallback: any unlisted segment or movement returns `undefined`.
 */
import type { FmPlane, FmSegment } from './fmPayload';

type Rule = readonly [pattern: RegExp, plane: FmPlane | undefined];

// Specific terms are checked BEFORE generic ones (e.g. plantarflexion / lateral flexion before flexion).
const SPINE_RULES: readonly Rule[] = [
  [/side[- ]?flexion|side[- ]?bend|lateral[- ]?flexion/i, 'La'],
  [/rotation/i, undefined],
  [/flexion/i, 'An'],
  [/extension/i, 'Re'],
];

const BALL_SOCKET_RULES: readonly Rule[] = [
  [/internal rotation/i, 'Ir'],
  [/external rotation/i, 'Er'],
  [/abduction/i, 'La'],
  [/adduction/i, 'Me'],
  [/flexion/i, 'An'],
  [/extension/i, 'Re'],
];

const ELBOW_RULES: readonly Rule[] = [
  [/pronation/i, 'Ir'],
  [/supination/i, 'Er'],
  [/flexion/i, 'An'],
  [/extension/i, 'Re'],
];

const WRIST_RULES: readonly Rule[] = [
  [/radial deviation/i, 'La'],
  [/ulnar deviation/i, 'Me'],
  [/flexion/i, 'An'],
  [/extension/i, 'Re'],
];

const KNEE_RULES: readonly Rule[] = [
  [/flexion/i, 'Re'],
  [/extension/i, 'An'],
];

const ANKLE_RULES: readonly Rule[] = [
  [/plantar[- ]?flexion/i, 'Re'],
  [/dorsi[- ]?flexion/i, 'An'],
  [/inversion/i, 'Ir'],
  [/eversion/i, 'Er'],
];

const RULES_BY_SEGMENT: Readonly<Partial<Record<FmSegment, readonly Rule[]>>> = {
  CP1: SPINE_RULES,
  CP2: SPINE_RULES,
  CP3: SPINE_RULES,
  CL: SPINE_RULES,
  TH: SPINE_RULES,
  LU: SPINE_RULES,
  SC: BALL_SOCKET_RULES,
  HU: BALL_SOCKET_RULES,
  CX: BALL_SOCKET_RULES,
  CU: ELBOW_RULES,
  CA: WRIST_RULES,
  GE: KNEE_RULES,
  TA: ANKLE_RULES,
};

/** Suggests an FM plane for an explicit (segment, movement) pair, or `undefined` when none applies. */
export function suggestPlane(segment: FmSegment, movement: string): FmPlane | undefined {
  const rules = RULES_BY_SEGMENT[segment];
  if (!rules) return undefined;
  const text = movement.trim();
  if (!text) return undefined;
  for (const [pattern, plane] of rules) {
    if (pattern.test(text)) return plane;
  }
  return undefined;
}
