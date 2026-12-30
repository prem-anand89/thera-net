import { describe, expect, it } from 'vitest';
import { confirmationSnapshot, evaluateGate, evaluateGates, summarisePhase, type GateContext } from './gates';
import { loadEpisodeNotes } from './episode';
import { lsiTargetFor } from './batteryPlan';
import {
  ACL_TEMPLATE_V1, aclRsiBand, aclRsiRealChange, keyTiles, phaseDef, resolveTemplate, rtsTargetsTrack,
  tsk11Warns,
} from './aclTemplate';
import { ENROLLMENT, SURGERY, enduranceRows, landing, note, row, tests } from './__fixtures__/aclEpisode';
import { FULL_EPISODE, P1, P2, P3A, P3B, RTS1, RTS2 } from './__fixtures__/fullEpisode';
import { PRE_OP_NOTE } from './__fixtures__/aclEpisode';
import type { NoteLike } from './readMeasure';
import type { PathwayKind, PhaseNumber } from './types';

function ctx(notes: NoteLike[], onDate: string, extra: Partial<GateContext> = {}): GateContext {
  return { involved: 'R', surgeryDate: SURGERY, onDate, episode: loadEpisodeNotes(notes, ENROLLMENT), ...extra };
}
function run(kind: PathwayKind, phase: PhaseNumber, c: GateContext) {
  return evaluateGates(phaseDef(kind, phase), c);
}
const byId = (rs: ReturnType<typeof run>, id: string) => rs.find((r) => r.gateId === id)!;

