import { describe, expect, it } from 'vitest';
import {
  conditionsKey, sebtAnteriorDiff, sebtAnteriorDiffNote, sebtLeg, sebtPercentOfLegLength, vestibularLegResult,
} from './balance';
import { baselineAnchor, baselineFrom, compareValue, lsiOf, lsiVsBaseline, meanOfTrials, summariseReading } from './derive';
import { loadEpisodeNotes, readingsOf } from './episode';
import {
  confirmationSnapshot, DEFAULT_LSI_TARGET, effectiveGate, evaluateGate, evaluateGates, type GateContext,
} from './gates';
import { lsiBasisOf } from './measures';
import { lsiTargetFor, phaseBattery } from './batteryPlan';
import { phaseDef } from './aclTemplate';
import { libraryEntry, TEST_LIBRARY } from './testLibrary';
import { noteClinicalDate, readMeasure } from './readMeasure';
import { ENROLLMENT, note, row, tests } from './__fixtures__/aclEpisode';

const read = (date: string, r: unknown, id: string) => readMeasure(note('x', date, tests(r)), id)!;

describe('1. strength LSI on the peak', () => {
  it('declares the basis once per measure', () => {
    expect(lsiBasisOf('strength.quad')).toBe('peak');
    expect(lsiBasisOf('strength.hamstring')).toBe('peak');
    expect(lsiBasisOf('acl.hop.single')).toBe('mean');
    expect(lsiBasisOf('balance.unipedal')).toBe('mean');
  });
  it('compares best trials for strength, means for hops', () => {
    const q = read('2026-06-01', row('strength.quad', [200, 250, 300], [300, 300, 300], { tool: 'hhd' }), 'strength.quad');
    expect(compareValue(q.right!, 'strength.quad')).toBe(300);
    expect(lsiOf(q, 'R').lsi).toBe(100); // peak 300 vs 300 (the mean would give 83.3)
    const h = read('2026-06-01', row('acl.hop.single', [150, 150, 180], [180, 180, 180]), 'acl.hop.single');
    expect(lsiOf(h, 'R').lsi).toBe(88.9);
  });
  it('peak-only entry on one leg and 3 trials on the other compare peak against peak', () => {
    const n = note('s', '2026-06-01', {
      objective: { strength: [
        { muscle: 'Quadriceps', side: 'R', peak: 270, unit: 'N', position: 'seated' },
        { muscle: 'Quadriceps', side: 'L', trials: [240, 280, 300], unit: 'N', position: 'seated' },
      ] },
    });
    const r = readMeasure(n, 'strength.quad')!;
    expect(lsiOf(r, 'R').lsi).toBe(90); // 270 / 300
    expect(summariseReading(r, 'R', null).lsi.lsi).toBe(90);
  });
  it('baseline comparison uses the peak too', () => {
    const base = read('2025-12-01', row('strength.quad', [300], [200, 300, 400], { tool: 'hhd' }), 'strength.quad');
    const b = baselineFrom([base], 'R', '2026-01-12')!;
    const now = read('2026-06-01', row('strength.quad', [320, 300], [400, 300], { tool: 'hhd' }), 'strength.quad');
    expect(lsiVsBaseline(now, 'R', b)).toBe(80); // 320 / 400
  });
});

describe('2. healthy baseline anchor', () => {
  const pre = read('2025-12-01', row('acl.hop.single', [180], [200]), 'acl.hop.single');
  const post = read('2026-03-01', row('acl.hop.single', [150], [190]), 'acl.hop.single');
  it('op: the surgery date', () => {
    expect(baselineFrom([pre, post], 'R', '2026-01-12')?.side.value).toBe(200);
  });
  it('non-op with an injury date: readings strictly before it', () => {
    expect(baselineFrom([pre, post], 'R', undefined, '2026-02-01')?.side.value).toBe(200);
    expect(baselineFrom([pre, post], 'R', undefined, '2025-12-01')).toBeNull(); // strictly before
    expect(baselineFrom([pre, post], 'R', null, '2026-02')?.side.value).toBe(200); // month only
  });
  it('the surgery date wins over the injury date', () => {
    expect(baselineAnchor('2026-01-12', '2025-06-01')).toBe('2026-01-12');
  });
  it('no anchor, no baseline', () => {
    expect(baselineFrom([pre, post], 'R', undefined, undefined)).toBeNull();
    expect(baselineFrom([pre, post], 'R', '', 'soon')).toBeNull();
  });
  it('the gate context carries the injury date', () => {
    const c: GateContext = {
      involved: 'R', injuryDate: '2026-02-01', onDate: '2026-06-01',
      episode: loadEpisodeNotes([
        note('a', '2025-12-01', tests(row('acl.hop.single', [180], [200]))),
        note('b', '2026-05-01', tests(row('acl.hop.single', [120], [150]))),
      ], ENROLLMENT),
    };
    const g = evaluateGate({ ...phaseDef('nonop', 3).gates.find((x) => x.id === 'hops')! }, c);
    expect(g.value).toBe(80);
    const all = readingsOf(c.episode, 'acl.hop.single');
    expect(baselineFrom(all, 'R', c.surgeryDate, c.injuryDate)?.date).toBe('2025-12-01');
  });
});

