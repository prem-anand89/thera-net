import { describe, expect, it } from 'vitest';
import { fillEmptyDose, libraryDoseFor } from './libraryDose';

describe('libraryDoseFor', () => {
  it('reps exercise: sets, reps and frequency', () => {
    expect(libraryDoseFor({ doseType: 'reps', defaultSets: 3, defaultReps: 12, defaultHoldSeconds: null, defaultDurationSeconds: null, defaultSessionsPerDay: 2 })).toEqual({
      sets: 3, reps: 12, frequency: '2x/day',
    });
  });
  it('hold exercise: adds the hold; timed exercise: the duration is the hold and there are no reps', () => {
    expect(libraryDoseFor({ doseType: 'hold', defaultSets: 2, defaultReps: 5, defaultHoldSeconds: 10, defaultDurationSeconds: null, defaultSessionsPerDay: 1 })).toEqual({
      sets: 2, reps: 5, hold: 10, frequency: 'Daily',
    });
    expect(libraryDoseFor({ doseType: 'timed', defaultSets: 3, defaultReps: null, defaultHoldSeconds: null, defaultDurationSeconds: 30, defaultSessionsPerDay: 3 })).toEqual({
      sets: 3, hold: 30,
    });
  });
  it('an exercise with no saved dose gives nothing', () => {
    expect(libraryDoseFor({})).toEqual({});
  });
});

describe('fillEmptyDose', () => {
  it('fills only what the line has not got, so typed numbers stay', () => {
    expect(fillEmptyDose({ sets: 4 }, { sets: 3, reps: 12, hold: 5 })).toEqual({ reps: 12, hold: 5 });
    expect(fillEmptyDose({ sets: 4, reps: 8, hold: 2 }, { sets: 3, reps: 12, hold: 5 })).toEqual({});
  });
  it('frequency only when asked and not already set', () => {
    expect(fillEmptyDose({}, { frequency: 'Daily' })).toEqual({});
    expect(fillEmptyDose({}, { frequency: 'Daily' }, { frequency: true })).toEqual({ frequency: 'Daily' });
    expect(fillEmptyDose({ frequency: 'EOD' as const }, { frequency: 'Daily' }, { frequency: true })).toEqual({});
  });
});