describe('golden: full primary ACLR episode, pre-op to clearance', () => {
  it('pre-op: targets are shown but never block, and the uninvolved leg is the baseline', () => {
    const rs = run('aclr', 0, ctx([PRE_OP_NOTE], '2025-12-20'));
    expect(rs.every((r) => r.role === 'target' && !r.blocking)).toBe(true);
    expect(byId(rs, 'hop')).toMatchObject({ status: 'met', value: 90 }); // 180 / 200
    expect(byId(rs, 'quad').status).toBe('not_met'); // 300 / 340 = 88%
    expect(summarisePhase(rs).suggestAdvance).toBe(false); // nothing blocks, nothing to advance
  });

  it('phase 1 gates met by week 2', () => {
    const rs = run('aclr', 1, ctx([PRE_OP_NOTE, P1], '2026-01-26'));
    expect(rs.map((r) => r.status)).toEqual(['met', 'met', 'met', 'met']);
    expect(summarisePhase(rs).suggestAdvance).toBe(true);
  });

  it('phase 2: endurance 88% passes (above 85), squat Good, effusion 0', () => {
    const rs = run('aclr', 2, ctx([PRE_OP_NOTE, P1, P2], '2026-04-06'));
    expect(rs.every((r) => r.status === 'met')).toBe(true);
  });

  it('phase 3: quad 75% passes the 70 milestone with a "80 recommended" note; hops 85% not met', () => {
    const rs = run('aclr', 3, ctx([PRE_OP_NOTE, P1, P2, P3A], '2026-06-15'));
    expect(byId(rs, 'quad')).toMatchObject({ status: 'met', value: 75 });
    expect(byId(rs, 'quad').notes.join(' ')).toMatch(/80% is recommended/);
    expect(byId(rs, 'hops')).toMatchObject({ status: 'not_met', band: 'amber' });
    expect(byId(rs, 'hops').reason).toMatch(/needs at least 90%/);
    expect(summarisePhase(rs).suggestAdvance).toBe(false);
  });

  it('phase 3 met a month later (hops 93%, landing Good); the 95% note belongs to phase 4 only', () => {
    const rs = run('aclr', 3, ctx([PRE_OP_NOTE, P1, P2, P3A, P3B], '2026-07-20'));
    expect(byId(rs, 'hops').status).toBe('met');
    expect(byId(rs, 'hops').notes.join(' ')).not.toMatch(/95%/);
    expect(byId(rs, 'landing').status).toBe('met');
    expect(summarisePhase(rs).suggestAdvance).toBe(true);
  });

  it('phase 4: fatigued hops and fitness are not_tested until session 2, then everything is met', () => {
    const s1 = run('aclr', 4, ctx([PRE_OP_NOTE, P1, P2, P3A, P3B, RTS1], '2026-10-20'));
    expect(byId(s1, 'fatigued_hops').status).toBe('not_tested');
    expect(byId(s1, 'fitness').status).toBe('not_tested');
    expect(byId(s1, 'quad')).toMatchObject({ status: 'met', value: 94.1 });
    expect(summarisePhase(s1).suggestAdvance).toBe(false);

    const s2 = run('aclr', 4, ctx(FULL_EPISODE, '2026-10-24'));
    expect(s2.map((r) => `${r.gateId}:${r.status}`).filter((x) => !x.endsWith(':met'))).toEqual([]);
    const sum = summarisePhase(s2);
    expect(sum.suggestAdvance).toBe(true);
    expect(sum.notTestedCount).toBe(0);
    // Fatigued hop: 183/200 = 91.5 (single), 550/600 = 91.7 (triple); worst counts.
    expect(byId(s2, 'fatigued_hops').value).toBe(91.5);
  });

  it('clearance: confirmation snapshot records gates, values, version, who, when, reason', () => {
    const rs = run('aclr', 4, ctx(FULL_EPISODE, '2026-10-24'));
    const snap = confirmationSnapshot({
      kind: 'clearance', phase: 4, toPhase: 5, results: rs, thresholdVersion: ACL_TEMPLATE_V1,
      by: 'physio-1', at: '2026-10-24T11:00:00Z', reason: 'All criteria met',
    });
    expect(snap).toMatchObject({ kind: 'clearance', phase: 4, toPhase: 5, thresholdVersion: 'aclTemplate@1', by: 'physio-1' });
    expect(snap.gates).toHaveLength(rs.length);
    expect(snap.gates.find((g) => g.gateId === 'quad')).toMatchObject({ status: 'met', value: '94.1%' });
  });

  it('the RTS-targets track joins tests as they become safe', () => {
    const early = rtsTargetsTrack(ctx([PRE_OP_NOTE, P1], '2026-01-26'), 1);
    expect(early.find((t) => t.id === 'quad')).toMatchObject({ joined: false, waitingText: 'from about week 6' });
    expect(early.find((t) => t.id === 'fitness')!.waitingText).toBe('in Return to sport');
    const late = rtsTargetsTrack(ctx(FULL_EPISODE, '2026-10-24'), 4);
    expect(late.every((t) => t.joined)).toBe(true);
    const quad = late.find((t) => t.id === 'quad')!;
    expect(quad.latest).toBe(94.1);
    expect(quad.previous).toBe(83.8);
  });

  it('the four key tiles come per phase', () => {
    expect(keyTiles('aclr', 1, ctx([PRE_OP_NOTE, P1], '2026-01-26')).map((t) => t.label)).toEqual(['Extension', 'Effusion', 'Quad lag', 'Pain']);
    const t3 = keyTiles('aclr', 3, ctx([PRE_OP_NOTE, P1, P2, P3A, P3B], '2026-07-20'));
    expect(t3.map((t) => t.label)).toEqual(['Quad', 'Single hop', 'ACL-RSI', 'Effusion']);
    expect(t3[1]).toMatchObject({ value: 93, vsBaseline: 93 });
    expect(t3[3]!.text).toBe('Trace');
  });
});

describe('mid-rehab join: no baseline', () => {
  const joined = note('j1', '2026-06-15', tests(row('acl.hop.single', [170], [200], landing('good'))));
  it('evaluates LSI against the other leg only; baseline route cannot rescue', () => {
    const r = evaluateGate(phaseDef('aclr', 3).gates.find((g) => g.id === 'hops')!, ctx([joined], '2026-06-15'));
    expect(r).toMatchObject({ status: 'not_met', value: 85, viaBaseline: false });
  });
  it('the hop gate passes via baseline when LSI is low but the leg equals the pre-op healthy value', () => {
    // Injured leg 172 vs a current other leg of 200 (86%) but a pre-op healthy leg of 170: beats baseline.
    const pre = note('b', '2025-12-20', tests(row('acl.hop.single', [150], [170]), row('acl.hop.triple', [450], [510])));
    const now = note('c', '2026-06-15', tests(row('acl.hop.single', [172], [200]), row('acl.hop.triple', [520], [600])));
    const hopsGate = phaseDef('aclr', 3).gates.find((g) => g.id === 'hops')!;
    const r = evaluateGate(hopsGate, ctx([pre, now], '2026-06-15'));
    expect(r.status).toBe('met');
    expect(r.viaBaseline).toBe(true);
  });
});

