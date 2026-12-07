import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from './catalogs';
import { homeExercises, markedExerciseLines } from './homeExercises';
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
          { name: 'Bridge', exerciseId: 'lib-1', sets: 3, reps: 10, home: { frequency: 'Daily', cue: 'slow', teachBack: 'Correct' } },
          { name: 'Wall squat', sets: 2, reps: 8 },
        ],
      ],
    });
    expect(markedExerciseLines(p).map((l) => l.name)).toEqual(['Bridge']);
    expect(homeExercises(p)).toEqual([
      { name: 'Bridge', exerciseId: 'lib-1', sets: 3, reps: 10, frequency: 'Daily', cue: 'slow', teachBack: 'Correct' },
    ]);
  });

  it('treats an empty home object as marked', () => {
    expect(homeExercises(note({ intervention: [[{ name: 'Bridge', home: {} }]] }))).toEqual([{ name: 'Bridge' }]);
  });

  it('adds older-note Home exercises after the marked lines', () => {
    const p = note({ intervention: [[{ name: 'Bridge', home: {} }]], hep: [{ name: 'Clamshell', reps: 12 }] });
    expect(homeExercises(p).map((l) => l.name)).toEqual(['Bridge', 'Clamshell']);
  });

  it('lists one exercise once when it is marked under two treatment types or also in Home exercises', () => {
    const p = note({
      intervention: [[{ name: 'Bridge', home: {} }], [{ name: 'bridge', sets: 3, reps: 10, home: { frequency: 'Daily' } }]],
      hep: [{ name: 'Bridge', reps: 5 }],
    });
    const out = homeExercises(p);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ sets: 3, reps: 10, frequency: 'Daily' });
  });

  it('keeps the library id when the fuller copy has none', () => {
    const p = note({ intervention: [[{ name: 'Bridge', sets: 3, reps: 10, home: {} }]], hep: [{ name: 'Bridge', exerciseId: 'lib-1' }] });
    expect(homeExercises(p)).toEqual([{ name: 'Bridge', exerciseId: 'lib-1', sets: 3, reps: 10 }]);
  });

  it('matches by library id even when the names differ', () => {
    const p = note({
      intervention: [[{ name: 'Glute bridge', exerciseId: 'lib-1', home: {} }]],
      hep: [{ name: 'Bridge', exerciseId: 'lib-1', sets: 3 }],
    });
    expect(homeExercises(p)).toHaveLength(1);
  });

  it('ignores blank names and notes with no home exercises', () => {
    expect(homeExercises(note({ intervention: [[{ name: ' ', home: {} }]], hep: [{ name: '' }] }))).toEqual([]);
    expect(homeExercises(emptyPayloadV14())).toEqual([]);
  });
});
