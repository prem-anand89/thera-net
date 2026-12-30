import { describe, expect, it } from 'vitest';
import type { ConsultationNote } from '../types';
import { noteClinicalDate } from '../sports/readMeasure';
import { emptyPayloadV14 } from './catalogs';
import { clinicalDateFor } from './clinicalPicture';
import { buildFreshAssessment, latestCompletedAssessment, latestPathwayNote } from './freshAssessment';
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
    expect(latestCompletedAssessment(notes, { exceptId: 'new' })?.id).toBe('old');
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

describe('buildFreshAssessment — goals (A1)', () => {
  function withGoals(): AssessmentPayloadV14 {
    const p = withHistory();
    p.plan = {
      goals: [
        { description: 'Climb stairs', term: 'Short-term', status: 'Progressing', targetDate: '2026-12-20' },
        { description: 'Run 5 km', term: 'Long-term', status: 'Met' },
        { description: '   ', term: 'Short-term', status: 'Active' },
      ],
      phase: 'Subacute',
      frequencyPerWeek: 2,
      durationWeeks: 6,
      nextReview: '2026-11-15',
      dischargeReason: 'Plateau',
      nextVisitMemo: 'Check hip',
    };
    return p;
  }

  it('carries goals with their status on a re-assessment, marked unconfirmed, and nothing else from the plan', () => {
    const r = buildFreshAssessment({ enrollmentId: 'enr', mode: 'followup', latestSigned: note('a', '2026-11-01T09:00:00Z', withGoals()) });
    expect(r.payload.plan.goals).toEqual([
      { description: 'Climb stairs', term: 'Short-term', status: 'Progressing', targetDate: '2026-12-20' },
      { description: 'Run 5 km', term: 'Long-term', status: 'Met' },
    ]);
    expect(r.payload.planGoalsCarried).toEqual({ from: '2026-11-01', confirmed: false });
    expect({ ...r.payload.plan, goals: undefined }).toEqual({ goals: undefined });
  });

  it('does not carry goals on an initial assessment or when there are none', () => {
    const initial = buildFreshAssessment({ enrollmentId: 'enr', mode: 'initial', latestSigned: note('a', '2026-11-01T09:00:00Z', withGoals()) });
    expect(initial.payload.plan.goals).toBeUndefined();
    expect(initial.payload.planGoalsCarried).toBeUndefined();
    const none = buildFreshAssessment({ enrollmentId: 'enr', mode: 'followup', latestSigned: note('a', '2026-11-01T09:00:00Z', withHistory()) });
    expect(none.payload.planGoalsCarried).toBeUndefined();
  });
});

describe('buildFreshAssessment — lenses (C6)', () => {
  it('carries the previous Focus lenses on a re-assessment, not on an initial', () => {
    const prev = withHistory();
    prev.lenses = { msk: true, neuro: true, cardio: false, internal: false };
    const re = buildFreshAssessment({ enrollmentId: 'enr', mode: 'followup', latestSigned: note('a', '2026-11-01T09:00:00Z', prev) });
    expect(re.payload.lenses).toEqual({ msk: true, neuro: true, cardio: false, internal: false });
    expect(re.payload.lenses).not.toBe(prev.lenses);
    const initial = buildFreshAssessment({ enrollmentId: 'enr', mode: 'initial', latestSigned: note('a', '2026-11-01T09:00:00Z', prev) });
    expect(initial.payload.lenses).toEqual({ msk: true, neuro: false, cardio: false, internal: false });
  });

  it('keeps the MSK-only default when the previous note had no lenses saved', () => {
    const prev = withHistory();
    delete prev.lenses;
    const re = buildFreshAssessment({ enrollmentId: 'enr', mode: 'followup', latestSigned: note('a', '2026-11-01T09:00:00Z', prev) });
    expect(re.payload.lenses).toEqual({ msk: true, neuro: false, cardio: false, internal: false });
  });

  it('the attached pathway carries forward, past an unrelated assessment and into a new treatment episode', () => {
    const prev = withHistory();
    prev.pathway = {
      kind: 'aclr', status: 'active', side: 'R', phase: 2, templateVersion: 'aclTemplate@1',
      attachedAt: '2026-10-01T00:00:00.000Z', surgeryDate: '2026-09-01',
    };
    const knee = note('knee', '2026-11-01T09:00:00Z', prev);
    const shoulder = note('shoulder', '2026-11-20T09:00:00Z', withHistory());
    const all = [knee, shoulder];
    const start = (enrollmentId: string, mode: 'initial' | 'followup') => buildFreshAssessment({
      enrollmentId, mode, latestSigned: latestCompletedAssessment(all), pathwayFrom: latestPathwayNote(all, enrollmentId),
    }).payload.pathway;
    expect(start('e', 'followup')).toEqual(prev.pathway);
    expect(start('e', 'followup')).not.toBe(prev.pathway);
    expect(start('new', 'initial')).toEqual(prev.pathway);
  });

  it('a pathway the patient left stays with its own episode', () => {
    const prev = withHistory();
    prev.pathway = {
      kind: 'aclr', status: 'discharged', dischargeReason: 'moved', side: 'R', phase: 2, templateVersion: 'aclTemplate@1',
      attachedAt: '2026-10-01T00:00:00.000Z',
    };
    const n = note('a', '2026-11-01T09:00:00Z', prev);
    expect(latestPathwayNote([n], 'e')?.id).toBe('a');
    expect(latestPathwayNote([n], 'new')).toBeUndefined();
  });

  it('a phase check belongs to its own note: the next visit starts without one', () => {
    const prev = withHistory();
    prev.pathway = {
      kind: 'aclr', status: 'active', side: 'R', phase: 2, templateVersion: 'aclTemplate@1',
      attachedAt: '2026-10-01T00:00:00.000Z', surgeryDate: '2026-09-01',
    };
    prev.phaseCheck = { phase: 2, startedOn: '2026-11-01', by: 'AK' };
    const r = buildFreshAssessment({ enrollmentId: 'enr', mode: 'followup', latestSigned: note('a', '2026-11-01T09:00:00Z', prev) });
    expect(r.payload.phaseCheck).toBeUndefined();
  });
});