describe('not_tested vs not_met, and like-with-like', () => {
  const quadGate = phaseDef('aclr', 4).gates.find((g) => g.id === 'quad')!;
  it('no reading at all is not_tested with a plain reason', () => {
    const r = evaluateGate(quadGate, ctx([], '2026-10-01'));
    expect(r).toMatchObject({ status: 'not_tested', reason: 'Quadriceps strength not yet tested' });
  });
  it('a reading below target is not_met, a missing leg is not_tested', () => {
    const low = note('a', '2026-10-01', tests(row('strength.quad', [200], [340], { tool: 'hhd', unit: 'N', position: 'seated' })));
    expect(evaluateGate(quadGate, ctx([low], '2026-10-01'))).toMatchObject({ status: 'not_met', value: 58.8, band: 'red' });
    const oneLeg = note('b', '2026-10-01', tests(row('strength.quad', [200], undefined)));
    expect(evaluateGate(quadGate, ctx([oneLeg], '2026-10-01')).status).toBe('not_tested');
  });
  it('tool or position mismatch gives no LSI, so the gate is not_tested with the reason', () => {
    const n = note('m', '2026-10-01', {
      objective: { strength: [
        { muscle: 'Quadriceps', side: 'R', peak: 320, unit: 'N', position: 'seated' },
        { muscle: 'Quadriceps', side: 'L', peak: 340, unit: 'N', position: 'supine' },
      ] },
    });
    const r = evaluateGate(quadGate, ctx([n], '2026-10-01'));
    expect(r.status).toBe('not_tested');
    expect(r.reason).toMatch(/position differs between the legs/);
  });
  it('Fair landing is amber and tickable; Poor is red; a manual tick counts', () => {
    const squatGate = phaseDef('aclr', 2).gates.find((g) => g.id === 'squat')!;
    const fair = note('f', '2026-04-01', { objective: { functionalScreen: [{ name: 'Single-leg squat', side: 'R', value: 'Fair' }] } });
    const r = evaluateGate(squatGate, ctx([fair], '2026-04-01'));
    expect(r).toMatchObject({ status: 'not_met', band: 'amber' });
    expect(r.reason).toMatch(/rated Fair; needs Good/);
    const ticked = evaluateGate(squatGate, ctx([fair], '2026-04-01', { manualTicks: ['squat'] }));
    expect(ticked).toMatchObject({ status: 'met', manualTick: true });
    const poor = note('p', '2026-04-01', { objective: { functionalScreen: [{ name: 'Single-leg squat', side: 'R', value: 'Poor' }] } });
    expect(evaluateGate(squatGate, ctx([poor], '2026-04-01'))).toMatchObject({ status: 'not_met', band: 'red' });
    expect(evaluateGate(squatGate, ctx([], '2026-04-01')).reason).toBe('Single-leg squat rating not yet rated');
  });
  it('a manual tick counts only in the phase it was given in', () => {
    const fair = note('f', '2026-04-01', { objective: { functionalScreen: [{ name: 'Single-leg squat', side: 'R', value: 'Fair' }] } });
    expect(byId(run('aclr', 2, ctx([fair], '2026-04-01', { manualTicks: ['2:squat'] })), 'squat').status).toBe('met');
    expect(byId(run('aclr', 2, ctx([fair], '2026-04-01', { manualTicks: ['3:squat'] })), 'squat').status).toBe('not_met');
    expect(byId(run('aclr', 3, ctx([fair], '2026-04-01', { manualTicks: ['2:squat'] })), 'squat').status).toBe('not_met');
  });
  it('when no metric has data, the reason is the first metric\'s', () => {
    const ext = phaseDef('aclr', 1).gates.find((g) => g.id === 'extension')!;
    const firstOnly = evaluateGate({ ...ext, metrics: [ext.metrics[0]] }, ctx([], '2026-04-01'));
    const both = evaluateGate(ext, ctx([], '2026-04-01'));
    expect(both.status).toBe('not_tested');
    expect(both.reason).toBe(firstOnly.reason);
  });
  it('an LSI above 110% passes but carries the upper-flag note', () => {
    const n = note('u', '2026-10-01', tests(row('strength.quad', [400], [340], { tool: 'hhd', unit: 'N' })));
    const r = evaluateGate(quadGate, ctx([n], '2026-10-01'));
    expect(r.status).toBe('met');
    expect(r.notes.join(' ')).toMatch(/above 110%/);
  });
});

