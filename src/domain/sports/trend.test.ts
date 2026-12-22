import { describe, expect, it } from 'vitest';
import { loadEpisodeNotes } from './episode';
import { ENROLLMENT, note, row, tests } from './__fixtures__/aclEpisode';
import type { NoteLike } from './readMeasure';
import { buildTrend, trendHasLine } from './trend';

const SURGERY = '2026-03-02';
const hop = (r: number, l: number, extra: Record<string, unknown> = {}) => ({ ...row('acl.hop.single', [r], [l]), ...extra });
const ep = (...n: ReturnType<typeof note>[]) => loadEpisodeNotes<NoteLike>(n, ENROLLMENT);
const build = (episode: ReturnType<typeof ep>, more: Partial<Parameters<typeof buildTrend>[0]> = {}) =>
  buildTrend({ episode, measureId: 'acl.hop.single', involved: 'R', surgeryDate: SURGERY, ...more });

describe('buildTrend', () => {
  it('lists the readings oldest first with weeks since surgery and the LSI', () => {
    const t = build(ep(
      note('b', '2026-06-01', tests(hop(160, 200))),
      note('a', '2026-05-04', tests(hop(120, 200))),
    ));
    expect(t.kind).toBe('bilateral');
    expect(t.origin).toBe('surgery');
    expect(t.points.map((p) => p.date)).toEqual(['2026-05-04', '2026-06-01']);
    expect(t.points.map((p) => p.weeks)).toEqual([9, 13]);
    expect(t.points.map((p) => p.lsi)).toEqual([60, 80]);
    expect(t.points[0]).toMatchObject({ involved: 120, uninvolved: 200 });
    expect(trendHasLine(t)).toBe(true);
  });

  it('a reading before surgery has negative weeks and the baseline is the healthy leg then', () => {
    const t = build(ep(
      note('pre', '2026-02-16', tests(hop(210, 205))),
      note('post', '2026-06-01', tests(hop(160, 200))),
    ));
    expect(t.points[0]!.weeks).toBe(-2);
    expect(t.baseline).toEqual({ value: 205, date: '2026-02-16' });
  });

  it('breaks the line where the tool changed, so unlike readings are not joined', () => {
    const t = build(ep(
      note('a', '2026-05-04', tests(hop(120, 200, { tool: 'tape' }))),
      note('b', '2026-06-01', tests(hop(160, 200, { tool: 'tape' }))),
      note('c', '2026-07-06', tests(hop(180, 200, { tool: 'mat' }))),
    ));
    expect(t.segments).toEqual([[0, 1], [2]]);
    expect(t.points[2]!.how).toContain('mat');
  });

  it('keeps fresh and fatigued readings apart', () => {
    const e = ep(
      note('a', '2026-05-04', tests(hop(120, 200))),
      note('b', '2026-06-01', tests(hop(150, 200, { fatigued: true }))),
    );
    expect(build(e).points).toHaveLength(1);
    expect(build(e, { fatigued: true }).points).toHaveLength(1);
    expect(build(e, { fatigued: true }).points[0]!.lsi).toBe(75);
  });

  it('adds the open note as the last point, marked live', () => {
    const e = ep(note('a', '2026-05-04', tests(hop(120, 200))));
    const reading = { measureId: 'acl.hop.single', date: '2026-06-01', right: { value: 160, peak: 160, trials: [160] }, left: { value: 200, peak: 200, trials: [200] }, source: 'row' as const };
    const t = build(e, { live: reading as never });
    expect(t.points).toHaveLength(2);
    expect(t.points[1]).toMatchObject({ live: true, lsi: 80 });
  });

  it('uses weeks since the first test when there is no surgery date', () => {
    const t = build(ep(
      note('a', '2026-05-04', tests(hop(120, 200))),
      note('b', '2026-06-01', tests(hop(160, 200))),
    ), { surgeryDate: null });
    expect(t.origin).toBe('first');
    expect(t.points.map((p) => p.weeks)).toEqual([0, 4]);
  });

  it('one reading is not a line', () => {
    expect(trendHasLine(build(ep(note('a', '2026-05-04', tests(hop(120, 200))))))).toBe(false);
  });

  it('carries the LSI target through', () => {
    expect(build(ep(note('a', '2026-05-04', tests(hop(120, 200)))), { targetLsi: 90 }).targetLsi).toBe(90);
  });

  it('the baseline is taken the way the newest result was (like with like)', () => {
    const t = build(ep(
      note('pre', '2026-02-16', tests(hop(210, 205, { tool: 'mat' }))),
      note('post', '2026-06-01', tests(hop(160, 200, { tool: 'tape' }))),
    ));
    expect(t.baseline).toBeNull();
    const u = build(ep(
      note('pre', '2026-02-16', tests(hop(210, 205, { tool: 'tape' }))),
      note('post', '2026-06-01', tests(hop(160, 200, { tool: 'tape' }))),
    ));
    expect(u.baseline?.value).toBe(205);
  });
});
