import { describe, expect, it } from 'vitest';
import type { Exercise } from '@/domain/hep';
import { itemFromLine, programItemsFromHepLines } from './hepProgramMapping';

const lib = (id: string, title: string, over: Partial<Exercise> = {}): Exercise =>
  ({
    id,
    clinicId: 'c1',
    title,
    otherNames: [],
    bodyRegion: 'Knee',
    alsoRegions: [],
    equipment: ['Mat'],
    phase: 'strengthening',
    positions: [],
    instructions: 'Lie on your back.',
    mediaType: 'stills',
    mediaKeys: ['k1'],
    mediaCaptions: [''],
    thumbKey: null,
    defaultSets: 2,
    doseType: 'reps',
    defaultReps: 12,
    defaultHoldSeconds: null,
    defaultDurationSeconds: null,
    defaultRestSeconds: 30,
    defaultSessionsPerDay: 1,
    side: 'both',
    stopIf: 'Sharp pain',
    isFavorite: false,
    deleted: false,
    version: 1,
    ...over,
  }) as unknown as Exercise;

describe('itemFromLine', () => {
  it('keeps the library text and pictures and lays the line\'s dose and cue over the defaults', () => {
    const item = itemFromLine({ name: 'Bridge', sets: 3, reps: 10, frequency: '2x/day', cue: 'Squeeze', load: '2 kg' }, lib('a', 'Bridge'));
    expect(item).toMatchObject({
      sourceExerciseId: 'a',
      title: 'Bridge',
      instructions: 'Lie on your back.',
      mediaKeys: ['k1'],
      stopIf: 'Sharp pain',
      doseType: 'reps',
      sets: 3,
      reps: 10,
      sessionsPerDay: 2,
      specialInstructions: 'Squeeze. Load: 2 kg',
    });
  });

  it('reads reps + hold as a hold exercise and hold alone as timed', () => {
    expect(itemFromLine({ name: 'x', sets: 2, reps: 5, hold: 10 }, lib('a', 'x'))).toMatchObject({ doseType: 'hold', reps: 5, holdSeconds: 10, durationSeconds: null });
    expect(itemFromLine({ name: 'x', sets: 3, hold: 30 }, lib('a', 'x'))).toMatchObject({ doseType: 'timed', reps: null, holdSeconds: null, durationSeconds: 30, sets: 3 });
  });

  it('keeps the library dose when the line has none, and notes every-other-day or as-needed in the instruction', () => {
    const item = itemFromLine({ name: 'x', frequency: 'EOD' }, lib('a', 'x'));
    expect(item).toMatchObject({ sets: 2, reps: 12, doseType: 'reps', sessionsPerDay: 1, specialInstructions: 'Every other day' });
    expect(itemFromLine({ name: 'x', frequency: 'PRN', cue: 'When stiff' }, lib('a', 'x')).specialInstructions).toBe('When stiff. As needed');
  });
});

describe('programItemsFromHepLines', () => {
  const library = [lib('a', 'Bridge'), lib('b', 'Clamshell', { otherNames: ['clams'] })];

  it('matches by id or exact name, lists the rest as unmatched, and reports the links to save back', () => {
    const r = programItemsFromHepLines(
      [{ name: 'Typed bridge', exerciseId: 'a' }, { name: 'clams', sets: 2, reps: 15 }, { name: 'Mystery drill', sets: 1, reps: 5 }, { name: '' }],
      library,
    );
    expect(r.items.map((i) => i.sourceExerciseId)).toEqual(['a', 'b']);
    expect(r.unmatched.map((l) => l.name)).toEqual(['Mystery drill']);
    expect(r.linked).toEqual({ 'typed bridge': 'a', clams: 'b' });
  });

  it('adds a library exercise once even if two lines name it', () => {
    const r = programItemsFromHepLines([{ name: 'Bridge' }, { name: 'bridge', sets: 5 }], library);
    expect(r.items).toHaveLength(1);
  });
});
