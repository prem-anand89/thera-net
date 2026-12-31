import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '../assessment/catalogs';
import type { AssessmentPayloadV14 } from '../assessment/payload';
import { keyTiles } from './aclTemplate';
import { phaseBattery } from './batteryPlan';
import { recordClearance } from './clearance';
import { loadEpisodeNotes } from './episode';
import { applyConfirmation, manualTicksOf } from './overrides';
import type { PathwayRecord } from './pathway';
import { goalSummary } from './goals';
import { buildPathwayStatus } from './pathwayStatus';
import { batteryPrintLines, pathwayPrintLines } from './printRows';
import { canRecordReinjury, recordReinjury, reinjuryLine, restartPhases, type ReinjuryInput } from './reinjury';
import { pathwayReminders } from './reminders';
import { buildPhaseReport } from './report';
import { buildTimeline, timeInPhases } from './timeline';
import { ENROLLMENT, note, row, tests } from './__fixtures__/aclEpisode';
import type { NoteLike } from './readMeasure';

const pathway = (over: Partial<PathwayRecord> = {}): PathwayRecord => ({
  kind: 'aclr', status: 'active', side: 'R', phase: 4, templateVersion: 'aclTemplate@1', surgeryDate: '2026-01-12',
  attachedAt: '2026-01-02T00:00:00Z', milestones: [], events: [], ...over,
});
function payload(p: PathwayRecord, rows: unknown[] = []): AssessmentPayloadV14 {
  const x = emptyPayloadV14();
  x.pathway = p;
  if (rows.length) x.objective.tests = rows as AssessmentPayloadV14['objective']['tests'];
  return x;
}
const epi = (...n: NoteLike[]) => loadEpisodeNotes<NoteLike>(n, ENROLLMENT);
const status = (p: PathwayRecord, onDate: string, episode = epi()) => buildPathwayStatus({ payload: payload(p), episode, onDate });
const gate = (s: ReturnType<typeof status>, id: string) => s.gates!.results.find((r) => r.gateId === id)!;
const quad = (r: number, l: number) => row('strength.quad', [r], [l], { tool: 'hhd', unit: 'N' });
const hops = (r: number, l: number) => [row('acl.hop.single', [r], [l]), row('acl.hop.triple', [r * 3], [l * 3])];

describe('which results count', () => {
  it('pre-op results do not pass a phase after surgery, but stay the healthy baseline', () => {
    const pre = note('pre', '2025-12-20', tests(quad(330, 340)));
    const s = status(pathway({ phase: 3 }), '2026-02-01', epi(pre));
    expect(gate(s, 'quad')).toMatchObject({ status: 'not_tested', retest: true });
    expect(gate(s, 'quad').reason).toBe('Quadriceps strength: re-test (last result 20/12/25, before the surgery)');
    const post = note('post', '2026-06-01', tests(quad(306, 340)));
    const tile = keyTiles('aclr', 3, status(pathway({ phase: 3 }), '2026-06-02', epi(pre, post)).gates!.ctx)[0]!;
    expect(tile).toMatchObject({ value: 90, vsBaseline: 90 });
  });

  it('before surgery the pre-op targets still read the pre-op results', () => {
    const s = status(pathway({ phase: 0, status: 'planned_surgery' }), '2025-12-21', epi(note('pre', '2025-12-20', tests(quad(330, 340)))));
    expect(gate(s, 'quad').status).toBe('met');
  });

  it('a repeated strength value keeps its old date, so it cannot refresh a result that is too old', () => {
    const first = note('n', '2026-09-01', tests(quad(330, 340)));
    const m = { name: 'Quadriceps', measureId: 'strength.quad', unit: 'N', value: '330', right: '330', left: '340', carried: false };
    const session = (extra: object) => note('s', '2026-11-01', { kind: 'session', measures: [{ ...m, ...extra }] }, { noteMode: 'session' });
    const repeated = gate(status(pathway(), '2026-11-02', epi(first, session({ measuredOn: '2026-09-01' }))), 'quad');
    expect(repeated).toMatchObject({ status: 'not_tested', retest: true });
    expect(repeated.reason).toContain('01/09/26');
    expect(gate(status(pathway(), '2026-11-02', epi(first, session({}))), 'quad').status).not.toBe('not_tested');
  });

  it('phase 4 counts the last 6 weeks only; day 42 still counts, day 43 asks for a re-test; tiles keep the value', () => {
    const e = epi(note('n', '2026-10-01', tests(quad(330, 340))));
    expect(gate(status(pathway(), '2026-11-12', e), 'quad').status).toBe('met');
    const late = status(pathway(), '2026-11-13', e);
    expect(gate(late, 'quad')).toMatchObject({ status: 'not_tested', retest: true });
    expect(gate(late, 'quad').reason).toMatch(/more than 6 weeks old/);
    expect(keyTiles('aclr', 4, late.gates!.ctx)[0]!.value).toBe(97.1);
    // Other phases have no age limit.
    expect(gate(status(pathway({ phase: 3 }), '2026-11-13', e), 'quad').status).toBe('met');
  });

  it('extension: a goniometer re-test is asked for by name when no prone hang was ever done', () => {
    const rom = { objective: { rom: [{ movement: 'Knee — Extension', side: 'R', active: '0' }, { movement: 'Knee — Extension', side: 'L', active: '0' }] } };
    const s = status(pathway({ phase: 1 }), '2026-02-01', epi(note('pre', '2025-12-20', rom)));
    const g = gate(s, 'extension');
    if (g.retest) expect(g.reason).toMatch(/extension range: re-test/);
    expect(g.status).toBe('not_tested');
  });
});

