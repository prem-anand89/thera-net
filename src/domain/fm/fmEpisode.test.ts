import { describe, expect, it } from 'vitest';
import type { ConsultationNote } from '../types';
import { episodeFmVisits, fmOfNote } from './fmEpisode';

const cell = { segment: 'GE', side: 'Right', plane: 'La', grade: '3' };
function note(p: Partial<ConsultationNote> & { id: string }, payload: Record<string, unknown>): ConsultationNote {
  return {
    clinicId: 'c', patientId: 'p', therapistId: 't', visitId: null, enrollmentId: 'e1', authorizedSessionCount: null, notesText: null,
    noteMode: 'followup', nrsScore: null, psfsMean: null, redFlagCount: 0, status: 'completed', updatedAt: '2026-12-01T10:00:00Z',
    assessmentPayload: payload, ...p,
  } as ConsultationNote;
}
const assess = (id: string, updatedAt: string, extra: Partial<ConsultationNote> = {}) =>
  note({ id, updatedAt, ...extra }, { modules: { fm: { version: '1.0', cells: [cell] } } });
const session = (id: string, updatedAt: string, extra: Partial<ConsultationNote> = {}) =>
  note({ id, updatedAt, noteMode: 'session', ...extra }, { fm: { version: '1.0', cells: [{ ...cell, grade: '2' }] } });

describe('episodeFmVisits', () => {
  const before = { date: '2026-12-09', updatedAt: '￿' };
  it('reads assessments (modules.fm) and session notes (fm), by clinical date, oldest first, assessment before session on one date', () => {
    const visits = episodeFmVisits(
      [session('s1', '2026-12-05T09:00:00Z'), assess('a1', '2026-12-02T09:00:00Z'), session('s0', '2026-12-02T12:00:00Z')],
      { enrollmentId: 'e1', before },
    );
    expect(visits.map((v) => `${v.date}:${v.kind}`)).toEqual(['2026-12-02:assessment', '2026-12-02:session', '2026-12-05:session']);
  });
  it('orders by the visit\'s clinical date, not when the note was last edited', () => {
    const dates = new Map([['v-old', '2026-11-20']]);
    const visits = episodeFmVisits(
      [assess('a1', '2026-12-08T09:00:00Z', { visitId: 'v-old' }), session('s1', '2026-12-03T09:00:00Z')],
      { enrollmentId: 'e1', before, visitDates: dates },
    );
    expect(visits.map((v) => v.date)).toEqual(['2026-11-20', '2026-12-03']);
  });
  it('only completed notes of this episode strictly before this note; never the note itself; empty FM dropped', () => {
    const visits = episodeFmVisits(
      [
        assess('a1', '2026-12-02T09:00:00Z'),
        assess('draft', '2026-12-03T09:00:00Z', { status: 'draft' }),
        assess('other', '2026-12-03T09:00:00Z', { enrollmentId: 'e2' }),
        assess('later', '2026-12-10T09:00:00Z'),
        assess('self', '2026-12-04T09:00:00Z'),
        note({ id: 'nofm' }, { modules: {} }),
      ],
      { enrollmentId: 'e1', exceptId: 'self', before },
    );
    expect(visits.map((v) => v.date)).toEqual(['2026-12-02']);
  });
  it('same date: only notes saved before the current one count', () => {
    const v = episodeFmVisits([session('s1', '2026-12-09T08:00:00Z'), session('s2', '2026-12-09T15:00:00Z')], {
      enrollmentId: 'e1',
      before: { date: '2026-12-09', updatedAt: '2026-12-09T10:00:00Z' },
    });
    expect(v).toHaveLength(1);
  });
  it('fmOfNote: a note with no FM, or a session with junk, has none', () => {
    expect(fmOfNote(note({ id: 'x', noteMode: 'session' }, { fm: 'junk' }))).toBeUndefined();
    expect(fmOfNote(note({ id: 'y' }, {}))).toBeUndefined();
  });
});
