import { describe, expect, it } from 'vitest';
import type { ConsultationNote, Visit } from './types';
import { arrivedNoteAction, pendingNotesFor } from './pendingNotes';

function note(id: string, over: Partial<ConsultationNote> = {}): ConsultationNote {
  return {
    id, clinicId: 'c', patientId: 'p1', therapistId: 'me', visitId: null, enrollmentId: 'e', authorizedSessionCount: null,
    notesText: null, assessmentPayload: null, noteMode: 'initial', nrsScore: null, psfsMean: null, redFlagCount: 0,
    status: 'completed', updatedAt: '2026-11-20T09:00:00Z', ...over,
  };
}
function visit(id: string, visitDate: string, over: Partial<Visit> = {}): Visit {
  return { id, clinicId: 'c', patientId: 'p1', therapistId: 'me', visitDate, clinicalStatus: 'pending', deleted: false, ...over } as Visit;
}
const base = { myTherapistId: 'me', today: '2026-11-30' };

describe('pendingNotesFor', () => {
  it('is empty with no signed-in therapist', () => {
    const r = pendingNotesFor({ notes: [note('d', { status: 'draft' })], visits: [visit('v', '2026-11-30')], myTherapistId: null, today: base.today });
    expect(r).toEqual({ drafts: [], visits: [], olderCount: 0, total: 0 });
  });

  it('lists my drafts only, any age, newest first', () => {
    const r = pendingNotesFor({
      ...base,
      visits: [],
      notes: [
        note('old', { status: 'draft', updatedAt: '2026-01-01T00:00:00Z' }),
        note('new', { status: 'draft', updatedAt: '2026-11-29T00:00:00Z', noteMode: 'session' }),
        note('theirs', { status: 'draft', therapistId: 'other' }),
        note('done', { status: 'completed' }),
      ],
    });
    expect(r.drafts.map((d) => d.noteId)).toEqual(['new', 'old']);
    expect(r.drafts[0].noteMode).toBe('session');
    expect(r.drafts[1].noteMode).toBe('assessment');
  });

  it('does not count a pending visit twice when my draft is attached to it', () => {
    const r = pendingNotesFor({
      ...base,
      notes: [note('d', { status: 'draft', visitId: 'v1' })],
      visits: [visit('v1', '2026-11-30'), visit('v2', '2026-11-29'), visit('vOld', '2026-10-01')],
    });
    expect(r.drafts.map((d) => d.noteId)).toEqual(['d']);
    expect(r.visits.map((v) => v.visitId)).toEqual(['v2']);
    expect(r.total).toBe(2);
    const older = pendingNotesFor({ ...base, notes: [note('d', { status: 'draft', visitId: 'vOld' })], visits: [visit('vOld', '2026-10-01')] });
    expect(older.olderCount).toBe(0);
    // A colleague's draft on my visit does not hide it.
    const theirs = pendingNotesFor({ ...base, notes: [note('d', { status: 'draft', therapistId: 'other', visitId: 'v1' })], visits: [visit('v1', '2026-11-30')] });
    expect(theirs.visits.map((v) => v.visitId)).toEqual(['v1']);
  });

  it('keeps the 7-day window inclusive of today and counts older ones', () => {
    const r = pendingNotesFor({
      ...base,
      notes: [],
      visits: [
        visit('today', '2026-11-30'),
        visit('edge', '2026-11-24'),
        visit('out', '2026-11-23'),
        visit('ancient', '2026-10-01'),
        visit('future', '2026-12-02'),
      ],
    });
    expect(r.visits.map((v) => v.visitId)).toEqual(['today', 'edge']);
    expect(r.olderCount).toBe(2);
    expect(r.total).toBe(2);
  });

  it('counts a first visit and my assessment draft that has no visit once; a later visit still counts', () => {
    const r = pendingNotesFor({
      ...base,
      notes: [note('d', { status: 'draft' })],
      visits: [visit('first', '2026-11-28'), visit('second', '2026-11-30')],
      firstVisitOn: new Map([['p1', '2026-11-28']]),
    });
    expect(r.drafts.map((d) => d.noteId)).toEqual(['d']);
    expect(r.visits.map((v) => v.visitId)).toEqual(['second']);
    expect(r.total).toBe(2);
  });

  it('lists only the visits the clinic wants a reminder for', () => {
    const r = pendingNotesFor({ ...base, notes: [], visits: [visit('a', '2026-11-29'), visit('b', '2026-11-30'), visit('old', '2026-10-01')], noteDue: new Set(['a']) });
    expect(r.visits.map((v) => v.visitId)).toEqual(['a']);
    expect(r.olderCount).toBe(0);
  });

  it('skips documented, deleted and other therapists\' visits', () => {
    const r = pendingNotesFor({
      ...base,
      notes: [],
      visits: [
        visit('a', '2026-11-29', { clinicalStatus: 'documented' }),
        visit('b', '2026-11-29', { deleted: true }),
        visit('c', '2026-11-29', { therapistId: 'other' }),
        visit('d', '2026-11-29'),
      ],
    });
    expect(r.visits.map((v) => v.visitId)).toEqual(['d']);
    expect(r.olderCount).toBe(0);
  });

  it('a follow-up visit targets a session note, using the clinic-wide first date', () => {
    const r = pendingNotesFor({
      ...base,
      notes: [],
      visits: [visit('v1', '2026-11-30'), visit('v2', '2026-11-29', { patientId: 'p2' })],
      firstVisitOn: new Map([['p1', '2026-11-20'], ['p2', '2026-11-29']]),
    });
    expect(r.visits.map((v) => [v.visitId, v.target])).toEqual([['v1', 'session'], ['v2', 'assessment']]);
  });

  it('target is per patient and total adds drafts and visits', () => {
    const r = pendingNotesFor({
      ...base,
      notes: [note('a1', { patientId: 'p2' }), note('dr', { status: 'draft', patientId: 'p3', noteMode: 'session' })],
      visits: [visit('v1', '2026-11-30', { patientId: 'p1' }), visit('v2', '2026-11-29', { patientId: 'p2' })],
    });
    expect(r.visits.map((v) => [v.visitId, v.target])).toEqual([['v1', 'assessment'], ['v2', 'session']]);
    expect(r.total).toBe(3);
  });
});

describe('arrivedNoteAction', () => {
  const me = { isAdmin: false, myTherapistId: 'me' };
  it('continues my open assessment draft', () => {
    expect(arrivedNoteAction({ ...me, notes: [note('d', { status: 'draft' })] })).toEqual({ kind: 'continue', noteId: 'd' });
  });
  it('a colleague\'s draft is not continued by a non-admin, an admin may', () => {
    const notes = [note('d', { status: 'draft', therapistId: 'other' })];
    expect(arrivedNoteAction({ ...me, notes })).toEqual({ kind: 'session' });
    expect(arrivedNoteAction({ isAdmin: true, myTherapistId: null, notes })).toEqual({ kind: 'continue', noteId: 'd' });
  });
  it('assessment until one exists, then session', () => {
    expect(arrivedNoteAction({ ...me, notes: [] })).toEqual({ kind: 'assessment' });
    expect(arrivedNoteAction({ ...me, notes: [], followUp: true })).toEqual({ kind: 'session' });
    expect(arrivedNoteAction({ ...me, notes: [note('a')] })).toEqual({ kind: 'session' });
  });
});
