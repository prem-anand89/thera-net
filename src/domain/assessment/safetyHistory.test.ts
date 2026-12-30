import { describe, expect, it } from 'vitest';
import type { ConsultationNote } from '../types';
import { carryChiefComplaint } from './carryForward';
import { emptyPayloadV14 } from './catalogs';
import { buildFreshAssessment } from './freshAssessment';
import type { ScreeningV14 } from './payload';
import { safetyHistory } from './safetyHistory';

const note = (id: string, day: string, screening: ScreeningV14, over: Partial<ConsultationNote> = {}): ConsultationNote => ({
  id, clinicId: 'c', patientId: 'p', therapistId: 't', visitId: null, enrollmentId: 'e', authorizedSessionCount: null, notesText: null,
  assessmentPayload: { ...emptyPayloadV14(), screening } as unknown as Record<string, unknown>, noteMode: 'initial',
  nrsScore: null, psfsMean: null, redFlagCount: 0, status: 'completed', updatedAt: `${day}T09:00:00Z`, ...over,
});

describe('safetyHistory', () => {
  const first = note('a', '2026-03-12', { bloodThinner: { yes: true, details: 'Warfarin' }, implants: { yes: true }, pregnancy: 'Yes' });

  it('takes the last answer to each item, and a session note or a skipped item clears nothing', () => {
    const later = note('b', '2026-06-01', { implants: { yes: false } });
    const session = note('s', '2026-07-01', {}, { noteMode: 'session' });
    expect(safetyHistory([first, session, later])).toEqual({
      bloodThinner: { answer: 'Yes', details: 'Warfarin', on: '2026-03-12' },
      implants: { answer: 'No', on: '2026-06-01' },
      pregnancy: { answer: 'Yes', on: '2026-03-12' },
    });
    expect(safetyHistory([first, later], { exceptId: 'a' })).toEqual({ implants: { answer: 'No', on: '2026-06-01' } });
  });

  it('goes by the visit date, not the last save', () => {
    const late = note('b', '2026-01-05', { pregnancy: 'No' }, { updatedAt: '2026-08-01T09:00:00Z', visitId: 'v' });
    expect(safetyHistory([first, late], { visitDates: new Map([['v', '2026-01-05']]) }).pregnancy).toMatchObject({ answer: 'Yes' });
  });

  it('a draft can add a warning, marked as a draft, but never clears one', () => {
    const draft = note('d', '2026-08-01', { bloodThinner: { yes: false }, implants: { yes: true } }, { status: 'draft' });
    const done = note('b', '2026-06-01', { bloodThinner: { yes: true }, implants: { yes: false } });
    const h = safetyHistory([done, draft], { drafts: true });
    expect(h.bloodThinner).toEqual({ answer: 'Yes', on: '2026-06-01' });
    expect(h.implants).toEqual({ answer: 'Yes', on: '2026-08-01', fromDraft: true });
    expect(safetyHistory([done, draft]).implants!.answer).toBe('No');
  });

  it('an answer brought in and not confirmed keeps its first date', () => {
    const copy = note('b', '2026-06-01', { bloodThinner: { yes: true, details: 'Warfarin' }, unconfirmed: { bloodThinner: '2026-03-12' } });
    expect(safetyHistory([first, copy]).bloodThinner!.on).toBe('2026-03-12');
  });

  it('reads the first note format, where only a Yes is an answer', () => {
    const old = (yes: boolean) => note('o', '2025-05-01', {}, {
      assessmentPayload: { version: '1.3', history: { anticoagulant: { onBloodThinner: yes, details: 'Aspirin' }, implants: { present: false }, pregnancyStatus: 'no' } },
    });
    expect(safetyHistory([old(true)])).toEqual({ bloodThinner: { answer: 'Yes', details: 'Aspirin', on: '2025-05-01' } });
    expect(safetyHistory([old(false)])).toEqual({});
  });

  it('a new assessment brings in a Yes, unconfirmed; a No and pregnancy are asked again', () => {
    const { payload } = buildFreshAssessment({ enrollmentId: 'e', mode: 'followup', latestSigned: first, safety: safetyHistory([first]) });
    expect(payload.screening).toEqual({
      redFlagScope: 'all',
      bloodThinner: { yes: true, details: 'Warfarin' },
      implants: { yes: true },
      unconfirmed: { bloodThinner: '2026-03-12', implants: '2026-03-12' },
    });
    const no = note('n', '2026-05-01', { bloodThinner: { yes: false }, implants: { yes: false } });
    expect(buildFreshAssessment({ enrollmentId: 'e', mode: 'followup', latestSigned: no, safety: safetyHistory([no]) }).payload.screening).toEqual({ redFlagScope: 'all' });
  });
});

it('no pain score of last time is brought in as today\'s', () => {
  const out = carryChiefComplaint({
    anatomicalRegion: 'Knee',
    painProfile: { nrs: { current: 5, best: 2, worst: 8 }, aggravating: ['Stairs'], easing: [] },
    secondaryComplaints: [{ id: 's1', region: 'Hip', nrs: { current: 4, worst: 6 } }, { id: 's2', region: 'Shoulder', severity: 'Severe' }],
  });
  expect(out.painProfile).toEqual({ nrs: {}, aggravating: ['Stairs'], easing: [] });
  expect(out.secondaryComplaints).toEqual([{ id: 's1', region: 'Hip' }, { id: 's2', region: 'Shoulder' }]);
});
