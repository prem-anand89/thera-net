/** Step 2 (2026-12-24): the post-op check, the morning after, limits with an end date, and the return-to-sport targets. */
import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '../assessment/catalogs';
import { latestPathwayNote } from '../assessment/freshAssessment';
import { safetyAlerts } from '../assessment/safetyAlerts';
import { CALF_FLAG, safetyActionOptions, safetyAdvice, safetyFlagOptions } from '../sessionSafety';
import { emptySessionPayload } from '../sessionNote';
import type { ConsultationNote } from '../types';
import { row } from './__fixtures__/aclEpisode';
import { rtsTargetsTrack } from './aclTemplate';
import { addLimit, confirmLimit, extendLimit, flexionLimit, flexionMax, isEnded, liftLimit, limitLine, limitName, openLimits, pastFlexionLimit, repairNote, restoreLimit, suggestedLimits, untilOptions, type LimitResult } from './limits';
import type { PathwayRecord } from './pathway';
import { buildPathwayStatus } from './pathwayStatus';
import { morningAfterDue, postOpCheckDue } from './postOp';
import { sessionSportsLines } from './printRows';
import { buildPhaseReport } from './report';
import { applyToSession } from './sessionPathway';
import { buildTimeline } from './timeline';

const path = (over: Partial<PathwayRecord> = {}): PathwayRecord => ({
  kind: 'aclr', status: 'active', side: 'R', phase: 1, templateVersion: 'aclTemplate@1',
  surgeryDate: '2026-12-10', attachedAt: '2026-12-11T00:00:00Z', milestones: [], events: [], ...over,
});
const ok = (r: LimitResult): PathwayRecord => { if (!r.ok) throw new Error(r.error); return r.pathway; };
const DAY = '2026-12-24';
const WEEK_6 = '2027-01-21';
const flex = (p = path()) => ok(addLimit(p, { kind: 'flexion', text: 'Up to 90°', until: WEEK_6, setBy: 'surgeon' }, DAY, 'a'));

describe('post-op check and the morning after', () => {
  it('is asked from surgery to the end of week 11, by the date, and never for a non-operative knee', () => {
    expect(postOpCheckDue(path(), '2026-12-09')).toBe(false);
    expect(postOpCheckDue(path(), DAY)).toBe(true);
    expect(postOpCheckDue(path({ phase: 3 }), '2027-03-03')).toBe(true);
    expect(postOpCheckDue(path(), '2027-03-04')).toBe(false);
    expect(postOpCheckDue(path({ phase: 0, status: 'planned_surgery' }), DAY)).toBe(true);
    expect(postOpCheckDue(path({ kind: 'nonop' }), DAY)).toBe(false);
    expect(postOpCheckDue(path({ status: 'referred_back' }), DAY)).toBe(false);
    expect(postOpCheckDue(null, DAY)).toBe(false);
  });

  it('without a surgery date the phase decides', () => {
    expect(postOpCheckDue(path({ surgeryDate: undefined, phase: 2 }), DAY)).toBe(true);
    expect(postOpCheckDue(path({ surgeryDate: undefined, phase: 3 }), DAY)).toBe(false);
  });

  it('the morning after is asked within two weeks of the last visit, during rehab', () => {
    expect([0, 1, 14, 15, undefined].map((d) => morningAfterDue(path(), d))).toEqual([false, true, true, false, false]);
    expect(morningAfterDue(path({ phase: 0 }), 3)).toBe(false);
    expect(morningAfterDue(path({ status: 'cleared' }), 3)).toBe(false);
  });

  it('one sign is one string at home and after surgery, and a recorded one never disappears', () => {
    const both = safetyFlagOptions({ home: true, postOp: true });
    expect(both.filter((f) => f === CALF_FLAG)).toHaveLength(1);
    expect(both).toContain('Home hazard');
    expect(safetyFlagOptions({ home: false, postOp: false })).not.toContain(CALF_FLAG);
    expect(safetyAdvice(['Fever or unwell', 'Wound concern'], true)).toEqual(['Contact the surgical team today.']);
    expect(safetyAdvice([CALF_FLAG, 'Wound concern'], true)).toEqual(['Possible clot. Arrange a medical review today.', 'Contact the surgical team today.']);
    expect(safetyAdvice(['Wound concern'], false)).toEqual([]);
    expect(safetyFlagOptions({ home: false, postOp: false, recorded: [CALF_FLAG] })).toContain(CALF_FLAG);
    expect(safetyActionOptions({ postOp: false })).not.toContain('Contacted surgeon');
    expect(safetyActionOptions({ postOp: true })[0]).toBe('Contacted surgeon');
  });
});

