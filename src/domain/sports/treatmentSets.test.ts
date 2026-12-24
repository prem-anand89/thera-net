import { describe, expect, it } from 'vitest';
import { roomToProgress, usualExercises, type ExerciseDay } from '../sessionExercises';
import { BASE_PHASES } from './aclTemplate';
import type { PathwayRecord } from './pathway';
import { swellingUp } from './postOp';
import { exerciseCues, goalExercises, limitsOn, phaseExercises, RUN_LEVELS, runLevelOf, runPlan } from './treatmentSets';
import { addDays } from './time';
import type { PathwayLimit, PhaseNumber } from './types';

const SURGERY = '2026-08-01';
const at = (week: number) => addDays(SURGERY, week * 7);
const path = (over: Partial<PathwayRecord> = {}): PathwayRecord => ({
  kind: 'aclr', status: 'active', side: 'R', surgeryDate: SURGERY, phase: 2, templateVersion: 'aclTemplate@1', attachedAt: SURGERY, ...over,
});
const limit = (over: Partial<PathwayLimit>): PathwayLimit => ({ id: 'l', kind: 'exercise', text: '', setBy: 'surgeon', setOn: SURGERY, until: at(12), ...over });

describe('exercise sets', () => {
  it('every phase has exercises, and every goal but swelling, the pre-op hop and giving way', () => {
    for (const p of BASE_PHASES) {
      expect(phaseExercises(p.phase).length).toBeGreaterThan(0);
      for (const g of p.gates) {
        const n = goalExercises(g.id, p.phase).length;
        if (['effusion', 'hop'].includes(g.id)) expect(n).toBe(0);
        else expect(n, `${p.phase} ${g.id}`).toBeGreaterThan(0);
      }
    }
  });
  it('doses stay low to medium', () => {
    for (const p of BASE_PHASES) for (const e of phaseExercises(p.phase)) {
      expect(e.sets ?? 1).toBeLessThanOrEqual(3);
      expect(e.reps ?? 1).toBeLessThanOrEqual(12);
    }
  });
});

describe('cautions', () => {
  const ham = path({ graft: 'hamstring' });
  it('hamstring graft: rest to week 6, light to month 4, Nordics after', () => {
    expect(exerciseCues('Single-leg bridge', ham, at(5))).toEqual(['Hamstring graft: no resisted hamstring work before week 6']);
    expect(exerciseCues('Single-leg RDL', ham, at(8))).toEqual(['Hamstring graft: keep it light until about month 4']);
    expect(exerciseCues('Nordic hamstring', ham, at(12))).toEqual(['Hamstring graft: Nordics from about month 4']);
    expect(exerciseCues('Nordic hamstring', ham, at(20))).toEqual([]);
    expect(exerciseCues('Hamstring stretch', ham, at(2))).toEqual([]);
    expect(exerciseCues('Glute bridge', ham, at(2))).toEqual([]);
  });
  it('meniscus repair: curls to week 6 and loaded bending to week 12, also on a typed exercise', () => {
    const p = path({ graft: 'bptb', procedures: ['meniscus_repair'] });
    expect(exerciseCues('Prone hamstring curls', p, at(3))).toEqual(['Meniscus repair: no resisted hamstring work before week 6']);
    expect(exerciseCues('Prone hamstring curls', p, at(7))).toEqual([]);
    for (const n of ['Single-leg press', 'Step-ups', 'Walking lunges', 'Goblet squat']) expect(exerciseCues(n, p, at(8))).toEqual(['Meniscus repair: no loaded bending past 90° before week 12']);
    expect(exerciseCues('Mini squats', p, at(8))).toEqual([]);
    expect(exerciseCues('Squats', p, at(12))).toEqual([]);
  });
  it('knee extension: range by week, the graft beside it, and never on terminal extension', () => {
    expect(exerciseCues('Knee extension', path({ graft: 'quad_tendon' }), at(8))).toEqual(['90 to 45° until about week 12, or the surgeon’s date', 'Quad tendon graft: build the load slowly']);
    expect(exerciseCues('Terminal knee extension', path(), at(2))).toEqual([]);
    expect(exerciseCues('Knee extension', path(), at(12))).toEqual([]);
  });
  it('a limit set for the patient takes the place of our timing, and one that has ended does not count', () => {
    const p = path({ graft: 'hamstring', limits: [limit({ text: 'No resisted hamstring work', until: at(8) })] });
    expect(exerciseCues('Single-leg RDL', p, at(7))).toEqual(['Limit: No resisted hamstring work, until 26/09/26']);
    expect(exerciseCues('Single-leg RDL', p, at(9))).toEqual(['Hamstring graft: keep it light until about month 4']);
  });
  it('a limit covers only the exercises it is about', () => {
    const on = (l: Partial<PathwayLimit>, name: string) => limitsOn(name, { limits: [limit(l)] }, at(4)).length === 1;
    expect(on({ kind: 'flexion', text: 'Up to 90°' }, 'Heel slides')).toBe(true);
    expect(on({ kind: 'flexion', text: 'Up to 90°' }, 'Quad sets')).toBe(false);
    expect(on({ kind: 'weight_bearing', text: 'Partial' }, 'Heel raises')).toBe(true);
    expect(on({ kind: 'weight_bearing', text: 'Partial' }, 'Straight leg raise')).toBe(false);
    expect(on({ kind: 'other', text: 'Loaded knee extension only from 90 to 45°' }, 'Terminal knee extension')).toBe(false);
    expect(on({ text: 'Deep squats' }, 'Squats')).toBe(true);
    expect(on({ text: 'Deep squats' }, 'Mini squats')).toBe(false);
    expect(on({ text: 'Deep squats' }, 'Single-leg press')).toBe(false);
    expect(on({ text: 'Kneeling' }, 'Quad sets')).toBe(false);
  });
  it('nothing by week without surgery; without a date the phase stands in', () => {
    expect(exerciseCues('Forward hops', path({ kind: 'nonop' }), at(3))).toEqual([]);
    expect(exerciseCues('Forward hops', path({ surgeryDate: undefined, phase: 2 }), at(3))).toEqual(['Landing work usually starts from about week 12']);
    expect(exerciseCues('Forward hops', path({ surgeryDate: undefined, phase: 3 }), at(3))).toEqual([]);
  });
});