describe('an older assessment and a newer session', () => {
  it('drawn later, the assessment keeps its own date and the newer session wins', () => {
    const p = payload(pathway({ phase: 3 }), [quad(200, 340)]);
    const a = note('a', '2026-05-01', p as unknown as Record<string, unknown>);
    const s = note('s', '2026-06-01', { tests: [quad(289, 340)] }, { noteMode: 'session' });
    const st = buildPathwayStatus({ payload: p, episode: epi(a, s), onDate: '2026-06-10', noteInEpisode: true });
    expect(keyTiles('aclr', 3, st.gates!.ctx)[0]).toMatchObject({ value: 85, previous: 58.8 });
  });
});

describe('planned surgery', () => {
  it('moving to phase 1 makes the pathway active', () => {
    const p = pathway({ phase: 0, status: 'planned_surgery' });
    const r = applyConfirmation(p, { kind: 'phase_change', results: [], by: 'AK', at: '2026-01-20T00:00:00Z', onDate: '2026-01-20' });
    expect(r.ok && r.pathway).toMatchObject({ phase: 1, status: 'active' });
  });
  it('the before-surgery questionnaires are asked while surgery is ahead, and never afterwards', () => {
    const due = pathwayReminders({ pathway: pathway({ phase: 0, status: 'planned_surgery' }), episode: [], today: '2026-01-02' });
    expect(due.map((d) => d.label)).toEqual(['KOOS due (before surgery)', 'IKDC due (before surgery)']);
    const after = pathwayReminders({ pathway: pathway({ phase: 1 }), episode: [], today: '2026-01-20' });
    expect(after.some((d) => /before surgery/.test(d.label))).toBe(false);
  });
});

describe('giving way (non-operative)', () => {
  it('is asked in the Battery and decides the gate', () => {
    expect(phaseBattery('nonop', 3).some((b) => b.measureId === 'knee.givingway' && b.required)).toBe(true);
    expect(phaseBattery('aclr', 3).some((b) => b.measureId === 'knee.givingway')).toBe(false);
    const p = pathway({ kind: 'nonop', phase: 3, surgeryDate: undefined });
    const ask = (rows: unknown[]) => buildPathwayStatus({ payload: payload(p, rows), episode: [], onDate: '2026-06-01' }).gates!.results.find((r) => r.gateId === 'giving_way')!;
    expect(ask([]).status).toBe('not_tested');
    expect(ask([{ measureId: 'knee.givingway', value: 0 }]).status).toBe('met');
    expect(ask([{ measureId: 'knee.givingway', value: 2 }]).status).toBe('not_met');
  });
});

describe('tiles', () => {
  it('knee pain comes from the complaint score', () => {
    const p = payload(pathway({ phase: 1 }));
    p.chiefComplaint = { ...p.chiefComplaint, anatomicalRegion: 'Knee', painProfile: { nrs: { current: 4 }, aggravating: [], easing: [] } };
    const tiles = (x: AssessmentPayloadV14) => keyTiles('aclr', 1, buildPathwayStatus({ payload: x, episode: [], onDate: '2026-01-20' }).gates!.ctx);
    expect(tiles(p).find((t) => t.label === 'Pain')!.value).toBe(4);
    p.chiefComplaint = { ...p.chiefComplaint, anatomicalRegion: 'Shoulder' };
    expect(tiles(p).find((t) => t.label === 'Pain')!.value).toBeNull();
  });
});

