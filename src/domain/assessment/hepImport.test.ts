import { describe, expect, it } from 'vitest';
import type { ProgramItem } from '@/domain/hep';
import { exerciseLineFromItem, hepLineFromProgramItem, TREATMENT_FOR_PHASE } from './hepImport';

const item = (over: Partial<ProgramItem> & { title: string }): ProgramItem =>
  ({
    id: over.title,
    programId: 'p',
    sourceExerciseId: null,
    bodyRegion: 'Knee',
    phase: 'strengthening',
    equipment: [],
    instructions: '',
    mediaType: 'none',
    mediaKeys: [],
    mediaCaptions: [],
    sessionsSchedule: [],
    stopIf: '',
    specialInstructions: '',
    sortOrder: 0,
    addedOn: '2026-12-01',
    removedOn: null,
    doseType: 'reps',
    sets: 3,
    reps: 10,
    holdSeconds: null,
    durationSeconds: null,
    restSeconds: 30,
    side: 'both',
    sessionsPerDay: 1,
    optional: false,
    ...over,
  }) as ProgramItem;

describe('hepLineFromProgramItem', () => {
  it('copies the dose, the library id, frequency and the special instruction', () => {
    expect(hepLineFromProgramItem(item({ title: ' Bridge ', sourceExerciseId: 'lib-1', holdSeconds: 5, sessionsPerDay: 2, specialInstructions: 'Squeeze glutes' }))).toEqual({
      name: 'Bridge',
      exerciseId: 'lib-1',
      sets: 3,
      reps: 10,
      hold: 5,
      frequency: '2x/day',
      cue: 'Squeeze glutes',
    });
  });

  it('reads a timed exercise as a hold and leaves three a day without a frequency', () => {
    const l = hepLineFromProgramItem(item({ title: 'Plank', doseType: 'timed', reps: null, durationSeconds: 30, sessionsPerDay: 3 }));
    expect(l).toMatchObject({ name: 'Plank', sets: 3, hold: 30 });
    expect(l.reps).toBeUndefined();
    expect(l.frequency).toBeUndefined();
    expect(l.exerciseId).toBeUndefined();
  });
});

describe('exerciseLineFromItem', () => {
  it('files an item under the treatment for its phase, with dose and library id; marked only for program items', () => {
    const it = item({ title: 'Cat–Camel', sourceExerciseId: 'lib-9', phase: 'mobility', sessionsPerDay: 2, specialInstructions: 'slowly' });
    expect(exerciseLineFromItem(it, true)).toEqual({
      type: 'ROM exercises',
      line: { name: 'Cat–Camel', exerciseId: 'lib-9', sets: 3, reps: 10, home: { frequency: '2x/day', cue: 'slowly' } },
    });
    expect(exerciseLineFromItem(it, false)?.line.home).toBeUndefined();
  });

  it('maps every library phase to a treatment name', () => {
    expect(Object.values(TREATMENT_FOR_PHASE).every((t) => t.length > 0)).toBe(true);
    expect(TREATMENT_FOR_PHASE.balance).toBe('Proprioception/balance training');
    expect(TREATMENT_FOR_PHASE.activation).toBe('Motor control/stabilization');
    expect(TREATMENT_FOR_PHASE.other).toBe('Strengthening (general)');
  });

  it('returns null for an item with no name', () => {
    expect(exerciseLineFromItem(item({ title: ' ' }), true)).toBeNull();
  });
});
