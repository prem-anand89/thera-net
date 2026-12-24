import { describe, expect, it } from 'vitest';
import {
  cleanExercises, doseText, exerciseHistory, exerciseNames, exercisePrintText, exercisesPrintLine, lastTime, notYetRepeated,
  parseSeconds, repeatExercises, roomToProgress, startingSide, type SessionExercise,
} from './sessionExercises';

const press: SessionExercise = { name: 'Single-leg press', side: 'R', sets: 3, reps: 10, load: '40 kg', effort: 6, pain: 1 };
const session = (date: string, exercises: unknown) => ({ date, note: { noteMode: 'session' as const, updatedAt: `${date}T10:00:00Z`, assessmentPayload: { intervention: { treatments: [], exercises } } } });
const assessment = (date: string) => ({
  date,
  note: {
    noteMode: 'initial' as const, updatedAt: `${date}T10:00:00Z`,
    assessmentPayload: { treatment: { interventionDosage: [
      { category: 'Manual therapy', type: 'Joint mobilisation' },
      { category: 'Therapeutic exercise', type: 'Strengthening', side: 'R', exercises: [{ name: 'Quad sets', sets: 3, reps: 10, hold: 5, home: {}, region: 'knee' }] },
    ] } },
  },
});

describe('dose text', () => {
  it.each<[Partial<SessionExercise>, string]>([
    [{ sets: 3, reps: 10, load: '40 kg' }, '3 × 10, 40 kg'],
    [{ sets: 3, reps: 10, hold: 5 }, '3 × 10, 5 s hold'],
    [{ sets: 3, hold: 45 }, '3 × 45 s'],
    [{ sets: 3, hold: 300 }, '3 × 5 min'],
    [{ sets: 1, hold: 600 }, '10 min'],
    [{ hold: 90 }, '90 s'],
    [{ sets: 2 }, '2 sets'],
    [{ reps: 8 }, '8 reps'],
    [{}, ''],
  ])('%j reads %s', (e, text) => expect(doseText({ name: 'x', ...e })).toBe(text));

  it('prints side, effort and pain in clinical words', () => {
    expect(exercisePrintText(press)).toBe('Single-leg press (R) 3 × 10, 40 kg, RPE 6/10, pain 1/10');
    expect(exercisePrintText({ name: 'Bike', side: 'Both' })).toBe('Bike (both)');
    expect(exercisesPrintLine([press, { name: 'Bike', hold: 600 }])).toBe('Exercises: Single-leg press (R) 3 × 10, 40 kg, RPE 6/10, pain 1/10; Bike 10 min');
    expect(exercisesPrintLine(undefined)).toBe('');
  });
});

describe('parseSeconds', () => {
  it('reads minutes and seconds, and keeps the unit the box had', () => {
    expect(parseSeconds('5 min')).toBe(300);
    expect(parseSeconds('45s')).toBe(45);
    expect(parseSeconds('1.5 min')).toBe(90);
    expect(parseSeconds('30')).toBe(30);
    expect(parseSeconds('12', 600)).toBe(720);
    expect(parseSeconds('40', 30)).toBe(40);
    expect(parseSeconds('0')).toBeNull();
    expect(parseSeconds('5 km')).toBeNull();
    expect(parseSeconds('')).toBeNull();
  });
});

describe('history', () => {
  const history = exerciseHistory([assessment('2026-12-01'), session('2026-12-08', [press]), session('2026-12-10', undefined), session('2026-12-05', [{ ...press, load: '30 kg' }])]);

  it('is newest first, skips notes with no exercises, and reads an assessment with its side', () => {
    expect(history.map((d) => d.date)).toEqual(['2026-12-08', '2026-12-05', '2026-12-01']);
    expect(history[2]!.exercises).toEqual([{ name: 'Quad sets', sets: 3, reps: 10, hold: 5, side: 'R' }]);
  });
  it('finds the last time of the same exercise, however the name is typed', () => {
    expect(lastTime({ name: 'single leg press', side: 'R' }, history)?.exercise.load).toBe('40 kg');
    expect(lastTime({ name: 'Single-leg press' }, history)?.date).toBe('2026-12-08');
    expect(lastTime({ name: 'Single-leg press', side: 'L' }, history)).toBeNull();
    expect(lastTime({ name: 'Hip thrust' }, history)).toBeNull();
  });
  it('prefers the same side over a newer note that left the side open', () => {
    const h = exerciseHistory([session('2026-12-09', [{ name: 'Leg curl', load: '5 kg' }]), session('2026-12-08', [{ name: 'Leg curl', side: 'L', load: '10 kg' }])]);
    expect(lastTime({ name: 'Leg curl', side: 'L' }, h)?.exercise.load).toBe('10 kg');
  });
  it('repeats the last visit without its effort and pain, and never twice', () => {
    const today = repeatExercises([{ name: 'Bike', hold: 600 }], history);
    expect(today).toEqual([{ name: 'Bike', hold: 600 }, { name: 'Single-leg press', side: 'R', sets: 3, reps: 10, load: '40 kg' }]);
    expect(repeatExercises(today, history)).toEqual(today);
    expect(notYetRepeated(today, history)).toEqual([]);
    expect(repeatExercises([], [])).toEqual([]);
  });
  it('drops junk rows', () => {
    expect(cleanExercises([press, null, { name: ' ' }, 'x', {}])).toEqual([press]);
    expect(cleanExercises('x')).toEqual([]);
  });
  it('lists each name once', () => {
    expect(exerciseNames([press, { ...press, side: 'L' }, { name: 'Bike' }])).toEqual(['Single-leg press', 'Bike']);
  });
});

describe('roomToProgress', () => {
  const today: SessionExercise = { name: 'Single-leg press', side: 'R', load: '40 kg' };
  it('needs an easy last time and a knee that was fine the morning after', () => {
    expect(roomToProgress(today, press, 'fine')).toBe(true);
    expect(roomToProgress(today, press, 'settled')).toBe(false);
    expect(roomToProgress(today, press, undefined)).toBe(false);
    expect(roomToProgress(today, { ...press, effort: 8 }, 'fine')).toBe(false);
    expect(roomToProgress(today, { ...press, effort: undefined }, 'fine')).toBe(false);
    expect(roomToProgress(today, { ...press, pain: 4 }, 'fine')).toBe(false);
    expect(roomToProgress(today, undefined, 'fine')).toBe(false);
  });
  it('goes once the load is changed, and is not shown for an unloaded exercise', () => {
    expect(roomToProgress({ ...today, load: '45 kg' }, press, 'fine')).toBe(false);
    expect(roomToProgress({ name: 'x' }, { ...press, load: '' }, 'fine')).toBe(false);
  });
});

it('only a single-leg exercise starts on the injured leg', () => {
  expect(startingSide('Single-leg stand', 'L')).toEqual({ side: 'L' });
  expect(startingSide('Squats', 'L')).toEqual({});
  expect(startingSide('Single leg RDL', null)).toEqual({});
});