describe('clinical date order', () => {
  const stamped = (d: string) => ({ ...withHistory(), clinicalDate: d });
  const visits = new Map([['v-oct', '2026-10-05']]);

  it('takes the latest by clinical date, not by last save', () => {
    const notes = [
      note('oct', '2026-12-20T00:00:00Z', stamped('2026-12-01'), { visitId: 'v-oct' }), // edited late; the visit's date wins over the stamp
      note('nov', '2026-11-10T00:00:00Z', stamped('2026-11-10')),
    ];
    expect(latestCompletedAssessment(notes, { visitDates: visits })?.id).toBe('nov');
  });

  it('an October note never shows a December result as "last"', () => {
    const notes = [
      note('sep', '2026-09-01T00:00:00Z', withHistory()),
      note('oct', '2026-10-10T00:00:00Z', stamped('2026-10-10')),
      note('dec', '2026-12-10T00:00:00Z', stamped('2026-12-10')),
    ];
    expect(latestCompletedAssessment(notes, { exceptId: 'oct', before: { date: '2026-10-10' } })?.id).toBe('sep');
  });

  it('stamps the new note and labels what it carries with the clinical date', () => {
    const last = note('nov', '2026-12-20T00:00:00Z', stamped('2026-11-10'));
    const r = buildFreshAssessment({ enrollmentId: 'e', mode: 'followup', latestSigned: last, clinicalDate: '2026-12-30' });
    expect(r.payload.clinicalDate).toBe('2026-12-30');
    expect(r.previousDate).toBe('2026-11-10');
    expect(r.payload.historyCarried?.from).toBe('2026-11-10');
  });

  it('both date helpers agree: visit, then stamp, then last save', () => {
    const a = note('a', '2026-12-20T20:00:00Z', stamped('2026-11-10'));
    const v = { ...a, visitId: 'v-oct' };
    const old = note('o', '2026-12-20T20:00:00Z', withHistory());
    for (const [n, want] of [[a, '2026-11-10'], [v, '2026-10-05'], [old, '2026-12-21']] as const) {
      expect(clinicalDateFor(n, visits, 'Asia/Kolkata')).toBe(want);
      expect(noteClinicalDate(n, visits, 'Asia/Kolkata')).toBe(want);
    }
  });
});

it('a consent tick is never carried into a re-assessment', () => {
  const p = withHistory();
  p.consent = { on: '2026-10-01', by: 'Dr First' };
  const r = buildFreshAssessment({ enrollmentId: 'e', mode: 'followup', latestSigned: note('n', '2026-10-01T00:00:00Z', p) });
  expect(r.payload).not.toHaveProperty('consent');
});