describe('effusion grades', () => {
  const eff = (g: string) => note('e', '2026-02-01', { objective: { swellingIncision: { sweepTest: g } } });
  it('phase 1 allows trace or 1+, phase 2 allows 0 or trace', () => {
    const p1 = phaseDef('aclr', 1).gates.find((g) => g.id === 'effusion')!;
    const p2 = phaseDef('aclr', 2).gates.find((g) => g.id === 'effusion')!;
    expect(evaluateGate(p1, ctx([eff('1+')], '2026-02-01')).status).toBe('met');
    expect(evaluateGate(p1, ctx([eff('2+')], '2026-02-01')).status).toBe('not_met');
    expect(evaluateGate(p2, ctx([eff('1+')], '2026-02-01'))).toMatchObject({ status: 'not_met', reason: 'Knee effusion (sweep test) 1+; needs Trace or less' });
    expect(evaluateGate(p2, ctx([eff('Trace')], '2026-02-01')).status).toBe('met');
  });
});

describe('step back', () => {
  it('a flare after phase 3 shows the hurdle failing and a step_back snapshot is built with the reason', () => {
    const flare = note('flare', '2026-08-10', { objective: { swellingIncision: { sweepTest: '2+' } } });
    const c = ctx([PRE_OP_NOTE, P1, P2, P3A, P3B, flare], '2026-08-10');
    const rs = run('aclr', 3, c);
    expect(byId(rs, 'effusion')).toMatchObject({ role: 'hurdle', status: 'not_met', pauses: true });
    const sum = summarisePhase(rs);
    expect(sum.paused).toBe(true);
    expect(sum.suggestAdvance).toBe(false);
    const snap = confirmationSnapshot({
      kind: 'step_back', phase: 3, toPhase: 2, results: rs, thresholdVersion: ACL_TEMPLATE_V1,
      by: 'physio-1', at: '2026-08-10T09:00:00Z', reason: 'Effusion flare',
    });
    expect(snap).toMatchObject({ kind: 'step_back', phase: 3, toPhase: 2, reason: 'Effusion flare' });
  });
});

describe('psychological readiness', () => {
  const tskGate = phaseDef('aclr', 4).gates.find((g) => g.id === 'tsk11')!;
  it('TSK-11 above 18 is a hurdle that pauses (proceed anyway is a physio choice)', () => {
    const n = note('t', '2026-10-20', { outcomes: [{ id: 'tsk11', score: 21 }] });
    const r = evaluateGate(tskGate, ctx([n], '2026-10-20'));
    expect(r).toMatchObject({ role: 'hurdle', status: 'not_met', pauses: true });
    expect(summarisePhase([r]).paused).toBe(true);
    expect(tsk11Warns(18)).toBe(false);
    expect(tsk11Warns(19)).toBe(true);
    const ok = evaluateGate(tskGate, ctx([note('t2', '2026-10-20', { outcomes: [{ id: 'tsk11', score: 18 }] })], '2026-10-20'));
    expect(ok.status).toBe('met');
  });
  it('ACL-RSI bands: below 56 red (pause), 56 to 75 amber, above 75 green', () => {
    expect(aclRsiBand(55, 9)).toMatchObject({ band: 'red', pause: true });
    expect(aclRsiBand(56, 9)).toMatchObject({ band: 'amber', pause: false });
    expect(aclRsiBand(75, 9).band).toBe('amber');
    expect(aclRsiBand(76, 9).band).toBe('green');
  });
  it('ACL-RSI six-month flag below 62, and real change at 12 points', () => {
    expect(aclRsiBand(60, 6).behindOnConfidence).toBe(true);
    expect(aclRsiBand(62, 6).behindOnConfidence).toBe(false);
    expect(aclRsiBand(60, 9).behindOnConfidence).toBe(false);
    expect(aclRsiRealChange(60, 72)).toBe(true);
    expect(aclRsiRealChange(60, 71)).toBe(false);
  });
  it('the ACL-RSI gate: amber for 56-75 (tickable), green above 75, never clears alone', () => {
    const g = phaseDef('aclr', 4).gates.find((x) => x.id === 'rsi')!;
    const amber = evaluateGate(g, ctx([note('r', '2026-10-20', { outcomes: [{ id: 'acl-rsi', score: 68 }] })], '2026-10-20'));
    expect(amber).toMatchObject({ status: 'not_met', band: 'amber', manualTickAllowed: true });
    const green = evaluateGate(g, ctx([note('r', '2026-10-20', { outcomes: [{ id: 'acl-rsi', score: 80 }] })], '2026-10-20'));
    expect(green.status).toBe('met');
    expect(phaseDef('aclr', 4).gates.length).toBeGreaterThan(1);
  });
});

