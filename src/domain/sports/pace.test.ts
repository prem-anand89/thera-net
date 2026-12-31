import { describe, expect, it } from 'vitest';
import { FLARE_FLAG } from '../sessionSafety';
import { emptySessionPayload, type SessionNotePayload } from '../sessionNote';
import { ENROLLMENT, note, tests } from './__fixtures__/aclEpisode';
import { loadEpisodeNotes } from './episode';
import { earlyStageNote, reactionNote } from './pace';
import type { PathwayRecord } from './pathway';
import type { NoteLike } from './readMeasure';

const pathway = (over: Partial<PathwayRecord> = {}): PathwayRecord => ({
  kind: 'aclr', status: 'active', side: 'R', phase: 3, templateVersion: 'aclTemplate@1', surgeryDate: '2026-06-01',
  attachedAt: '2026-06-02T08:00:00Z', milestones: [],
  events: [{ type: 'phase_confirmed', date: '2026-09-01', phase: 3 }],
  confirmations: [{ kind: 'phase_change', phase: 2, toPhase: 3, at: '2026-09-01T08:00:00Z', by: 'AK', gates: [] } as never],
  ...over,
});
const swelling = (grade: string) => tests({ measureId: 'knee.effusion', grade });
const ep = (...n: ReturnType<typeof note>[]) => loadEpisodeNotes<NoteLike>(n, ENROLLMENT);
const visit = (over: Partial<SessionNotePayload> = {}): SessionNotePayload => ({ ...emptySessionPayload(ENROLLMENT), ...over });
const pain = (id: string, date: string, n: number) => note(id, date, { ...visit({ subjective: { painNrs: n, oneLiner: '' } }) });
const run = (o: { today?: string; p?: PathwayRecord; episode?: ReturnType<typeof ep>; payload?: Record<string, unknown>; session?: SessionNotePayload } = {}) =>
  reactionNote({ pathway: o.p ?? pathway(), episode: o.episode ?? ep(), payload: o.payload ?? {}, session: o.session, today: o.today ?? '2026-09-07' });
const after = 'since moving to Running and landing 6 days ago. Hold the load, step back, or carry on.';

describe('a stage started early', () => {
  const weeks = (n: number) => new Date(Date.UTC(2026, 0, 5 + n * 7)).toISOString().slice(0, 10);
  const p = { kind: 'aclr' as const, surgeryDate: '2026-01-05' };
  it.each([[2, 2, 3, 'Strength and control'], [3, 10, 13, 'Running and landing'], [4, 30, 39, 'Return to sport']] as const)('stage %i warns before week %i', (next, before, usual, name) => {
    expect(earlyStageNote(p, next, weeks(before - 1))).toBe(`${name} usually starts around week ${usual}. This is week ${before - 1}.`);
    expect(earlyStageNote(p, next, weeks(before))).toBeNull();
  });
  it('needs surgery and its date; a month alone says about', () => {
    expect(earlyStageNote({ kind: 'nonop', surgeryDate: '2026-01-05' }, 3, weeks(5))).toBeNull();
    expect(earlyStageNote({ kind: 'aclr' }, 3, weeks(5))).toBeNull();
    expect(earlyStageNote({ kind: 'revision', surgeryDate: '2026-01' }, 3, weeks(8))).toMatch(/This is about week \d+\.$/);
  });
});

describe('the knee reacts after moving on', () => {
  const calm = note('a', '2026-09-01', swelling('trace'));
  it('swelling above what it was at the move', () => {
    expect(run({ episode: ep(calm), payload: swelling('2+') })).toBe(`Knee swelling has gone up ${after}`);
    expect(run({ episode: ep(calm), payload: swelling('trace') })).toBeNull();
    expect(run({ payload: swelling('2+') })).toBeNull();
  });
  it('is quiet once seen, until it goes up again', () => {
    const seen = ep(calm, note('b', '2026-09-04', swelling('1+')));
    expect(run({ episode: seen, payload: swelling('1+') })).toBeNull();
    expect(run({ episode: seen, payload: swelling('2+') })).toContain('swelling has gone up');
  });
  it('only within 14 days, after a step forward that still stands', () => {
    const o = { episode: ep(calm), payload: swelling('2+') };
    expect(run({ ...o, today: '2026-09-15' })).toContain('14 days ago');
    expect(run({ ...o, today: '2026-09-16' })).toBeNull();
    expect(run({ ...o, today: '2026-09-01' })).toBeNull();
    expect(run({ ...o, today: '2026-09-02' })).toContain('yesterday');
    const steps = pathway().confirmations!;
    expect(run({ ...o, p: pathway({ confirmations: [...steps, { kind: 'step_back', phase: 3, toPhase: 2, at: '2026-09-05T08:00:00Z' } as never] }) })).toBeNull();
    expect(run({ ...o, p: pathway({ confirmations: [] }) })).toBeNull();
    expect(run({ ...o, p: pathway({ status: 'discharged' }) })).toBeNull();
  });
  it('swelling after the surgery itself is not a reaction to moving on', () => {
    const p = pathway({ phase: 1, events: [{ type: 'phase_confirmed', date: '2026-09-01', phase: 1 }], confirmations: [{ kind: 'phase_change', phase: 0, toPhase: 1, at: '2026-09-01T08:00:00Z' } as never] });
    expect(run({ p, episode: ep(calm), payload: swelling('3+') })).toBeNull();
  });
  it('pain counts from 2 up; another problem\'s pain or flare-up does not', () => {
    const episode = ep(pain('a', '2026-09-01', 2));
    expect(run({ episode, session: visit({ subjective: { painNrs: 3, oneLiner: '' } }) })).toBeNull();
    expect(run({ episode, session: visit({ subjective: { painNrs: 4, oneLiner: '' } }) })).toBe(`Pain has gone up from 2 to 4 ${after}`);
    const shoulder = { key: 'shoulder:Right', label: 'Right shoulder', painNrs: 8, change: 'flare' as const };
    const both = visit({ subjective: { painNrs: 8, oneLiner: '' }, sinceLast: 'flare', safety: { ok: false, flags: [FLARE_FLAG] }, problems: [shoulder, { key: 'knee:Right', label: 'Right knee', painNrs: 2 }] });
    expect(run({ episode, session: both })).toBeNull();
    expect(run({ episode, session: { ...both, problems: [shoulder, { key: 'knee:Right', label: 'Right knee', painNrs: 5, change: 'flare' }] } })).toBe(`Pain has gone up from 2 to 5 and the knee has flared up ${after}`);
  });
  it('a sore morning after or a flare-up, said once', () => {
    const safety = { ok: false, flags: [FLARE_FLAG] };
    expect(run({ session: visit({ morningAfter: 'sore', safety }) })).toBe(`The knee has stayed sore the next morning ${after}`);
    expect(run({ session: visit({ morningAfter: 'settled' }) })).toBeNull();
    expect(run({ session: visit({ sinceLast: 'flare', safety }) })).toBe(`The knee has flared up ${after}`);
    expect(run({ session: visit({ safety }) })).toBe(`The knee has flared up ${after}`);
  });
  it('after a clearance too', () => {
    const p = pathway({ status: 'cleared', phase: 5, events: [{ type: 'clearance', date: '2026-09-01', phase: 5 }], confirmations: [{ kind: 'clearance', phase: 4, toPhase: 5, at: '2026-09-01T08:00:00Z' } as never] });
    expect(run({ p, episode: ep(calm), payload: swelling('2+') })).toBe('Knee swelling has gone up since being cleared 6 days ago. Hold the load, step back, or carry on.');
  });
});
