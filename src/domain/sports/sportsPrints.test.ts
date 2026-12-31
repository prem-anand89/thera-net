import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '../assessment/catalogs';
import type { AssessmentPayloadV14 } from '../assessment/payload';
import { FULL_EPISODE } from './__fixtures__/fullEpisode';
import { noteCriteriaLine, phaseReportOfNote } from './noteReport';
import { ENROLLMENT, landing, note, row } from './__fixtures__/aclEpisode';
import { loadEpisodeNotes } from './episode';
import type { PathwayRecord } from './pathway';
import { batteryPrintLines, batteryPrintRows, groupTests } from './printRows';
import { sideDifference } from './sideDifference';
import { buildPhaseReport, criteriaLine } from './report';

const path = { kind: 'aclr', status: 'active', side: 'R', phase: 4, templateVersion: 'aclTemplate@1', surgeryDate: '2026-01-12', attachedAt: '2026-01-20T08:00:00Z', milestones: [], events: [] } as unknown as PathwayRecord;
const DATE = '2026-10-24';
const rowsNow = [
  row('fitness.shuttle', undefined, undefined, { value: 11.2, grade: 'Pass' }),
  row('acl.hop.triple', [528], [600], { fatigued: true, fatigueProtocol: 'post_fitness_test', landing: { R: { quality: 'fair', faults: ['knee_collapse'] }, L: { quality: 'good' } } }),
];
const payload = (tests: unknown[], over: Partial<AssessmentPayloadV14> = {}) => {
  const p = emptyPayloadV14();
  return { ...p, ...over, objective: { ...p.objective, tests } } as unknown as AssessmentPayloadV14;
};

describe('ACL phase report', () => {
  const p = payload(rowsNow, { pathway: path } as never);
  const episode = loadEpisodeNotes([...FULL_EPISODE.slice(0, -1), note('now', DATE, p as never)], ENROLLMENT);
  const r = buildPhaseReport({ payload: p, episode, noteId: 'now', noteDate: DATE })!;
  const test = (id: string, fatigued = false) => r.tests.find((t) => t.measureId === id && t.fatigued === fatigued);

  it('keeps the time of a passed test, and says how the athlete was tired in words', () => {
    expect(test('fitness.shuttle')).toMatchObject({ value: 11.2, grade: 'Pass' });
    expect(test('acl.hop.triple', true)).toMatchObject({ protocol: 'after a fitness test', landing: 'operated fair (knee collapse), other good' });
    expect(test('acl.hop.triple')!.landing).toBe('good on both');
  });

  it('keeps both test days in the table and older tests in the short line, with nothing lost', () => {
    expect(test('strength.quad')!.date).toBe('2026-10-20');
    expect(r.tests.some((t) => t.measureId === 'endurance.bridge')).toBe(false);
    expect(r.earlier).toContain('Single-leg bridge: 95 / 100 reps, 20 Jul 2026');
    expect(r.earlier).toContain('Single-leg squat rating: Good / Good, 20 Jul 2026');
    // Asked for by this phase, so it stays however old it is.
    expect(test('knee.effusion')!.date).toBe('2026-07-20');
    expect(r.header.months).toBe(9.4);
  });

  it('counts the criteria for the note itself', () => {
    expect(criteriaLine(r)).toMatch(/^Criteria for phase 4, return to sport: \d+ of 11 met, \d+ not tested\.$/);
  });
});

describe('the criteria on the note, from the notes on the device', () => {
  const acl = { ...note('now', DATE, payload(rowsNow, { version: '1.4', pathway: path } as never) as never), status: 'completed', enrollmentId: ENROLLMENT };
  const others = FULL_EPISODE.slice(0, -1);
  const at = { visits: [], timezone: 'Asia/Kolkata' };

  it('counts every test day, as the ACL report does', () => {
    const i = { ...at, note: acl as never, notes: [...others, acl] as never };
    expect(phaseReportOfNote(i)?.phase).toBe(4);
    expect(noteCriteriaLine(i)).toMatch(/^Criteria for phase 4, return to sport: \d+ of 11 met/);
  });

  it('says nothing without the notes on the device, on a reopened note, or without a pathway', () => {
    expect(noteCriteriaLine({ ...at, note: acl as never, notes: [] })).toBeUndefined();
    expect(noteCriteriaLine({ ...at, note: { ...acl, reopenedAt: DATE } as never, notes: [...others, acl] as never })).toBeUndefined();
    const plain = { ...acl, assessmentPayload: payload(rowsNow, { version: '1.4' } as never) };
    expect(noteCriteriaLine({ ...at, note: plain as never, notes: [plain] as never })).toBeUndefined();
  });
});

describe("the sports results on the note's own print", () => {
  const now = payload([row('speed.sprint20', undefined, undefined, { value: 3.1, grade: 'Pass' }), row('acl.hop.single', [150], [171], landing('fair'))]);

  it('gives the difference with no injured side, and never a target or a verdict', () => {
    expect(batteryPrintRows(now)[1]).toEqual({ measureId: 'acl.hop.single', test: 'Single hop for distance', right: '150 cm', left: '171 cm', difference: 'R 12.3% less', wide: true, note: 'landing R fair, L good' });
    expect(batteryPrintRows(now)[0]).toEqual({ measureId: 'speed.sprint20', test: '20 m sprint', single: '3.1 s, Pass' });
    expect(batteryPrintLines(now)[1]).toBe('Single hop for distance: R 150 cm, L 171 cm; landing R fair, L good');
  });

  it('ACL: each test against its target, in words', () => {
    const [shuttle, triple] = batteryPrintRows(payload(rowsNow, { pathway: path } as never));
    expect(shuttle).toMatchObject({ single: '11.2 s', result: 'Pass' });
    expect(triple).toMatchObject({ right: '528 cm', left: '600 cm', difference: '88%', target: '90% or more', result: 'Below target', poor: true });
  });

  it('groups the tests by kind and drops none', () => {
    expect(groupTests([...batteryPrintRows(now), { measureId: 'not.known' }] as { measureId: string }[]).map((g) => [g.title, g.rows.length])).toEqual([['Hop tests', 1], ['Speed and fitness', 1], ['Other tests', 1]]);
  });

  it('two tools are never compared', () => {
    const leg = (n: number, tool: string) => ({ value: n, peak: n, trials: [n], tool });
    const quad = (tool: string) => sideDifference({ measureId: 'strength.quad', date: DATE, source: 'card', right: leg(300, 'hhd'), left: leg(400, tool) });
    expect(quad('hhd')?.text).toBe('R 25% less');
    expect(quad('1rm')).toBeNull();
  });
});