describe('3. per-patient LSI target', () => {
  const eps = (r: number[], l: number[], id = 'acl.hop.single') =>
    loadEpisodeNotes([note('a', '2026-09-01', tests(
      row(id, r, l, id.startsWith('strength') ? { tool: 'hhd' } : {}),
      ...(id === 'acl.hop.single' ? [row('acl.hop.triple', r, l)] : []),
    ))], ENROLLMENT);
  const ctx = (episode: ReturnType<typeof eps>, extra: Partial<GateContext> = {}): GateContext =>
    ({ involved: 'R', surgeryDate: '2026-01-12', onDate: '2026-12-01', episode, ...extra });
  const hops4 = phaseDef('aclr', 4).gates.find((g) => g.id === 'hops')!;

  it('defaults to 90 and 95 raises the RTS LSI gates only', () => {
    const e = eps([92], [100]);
    expect(evaluateGate(hops4, ctx(e)).status).toBe('met');
    const g95 = evaluateGate(hops4, ctx(e, { lsiTarget: 95 }));
    expect(g95.status).toBe('not_met');
    expect(g95.label).toBe('Hop LSI at least 95%');
    expect(g95.reason).toMatch(/needs at least 95%/);
  });
  it('phase 4 quad, hamstring, hops and fatigued hops follow it; phase 3 exit hops stay at 90; others do not', () => {
    const follows = (phase: 3 | 4) => phaseDef('aclr', phase).gates.filter((g) => g.rtsLsi).map((g) => g.id);
    expect(follows(3)).toEqual([]);
    expect(effectiveGate(phaseDef('aclr', 3).gates.find((g) => g.id === 'hops')!, 95).threshold).toBe(90);
    expect(follows(4)).toEqual(['quad', 'hamstring', 'hops', 'fatigued_hops']);
    expect(effectiveGate(phaseDef('aclr', 3).gates.find((g) => g.id === 'quad')!, 95).threshold).toBe(70);
    expect(effectiveGate(phaseDef('aclr', 3).gates.find((g) => g.id === 'endurance')!, 90).threshold).toBe(95);
    expect(effectiveGate(phaseDef('aclr', 3).gates.find((g) => g.id === 'endurance_rise')!, 95).threshold).toBe(85);
    expect(phaseDef('aclr', 0).gates.some((g) => g.rtsLsi)).toBe(false);
  });
  it('strength gate in phase 4 uses the target on the peak LSI', () => {
    const e = eps([280, 290, 300], [300, 300, 300], 'strength.quad');
    const quad = phaseDef('aclr', 4).gates.find((g) => g.id === 'quad')!;
    expect(evaluateGate(quad, ctx(e)).status).toBe('met'); // peak 300 / 300 = 100
    const e2 = eps([280], [300], 'strength.quad');
    expect(evaluateGate(quad, ctx(e2)).status).toBe('met'); // 93.3 >= 90
    expect(evaluateGate(quad, ctx(e2, { lsiTarget: 95 })).status).toBe('not_met'); // 93.3 < 95
  });
  it('lsiTargetFor reads the pathway target', () => {
    expect(lsiTargetFor('aclr', 4, 'acl.hop.single')!.text).toBe('≥ 90%');
    const t = lsiTargetFor('aclr', 4, 'acl.hop.single', false, 95)!;
    expect(t.text).toBe('≥ 95%');
    expect(t.met(94)).toBe(false);
    expect(lsiTargetFor('aclr', 2, 'endurance.bridge', false, 95)!.text).toBe('> 85%');
  });
  it('the confirmation snapshot records the target used', () => {
    const e = eps([97], [100]);
    const results = evaluateGates(phaseDef('aclr', 4), ctx(e, { lsiTarget: 95 }));
    const snap = confirmationSnapshot({
      kind: 'phase_change', phase: 4, results, thresholdVersion: 'aclTemplate@1', by: 'AK', at: '2026-12-01T00:00:00Z', lsiTarget: 95,
    });
    expect(snap.lsiTarget).toBe(95);
    expect(snap.gates.find((g) => g.gateId === 'hops')!.label).toBe('Hop LSI at least 95%');
    expect(confirmationSnapshot({ kind: 'phase_change', phase: 4, results, thresholdVersion: 'x', by: 'a', at: 't' }).lsiTarget).toBe(DEFAULT_LSI_TARGET);
  });
});

