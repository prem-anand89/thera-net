import { describe, expect, it } from 'vitest';
import type { ConsultationNote } from '../types';
import { emptyPayloadV14 } from './catalogs';
import { buildFreshAssessment, latestCompletedAssessment } from './freshAssessment';
import type { AssessmentPayloadV14 } from './payload';

function note(id: string, updatedAt: string, payload: AssessmentPayloadV14 | null, over: Partial<ConsultationNote> = {}): ConsultationNote {
  return {
    id, clinicId: 'c', patientId: 'p', therapistId: 't', visitId: null, enrollmentId: 'e', authorizedSessionCount: null,
    notesText: null, assessmentPayload: payload as unknown as Record<string, unknown> | null, noteMode: 'initial',
    nrsScore: null, psfsMean: null, redFlagCount: 0, status: 'completed', updatedAt, ...over,
  };
}

function withHistory(): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.history.allergies = 'Penicillin';
  p.chiefComplaint.presentingProblem = 'Knee pain';
  p.chiefComplaint.anatomicalRegion = 'Knee';
  return p;
}

describe('latestCompletedAssessment', () => {
  it('ignores drafts, session notes and the excluded id, newest first', () => {
    const notes = [
      note('old', '2026-10-01T00:00:00Z', withHistory()),
      note('new', '2026-11-01T00:00:00Z', withHistory()),
      note('draft', '2026-11-20T00:00:00Z', withHistory(), { status: 'draft' }),
      note('sess', '2026-11-25T00:00:00Z', withHistory(), { noteMode: 'session' }),
    ];
    expect(latestCompletedAssessment(notes)?.id).toBe('new');
    expect(latestCompletedAssessment(notes, 'new')?.id).toBe('old');
  });
});

describe('buildFreshAssessment', () => {
  it('a first assessment with no history is empty and has no previous', () => {
    const r = buildFreshAssessment({ enrollmentId: 'enr', mode: 'initial', latestSigned: undefined });
    expect(r.previous).toBeNull();
    expect(r.previousDate).toBeNull();
    expect(r.payload.historyCarried).toBeUndefined();
  });

  it('carries history (unconfirmed) from the latest completed assessment, but not the complaint on an initial', () => {
    const r = buildFreshAssessment({
      enrollmentId: 'enr',
      mode: 'initial',
      latestSigned: note('a', '2026-11-01T09:00:00Z', withHistory()),
    });
    expect(r.payload.history.allergies).toBe('Penicillin');
    expect(r.payload.historyCarried).toEqual({ from: '2026-11-01', confirmed: false });
    expect(r.payload.chiefComplaintCarried).toBeUndefined();
    expect(r.previousDate).toBe('2026-11-01');
    expect(r.previous?.chiefComplaint.presentingProblem).toBe('Knee pain');
  });

  it('a re-assessment also starts from last time\'s complaint, marked carried', () => {
    const r = buildFreshAssessment({
      enrollmentId: 'enr',
      mode: 'followup',
      latestSigned: note('a', '2026-11-01T09:00:00Z', withHistory()),
    });
    expect(r.payload.chiefComplaint.presentingProblem).toBe('Knee pain');
    expect(r.payload.chiefComplaintCarried).toEqual({ from: '2026-11-01', confirmed: false });
  });

  it('red flags are never carried forward', () => {
    const prev = withHistory();
    prev.screening = { ...prev.screening, redFlags: { 'Cauda equina': 'Yes' } } as AssessmentPayloadV14['screening'];
    const r = buildFreshAssessment({ enrollmentId: 'enr', mode: 'followup', latestSigned: note('a', '2026-11-01T09:00:00Z', prev) });
    expect(JSON.stringify(r.payload.screening)).toBe(JSON.stringify(emptyPayloadV14('enr', 'followup').screening));
  });
});
