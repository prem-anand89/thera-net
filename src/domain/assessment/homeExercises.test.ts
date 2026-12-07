import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from './catalogs';
import { homeExercises, markedExerciseLines } from './homeExercises';
import { buildPatientSummary } from './patientSummary';
import { assessmentPrintModel } from './printModel';
import { planSentence } from './sentences/plan';
import type { AssessmentPayloadV14, ExerciseLineV14, HepLineV14 } from './payload';

function note(opts: { intervention?: ExerciseLineV14[][]; hep?: HepLineV14[] }): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.treatment.interventionDosage = (opts.intervention ?? []).map((exercises, i) => ({
    category: 'Therapeutic exercise' as const,
    type: i === 0 ? 'Strengthening (general)' : 'Stretching',
    exercises,
  }));
  p.hep.exercises = opts.hep;
  return p;
}

describe('homeExercises', () => {
  it('lists only the Intervention exercise lines marked for HEP, with the home details', () => {
    const p = note({
      intervention: [
        [
          { name: 'Bridge', exerciseId: 'lib-1', sets: 3, reps: 10, home: { frequency: 'Daily', cue: 'slow', progression: 'add band' } },
          { name: 'Wall squat', sets: 2, reps: 8 },
        ],
      ],
    });
    expect(markedExerciseLines(p).map((l) => l.name)).toEqual(['Bridge']);
    expect(homeExercises(p)).toEqual([
      { name: 'Bridge', exerciseId: 'lib-1', sets: 3, reps: 10, frequency: 'Daily', cue: 'slow', progression: 'add band' },
    ]);
  });

  it('treats an empty home object as marked', () => {
    expect(homeExercises(note({ intervention: [[{ name: 'Bridge', home: {} }]] }))).toEqual([{ name: 'Bridge' }]);
  });

  it('ignores older-note hep.exercises in homeExercises, print, Visit Summary and sentences', () => {
    const p = note({ hep: [{ name: 'Clamshell', sets: 3, reps: 12, frequency: 'Daily', cue: 'slow' }] });
    expect(homeExercises(p)).toEqual([]);
    expect(planSentence(p, 'fold')).not.toContain('Clamshell');
    const summary = buildPatientSummary(p, {});
    expect(summary.blocks.find((b) => b.key === 'exercises')).toBeUndefined();
    const print = assessmentPrintModel(p, { noteId: 'n-1' });
    const allPrintText = JSON.stringify(print);
    expect(allPrintText).not.toContain('Clamshell');
  });

  it('reaches print, Visit Summary and sentences when marked on an Intervention line', () => {
    const p = note({
      intervention: [
        [{ name: 'Glute bridge', sets: 3, reps: 12, home: { frequency: 'Daily', cue: 'squeeze' } }],
      ],
    });
    expect(homeExercises(p).map((l) => l.name)).toEqual(['Glute bridge']);
    expect(planSentence(p, 'fold')).toContain('Glute bridge');
    const summary = buildPatientSummary(p, {});
    const exBlock = summary.blocks.find((b) => b.key === 'exercises');
    expect(exBlock?.exercises?.map((e) => e.name)).toEqual(['Glute bridge']);
    const print = assessmentPrintModel(p, { noteId: 'n-1' });
    expect(JSON.stringify(print)).toContain('Glute bridge');
  });

  it('lists one exercise once when marked under two treatment types, keeping the fuller copy', () => {
    const p = note({
      intervention: [
        [{ name: 'Bridge', home: {} }],
        [{ name: 'bridge', sets: 3, reps: 10, home: { frequency: 'Daily' } }],
      ],
    });
    const out = homeExercises(p);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ sets: 3, reps: 10, frequency: 'Daily' });
  });

  it('keeps the library id when the fuller copy under another treatment type has none', () => {
    const p = note({
      intervention: [
        [{ name: 'Bridge', sets: 3, reps: 10, home: {} }],
        [{ name: 'Bridge', exerciseId: 'lib-1', home: {} }],
      ],
    });
    expect(homeExercises(p)).toEqual([{ name: 'Bridge', exerciseId: 'lib-1', sets: 3, reps: 10 }]);
  });

  it('matches by library id even when the names differ across two treatment types', () => {
    const p = note({
      intervention: [
        [{ name: 'Glute bridge', exerciseId: 'lib-1', home: {} }],
        [{ name: 'Bridge', exerciseId: 'lib-1', sets: 3, home: {} }],
      ],
    });
    expect(homeExercises(p)).toHaveLength(1);
  });

  it('ignores blank names and notes with no home exercises', () => {
    expect(homeExercises(note({ intervention: [[{ name: ' ', home: {} }]], hep: [{ name: '' }] }))).toEqual([]);
    expect(homeExercises(emptyPayloadV14())).toEqual([]);
  });
});