describe('4. pivot shift', () => {
  it('is optional in phase 4 only, grouped with the knee exam', () => {
    expect(phaseDef('aclr', 3).optionalMeasures).not.toContain('knee.pivotshift');
    expect(phaseDef('aclr', 4).optionalMeasures).toContain('knee.pivotshift');
    expect(libraryEntry('knee.pivotshift')!.group).toBe('Knee exam');
  });
});

describe('5. star excursion (SEBT)', () => {
  const dirs = (a: number[], pm: number[], pl: number[]) => ({ directions: { ant: a, pm, pl } });
  it('composite is the sum of the best reach per direction; incomplete gives none', () => {
    expect(sebtLeg({ ant: [60, 62, 64], pm: [90], pl: [80, 82] }).composite).toBe(64 + 90 + 82);
    expect(sebtLeg({ ant: [60], pm: [90] }).composite).toBeNull();
  });
  it('leg length percent and anterior difference note', () => {
    expect(sebtPercentOfLegLength(240, 80)).toBe(100);
    expect(sebtPercentOfLegLength(240, undefined)).toBeNull();
    const r = sebtLeg({ ant: [66], pm: [1], pl: [1] });
    const l = sebtLeg({ ant: [60], pm: [1], pl: [1] });
    expect(sebtAnteriorDiff(r, l)).toBe(6);
    expect(sebtAnteriorDiffNote(6)).toMatch(/more than 4 cm/);
    expect(sebtAnteriorDiffNote(-4)).toBeNull();
    expect(sebtAnteriorDiffNote(-4.5)).toMatch(/4 cm/);
  });
  it('readMeasure reads the composite and LSI is on it', () => {
    const r = read('2026-06-01', { measureId: 'balance.sebt', unit: 'cm', right: dirs([60], [90], [80]), left: dirs([70], [100], [90]) }, 'balance.sebt');
    expect(r.right!.value).toBe(230);
    expect(r.left!.value).toBe(260);
    expect(lsiOf(r, 'R').lsi).toBe(88.5);
  });
  it('is in the library (Balance) and optional in phase 3', () => {
    expect(libraryEntry('balance.sebt')!.group).toBe('Balance');
    expect(phaseBattery('aclr', 3).find((b) => b.measureId === 'balance.sebt')?.required).toBe(false);
  });
});

describe('6. balance conditions and head turns', () => {
  const stance = (cond: unknown, r: number, l: number, date = '2026-06-01') =>
    read(date, { measureId: 'balance.unipedal', right: { trials: [r] }, left: { trials: [l] }, ...(cond ? { conditions: cond } : {}) }, 'balance.unipedal');
  it('conditions key ignores the default', () => {
    expect(conditionsKey(undefined)).toBeUndefined();
    expect(conditionsKey({ eyes: 'open', surface: 'firm' })).toBeUndefined();
    expect(conditionsKey({ eyes: 'closed', surface: 'foam' })).toBe('eyes closed, foam');
  });
  it('LSI works within a row; baseline and earlier readings only compare like conditions', () => {
    const closed = stance({ eyes: 'closed' }, 8, 10);
    expect(lsiOf(closed, 'R').lsi).toBe(80);
    expect(closed.right!.conditions).toBe('eyes closed');
    const openBase = stance({ eyes: 'open', surface: 'firm' }, 40, 45, '2025-12-01');
    expect(openBase.right!.conditions).toBeUndefined(); // same as no field
    const b = baselineFrom([openBase], 'R', '2026-01-12')!;
    expect(lsiVsBaseline(closed, 'R', b)).toBeNull();
    expect(lsiVsBaseline(stance(undefined, 36, 40), 'R', b)).toBe(80);
  });
  it('rows with different conditions never form an LSI across legs', () => {
    const a = stance({ eyes: 'closed' }, 8, 10);
    const mixed = { ...a, left: { ...a.left!, conditions: undefined } };
    expect(lsiOf(mixed, 'R')).toMatchObject({ lsi: null, status: 'conditions_mismatch' });
  });
  it('head turns: a leg passes only when both items pass', () => {
    expect(vestibularLegResult({ sideToSide: 'pass', upDown: 'pass' })).toBe('pass');
    expect(vestibularLegResult({ sideToSide: 'pass', upDown: 'fail' })).toBe('fail');
    expect(vestibularLegResult({ sideToSide: 'pass' })).toBeUndefined();
    const r = read('2026-06-01', {
      measureId: 'balance.vestibular',
      vestibular: { R: { sideToSide: 'pass', upDown: 'pass' }, L: { sideToSide: 'pass', upDown: 'fail' } },
    }, 'balance.vestibular');
    expect(r.grades).toEqual({ right: 'Pass', left: 'Fail' });
    expect(phaseBattery('aclr', 3).find((b) => b.measureId === 'balance.vestibular')?.required).toBe(false);
    expect(libraryEntry('balance.vestibular')!.howTo).toMatch(/after Cooper & Hughes/i);
  });
});

