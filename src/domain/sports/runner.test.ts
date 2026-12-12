import { describe, expect, it } from 'vitest';
import {
  applyStep, firstOpenStep, runnerKind, runnerQueue, secondsFromMs, sideOrder, stepsFor, stepValue, timerFor,
  type RunnerStep,
} from './runner';
import { libraryEntry } from './testLibrary';
import type { TestRow } from './types';

const entry = (id: string) => libraryEntry(id)!;
const hop = entry('acl.hop.single');
const blank = (id: string): TestRow => ({ measureId: id });

describe('runnerKind', () => {
  it('sorts the tests by how they are entered', () => {
    expect(runnerKind(hop)).toBe('trials');
    expect(runnerKind(entry('endurance.calfraise'))).toBe('trials');
    expect(runnerKind(entry('speed.sprint20'))).toBe('single');
    expect(runnerKind(entry('strength.quad'))).toBe('card');
    expect(runnerKind(entry('knee.lachman'))).toBe('card');
    expect(runnerKind(entry('balance.sebt'))).toBe('row');
    expect(runnerKind(entry('balance.vestibular'))).toBe('row');
    expect(runnerKind(entry('movement.slsquat'))).toBe('row');
  });
});

describe('runnerQueue', () => {
  it('follows the library order and marks what each test needs', () => {
    const q = runnerQueue('aclr', 3);
    expect(q.length).toBeGreaterThan(0);
    const ids = q.map((t) => t.measureId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(q.every((t) => !t.fatigued)).toBe(true);
    const strengthAt = ids.indexOf('strength.quad');
    const hopAt = ids.indexOf('acl.hop.single');
    if (strengthAt >= 0 && hopAt >= 0) expect(strengthAt).toBeLessThan(hopAt);
    expect(q.find((t) => t.measureId === 'strength.quad')?.kind).toBe('card');
  });

  it('a fatigued run is only the fatigued hops of return to sport', () => {
    const q = runnerQueue('aclr', 4, { fatigued: true });
    expect(q.length).toBeGreaterThan(0);
    expect(q.every((t) => t.fatigued && t.required)).toBe(true);
    expect(q.map((t) => t.measureId)).toContain('acl.hop.single');
  });

  it('a fatigued run is empty in a phase that never re-tests fatigued', () => {
    expect(runnerQueue('aclr', 2, { fatigued: true })).toEqual([]);
  });
});

describe('sideOrder and stepsFor', () => {
  it('starts with the uninvolved leg', () => {
    expect(sideOrder('R')).toEqual(['L', 'R']);
    expect(sideOrder('L')).toEqual(['R', 'L']);
    expect(sideOrder(null)).toEqual(['R', 'L']);
  });

  it('a hop: practice, then R1 L1 R2 L2 R3 L3 (uninvolved first), landing per leg, then pain', () => {
    const steps = stepsFor(hop, 'R');
    expect(steps[0]).toEqual({ type: 'practice' });
    const trials = steps.filter((s) => s.type === 'trial');
    expect(trials.map((s) => (s.type === 'trial' ? `${s.side}${s.index + 1}` : ''))).toEqual(['L1', 'R1', 'L2', 'R2', 'L3', 'R3']);
    expect(steps.filter((s) => s.type === 'landing').map((s) => (s.type === 'landing' ? s.side : ''))).toEqual(['L', 'R']);
    expect(steps.at(-1)).toEqual({ type: 'pain' });
    const lastTrial = steps.map((s) => s.type).lastIndexOf('trial');
    const firstLanding = steps.map((s) => s.type).indexOf('landing');
    expect(lastTrial).toBeLessThan(firstLanding);
  });

  it('a test with no landing or practice goes straight to its numbers', () => {
    const steps = stepsFor(entry('endurance.calfraise'), 'L');
    expect(steps.map((s) => s.type)).toEqual(['trial', 'trial', 'pain']);
    expect(steps[0]).toEqual({ type: 'trial', side: 'R', index: 0 });
  });

  it('a one-number test has a value step and pain; card and row tests have none', () => {
    expect(stepsFor(entry('speed.sprint20'), 'R').map((s) => s.type)).toEqual(['value', 'pain']);
    expect(stepsFor(entry('strength.quad'), 'R')).toEqual([]);
    expect(stepsFor(entry('balance.sebt'), 'R')).toEqual([]);
  });
});

describe('applyStep', () => {
  it('writes trials into the leg and keeps them in order', () => {
    let row = blank('acl.hop.single');
    row = applyStep(row, hop, { type: 'trial', side: 'R', index: 0 }, 150);
    row = applyStep(row, hop, { type: 'trial', side: 'R', index: 1 }, 160);
    expect(row.right).toEqual({ trials: [150, 160] });
    expect(row.left).toBeUndefined();
  });

  it('a faulted trial stays in its slot and does not shift the next one', () => {
    let row = blank('acl.hop.single');
    row = applyStep(row, hop, { type: 'trial', side: 'L', index: 0 }, 140);
    row = applyStep(row, hop, { type: 'trial', side: 'L', index: 1 }, 'nojump');
    row = applyStep(row, hop, { type: 'trial', side: 'L', index: 2 }, 145);
    expect(row.left?.trials).toEqual([140, 145]);
    expect(row.left?.slots).toEqual([140, 'nojump', 145]);
  });

  it('entering the same trial again overwrites it, never adds one (Back)', () => {
    let row = blank('acl.hop.single');
    const step: RunnerStep = { type: 'trial', side: 'R', index: 0 };
    row = applyStep(row, hop, step, 150);
    row = applyStep(row, hop, step, 155);
    expect(row.right?.trials).toEqual([155]);
    expect(stepValue(row, hop, step)).toBe(155);
  });

  it('clearing the only trial drops the leg', () => {
    let row = applyStep(blank('acl.hop.single'), hop, { type: 'trial', side: 'R', index: 0 }, 150);
    row = applyStep(row, hop, { type: 'trial', side: 'R', index: 0 }, null);
    expect(row.right).toBeUndefined();
  });

  it('keeps what was already on the row (who measured, tool, fatigued)', () => {
    const base: TestRow = { measureId: 'acl.hop.single', measuredBy: 'AK', tool: 'tape', fatigued: true };
    const row = applyStep(base, hop, { type: 'trial', side: 'R', index: 0 }, 150);
    expect(row).toMatchObject({ measuredBy: 'AK', tool: 'tape', fatigued: true, right: { trials: [150] } });
  });

  it('reads an older row that stored a single value on a leg', () => {
    const base: TestRow = { measureId: 'acl.hop.single', right: { value: 150 } };
    const row = applyStep(base, hop, { type: 'trial', side: 'R', index: 1 }, 160);
    expect(row.right?.trials).toEqual([150, 160]);
  });

  it('writes a one-number test, landing per leg, and pain; clearing removes them', () => {
    const sprint = entry('speed.sprint20');
    let row = applyStep(blank('speed.sprint20'), sprint, { type: 'value' }, 3.4);
    expect(row.value).toBe(3.4);
    row = applyStep(row, sprint, { type: 'pain' }, 2);
    expect(row.pain).toBe(2);
    row = applyStep(row, sprint, { type: 'pain' }, null);
    expect(row.pain).toBeUndefined();

    let hopRow = applyStep(blank('acl.hop.single'), hop, { type: 'landing', side: 'R' }, { quality: 'good' });
    hopRow = applyStep(hopRow, hop, { type: 'landing', side: 'L' }, { quality: 'fair', faults: ['knee_collapse'] });
    expect(hopRow.landing).toEqual({ R: { quality: 'good' }, L: { quality: 'fair', faults: ['knee_collapse'] } });
    hopRow = applyStep(hopRow, hop, { type: 'landing', side: 'R' }, null);
    expect(hopRow.landing).toEqual({ L: { quality: 'fair', faults: ['knee_collapse'] } });
    hopRow = applyStep(hopRow, hop, { type: 'landing', side: 'L' }, null);
    expect(hopRow.landing).toBeUndefined();
  });

  it('the practice step stores nothing', () => {
    const row = blank('acl.hop.single');
    expect(applyStep(row, hop, { type: 'practice' }, null)).toBe(row);
  });
});

describe('firstOpenStep', () => {
  const steps = stepsFor(hop, 'R');

  it('starts at the practice hop when nothing is entered', () => {
    expect(firstOpenStep(blank('acl.hop.single'), hop, steps)).toBe(0);
  });

  it('resumes at the first step with no entry, skipping the practice hop', () => {
    let row = blank('acl.hop.single');
    row = applyStep(row, hop, { type: 'trial', side: 'L', index: 0 }, 140);
    row = applyStep(row, hop, { type: 'trial', side: 'R', index: 0 }, 130);
    const i = firstOpenStep(row, hop, steps);
    expect(steps[i]).toEqual({ type: 'trial', side: 'L', index: 1 });
  });

  it('a faulted trial counts as an entry; a fully entered test returns the step count', () => {
    let row = blank('acl.hop.single');
    for (const s of steps) {
      if (s.type === 'trial') row = applyStep(row, hop, s, s.index === 1 ? 'nojump' : 100 + s.index);
      if (s.type === 'landing') row = applyStep(row, hop, s, { quality: 'good' });
      if (s.type === 'pain') row = applyStep(row, hop, s, 0);
    }
    expect(firstOpenStep(row, hop, steps)).toBe(steps.length);
  });
});

describe('timerFor and secondsFromMs', () => {
  it('the side hop counts down 30 s; held and timed tests use a stopwatch; the rest have none', () => {
    expect(timerFor(entry('acl.hop.side'))).toEqual({ mode: 'countdown', seconds: 30 });
    expect(timerFor(entry('endurance.sidebridge'))).toEqual({ mode: 'stopwatch' });
    expect(timerFor(entry('balance.unipedal'))).toEqual({ mode: 'stopwatch' });
    expect(timerFor(entry('speed.sprint20'))).toEqual({ mode: 'stopwatch' });
    expect(timerFor(hop)).toBeNull();
    expect(timerFor(entry('endurance.calfraise'))).toBeNull();
  });

  it('rounds a stopwatch to a tenth of a second and never goes negative', () => {
    expect(secondsFromMs(3449)).toBe(3.4);
    expect(secondsFromMs(3451)).toBe(3.5);
    expect(secondsFromMs(-5)).toBe(0);
  });
});