describe('pathway in a new treatment episode', () => {
  it('brings the results of the episodes it was attached in, and no others', () => {
    const p = pathway();
    const old = note('old', '2025-12-20', { pathway: p, ...tests(quad(300, 340)) }, { enrollmentId: 'enr-0' });
    const other = note('other', '2026-03-01', tests(quad(1, 1)), { enrollmentId: 'enr-x' });
    const now = note('now', '2026-10-01', tests(quad(330, 340)));
    expect(loadEpisodeNotes([other, now, old], ENROLLMENT, { pathway: p }).map((e) => e.note.id)).toEqual(['old', 'now']);
    expect(loadEpisodeNotes([other, now, old], ENROLLMENT).map((e) => e.note.id)).toEqual(['now']);
  });
});

describe('re-injury', () => {
  function cleared(): PathwayRecord {
    const r = recordClearance(pathway({ events: [{ type: 'phase_confirmed', date: '2026-09-01', phase: 4 }] }), {
      outcome: 'cleared_with_limits', level: 'sport', limits: 'no pivoting', results: [], earlyCode: 'surgeon_agreed', by: 'AK', at: '2026-10-01T09:00:00Z', onDate: '2026-10-01',
    });
    if (!r.ok) throw new Error(r.error);
    return r.pathway;
  }
  const input = (over: Partial<ReinjuryInput> = {}): ReinjuryInput => ({
    date: '2026-12-03', side: 'R', what: 'twisted on landing', newSurgery: false, restartPhase: 2, results: [], by: 'AK',
    at: '2026-12-05T09:00:00Z', onDate: '2026-12-05', ...over,
  });
  const done = (p: PathwayRecord, over: Partial<ReinjuryInput> = {}) => {
    const r = recordReinjury(p, input(over));
    if (!r.ok) throw new Error(r.error);
    return r.pathway;
  };

  it('same knee, no surgery: the clearance is closed and kept, and rehab restarts, active, in the chosen phase', () => {
    const p = done(cleared());
    expect(p).toMatchObject({ status: 'active', phase: 2, kind: 'aclr', surgeryDate: '2026-01-12' });
    expect(p.clearance).toBeUndefined();
    expect(p.previousClearances).toEqual([expect.objectContaining({
      outcome: 'cleared_with_limits', level: 'sport', limits: 'no pivoting', by: 'AK', date: '2026-10-01',
      closedOn: '2026-12-03', closedReason: 'Re-injury: twisted on landing',
    })]);
    expect(reinjuryLine(p)).toBe('Re-injury on 03/12/26, previously cleared 01/10/26');
    expect(p.confirmations!.at(-1)).toMatchObject({ kind: 'reinjury', phase: 5, toPhase: 2 });
    expect(pathwayReminders({ pathway: p, episode: [], today: '2026-12-05' }).find((r) => r.kind === 'phase_check')?.dueOn).toBe('2027-01-02');
  });

  it('results and hand ticks from before it no longer pass; later ones do', () => {
    const p = { ...done(cleared()), phase: 3 as const };
    const before = note('b', '2026-11-20', tests(quad(330, 340)));
    const st = status(p, '2026-12-05', epi(before));
    expect(gate(st, 'quad').reason).toMatch(/before the re-injury/);
    expect(gate(status(p, '2026-12-20', epi(before, note('c', '2026-12-18', tests(quad(330, 340))))), 'quad').status).toBe('met');
    const ticked = pathway({ phase: 2, confirmations: [{ kind: 'manual_tick', phase: 2, gateId: 'squat', gates: [], thresholdVersion: 'v', by: 'AK', at: '2026-11-01' }] });
    expect(manualTicksOf(ticked)).toEqual(['2:squat']);
    expect(manualTicksOf(done(ticked))).toEqual([]);
  });

  it('a new clearance needs phase 4 again and then drops the re-injury line', () => {
    const p = done(cleared());
    const again = { outcome: 'cleared' as const, level: 'sport' as const, results: [], by: 'AK', at: '2027-06-01T00:00:00Z', onDate: '2027-06-01' };
    expect(recordClearance(p, again).ok).toBe(false);
    const r = recordClearance({ ...p, phase: 4 }, again);
    expect(r.ok && reinjuryLine(r.pathway)).toBeNull();
    expect(r.ok && r.pathway.previousClearances).toHaveLength(1);
  });

  it('new surgery on the same knee starts a revision; the old pathway is kept whole inside it', () => {
    const p = done(cleared(), { newSurgery: true, restartPhase: undefined });
    expect(p).toMatchObject({ kind: 'revision', status: 'planned_surgery', phase: 0, side: 'R', injuryDate: '2026-12-03' });
    expect(p.surgeryDate).toBeUndefined();
    expect(p.previousPathways).toHaveLength(1);
    expect(p.previousPathways![0]).toMatchObject({ kind: 'aclr', status: 'reinjury', surgeryDate: '2026-01-12', phase: 5 });
    expect(p.previousPathways![0]!.clearance).toBeUndefined();
    expect(reinjuryLine(p)).toBe('Re-injury on 03/12/26, previously cleared 01/10/26');
  });

  it('the other knee, and a first operation after non-operative care, are not revisions', () => {
    expect(done(cleared(), { side: 'L', newSurgery: true })).toMatchObject({ kind: 'aclr', side: 'L', phase: 0 });
    expect(done(cleared(), { side: 'L' })).toMatchObject({ kind: 'nonop', status: 'active', side: 'L', phase: 1 });
    expect(done(pathway({ kind: 'nonop', surgeryDate: undefined }), { newSurgery: true }).kind).toBe('aclr');
  });

  it('refuses what cannot be right and saves nothing', () => {
    const err = (p: PathwayRecord, over: Partial<ReinjuryInput>) => { const r = recordReinjury(p, input(over)); return r.ok ? null : r.error; };
    expect(err(cleared(), { restartPhase: undefined })).toMatch(/Pick the phase/);
    expect(err(cleared(), { what: ' ' })).toMatch(/what happened/);
    expect(err(cleared(), { date: '2026-12-06' })).toMatch(/future/);
    expect(err(cleared(), { date: '2025-12-06' })).toMatch(/before the surgery/);
    expect(err(pathway({ phase: 2 }), { restartPhase: 3 })).toMatch(/Pick the phase/);
    expect(restartPhases({ phase: 5 })).toEqual([1, 2, 3, 4]);
    expect(canRecordReinjury(pathway({ phase: 0, status: 'planned_surgery' }))).toBe(false);
  });

  it('shows on the timeline and gives phase 5 its own time', () => {
    const p = done(cleared());
    expect(buildTimeline(p).find((e) => e.kind === 'reinjury')).toMatchObject({ label: 'Re-injury: rehab from phase 2 · Strength and control', detail: 'twisted on landing' });
    expect(timeInPhases(p, '2026-12-10').spans.map((s) => [s.phase, s.days])).toEqual(expect.arrayContaining([[5, 63], [2, 7]]));
  });

  it('the report shows it, without the old clearance', () => {
    const p = payload(done(cleared()));
    const r = buildPhaseReport({ payload: p, episode: [], noteId: 'n', noteDate: '2026-12-05' })!;
    expect(r.reinjury).toBe('Re-injury on 3 Dec 2026, previously cleared 1 Oct 2026');
    expect(r.clearance).toBeUndefined();
    expect(r.limits).toBeNull();
  });
});

