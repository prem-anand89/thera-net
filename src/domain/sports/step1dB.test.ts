import { describe, expect, it } from 'vitest';
import { resolveBodyWeight, torquePerKg } from './derive';
import { loadEpisodeNotes, weightsOf } from './episode';
import { readBodyWeight } from './readMeasure';
import { ENROLLMENT, note } from './__fixtures__/aclEpisode';

describe('torquePerKg (Nm/kg)', () => {
  it('N x shank m / kg', () => {
    expect(torquePerKg(280, 'N', 40, 70)).toBe(1.6);
  });
  it('kg and lb convert to N first', () => {
    expect(torquePerKg(30, 'kg', 40, 70)).toBe(1.68);
    expect(torquePerKg(60, 'lb', 40, 70)).toBe(1.53);
  });
  it('is null without weight, shank length or a force unit', () => {
    expect(torquePerKg(280, 'N', undefined, 70)).toBeNull();
    expect(torquePerKg(280, 'N', 40, null)).toBeNull();
    expect(torquePerKg(280, 'cm', 40, 70)).toBeNull();
  });
});

describe('body weight from a session note', () => {
  const sess = (id: string, date: string, weightKg?: number) =>
    note(id, date, { kind: 'session', objective: '', ...(weightKg !== undefined ? { weightKg } : {}) }, { noteMode: 'session' });

  it('reads the session weight', () => {
    expect(readBodyWeight(sess('s', '2026-03-01', 71.5))).toBe(71.5);
    expect(readBodyWeight(sess('s', '2026-03-01'))).toBeUndefined();
  });

  it('per-kg uses the note weight, then a session weight within 30 days, else flags it', () => {
    const ep = loadEpisodeNotes([sess('s1', '2026-03-01', 71)], ENROLLMENT);
    const weights = weightsOf(ep);
    expect(weights).toEqual([{ date: '2026-03-01', kg: 71 }]);
    expect(resolveBodyWeight('2026-03-20', 68, weights)).toEqual({ kg: 68, source: 'note' });
    expect(resolveBodyWeight('2026-03-20', undefined, weights)).toEqual({ kg: 71, source: 'recent', from: '2026-03-01' });
    expect(resolveBodyWeight('2026-05-01', undefined, weights).source).toBe('missing');
  });
});