describe('7. norms', () => {
  it('only unipedal stance has typical values, with a source', () => {
    const withNorms = TEST_LIBRARY.filter((t) => t.norms?.length).map((t) => t.measureId);
    expect(withNorms).toEqual(['balance.unipedal']);
    const n = libraryEntry('balance.unipedal')!.norms![0]!;
    expect(n.text).toMatch(/43 s eyes open/);
    expect(n.text).toMatch(/9 s eyes closed/);
    expect(n.source).toBe('Springer et al. 2007, J Geriatr Phys Ther');
  });
});

describe('8. two or three trials', () => {
  it('means and peaks are valid with 2 trials', () => {
    expect(meanOfTrials([150, 160])).toBe(155);
    const r = read('2026-06-01', row('acl.hop.single', [150, 160], [170, 180]), 'acl.hop.single');
    expect(r.right).toMatchObject({ value: 155, peak: 160 });
    expect(lsiOf(r, 'R').lsi).toBe(88.6);
    expect(libraryEntry('acl.hop.single')!.trials).toBe(3);
  });
});

describe('9. slots are display-only', () => {
  it('readers use trials and ignore slots', () => {
    const r = read('2026-06-01', {
      measureId: 'acl.hop.single',
      right: { trials: [150, 160], slots: [150, 'nojump', 160] },
      left: { trials: [170], slots: [null, 170] },
    }, 'acl.hop.single');
    expect(r.right!.trials).toEqual([150, 160]);
    expect(r.left!.trials).toEqual([170]);
  });
});

describe('11. clinic day for a note with no date', () => {
  const n = (updatedAt: string) => ({ id: 'n', assessmentPayload: {}, updatedAt });
  it('a note saved 00:30 IST belongs to that IST day, not the UTC day before', () => {
    expect(noteClinicalDate(n('2026-12-09T19:00:00.000Z'))).toBe('2026-12-10'); // 00:30 IST on the 10th
    expect(noteClinicalDate(n('2026-12-09T19:00:00.000Z'), undefined, 'UTC')).toBe('2026-12-09');
  });
  it('the passed zone is used, a date-only value is kept, a payload date wins', () => {
    expect(noteClinicalDate(n('2026-12-10T03:00:00.000Z'), undefined, 'America/New_York')).toBe('2026-12-09');
    expect(noteClinicalDate(n('2026-12-10'), undefined, 'America/New_York')).toBe('2026-12-10');
    expect(noteClinicalDate({ ...n('2026-12-09T19:00:00.000Z'), assessmentPayload: { clinicalDate: '2026-12-01' } })).toBe('2026-12-01');
  });
  it('loadEpisodeNotes passes the zone through', () => {
    const notes = [{ ...n('2026-12-09T19:00:00.000Z'), enrollmentId: 'e', status: 'completed' as const }];
    expect(loadEpisodeNotes(notes, 'e')[0]!.date).toBe('2026-12-10');
    expect(loadEpisodeNotes(notes, 'e', { timezone: 'UTC' })[0]!.date).toBe('2026-12-09');
  });
});

describe('Step 1d review fixes', () => {
  it('a month-only injury date anchors at the 1st, month-only surgery stays at the 15th', async () => {
    const { baselineAnchor } = await import('./derive');
    expect(baselineAnchor(undefined, '2026-03')).toBe('2026-03-01');
    expect(baselineAnchor('2026-03', undefined)).toBe('2026-03-15');
  });
  it('per-kg text follows the tool', async () => {
    const { perKgFigures } = await import('./derive');
    expect(perKgFigures(undefined, 210, 'N', 70, 40)).toBe('3 N/kg · 1.2 Nm/kg');
    expect(perKgFigures('hhd', 210, 'N', 70)).toBe('3 N/kg');
    expect(perKgFigures('isokinetic', 140, 'N', 70, 40)).toBe('2 Nm/kg');
    expect(perKgFigures('1rm', 70, 'kg', 70, 40)).toBe('1 kg/bw');
    expect(perKgFigures('1rm', 210, 'N', 70, 40)).toBeNull();
    expect(perKgFigures('none', 210, 'N', 70, 40)).toBeNull();
    expect(perKgFigures('isokinetic', 140, 'N', null)).toBeNull();
  });
  it('the session card does not offer SEBT or unipedal stance', async () => {
    const { isSessionTest } = await import('./sessionMeasures');
    expect(isSessionTest('balance.sebt')).toBe(false);
    expect(isSessionTest('balance.unipedal')).toBe(false);
    expect(isSessionTest('acl.hop.single')).toBe(true);
  });
});