describe('configs: revision and non-operative', () => {
  it('primary has a 9-month floor, revision 12, non-op none', () => {
    expect(resolveTemplate('aclr').config.floorMonths).toBe(9);
    expect(resolveTemplate('revision').config.floorMonths).toBe(12);
    expect(resolveTemplate('nonop').config.floorMonths).toBeNull();
    expect(resolveTemplate('revision').config.postOpProtection).toBe(true);
    expect(resolveTemplate('nonop').config.postOpProtection).toBe(false);
    expect(resolveTemplate('aclr').version).toBe('aclTemplate@1');
  });
  it('non-op adds a "no giving-way episodes" gate to phases 3 and 4; others do not have it', () => {
    for (const p of [3, 4] as const) {
      expect(phaseDef('nonop', p).gates.some((g) => g.id === 'giving_way')).toBe(true);
      expect(phaseDef('aclr', p).gates.some((g) => g.id === 'giving_way')).toBe(false);
      expect(phaseDef('revision', p).gates.some((g) => g.id === 'giving_way')).toBe(false);
    }
    const g = phaseDef('nonop', 4).gates.find((x) => x.id === 'giving_way')!;
    expect(evaluateGate(g, ctx([], '2026-10-01', { givingWayEpisodes: null })).status).toBe('not_tested');
    expect(evaluateGate(g, ctx([], '2026-10-01', { givingWayEpisodes: 1 })).status).toBe('not_met');
    expect(evaluateGate(g, ctx([], '2026-10-01', { givingWayEpisodes: 0 })).status).toBe('met');
  });
  it('revision and primary share the same criteria (only the time note differs)', () => {
    const a = resolveTemplate('aclr').phases.map((p) => p.gates.map((g) => g.id));
    const b = resolveTemplate('revision').phases.map((p) => p.gates.map((g) => g.id));
    expect(b).toEqual(a);
  });
});

