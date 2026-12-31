import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '../assessment/catalogs';
import type { AssessmentPayloadV14 } from '../assessment/payload';
import { loadEpisodeNotes } from './episode';
import { ENROLLMENT, note, PRE_OP_NOTE, row, tests } from './__fixtures__/aclEpisode';
import type { PathwayRecord } from './pathway';
import type { NoteLike } from './readMeasure';
import { buildPhaseReport, episodeUpTo } from './report';
import { recordClearance } from './clearance';
import { buildPathwayStatus } from './pathwayStatus';

const DATE = '2026-12-10';
const path = (over: Partial<PathwayRecord> = {}): PathwayRecord => ({
  kind: 'aclr', status: 'active', side: 'R', phase: 3, templateVersion: 'aclTemplate@1', graft: 'hamstring',
  surgeryDate: '2026-01-12', attachedAt: '2026-01-20T08:00:00Z', milestones: [], events: [], ...over,
});
const payloadOf = (p: PathwayRecord, extra: Partial<AssessmentPayloadV14> = {}) => ({ ...emptyPayloadV14(), pathway: p, ...extra }) as AssessmentPayloadV14;
const epi = (...n: NoteLike[]) => loadEpisodeNotes<NoteLike>(n, ENROLLMENT);

describe('buildPhaseReport', () => {
  const current = note('cur', DATE, {
    ...tests(row('strength.quad', [250], [300], { tool: 'hhd', unit: 'N', position: 'seated 90' }), row('acl.hop.single', [170], [200])),
    outcomes: [{ id: 'aclrsi', score: 68 }],
  });
  const episode = epi(PRE_OP_NOTE, current);

  it('is null without a pathway', () => {
    expect(buildPhaseReport({ payload: emptyPayloadV14(), episode, noteId: 'cur', noteDate: DATE })).toBeNull();
  });

  it('header, tests with LSI, questionnaires with a band, and limits', () => {
    const payload = payloadOf(path(), { treatment: { ...emptyPayloadV14().treatment, loadManagement: { restrictions: 'No cutting until phase 4' } } } as never);
    const r = buildPhaseReport({ payload, episode, noteId: 'cur', noteDate: DATE })!;
    expect(r.title).toBe('Phase 3 report');
    expect(r.phaseName).toBe('Running and landing');
    expect(r.header).toMatchObject({ side: 'Right', graft: 'Hamstring', kindLabel: 'ACL reconstruction', weeks: 47 });
    const quad = r.tests.find((t) => t.measureId === 'strength.quad')!;
    expect(quad).toMatchObject({ involved: 250, uninvolved: 300, lsi: 83.3 });
    expect(quad.vsBaseline).not.toBeNull();
    expect(r.tests.find((t) => t.measureId === 'acl.hop.single')!.lsi).toBe(85);
    expect(r.questionnaires).toMatchObject([{ name: 'ACL-RSI', score: 68, max: 100, band: 'moderate confidence' }]);
    expect(r.header.lsiTarget).toBe(90);
    expect(r.summaryLine).toMatch(/^Phase \d of 5 · .*Return to sport: not yet decided$/);
    expect(r.tests.every((t) => Array.isArray(t.trend))).toBe(true);
    expect(r.header.sideCode).toMatch(/^[RL]$/);
    // Started here at phase 3: 1 and 2 were not seen, so the report does not call them done.
    expect(r.header.steps.map((s) => s.state)).toEqual(['unseen', 'unseen', 'current', 'upcoming', 'upcoming']);
    const moved = buildPhaseReport({ payload: payloadOf(path({ events: [{ type: 'phase_confirmed', date: '2026-05-01', phase: 2 }, { type: 'phase_confirmed', date: '2026-08-01', phase: 3 }] })), episode, noteId: 'cur', noteDate: DATE })!;
    expect(moved.header.steps.map((s) => s.state)).toEqual(['done', 'done', 'current', 'upcoming', 'upcoming']);
    expect(r.limits).toBe('No cutting until phase 4');
    expect(r.gates.length).toBeGreaterThan(0);
  });

  it('reads only the notes up to this one (a later note is not in an earlier report)', () => {
    const later = note('later', '2026-12-20', tests(row('strength.quad', [290], [300], { tool: 'hhd', unit: 'N', position: 'seated 90' })));
    const all = epi(PRE_OP_NOTE, current, later);
    const r = buildPhaseReport({ payload: payloadOf(path()), episode: episodeUpTo(all, 'cur'), noteId: 'cur', noteDate: DATE })!;
    expect(r.tests.find((t) => t.measureId === 'strength.quad')!.involved).toBe(250);
    expect(episodeUpTo(all, 'cur').map((e) => e.note.id)).toEqual(['n-preop', 'cur']);
  });

  it('a phase move confirmed on the note reports the phase just completed, from its saved gate snapshot', () => {
    const p = path({ phase: 4, events: [{ type: 'phase_confirmed', date: DATE, phase: 4 }], confirmations: [{
      kind: 'phase_change', phase: 3, toPhase: 4, thresholdVersion: 'aclTemplate@1', by: 'AK', at: `${DATE}T09:00:00Z`,
      gates: [{ gateId: 'quad', label: 'Quad LSI 70 to 80%', status: 'met', value: '83%' }, { gateId: 'hop', label: 'Single hop', status: 'not_met', value: '85%' }],
    }] });
    const payload = payloadOf(p, { phaseCheck: { phase: 3, startedOn: DATE, by: 'AK' } } as never);
    const r = buildPhaseReport({ payload, episode, noteId: 'cur', noteDate: DATE })!;
    expect(r).toMatchObject({ title: 'Phase 3 report', phase: 3, movedTo: 4 });
    expect(r.gates).toEqual([{ label: 'Quad LSI 70 to 80%', status: 'met', value: '83%' }, { label: 'Single hop', status: 'not_met', value: '85%' }]);
    expect(r.next).toContain('Moved on to phase 4: Return to sport');
  });

  it('a clearance shows the decision, its level and limits, and the title says so', () => {
    const base = path({ phase: 4 });
    const payload0 = payloadOf(base, { phaseCheck: { phase: 4, startedOn: DATE, by: 'AK' } } as never);
    const results = buildPathwayStatus({ payload: payload0, episode: epi(PRE_OP_NOTE), onDate: DATE }).gates!.results;
    const c = recordClearance(base, { outcome: 'cleared_with_limits', level: 'sport', limits: 'no pivoting', reasonCode: 'surgeon_agreed', results, by: 'AK', at: `${DATE}T09:00:00Z`, onDate: DATE });
    if (!c.ok) throw new Error(c.error);
    const r = buildPhaseReport({ payload: { ...payload0, pathway: c.pathway }, episode, noteId: 'cur', noteDate: DATE })!;
    expect(r.title).toBe('Phase 4 report and return-to-sport decision');
    expect(r.clearance).toMatchObject({ outcome: 'cleared_with_limits', level: 'sport', limits: 'no pivoting', goalsOpen: results.filter((g) => g.status !== 'met').length, reasonCode: 'surgeon_agreed' });
    expect(r.limits).toBe('no pivoting');
  });

  it('a "not yet" puts the next step first', () => {
    const base = path({ phase: 4, clearance: { outcome: 'not_yet', note: 'Re-test hops on 20 Dec', date: DATE, by: 'AK', at: `${DATE}T09:00:00Z` } });
    const r = buildPhaseReport({ payload: payloadOf(base), episode, noteId: 'cur', noteDate: DATE })!;
    expect(r.next[0]).toBe('Re-test hops on 20 Dec');
    const dated = path({ phase: 4, clearance: { outcome: 'not_yet', reviewOn: '2027-06-01', date: DATE, by: 'AK', at: `${DATE}T09:00:00Z` } });
    const next = buildPhaseReport({ payload: payloadOf(dated), episode, noteId: 'cur', noteDate: DATE })!.next;
    expect(next.filter((x) => /^Test/.test(x))).toEqual([expect.stringMatching(/^Test again on /)]);
  });
});
