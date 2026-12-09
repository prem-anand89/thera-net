import { describe, expect, it } from 'vitest';
import type { AssessmentPayloadV14 } from '../payload';
import { assessmentPrintModel, type PrintSection } from '../printModel';
import { objectiveSentence } from '../sentences/objective';
import { impressionObservedLine } from '../sentences/located';
import { GOLDEN_LOCATED_CASE } from './cases';

const rowText = (s: PrintSection | undefined, label: string) =>
  s?.rows
    .find((r) => r.label === label)
    ?.lines.map((l) => l.map((x) => x.text).join(''))
    .join(' | ');

function printObjective(p: AssessmentPayloadV14) {
  return assessmentPrintModel(p, { noteId: '3f9a2c1b-0000-4000-8000-000000000000' }).sections.find(
    (s) => s.id === 'objective'
  );
}

describe('golden: located findings and posture (mock-up sentence board)', () => {
  it('prints Observation, Palpation and Posture rows', () => {
    const s = printObjective(GOLDEN_LOCATED_CASE);
    expect(rowText(s, 'Observation')).toBe(
      'Effusion R wrist (mild). Erythema R dorsal wrist. Dinner-fork deformity R wrist. Atrophy: R thenar (marked); R deltoid, R upper trapezius (mild).'
    );
    expect(rowText(s, 'Palpation')).toBe(
      'Tenderness: R anatomical snuffbox (grade II), R upper trapezius. Trigger points: R upper trapezius, R levator scapulae.'
    );
    expect(rowText(s, 'Posture')).toBe(
      'Standing: within normal limits except forward head, protracted shoulders, R shoulder elevated; head held in slight R rotation and side-flexion. Scapular distance R 11 cm, L 9 cm; CVA 48°. Leg length: R shorter by 1.2 cm.'
    );
  });

  it('folds to the short sentence (print uses the same sentence)', () => {
    const want =
      'Observed: R wrist effusion, erythema, dinner-fork deformity; atrophy R thenar, deltoid, upper trapezius. Palpation: tender R snuffbox, upper trapezius; trigger points R upper trapezius, levator scapulae. Posture: forward head, protracted shoulders, R shoulder elevated.';
    expect(objectiveSentence(GOLDEN_LOCATED_CASE, 'fold')).toBe(want);
    expect(objectiveSentence(GOLDEN_LOCATED_CASE, 'print')).toBe(want);
  });

  it('Impression: relevant posture is shown, no wasting hint inside the examined regions', () => {
    expect(impressionObservedLine(GOLDEN_LOCATED_CASE, '')).toBe(
      'forward head, protracted shoulders, R shoulder elevated, head held in slight R rotation and side-flexion'
    );
  });
});