describe('limits', () => {
  it('read the way a therapist says them', () => {
    expect(limitName({ kind: 'flexion', text: 'Up to 90°' })).toBe('Knee flexion up to 90°');
    expect(limitName({ kind: 'weight_bearing', text: 'PWB, two crutches' })).toBe('Weight-bearing: PWB, two crutches');
    expect(limitName({ kind: 'exercise', text: 'Deep squats' })).toBe('Avoid deep squats');
    expect(limitName({ kind: 'exercise', text: 'No resisted hamstring work' })).toBe('No resisted hamstring work');
  });

  it('offer only end dates still ahead, and weeks from today once week 12 has passed', () => {
    expect(untilOptions(path(), DAY).map((o) => o.label)).toEqual(['Week 4', 'Week 6', 'Week 8', 'Week 12']);
    expect(untilOptions(path(), WEEK_6).map((o) => o.label)).toEqual(['Week 8', 'Week 12']);
    expect(untilOptions(path(), '2027-06-01').map((o) => o.label)).toEqual(['2 weeks from today', '4 weeks from today', '6 weeks from today']);
  });

  it('end by date but stay open until someone decides; extending and lifting are logged', () => {
    const p = flex();
    expect(isEnded(p.limits![0]!, '2027-01-20')).toBe(false);
    expect(isEnded(p.limits![0]!, WEEK_6)).toBe(true);
    expect(openLimits(p)).toHaveLength(1);
    expect(flexionLimit(p, DAY)?.id).toBe('a');
    expect(flexionLimit(p, WEEK_6)).toBeUndefined();
    const longer = ok(extendLimit(p, 'a', WEEK_6));
    expect(longer.limits![0]!.until).toBe('2027-02-04');
    const lifted = ok(liftLimit(longer, 'a', '2027-02-04'));
    expect(openLimits(lifted)).toEqual([]);
    expect(liftLimit(lifted, 'a', '2027-02-05').ok).toBe(false);
    expect(openLimits(ok(restoreLimit(lifted, 'a', '2027-02-04')))).toHaveLength(1);
    expect(buildTimeline(lifted).filter((e) => e.kind === 'limit').map((e) => e.label)).toEqual([
      'Limit: Knee flexion up to 90°, until 21/01/27 (surgeon)',
      'Limit extended: Knee flexion up to 90°, until 04/02/27',
      'Limit lifted: Knee flexion up to 90°',
    ]);
  });

  it('a usual limit says nobody has confirmed it, until the surgeon has', () => {
    const p = path({ procedures: ['meniscus_repair'] });
    const s = suggestedLimits(p, DAY)[0]!.limit;
    expect(s.setBy).toBe('protocol');
    const set = ok(addLimit(p, s, DAY, 'a'));
    expect(limitLine(set.limits![0]!)).toBe('Knee flexion up to 90°, until 21/01/27 (usual protocol, not confirmed)');
    const confirmed = ok(confirmLimit(set, 'a', DAY));
    expect(confirmed.limits![0]!.setBy).toBe('surgeon');
    expect(limitLine(confirmed.limits![0]!)).toBe('Knee flexion up to 90°, until 21/01/27');
    expect(buildTimeline(confirmed).filter((e) => e.kind === 'limit').map((e) => e.label)).toEqual([
      'Limit: Knee flexion up to 90°, until 21/01/27 (usual protocol, not confirmed)',
      'Limit confirmed by the surgeon: Knee flexion up to 90°',
    ]);
  });

  it('a bend past the flexion limit in force is said, with the limit', () => {
    expect(['Up to 90°', '0 to 60 deg', '0-90', 'Up to 90° for 6 weeks', 'As pain allows'].map(flexionMax)).toEqual([90, 60, 90, 90, null]);
    expect(pastFlexionLimit(flex(), 100, DAY)).toBe('100° is past the limit: knee flexion up to 90°, until 21/01/27');
    expect(pastFlexionLimit(flex(), 90, DAY)).toBeNull();
    expect(pastFlexionLimit(flex(), 100, WEEK_6)).toBeNull();
    expect(pastFlexionLimit(path(), 100, DAY)).toBeNull();
  });

  it('one long past its date is extended from today', () => {
    expect(ok(extendLimit(flex(), 'a', '2027-03-01')).limits![0]!.until).toBe('2027-03-15');
  });

  it('are refused when empty or already over', () => {
    expect(addLimit(path(), { kind: 'other', text: ' ', setBy: 'clinic' }, DAY, 'x').ok).toBe(false);
    expect(addLimit(path(), { kind: 'other', text: 'x', until: DAY, setBy: 'clinic' }, DAY, 'x').ok).toBe(false);
  });

  it('common ones are suggested from the surgery, until set, lifted or past their week', () => {
    const both = path({ graft: 'hamstring', procedures: ['meniscus_repair'] });
    expect(suggestedLimits(both, DAY).map((s) => s.label)).toEqual([
      'Knee flexion up to 90°, to week 6', 'No resisted hamstring work, to week 6', 'No loaded bending past 90°, to week 12', 'Loaded knee extension only from 90 to 45°, to week 12',
    ]);
    const one = ok(addLimit(both, suggestedLimits(both, DAY)[0]!.limit, DAY, 'a'));
    expect(suggestedLimits(ok(liftLimit(one, 'a', DAY)), DAY)).toHaveLength(3);
    expect(suggestedLimits(both, WEEK_6)).toHaveLength(2);
    expect(suggestedLimits(path({ graft: 'bptb' }), DAY).map((s) => s.limit.text)).toEqual(['Loaded knee extension only from 90 to 45°']);
    expect(repairNote(both, DAY)).toMatch(/Root, radial/);
    expect(repairNote(path({ graft: 'bptb' }), DAY)).toBeNull();
    expect(suggestedLimits({ ...both, kind: 'nonop' }, DAY)).toEqual([]);
  });

  it('set at a session win over the older copy in the assessment', () => {
    const inherited = path();
    const s = applyToSession(emptySessionPayload('e'), inherited, (p) => ({ ...p, pathway: flex(p.pathway!) }));
    const note = (id: string, mode: string, pathway: unknown, updatedAt: string) => ({ id, status: 'completed', noteMode: mode, enrollmentId: 'e', updatedAt, assessmentPayload: { pathway } }) as unknown as ConsultationNote;
    const found = latestPathwayNote([note('s', 'session', s.pathway, '2026-12-24T10:00:00Z'), note('a', 'initial', inherited, '2026-12-25T10:00:00Z')], 'e');
    expect(found?.id).toBe('s');
  });

  it('show in the safety alerts, the session log and the report', () => {
    const p = { ...emptyPayloadV14(), pathway: flex() };
    expect(safetyAlerts(p)).toContainEqual({ label: 'Limit', text: 'Knee flexion up to 90°, until 21/01/27', tone: 'caution' });
    expect(safetyAlerts(p, { onDate: WEEK_6 })[0]!.text).toBe('Knee flexion up to 90°, ended 21/01/27, to review');
    expect(limitLine({ ...p.pathway.limits![0]!, until: undefined })).toBe('Knee flexion up to 90°, until surgeon review');
    expect(sessionSportsLines({ pathway: p.pathway }, null, DAY)).toContain('Limits: Knee flexion up to 90°, until 21/01/27');
    const lifted = ok(liftLimit(p.pathway, 'a', '2027-01-21'));
    expect(sessionSportsLines({ pathway: lifted }, null, WEEK_6)).toContain('Limits lifted: Knee flexion up to 90°');
    expect(sessionSportsLines({ pathway: lifted }, null, '2027-02-01').join()).not.toContain('Limits');
    expect(buildPhaseReport({ payload: p, episode: [], noteId: 'n', noteDate: DAY })!.limits).toBe('Knee flexion up to 90°, until 21 Jan 2027');
  });
});

