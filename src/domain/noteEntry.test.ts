import { describe, expect, it } from 'vitest';
import type { ConsultationNote } from './types';
import { emptySessionPayload } from './sessionNote';
import { emptyPayloadV14 } from './assessment/catalogs';
import { firstVisitDates, hasOpenDraft, headerNoteAction, isFollowUpDate, noteSummary, noteTargetFor, savedVisitNoteTarget } from './noteEntry';

function note(id: string, over: Partial<ConsultationNote> = {}): ConsultationNote {
  return {
    id, clinicId: 'c', patientId: 'p', therapistId: 'me', visitId: null, enrollmentId: 'e', authorizedSessionCount: null,
    notesText: null, assessmentPayload: null, noteMode: 'initial', nrsScore: null, psfsMean: null, redFlagCount: 0,
    status: 'completed', updatedAt: '2026-11-20T09:00:00Z', ...over,
  };
}

describe('noteSummary', () => {
  it('assessment: working diagnosis, else presenting problem, else empty', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.presentingProblem = 'Knee pain on stairs';
    expect(noteSummary(note('a', { assessmentPayload: p as unknown as Record<string, unknown> }))).toBe('Knee pain on stairs');
    p.impression = { workingDiagnosis: 'Patellofemoral pain' };
    expect(noteSummary(note('a', { assessmentPayload: p as unknown as Record<string, unknown> }))).toBe('Patellofemoral pain');
    expect(noteSummary(note('a', { assessmentPayload: emptyPayloadV14() as unknown as Record<string, unknown> }))).toBe('');
    expect(noteSummary(note('a'))).toBe('');
  });

  it('session note: pain · response · plan · one-liner, else first treatments', () => {
    const s = emptySessionPayload('e');
    s.subjective = { painNrs: 3, oneLiner: 'Step-downs easier' };
    s.noteDepth = 'progress';
    s.assessment = 'improving';
    s.plan = 'progress';
    const n = (payload: unknown) => note('s', { noteMode: 'session', assessmentPayload: payload as Record<string, unknown> });
    expect(noteSummary(n(s))).toBe('Pain 3/10 · improving · plan: progress · Step-downs easier');
    const t = emptySessionPayload('e');
    t.intervention.treatments = ['IFT', 'Strengthening', 'Gait', 'Taping'];
    expect(noteSummary(n(t))).toBe('IFT, Strengthening, Gait');
    t.intervention.exercises = [{ name: 'Quad sets', sets: 3, reps: 10 }, { name: 'Bike', hold: 600 }];
    expect(noteSummary(n(t))).toBe('Quad sets, Bike, IFT');
    expect(noteSummary(n(emptySessionPayload('e')))).toBe('');
  });

  it('session note: includes tracked symptoms that changed (C10)', () => {
    const s = emptySessionPayload('e');
    s.trackedSymptoms = [
      { id: 'ts-1', label: 'Bloating after meals', measure: '0-10', value: 4, previousValue: 7 },
      { id: 'ts-2', label: 'Headache days', measure: 'per-week', value: 3, previousValue: 3 },
    ];
    const n = note('s', { noteMode: 'session', assessmentPayload: s as unknown as Record<string, unknown> });
    expect(noteSummary(n)).toBe('Bloating after meals 7 → 4 (0–10)');
  });
});

describe('noteSummary: progress-review wording (A10, A12)', () => {
  const n = (payload: unknown) => note('s', { noteMode: 'session', assessmentPayload: payload as Record<string, unknown> });

  it('names a progress-review impression such as "On track"', () => {
    const s = emptySessionPayload('e');
    s.noteDepth = 'progress';
    s.assessment = 'on_track';
    s.plan = 'continue';
    expect(noteSummary(n(s))).toBe('on track · plan: continue');
  });

  it('ignores review fields left on a note whose review was removed', () => {
    const s = emptySessionPayload('e');
    s.noteDepth = 'visit';
    s.assessment = 'plateaued';
    s.plan = 'discharge';
    s.intervention.treatments = ['IFT'];
    expect(noteSummary(n(s))).toBe('IFT');
  });
});