describe('phase shape matches the spec', () => {
  it('phase 5 has no gates; phase 4 has four hurdles and seven gates', () => {
    expect(phaseDef('aclr', 5).gates).toHaveLength(0);
    const p4 = phaseDef('aclr', 4).gates;
    expect(p4.filter((g) => g.role === 'hurdle')).toHaveLength(4);
    expect(p4.filter((g) => g.role === 'gate')).toHaveLength(7);
  });
  it('full extension: 1 cm prone hang, or within 3 degrees (4-5 amber, more red)', () => {
    const ext = phaseDef('aclr', 1).gates.find((g) => g.id === 'extension')!;
    const deg = (inv: number, un: number) => evaluateGate(ext, ctx([note('e', '2026-04-01', { objective: { rom: [
      { region: 'Knee', movement: 'Extension', side: 'R', passive: inv, unit: 'deg' },
      { region: 'Knee', movement: 'Extension', side: 'L', passive: un, unit: 'deg' }] } })], '2026-04-01'));
    expect(deg(0, 3)).toMatchObject({ status: 'met' });
    expect(deg(0, 5)).toMatchObject({ status: 'not_met', band: 'amber' });
    expect(deg(0, 10)).toMatchObject({ status: 'not_met', band: 'red' });
  });
  it('flexion: phase 1 needs 90; later phases within 10 of the other knee, else 125', () => {
    const flex = (inv: number, un?: number) => note('x', '2026-04-01', { objective: { rom: [
      { region: 'Knee', movement: 'Flexion', side: 'R', passive: inv, unit: 'deg' },
      ...(un === undefined ? [] : [{ region: 'Knee', movement: 'Flexion', side: 'L', passive: un, unit: 'deg' }])] } });
    expect(byId(run('aclr', 1, ctx([flex(95)], '2026-04-01')), 'flexion').status).toBe('met');
    expect(byId(run('aclr', 1, ctx([flex(85)], '2026-04-01')), 'flexion').status).toBe('not_met');
    expect(byId(run('aclr', 2, ctx([flex(130, 138)], '2026-04-01')), 'flexion').status).toBe('met');
    expect(byId(run('aclr', 2, ctx([flex(120, 138)], '2026-04-01')), 'flexion').status).toBe('not_met');
    expect(byId(run('aclr', 2, ctx([flex(126)], '2026-04-01')), 'flexion').status).toBe('met');
    expect(byId(run('aclr', 2, ctx([flex(110)], '2026-04-01')), 'flexion').status).toBe('not_met');
  });
  it('endurance counts with 3 of 4 tests, names the skipped one, and the worst still decides', () => {
    const three = note('e', '2026-04-01', tests(...enduranceRows(95, 100).slice(0, 3)));
    const r = byId(run('aclr', 2, ctx([three], '2026-04-01')), 'endurance');
    expect(r.status).toBe('met');
    expect(r.notes.join(' ')).toMatch(/3 of 4/);
    const two = note('e2', '2026-04-01', tests(...enduranceRows(95, 100).slice(0, 2)));
    expect(byId(run('aclr', 2, ctx([two], '2026-04-01')), 'endurance').status).toBe('not_tested');
    const low = note('e3', '2026-04-01', tests(...enduranceRows(80, 100).slice(0, 3)));
    expect(byId(run('aclr', 2, ctx([low], '2026-04-01')), 'endurance').status).toBe('not_met');
  });
  it('a Poor landing on the other leg adds a quiet note and never blocks', () => {
    const n = note('l', '2026-06-01', tests(row('acl.hop.single', [150], [160], landing('good', 'poor')), row('acl.hop.triple', [450], [480], landing('good', 'good'))));
    const r = byId(run('aclr', 3, ctx([n], '2026-06-01')), 'landing');
    expect(r.status).toBe('met');
    expect(r.notes.join(' ')).toMatch(/other leg landed Poor/);
  });
  it('phase 4 has effusion and extension hurdles', () => {
    const ids = phaseDef('aclr', 4).gates.filter((g) => g.role === 'hurdle').map((g) => g.id);
    expect(ids).toEqual(expect.arrayContaining(['extension', 'effusion', 'tsk11', 'rsi_floor']));
  });
  it('sport fitness: the physio decides Pass or Fail; times alone, or the same slow time twice, never pass', () => {
    const t = (id: string, date: string, v: number, extra: Record<string, unknown> = {}) =>
      note(`${id}${date}`, date, tests(row(id, undefined, undefined, { value: v, ...extra })));
    const g = phaseDef('aclr', 4).gates.find((x) => x.id === 'fitness')!;
    const agility = t('speed.505', '2026-09-01', 3, { grade: 'Pass' });
    const slowTwice = [t('fitness.shuttle', '2026-08-01', 60), t('fitness.shuttle', '2026-09-01', 60), agility];
    const undecided = evaluateGate(g, ctx(slowTwice, '2026-09-02'));
    expect(undecided.status).toBe('not_tested');
    expect(undecided.reason).toMatch(/Shuttle run: choose Pass or Fail/);
    expect(evaluateGate(g, ctx([agility, t('fitness.shuttle', '2026-09-01', 60, { grade: 'Pass', preInjury: 48 })], '2026-09-02')).status).toBe('met');
    expect(evaluateGate(g, ctx([agility, t('fitness.shuttle', '2026-09-01', 48, { grade: 'Fail' })], '2026-09-02')).status).toBe('not_met');
  });
  it('phase 3 keeps full extension as a hurdle', () => {
    expect(phaseDef('aclr', 3).gates.find((g) => g.id === 'extension')?.role).toBe('hurdle');
  });
  it('every phase has four key tiles', () => {
    for (const p of resolveTemplate('aclr').phases) expect(p.tiles).toHaveLength(4);
  });
  it('RTS2 (fatigued) never pollutes the fresh hop reading', () => {
    const rs = run('aclr', 3, ctx([PRE_OP_NOTE, P3B, RTS2], '2026-10-24'));
    expect(byId(rs, 'hops').value).toBe(93);
  });
});