describe('return-to-sport targets', () => {
  const targets = (p: PathwayRecord, tests: ReturnType<typeof row>[], onDate: string) => {
    const x = { ...emptyPayloadV14(), pathway: p };
    x.objective.tests = tests;
    return rtsTargetsTrack(buildPathwayStatus({ payload: x, episode: [], onDate }).gates!.ctx, p.phase);
  };
  const of = (ts: ReturnType<typeof targets>, id: string) => ts.find((t) => t.id === id)!;

  it('judge against the return-to-sport phase, at the athlete’s own target', () => {
    const tests = [row('strength.quad', [92], [100])];
    expect(of(targets(path({ phase: 3 }), tests, '2027-04-01'), 'quad')).toMatchObject({ latest: 92, target: 90, met: true, joined: true });
    expect(of(targets(path({ phase: 3, lsiTarget: 95 }), tests, '2027-04-01'), 'quad')).toMatchObject({ latest: 92, target: 95, met: false });
  });

  it('a non-operative knee has no weeks to count, so the phase opens them', () => {
    const p = path({ kind: 'nonop', surgeryDate: undefined, phase: 2 });
    expect(of(targets(p, [], DAY), 'hop_single')).toMatchObject({ joined: false, waitingText: 'in Running and landing' });
    expect(of(targets({ ...p, phase: 3 }, [], DAY), 'hop_single').joined).toBe(true);
  });

  it('hops wait for phase 3 and for open weight-bearing and flexion limits, whatever the week', () => {
    const at = (p: PathwayRecord, id = 'hop_single') => of(rtsTargetsTrack(buildPathwayStatus({ payload: { ...emptyPayloadV14(), pathway: p }, episode: [], onDate: '2027-04-01' }).gates!.ctx, p.phase, p.limits), id);
    expect(at(path({ phase: 2 }))).toMatchObject({ joined: false, waitingText: 'in Running and landing' });
    expect(at(path({ phase: 3 })).joined).toBe(true);
    const held = path({ phase: 3, limits: [
      { id: 'a', kind: 'flexion', text: 'Up to 90°', until: '2027-03-01', setBy: 'surgeon', setOn: DAY },
      { id: 'b', kind: 'weight_bearing', text: 'Partial', setBy: 'surgeon', setOn: DAY },
    ] });
    expect(at(held)).toMatchObject({ joined: false, waitingText: 'after the weight-bearing and knee flexion limits' });
    expect(at(held, 'quad').joined).toBe(true);
    const lifted = { ...held, limits: held.limits!.map((l) => ({ ...l, liftedOn: '2027-03-20' })) };
    expect(at(lifted).joined).toBe(true);
  });

  it('sport fitness counts any of the five tests, not only the shuttle run', () => {
    const p = path({ phase: 3 });
    const fit = (id: string, grade: string) => ({ measureId: id, grade }) as unknown as ReturnType<typeof row>;
    const one = of(targets(p, [fit('speed.sprint20', 'Pass'), fit('fitness.ttest', 'Fail')], '2027-06-01'), 'fitness');
    expect(one).toMatchObject({ latest: 1, target: 2, met: false, need: 'of 2 passed' });
    expect(of(targets(p, [fit('speed.sprint20', 'Pass'), fit('fitness.ttest', 'Pass')], '2027-06-01'), 'fitness').met).toBe(true);
    expect(of(targets(p, [], '2027-06-01'), 'fitness').latest).toBeUndefined();
  });
});
