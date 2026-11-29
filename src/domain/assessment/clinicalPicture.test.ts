import { describe, expect, it } from 'vitest';
import type { ConsultationNote } from '../types';
import { emptyPayloadV14 } from './catalogs';
import { makePinId } from './pins';
import { clinicalPicture, PICTURE_MAX_GOALS } from './clinicalPicture';
import type { AssessmentPayloadV14 } from './payload';

function note(id: string, updatedAt: string, payload: AssessmentPayloadV14 | null, over: Partial<ConsultationNote> = {}): ConsultationNote {
  return {
    id, clinicId: 'c', patientId: 'p', therapistId: 't', visitId: null, enrollmentId: 'e', authorizedSessionCount: null,
    notesText: null, assessmentPayload: payload as unknown as Record<string, unknown> | null, noteMode: 'initial',
    nrsScore: null, psfsMean: null, redFlagCount: 0, status: 'completed', updatedAt, ...over,
  };
}

function kneePayload(flexR: number): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.chiefComplaint.anatomicalRegion = 'Knee';
  p.chiefComplaint.side = 'Right';
  p.objective = { rom: [{ movement: 'Knee flexion', side: 'R', active: flexR, unit: 'deg' }] };
  p.pinnedFindingIds = [makePinId('rom', 'Knee', 'Knee flexion')];
  return p;
}

describe('clinicalPicture', () => {
  it('is null when there is no completed assessment (drafts and session notes do not count)', () => {
    expect(clinicalPicture([])).toBeNull();
    expect(clinicalPicture([note('d', '2026-11-01T00:00:00Z', kneePayload(90), { status: 'draft' })])).toBeNull();
    expect(clinicalPicture([note('s', '2026-11-01T00:00:00Z', null, { noteMode: 'session' })])).toBeNull();
  });

  it('reads the latest completed assessment, with its date, region and side', () => {
    const pic = clinicalPicture([
      note('old', '2026-10-01T09:00:00Z', kneePayload(80)),
      note('new', '2026-11-20T09:00:00Z', kneePayload(110)),
    ]);
    expect(pic?.noteId).toBe('new');
    expect(pic?.asOf).toBe('2026-11-20');
    expect(pic?.region).toBe('Knee (right)');
  });

  it('shows each pin with the previous assessment\'s value and flags a change', () => {
    const pic = clinicalPicture([
      note('old', '2026-10-01T09:00:00Z', kneePayload(80)),
      note('new', '2026-11-20T09:00:00Z', kneePayload(110)),
    ]);
    expect(pic?.pins).toHaveLength(1);
    expect(pic?.pins[0]).toMatchObject({ name: 'Knee flexion', value: 'R 110°', previousValue: 'R 80°', changed: true });
  });

  it('with one assessment, or an unchanged pin, nothing is flagged', () => {
    const only = clinicalPicture([note('a', '2026-11-20T09:00:00Z', kneePayload(110))]);
    expect(only?.pins[0].previousValue).toBeUndefined();
    expect(only?.pins[0].changed).toBe(false);
    const same = clinicalPicture([note('o', '2026-10-01T09:00:00Z', kneePayload(110)), note('n', '2026-11-20T09:00:00Z', kneePayload(110))]);
    expect(same?.pins[0].changed).toBe(false);
  });

  it('lists only active or progressing goals, capped, with the overflow counted', () => {
    const p = kneePayload(100);
    p.impression = { workingDiagnosis: ' Post-TKR stiffness ', irritability: 'Low', prognosis: 'Favorable' };
    p.plan = {
      phase: 'Subacute',
      nextReview: '2026-12-10',
      goals: [
        { description: 'Walk 1 km', term: 'Short-term', status: 'Active' },
        { description: 'Stairs', term: 'Short-term', status: 'Progressing' },
        { description: 'Squat', term: 'Long-term', status: 'Active' },
        { description: 'Run', term: 'Long-term', status: 'Active' },
        { description: 'Done goal', term: 'Short-term', status: 'Met' },
        { description: '   ', term: 'Short-term', status: 'Active' },
      ],
    };
    const pic = clinicalPicture([note('n', '2026-11-20T09:00:00Z', p)]);
    expect(pic?.impression).toBe('Post-TKR stiffness');
    expect(pic?.phase).toBe('Subacute');
    expect(pic?.nextReview).toBe('2026-12-10');
    expect(pic?.goals.map((g) => g.description)).toEqual(['Walk 1 km', 'Stairs', 'Squat']);
    expect(pic?.goals).toHaveLength(PICTURE_MAX_GOALS);
    expect(pic?.moreGoals).toBe(1);
  });

  it('an older v1.3 assessment still produces a picture instead of failing', () => {
    const pic = clinicalPicture([note('v13', '2026-09-01T09:00:00Z', { version: '1.3' } as unknown as AssessmentPayloadV14)]);
    expect(pic?.noteId).toBe('v13');
    expect(pic?.pins).toEqual([]);
  });
});