describe('noteTargetFor', () => {
  it('opens the full assessment until the patient has one, then session notes', () => {
    expect(noteTargetFor([])).toBe('assessment');
    expect(noteTargetFor([note('s', { noteMode: 'session' })])).toBe('assessment');
    expect(noteTargetFor([note('a', { status: 'draft' })])).toBe('session');
    expect(noteTargetFor([note('a')])).toBe('session');
  });
});

describe('first visit or follow-up', () => {
  const v = (patientId: string, visitDate: string, deleted = false) => ({ patientId, visitDate, deleted });

  it('finds each first date, ignoring deleted visits and input order', () => {
    const first = firstVisitDates([v('p', '2026-12-05'), v('p', '2026-12-01'), v('p', '2026-11-01', true), v('q', '2026-12-09')]);
    expect([...first]).toEqual([['p', '2026-12-01'], ['q', '2026-12-09']]);
  });

  it('only a later date is a follow-up; unknown is not', () => {
    expect(isFollowUpDate('2026-12-02', '2026-12-01')).toBe(true);
    expect(isFollowUpDate('2026-12-01', '2026-12-01')).toBe(false);
    expect(isFollowUpDate('2026-12-01', undefined)).toBe(false);
  });

  it('a follow-up opens a session note even with no assessment', () => {
    expect(noteTargetFor([], true)).toBe('session');
  });

  it('the saved card goes by the visit, but continues an assessment draft linked to it', () => {
    const draft = note('a', { status: 'draft', visitId: 'v1' });
    expect(savedVisitNoteTarget(true, [], 'v1')).toBe('session');
    expect(savedVisitNoteTarget(false, [note('a')], 'v1')).toBe('assessment');
    expect(savedVisitNoteTarget(true, [draft], 'v1')).toBe('assessment');
    expect(savedVisitNoteTarget(true, [draft], 'v2')).toBe('session');
  });
});

describe('headerNoteAction', () => {
  const base = { isAdmin: false, myTherapistId: 'me', reassessDue: false };

  it('Continue draft for my own open assessment draft (newest first)', () => {
    const notes = [
      note('old', { status: 'draft', updatedAt: '2026-11-01T00:00:00Z' }),
      note('new', { status: 'draft', updatedAt: '2026-11-25T00:00:00Z' }),
    ];
    expect(headerNoteAction({ ...base, notes })).toEqual({ kind: 'continue', noteId: 'new' });
  });

  it("a colleague's draft does not become Continue draft for a non-admin, but does for an admin", () => {
    const notes = [note('theirs', { status: 'draft', therapistId: 'colleague' })];
    expect(headerNoteAction({ ...base, notes })).toEqual({ kind: 'new' });
    expect(headerNoteAction({ ...base, isAdmin: true, notes })).toEqual({ kind: 'continue', noteId: 'theirs' });
  });

  it('a session-note draft never turns the header into Continue draft', () => {
    expect(headerNoteAction({ ...base, notes: [note('s', { noteMode: 'session', status: 'draft' })] })).toEqual({ kind: 'new' });
  });

  it('Re-assessment once a completed assessment exists, flagged due when asked', () => {
    expect(headerNoteAction({ ...base, notes: [note('a')] })).toEqual({ kind: 'reassess', due: false });
    expect(headerNoteAction({ ...base, reassessDue: true, notes: [note('a')] })).toEqual({ kind: 'reassess', due: true });
  });

  it('New assessment for a patient with none', () => {
    expect(headerNoteAction({ ...base, notes: [] })).toEqual({ kind: 'new' });
  });
});

describe('hasOpenDraft', () => {
  it('is true for any open draft, false otherwise', () => {
    expect(hasOpenDraft([note('a')])).toBe(false);
    expect(hasOpenDraft([note('s', { noteMode: 'session', status: 'draft' })])).toBe(true);
  });
});
