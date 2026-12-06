import { describe, expect, it } from 'vitest';
import type { ProgramItem } from '@/domain/hep';
import { hepLineFromProgramItem, importProgramItems } from './hepImport';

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