describe('report, timeline and print', () => {
  it('counts criteria the way the condition card does: every goal, the earlier ones too', () => {
    const p = payload(pathway({ phase: 3 }), [quad(330, 340), ...hops(180, 190)]);
    const r = buildPhaseReport({ payload: p, episode: [], noteId: 'n', noteDate: '2026-06-01' })!;
    const line = goalSummary(buildPathwayStatus({ payload: p, episode: [], onDate: '2026-06-01' }).gates!)!;
    expect(r.summaryLine).toContain(`${line.met} of ${line.total} criteria met`);
    expect(r.gates).toHaveLength(line.total);
  });

  it('a phase check that ended in a re-injury is not reported as moving on', () => {
    const p = payload(pathway({ phase: 2 }));
    p.phaseCheck = { phase: 4, startedOn: '2026-12-05', by: 'AK' };
    expect(buildPhaseReport({ payload: p, episode: [], noteId: 'n', noteDate: '2026-12-05' })!.movedTo).toBeUndefined();
  });

  it('a gate counted by hand is not called "Proceeded anyway"', () => {
    const t = buildTimeline(pathway({ events: [{ type: 'override', date: '2026-05-01', phase: 2, note: 'Ticked: Single-leg squat Good' }] }));
    expect(t.find((e) => e.kind === 'override')).toMatchObject({ label: 'Counted by hand', detail: 'Single-leg squat Good' });
  });

  it('prints the pathway and every battery test with a result', () => {
    const p = payload(pathway({ phase: 3 }), [
      row('acl.hop.single', [120], [150], { landing: { R: { quality: 'fair' }, L: { quality: 'good' } }, pain: 2 }),
      { measureId: 'speed.505', value: 2.6, grade: 'Pass', preInjury: 2.5 },
      { measureId: 'fitness.shuttle' },
    ]);
    expect(pathwayPrintLines(p)).toEqual(['Primary ACL reconstruction, right knee · surgery 12/01/26 · phase 3: Running and landing']);
    expect(batteryPrintLines(p)).toEqual([
      'Single hop for distance: R 120 cm, L 150 cm; LSI 80%; landing R fair, L good; pain 2/10',
      '5-0-5 agility: 2.6 s; Pass; before injury 2.5 s',
    ]);
    expect(pathwayPrintLines(emptyPayloadV14())).toEqual([]);
  });
});
