/** Fixture builders for the sports engine tests. Notes are plain objects (no Dexie). */
import type { NoteLike } from '../readMeasure';

export const ENROLLMENT = 'enr-1';
/** Right knee ACLR, surgery 2026-01-12. */
export const SURGERY = '2026-01-12';

export function note(
  id: string, date: string, payload: Record<string, unknown> | null,
  extra: Partial<NoteLike> = {},
): NoteLike {
  return {
    id, enrollmentId: ENROLLMENT, status: 'completed', noteMode: 'followup',
    assessmentPayload: payload === null ? null : { clinicalDate: date, ...payload },
    updatedAt: `${date}T10:00:00.000Z`, ...extra,
  };
}

export const trials = (...t: number[]) => ({ trials: t });

/** A battery test row. */
export function row(
  measureId: string,
  right: number[] | undefined,
  left: number[] | undefined,
  extra: Record<string, unknown> = {},
) {
  return {
    measureId,
    ...(right ? { right: { trials: right } } : {}),
    ...(left ? { left: { trials: left } } : {}),
    ...extra,
  };
}

export const tests = (...rows: unknown[]) => ({ objective: { tests: rows } });

/** Landing per leg on a hop row. */
export const landing = (r: 'good' | 'fair' | 'poor', l: 'good' | 'fair' | 'poor' = 'good') => ({
  landing: { R: { quality: r }, L: { quality: l } },
});

const ENDURANCE = ['endurance.bridge', 'endurance.calfraise', 'endurance.sidebridge', 'endurance.slrise'];

/** Endurance rows with the given involved (R) / uninvolved (L) values. */
export function enduranceRows(r: number, l: number) {
  return ENDURANCE.map((id) => row(id, [r], [l]));
}

/** Pre-op: healthy (left) leg baseline. Right is the injured leg. */
export const PRE_OP_NOTE = note('n-preop', '2025-12-20', {
  generalHealth: { weightKg: 70 },
  ...tests(
    row('acl.hop.single', [180, 181, 179], [200, 202, 198], landing('good')),
    row('strength.quad', [300], [340], { tool: 'hhd', unit: 'N', position: 'seated 90' }),
  ),
});
