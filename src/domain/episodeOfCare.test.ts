import { describe, expect, it } from 'vitest';
import { episodeNotes, missingAssessment, returnGap } from './episodeOfCare';
import type { ConsultationNote } from './types';

const note = (id: string, date: string, over: Partial<ConsultationNote> = {}) =>
  ({ id, patientId: 'p', enrollmentId: 'e1', noteMode: 'session', status: 'completed', updatedAt: `${date}T10:00:00Z`, ...over }) as ConsultationNote;
const visit = (visitDate: string, deleted = false) => ({ visitDate, deleted });

describe('episodeNotes', () => {
  const old = note('old', '2026-01-01');
  const now = note('now', '2026-08-01', { enrollmentId: 'e2' });
  const legacy = note('legacy', '2025-01-01', { enrollmentId: null });
  const all = [old, now, legacy];

  it('keeps every note while nothing has been closed, or when nothing is open', () => {
    expect(episodeNotes(all, undefined)).toEqual(all);
    expect(episodeNotes(all, [{ id: 'e1', status: 'active' }])).toEqual(all);
    expect(episodeNotes(all, [{ id: 'e1', status: 'completed' }])).toEqual(all);
  });

  it('keeps only the open episode, or the closed one a note belongs to', () => {
    const eps = [{ id: 'e1', status: 'completed' as const }, { id: 'e2', status: 'active' as const }];
    expect(episodeNotes(all, eps).map((n) => n.id)).toEqual(['now']);
    expect(episodeNotes(all, eps, 'e1').map((n) => n.id)).toEqual(['old']);
  });
});

describe('missingAssessment', () => {
  it('says whether one was started, and is null once completed', () => {
    expect(missingAssessment([note('s', '2026-01-01')])).toEqual({ started: false });
    const draft = note('a', '2026-01-01', { noteMode: 'initial', status: 'draft' });
    expect(missingAssessment([draft])).toEqual({ started: true });
    expect(missingAssessment([{ ...draft, status: 'completed' }])).toBeNull();
  });
});

describe('returnGap', () => {
  const base = { notes: [note('n', '2026-01-01')], visits: [] };

  it('asks from 90 days, not at 89', () => {
    expect(returnGap({ ...base, date: '2026-03-31' })).toBeNull();
    expect(returnGap({ ...base, date: '2026-04-01' })).toEqual({ lastSeenOn: '2026-01-01', days: 90 });
  });

  it('counts visits without a note as being seen', () => {
    expect(returnGap({ ...base, visits: [visit('2026-02-20')], date: '2026-04-10' })).toBeNull();
    expect(returnGap({ ...base, visits: [visit('2026-02-20', true)], date: '2026-04-10' })?.days).toBe(99);
  });

  it('still asks when the visit they came back on got no note', () => {
    expect(returnGap({ ...base, visits: [visit('2026-06-01')], date: '2026-06-04' })).toEqual({ lastSeenOn: '2026-01-01', days: 151 });
  });

  it('does not ask without an earlier completed note, or for a late note of an episode that moved on', () => {
    expect(returnGap({ notes: [], visits: [visit('2026-01-01')], date: '2026-06-01' })).toBeNull();
    expect(returnGap({ notes: [note('d', '2026-01-01', { status: 'draft' })], visits: [], date: '2026-06-01' })).toBeNull();
    expect(returnGap({ notes: [...base.notes, note('later', '2026-06-10')], visits: [], date: '2026-06-01' })).toBeNull();
  });
});