describe('return to running', () => {
  const run = (n: number, pain?: number): ExerciseDay => ({ date: at(15), exercises: [{ ...RUN_LEVELS[n - 1]!.exercise, ...(pain !== undefined ? { pain } : {}) }] });
  const plan = (o: Partial<Parameters<typeof runPlan>[0]> = {}) => runPlan({ pathway: path({ phase: 3 }), quad: 85, unmet: [], untested: [], history: [], morningAfter: undefined, ...o });

  it('levels read back from their names', () => expect(RUN_LEVELS.map((l) => runLevelOf(l.exercise.name))).toEqual([1, 2, 3, 4, 5, 6]));
  it('waits for 70% quad strength and says what is missing', () => {
    expect(plan({ quad: 62 })).toMatchObject({ open: false, notes: ['Quad strength first: at least 70% of the other leg (62% now)'] });
    expect(plan({ quad: null })!.notes[0]).toMatch(/not tested yet/);
    expect(plan({ quad: 70 })).toMatchObject({ open: true, level: 1 });
    expect(plan({ pathway: path({ phase: 2 }) })).toBeNull();
  });
  it('goes up after a good morning, stays after pain, and back after soreness', () => {
    expect(plan({ history: [run(2, 1)], morningAfter: 'fine' })!.level).toBe(3);
    expect(plan({ history: [run(2, 4)], morningAfter: 'fine' })!.level).toBe(2);
    expect(plan({ history: [run(2, 1)], morningAfter: 'settled' })!.level).toBe(2);
    expect(plan({ history: [run(2, 1)], morningAfter: 'sore' })!.level).toBe(1);
    expect(plan({ history: [run(6, 0)], morningAfter: 'fine' })!.level).toBe(6);
  });
  it('the morning after says nothing about a run before the last visit', () => {
    expect(plan({ history: [{ date: at(16), exercises: [{ name: 'Squats' }] }, run(3, 1)], morningAfter: 'fine' })!.level).toBe(3);
  });
  it('running without stopping waits for 80%; a repair or revision is told to aim for it from the start', () => {
    expect(plan({ quad: 75, history: [run(4, 0)], morningAfter: 'fine' })).toMatchObject({ level: 4, why: 'Levels 5 and 6 from 80% quad strength (75% now)' });
    expect(plan({ quad: 80, history: [run(4, 0)], morningAfter: 'fine' })!.level).toBe(5);
    expect(plan({ quad: 75, pathway: path({ phase: 3, procedures: ['meniscus_repair'] }) })!.notes).toEqual(['Meniscus repair: aim for 80% quad strength before running (75% now)']);
    expect(plan({ quad: 75, pathway: path({ phase: 3, kind: 'revision' }) })!.notes[0]).toMatch(/^Revision/);
    expect(plan({ unmet: ['Swelling'], untested: ['Knee flexion'] })!.notes).toEqual(['Not met: Swelling', 'Check first: Knee flexion']);
  });
});

describe('hints and usual exercises', () => {
  it('no room to progress when held', () => {
    const e = { name: 'Squats', load: '20 kg', effort: 6 };
    expect(roomToProgress(e, e, 'fine')).toBe(true);
    expect(roomToProgress(e, e, 'fine', true)).toBe(false);
  });
  it('swelling counts when 2+ or gone up, within two weeks', () => {
    const r = (date: string, value: number) => ({ date, value });
    expect(swellingUp([], at(4))).toBe(false);
    expect(swellingUp([r(at(3), 3)], at(4))).toBe(true);
    expect(swellingUp([r(at(2), 1), r(at(3), 2)], at(4))).toBe(true);
    expect(swellingUp([r(at(2), 2), r(at(3), 1)], at(4))).toBe(false);
    expect(swellingUp([r(at(1), 3)], at(4))).toBe(false);
  });
  it('usual: this phase only, once a visit, most used first, the latest dose and never a load', () => {
    const note = (updatedAt: string, ...exercises: object[]) => ({ updatedAt, assessmentPayload: { intervention: { exercises } } });
    const phase: PhaseNumber = 2;
    const found = usualExercises([
      note('2026-10-01', { name: 'Wall sit', sets: 2, hold: 30, phase }, { name: 'Hip thrust', sets: 4, reps: 12, load: '60 kg', phase }),
      note('2026-11-01', { name: 'Hip Thrust', sets: 3, reps: 10, load: '80 kg', phase }, { name: 'Hip thrust', sets: 1, phase }, { name: 'Hops', phase: 3 }),
    ], phase);
    expect(found).toEqual([{ name: 'Hip Thrust', sets: 3, reps: 10, times: 2 }, { name: 'Wall sit', sets: 2, hold: 30, times: 1 }]);
  });
});
