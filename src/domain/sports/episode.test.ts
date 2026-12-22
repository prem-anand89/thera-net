import { describe, expect, it } from 'vitest';
import { latestReading, loadEpisodeNotes, readingsOf, weightsOf } from './episode';
import { ENROLLMENT, note, row, tests } from './__fixtures__/aclEpisode';

describe('episode loader', () => {
  const a = note('a', '2026-03-01', tests(row('acl.hop.single', [150], [180])));
  const b = note('b', '2026-02-01', tests(row('acl.hop.single', [140], [180])));
  const draft = note('d', '2026-04-01', tests(row('acl.hop.single', [170], [180])), { status: 'draft' });
  const reopened = note('r', '2026-04-02', tests(row('acl.hop.single', [171], [180])), { reopenedAt: '2026-04-03T00:00:00Z' });
  const other = note('o', '2026-03-05', tests(row('acl.hop.single', [100], [180])), { enrollmentId: 'enr-2' });
  const free = note('f', '2026-03-06', null);

  it('keeps completed notes of the enrollment only, sorted by clinical date', () => {
    const ep = loadEpisodeNotes([a, draft, other, b, reopened, free], ENROLLMENT);
    expect(ep.map((e) => e.note.id)).toEqual(['b', 'a', 'f']);
  });
  it('includes the note open in the editor (draft or reopened), but no other unfinished note', () => {
    expect(loadEpisodeNotes([a, draft, reopened], ENROLLMENT, { currentNoteId: 'd' }).map((e) => e.note.id)).toEqual(['a', 'd']);
    expect(loadEpisodeNotes([a, draft, reopened], ENROLLMENT, { currentNoteId: 'r' }).map((e) => e.note.id)).toEqual(['a', 'r']);
  });
  it('latestReading and sinceDate', () => {
    const ep = loadEpisodeNotes([a, b], ENROLLMENT);
    expect(latestReading(ep, 'acl.hop.single')!.right!.value).toBe(150);
    expect(readingsOf(ep, 'acl.hop.single', '2026-02-15')).toHaveLength(1);
    expect(latestReading(ep, 'acl.hop.single', '2026-04-01')).toBeNull();
    expect(latestReading(ep, 'acl.hop.single', undefined, true)).toBeNull();
  });
  it('collects body weights', () => {
    const w = note('w', '2026-03-01', { generalHealth: { weightKg: 71 } });
    expect(weightsOf(loadEpisodeNotes([w], ENROLLMENT))).toEqual([{ date: '2026-03-01', kg: 71 }]);
  });
  it('sees session-note measures in readings, latest and sinceDate', () => {
    const s1 = note('s1', '2026-03-10', {
      kind: 'session', objective: 'x',
      measures: [{ name: 'Hop', measureId: 'acl.hop.single', unit: 'cm', value: '160', right: '160', left: '180' }],
    }, { noteMode: 'session' });
    const ep = loadEpisodeNotes([a, s1], ENROLLMENT);
    const latest = latestReading(ep, 'acl.hop.single')!;
    expect(latest).toMatchObject({ noteId: 's1', source: 'session_pin' });
    expect(latest.right!.trials).toEqual([160]);
    expect(readingsOf(ep, 'acl.hop.single').map((r) => r.noteId)).toEqual(['a', 's1']);
    expect(latestReading(ep, 'acl.hop.single', '2026-03-11')).toBeNull();
  });
});