describe('endurance absolute floors (amber note, never a block)', () => {
  const E = (v: Record<string, [number, number]>) =>
    note('f', '2026-04-01', tests(...Object.entries(v).map(([id, [r, l]]) => row(id, [r], [l]))));
  const phase = (n: ReturnType<typeof E>, p: PhaseNumber, id = 'endurance') => byId(run('aclr', p, ctx([n], '2026-04-01')), id);
  const good = { 'endurance.bridge': [30, 30], 'endurance.sidebridge': [40, 40], 'endurance.slrise': [25, 25] } as Record<string, [number, number]>;

  it('LSI passes but two weak calf raise legs (10 vs 11, 91%) stay met with an amber note', () => {
    const r = phase(E({ ...good, 'endurance.calfraise': [10, 11] }), 2);
    expect(r.status).toBe('met');
    expect(r.amber).toBe(true);
    expect(r.band).toBe('amber');
    expect(r.notes.join(' ')).toMatch(/LSI 90.9% but single-leg calf raise 10 \/ 11 reps \(aim > 20\)/);
    expect(summarisePhase([r]).suggestAdvance).toBe(true);
  });
  it('no flag when every tested leg clears its floor', () => {
    const r = phase(E({ ...good, 'endurance.calfraise': [30, 32] }), 2);
    expect(r).toMatchObject({ status: 'met', amber: false, band: 'green' });
  });
  it('floors are exclusive for > and inclusive for the side bridge (30 s passes, 29 flags)', () => {
    expect(phase(E({ ...good, 'endurance.calfraise': [20, 20] }), 2).amber).toBe(true);
    expect(phase(E({ ...good, 'endurance.calfraise': [21, 21], 'endurance.sidebridge': [30, 30] }), 2).amber).toBe(false);
    expect(phase(E({ ...good, 'endurance.calfraise': [21, 21], 'endurance.sidebridge': [29, 30] }), 2).notes.join(' ')).toMatch(/side bridge 29 \/ 30 s \(aim ≥ 30\)/);
  });
  it('one weak leg is enough, even the uninvolved one', () => {
    expect(phase(E({ ...good, 'endurance.calfraise': [30, 15] }), 2).amber).toBe(true);
  });
  it('single-leg rise: phase 2 needs above 10, the phase 3 hurdle at least 22', () => {
    const v = { ...good, 'endurance.calfraise': [30, 30], 'endurance.slrise': [15, 15] } as Record<string, [number, number]>;
    expect(phase(E(v), 2).amber).toBe(false);
    const h = phase(E(v), 3, 'endurance_rise');
    expect(h.amber).toBe(true);
    expect(h.notes.join(' ')).toMatch(/single-leg rise 15 \/ 15 reps \(aim ≥ 22\)/);
    expect(phase(E({ ...v, 'endurance.slrise': [22, 22] }), 3, 'endurance_rise').amber).toBe(false);
    expect(phase(E({ ...v, 'endurance.slrise': [10, 10] }), 2).amber).toBe(true);
  });
  it('LSI failing stays not met and also carries the floor note', () => {
    const r = phase(E({ ...good, 'endurance.calfraise': [10, 20] }), 2);
    expect(r.status).toBe('not_met');
    expect(r.amber).toBe(true);
    expect(r.band).not.toBe('green');
    expect(r.notes.join(' ')).toMatch(/calf raise 10 \/ 20 reps/);
  });
  it('lsiTargetFor shows the floor beside the LSI target', () => {
    expect(lsiTargetFor('aclr', 2, 'endurance.calfraise')).toMatchObject({ text: '> 85%', floorText: 'aim > 20 reps' });
    expect(lsiTargetFor('aclr', 2, 'endurance.sidebridge')!.floorText).toBe('aim ≥ 30 s');
    expect(lsiTargetFor('aclr', 2, 'endurance.slrise')!.floorText).toBe('aim > 10 reps');
    expect(lsiTargetFor('aclr', 3, 'endurance.slrise')!.floorText).toBe('aim ≥ 22 reps');
    expect(lsiTargetFor('aclr', 3, 'endurance.slrise')!.text).toBe('> 85%');
    expect(lsiTargetFor('aclr', 3, 'endurance.calfraise')).toMatchObject({ text: '≥ 95%', floorText: 'aim > 20 reps' });
    expect(lsiTargetFor('aclr', 4, 'acl.hop.single')!.floorText).toBeUndefined();
  });
});

