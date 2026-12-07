import { describe, expect, it } from 'vitest';
import type { ProgramItem } from '@/domain/hep';
import type { Exercise } from '@/domain/hep';
import { addInterventionExercisesToHome, hepLineFromProgramItem, importProgramItems } from './hepImport';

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

describe('importProgramItems', () => {
  it('adds current items in program order and leaves removed ones out', () => {
    const r = importProgramItems(
      [item({ title: 'B', sortOrder: 2 }), item({ title: 'A', sortOrder: 1 }), item({ title: 'Gone', removedOn: '2026-12-02' })],
      [],
    );
    expect(r.lines.map((l) => l.name)).toEqual(['A', 'B']);
    expect(r).toMatchObject({ added: 2, skipped: 0 });
  });

  it('skips an exercise already listed by library id or by name and never edits existing lines', () => {
    const existing = [{ name: 'Bridge (typed)', exerciseId: 'lib-1', sets: 1 }, { name: 'Clamshell', sets: 2, reps: 8 }];
    const r = importProgramItems(
      [item({ title: 'Bridge', sourceExerciseId: 'lib-1' }), item({ title: 'clamshell' }), item({ title: 'Squat' })],
      existing,
    );
    expect(r.lines).toEqual([...existing, expect.objectContaining({ name: 'Squat' })]);
    expect(r).toMatchObject({ added: 1, skipped: 2 });
  });

  it('drops the empty placeholder row only when something is added', () => {
    const blank = [{ name: '' }];
    expect(importProgramItems([item({ title: 'Squat' })], blank).lines.map((l) => l.name)).toEqual(['Squat']);
    expect(importProgramItems([], blank).lines).toEqual(blank);
  });
});

describe('addInterventionExercisesToHome', () => {
  const bridge = {
    id: 'lib-1', title: 'Bridge', otherNames: [], doseType: 'hold', defaultSets: 3, defaultReps: 10, defaultHoldSeconds: 5,
    defaultDurationSeconds: null, defaultSessionsPerDay: 1,
  } as unknown as Exercise;

  it('keeps the typed dose, and a library match adds the link, the empty dose and the frequency', () => {
    const r = addInterventionExercisesToHome([{ name: 'Bridge', sets: 5 }, { name: 'Clamshell', reps: 12, load: ' band ' }], [], [bridge]);
    expect(r.added).toBe(2);
    expect(r.lines).toEqual([
      { name: 'Bridge', exerciseId: 'lib-1', sets: 5, reps: 10, hold: 5, frequency: 'Daily' },
      { name: 'Clamshell', reps: 12, load: 'band' },
    ]);
  });

  it('skips exercises already listed (by library id or name) and drops a blank placeholder row', () => {
    const r = addInterventionExercisesToHome(
      [{ name: 'bridge' }, { name: 'Squat' }],
      [{ name: '' }, { name: 'Bridge', exerciseId: 'lib-1' }],
      [bridge],
    );
    expect(r.skipped).toBe(1);
    expect(r.lines.map((l) => l.name)).toEqual(['Bridge', 'Squat']);
  });

  it('returns the lines unchanged when nothing is added', () => {
    const existing = [{ name: '' }];
    const r = addInterventionExercisesToHome([{ name: '' }], existing);
    expect(r.added).toBe(0);
    expect(r.lines).toEqual(existing);
  });
});