describe('phase 3 endurance symmetry hurdle (>= 95% on bridge, calf, side bridge)', () => {
  const sym = (rows: ReturnType<typeof enduranceRows>, p: PhaseNumber) =>
    run('aclr', p, ctx([note('s', '2026-04-01', tests(...rows))], '2026-04-01'));
  it('92% LSI passes phase 2 but ambers (not met) the phase 3 symmetry hurdle', () => {
    expect(byId(sym(enduranceRows(92, 100), 2), 'endurance').status).toBe('met');
    const r = byId(sym(enduranceRows(92, 100), 3), 'endurance');
    expect(r).toMatchObject({ status: 'not_met', band: 'amber', value: 92 });
    expect(r.reason).toMatch(/needs at least 95%/);
    // single-leg rise keeps its own rule
    expect(byId(sym(enduranceRows(92, 100), 3), 'endurance_rise').status).toBe('met');
  });
  it('96% passes both phases', () => {
    expect(byId(sym(enduranceRows(96, 100), 2), 'endurance').status).toBe('met');
    expect(byId(sym(enduranceRows(96, 100), 3), 'endurance')).toMatchObject({ status: 'met', band: 'green' });
  });
  it('below 90% is red in phase 3', () => {
    expect(byId(sym(enduranceRows(88, 100), 3), 'endurance')).toMatchObject({ status: 'not_met', band: 'red' });
  });
  it('symmetry needs at least 2 of the 3 tests; the single-leg rise does not count toward it', () => {
    const rows = enduranceRows(100, 100);
    expect(byId(sym([rows[0], rows[3]], 3), 'endurance').status).toBe('not_tested');
    expect(byId(sym(rows.slice(0, 2), 3), 'endurance').status).toBe('met');
  });
  it('floors still apply: symmetric but weak legs stay met with an amber note', () => {
    const r = byId(sym([row('endurance.bridge', [30], [30]), row('endurance.calfraise', [10], [10]), row('endurance.sidebridge', [40], [40])], 3), 'endurance');
    expect(r).toMatchObject({ status: 'met', amber: true });
    expect(r.notes.join(' ')).toMatch(/calf raise 10 \/ 10 reps \(aim > 20\)/);
  });
});

describe('the other leg and the leg\'s own baseline (fix 11)', () => {
  const fall = (otherQ: 'fair' | 'poor' | 'good', inv: 'good' | 'fair' = 'good') =>
    note('l', '2026-06-01', tests(
      row('acl.hop.single', [150], [160], { landing: { R: { quality: inv }, L: { quality: otherQ, faults: ['knee_collapse'] } } }),
      row('acl.hop.triple', [450], [480], landing('good', 'good')),
    ));
  it('the other knee falling in warns at Fair as well as at Poor, and never blocks', () => {
    for (const q of ['fair', 'poor'] as const) {
      const r = byId(run('aclr', 3, ctx([fall(q)], '2026-06-01')), 'landing');
      expect(r.status).toBe('met');
      expect(r.notes.join(' ')).toMatch(/other knee fell inward.*second-ACL risk/);
    }
  });
  it('it still says so when the injured leg itself is not Good yet', () => {
    const r = byId(run('aclr', 3, ctx([fall('fair', 'fair')], '2026-06-01')), 'landing');
    expect(r.status).toBe('not_met');
    expect(r.notes.join(' ')).toMatch(/other knee fell inward/);
  });

  const hop = (inv: number, oth: number) =>
    note('h', '2026-10-01', tests(
      row('acl.hop.single', [inv], [oth], landing('good')), row('acl.hop.triple', [inv * 3], [oth * 3], landing('good')),
    ));
  it('two equal legs that are both short of the pre-surgery result get an amber note, not a block', () => {
    // Before surgery the healthy leg hopped 200; now 160 against 165 is 97% of each other but 80% of that.
    const r = byId(run('aclr', 3, ctx([PRE_OP_NOTE, hop(160, 165)], '2026-10-01')), 'hops');
    expect(r).toMatchObject({ status: 'met', band: 'amber' });
    expect(r.notes.join(' ')).toMatch(/injured leg is at 80% of its healthy baseline from before the surgery/);
  });
  it('90% or more of the baseline, or no baseline at all, says nothing; nor does an early criterion', () => {
    expect(byId(run('aclr', 3, ctx([PRE_OP_NOTE, hop(185, 190)], '2026-10-01')), 'hops').notes.join(' ')).not.toMatch(/baseline/);
    expect(byId(run('aclr', 3, ctx([hop(160, 165)], '2026-10-01')), 'hops').notes.join(' ')).not.toMatch(/healthy baseline from/);
    expect(byId(run('aclr', 3, ctx([PRE_OP_NOTE, P1, P2, P3A], '2026-06-15')), 'quad').notes.join(' ')).not.toMatch(/healthy baseline from/);
  });
});
