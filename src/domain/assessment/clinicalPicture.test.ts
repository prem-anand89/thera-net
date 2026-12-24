import { describe, expect, it } from 'vitest';
import type { ConsultationNote } from '../types';
import { emptySessionPayload } from '../sessionNote';
import { emptyPayloadV14 } from './catalogs';
import { buildFreshAssessment } from './freshAssessment';
import { makePinId } from './pins';
import {
  clinicalDateFor,
  clinicalPicture,
  dateInZone,
  PICTURE_MAX_GOALS,
  progressReviewStatus,
  reassessmentDue,
  sessionFollowUp,
} from './clinicalPicture';
import type { AssessmentPayloadV14 } from './payload';

const TODAY = '2026-11-30';

function note(
  id: string,
  updatedAt: string,
  payload: unknown,
  over: Partial<ConsultationNote> = {}
): ConsultationNote {
  return {
    id, clinicId: 'c', patientId: 'p', therapistId: 't', visitId: null, enrollmentId: 'e', authorizedSessionCount: null,
    notesText: null, assessmentPayload: payload as Record<string, unknown> | null, noteMode: 'initial',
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

function session(id: string, updatedAt: string, pain: number | null, over: Partial<ReturnType<typeof emptySessionPayload>> = {}) {
  const s = { ...emptySessionPayload('e'), ...over };
  s.subjective = { painNrs: pain, oneLiner: over.subjective?.oneLiner ?? '' };
  return note(id, updatedAt, s, { noteMode: 'session', nrsScore: pain });
}

describe('sessionFollowUp', () => {
  it('gives the planned focus, pain trend and review reminder with no assessment at all', () => {
    const notes = ['01', '03', '05', '07', '09', '11'].map((d, i) =>
      session(`s${i}`, `2026-11-${d}T10:00:00Z`, 8 - i, { nextVisitMemo: `focus ${i}` })
    );
    const f = sessionFollowUp(notes, TODAY);
    expect(f.lastSession).toMatchObject({ noteId: 's5', painNrs: 3, nextVisitMemo: 'focus 5' });
    expect(f.painTrend).toEqual([7, 6, 5, 4, 3]);
    expect(f.progressReviewDue).toMatchObject({ due: true, visitsSince: 6 });
  });

  it('is empty without completed notes', () => {
    expect(sessionFollowUp([], TODAY)).toMatchObject({ painTrend: [], progressReviewDue: { due: false } });
  });
});

describe('clinicalPicture', () => {
  it('is null without a completed assessment (drafts and session notes alone do not count)', () => {
    expect(clinicalPicture([], TODAY)).toBeNull();
    expect(clinicalPicture([note('d', '2026-11-01T00:00:00Z', kneePayload(90), { status: 'draft' })], TODAY)).toBeNull();
    expect(clinicalPicture([session('s', '2026-11-01T00:00:00Z', 4)], TODAY)).toBeNull();
  });

  it('reads the latest completed assessment, with its date, region and side', () => {
    const pic = clinicalPicture(
      [note('old', '2026-10-01T09:00:00Z', kneePayload(80)), note('new', '2026-11-20T09:00:00Z', kneePayload(110))],
      TODAY
    );
    expect(pic?.noteId).toBe('new');
    expect(pic?.asOf).toBe('2026-11-20');
    expect(pic?.region).toBe('Knee (right)');
  });

  it("shows each pin with the previous assessment's value and flags a change", () => {
    const pic = clinicalPicture(
      [note('old', '2026-10-01T09:00:00Z', kneePayload(80)), note('new', '2026-11-20T09:00:00Z', kneePayload(110))],
      TODAY
    );
    expect(pic?.pins[0]).toMatchObject({ name: 'Knee flexion', value: 'R 110°', previousValue: 'R 80°', changed: true });
  });

  it('with one assessment, or an unchanged pin, nothing is flagged', () => {
    const only = clinicalPicture([note('a', '2026-11-20T09:00:00Z', kneePayload(110))], TODAY);
    expect(only?.pins[0].previousValue).toBeUndefined();
    expect(only?.pins[0].changed).toBe(false);
    const same = clinicalPicture(
      [note('o', '2026-10-01T09:00:00Z', kneePayload(110)), note('n', '2026-11-20T09:00:00Z', kneePayload(110))],
      TODAY
    );
    expect(same?.pins[0].changed).toBe(false);
  });

  it('impression, precautions, phase, next review and capped active goals', () => {
    const p = kneePayload(100);
    p.impression = { workingDiagnosis: ' Post-TKR stiffness ', irritability: 'Low', prognosis: 'Favorable', precautions: ' No kneeling ' };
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
    const pic = clinicalPicture([note('n', '2026-11-20T09:00:00Z', p)], TODAY);
    expect(pic?.impression).toBe('Post-TKR stiffness');
    expect(pic?.precautions).toBe('No kneeling');
    expect(pic?.phase).toBe('Subacute');
    expect(pic?.nextReview).toBe('2026-12-10');
    expect(pic?.goals.map((g) => g.description)).toEqual(['Walk 1 km', 'Stairs', 'Squat']);
    expect(pic?.goals).toHaveLength(PICTURE_MAX_GOALS);
    expect(pic?.moreGoals).toBe(1);
  });

  it('falls back to the presenting problem when there is no working diagnosis', () => {
    const p = kneePayload(100);
    p.chiefComplaint.presentingProblem = 'Stiff knee after replacement';
    expect(clinicalPicture([note('n', '2026-11-20T09:00:00Z', p)], TODAY)?.impression).toBe('Stiff knee after replacement');
  });

  it('carries the latest completed session note: pain, response, plan, one-liner', () => {
    const pic = clinicalPicture(
      [
        note('a', '2026-10-02T09:00:00Z', kneePayload(90)),
        session('s1', '2026-11-21T09:00:00Z', 4, { noteDepth: 'progress', assessment: 'unchanged', plan: 'continue' }),
        session('s2', '2026-11-26T09:00:00Z', 3, { noteDepth: 'progress', assessment: 'improving', plan: 'progress', subjective: { painNrs: 3, oneLiner: ' Step-downs easier ' } }),
        session('draft', '2026-11-28T09:00:00Z', 2),
      ].map((n) => (n.id === 'draft' ? { ...n, status: 'draft' as const } : n)),
      TODAY
    );
    expect(pic?.lastSession).toEqual({
      noteId: 's2', date: '2026-11-26', therapistId: 't', painNrs: 3, response: 'improving', plan: 'progress', oneLiner: 'Step-downs easier',
    });
  });

  it('pain trend: last 5 completed scores, oldest first, only with 2+', () => {
    const notes = [
      note('a', '2026-10-02T09:00:00Z', kneePayload(90), { nrsScore: 7 }),
      session('s1', '2026-10-20T09:00:00Z', 6),
      session('s2', '2026-11-01T09:00:00Z', 5),
      session('s3', '2026-11-10T09:00:00Z', 5),
      session('s4', '2026-11-20T09:00:00Z', 4),
      session('s5', '2026-11-26T09:00:00Z', 3),
      session('nopain', '2026-11-27T09:00:00Z', null),
    ];
    expect(clinicalPicture(notes, TODAY)?.painTrend).toEqual([6, 5, 5, 4, 3]);
    expect(clinicalPicture([note('a', '2026-11-20T09:00:00Z', kneePayload(90), { nrsScore: 7 })], TODAY)?.painTrend).toEqual([]);
  });

  it('an older v1.3 assessment still produces a picture instead of failing', () => {
    const pic = clinicalPicture([note('v13', '2026-11-01T09:00:00Z', { version: '1.3' })], TODAY);
    expect(pic?.noteId).toBe('v13');
    expect(pic?.pins).toEqual([]);
  });
});

describe('reassessmentDue', () => {
  it('is due when the review date has passed', () => {
    expect(reassessmentDue('2026-11-20', '2026-11-29', TODAY)).toBe('review-date-passed');
  });
  it('is due after more than 6 weeks without a review date', () => {
    expect(reassessmentDue('2026-10-18', undefined, TODAY)).toBe('over-6-weeks'); // 43 days
    expect(reassessmentDue('2026-10-19', undefined, TODAY)).toBeNull(); // exactly 42
  });
  it('ignores a review date that is not after the assessment date (a late-written note)', () => {
    expect(reassessmentDue('2026-11-29', '2026-08-29', TODAY)).toBeNull();
    expect(reassessmentDue('2026-08-22', '2026-08-29', TODAY)).toBe('review-date-passed');
  });
  it('is not due when the review date is today or later and the assessment is recent', () => {
    expect(reassessmentDue('2026-11-20', TODAY, TODAY)).toBeNull();
    expect(reassessmentDue('2026-11-20', '2026-12-10', TODAY)).toBeNull();
  });

  it('exposes lastSession.nextVisitMemo, sinceLast, and progressReviewDue cadence', () => {
    const assess = note(
      'a1',
      '2026-11-20T09:00:00Z',
      { version: '1.4', chiefComplaint: { presentingProblem: 'Knee' }, impression: { workingDiagnosis: 'OA' } },
      { noteMode: 'initial' }
    );
    const sessions = Array.from({ length: 6 }, (_, i) =>
      note(
        `s${i + 1}`,
        `2026-11-${String(21 + i).padStart(2, '0')}T10:00:00Z`,
        {
          version: '1.1',
          kind: 'session',
          noteDepth: 'visit',
          subjective: { painNrs: 4, oneLiner: '' },
          sinceLast: 'improved',
          nextVisitMemo: i === 5 ? 'Re-check flexion' : undefined,
        },
        { noteMode: 'session' }
      )
    );
    const pic = clinicalPicture([assess, ...sessions], '2026-11-27');
    expect(pic?.lastSession?.nextVisitMemo).toBe('Re-check flexion');
    expect(pic?.lastSession?.sinceLast).toBe('improved');
    expect(pic?.progressReviewDue).toEqual({
      due: true,
      reason: 'visits',
      visitsSince: 6,
      daysSince: 7,
    });

    // Respects 'off' cadence.
    expect(clinicalPicture([assess, ...sessions], '2026-11-27', 'off')?.progressReviewDue).toEqual({
      due: false,
      reason: null,
      visitsSince: 6,
      daysSince: 7,
    });

    // Resets count once a progress review is completed.
    const review = note(
      'r1',
      '2026-11-27T11:00:00Z',
      { version: '1.1', kind: 'session', noteDepth: 'progress', subjective: { painNrs: 3, oneLiner: '' } },
      { noteMode: 'session' }
    );
    expect(clinicalPicture([assess, ...sessions, review], '2026-11-27')?.progressReviewDue).toEqual({
      due: false,
      reason: null,
      visitsSince: 0,
      daysSince: 0,
    });
  });

  it('orders retrospective notes by clinical visitDate instead of updatedAt', () => {
    const assess = note(
      'a1',
      '2026-11-01T10:00:00Z',
      {
        version: '1.4',
        chiefComplaint: { presentingProblem: 'Knee pain', anatomicalRegion: 'knee' },
        plan: { goals: [] },
      },
      { visitId: 'v-assess' }
    );
    const review = note(
      'r1',
      '2026-11-25T10:00:00Z',
      {
        version: '1.1',
        kind: 'session',
        noteDepth: 'progress',
        subjective: { painNrs: 3, oneLiner: 'Review visit' },
      },
      { noteMode: 'session', visitId: 'v-review' }
    );
    // Written retrospectively on Dec 1 for an older Nov 10 visit:
    const retroOld = note(
      's-retro',
      '2026-12-01T18:00:00Z',
      {
        version: '1.1',
        kind: 'session',
        noteDepth: 'visit',
        subjective: { painNrs: 6, oneLiner: 'Old retro note' },
      },
      { noteMode: 'session', visitId: 'v-old' }
    );
    const newerVisit = note(
      's-new',
      '2026-11-28T11:00:00Z',
      {
        version: '1.1',
        kind: 'session',
        noteDepth: 'visit',
        subjective: { painNrs: 2, oneLiner: 'Latest clinical visit' },
      },
      { noteMode: 'session', visitId: 'v-new' }
    );

    const visitDates = new Map<string, string>([
      ['v-assess', '2026-11-01'],
      ['v-old', '2026-11-10'],
      ['v-review', '2026-11-25'],
      ['v-new', '2026-11-28'],
    ]);

    const pic = clinicalPicture([assess, review, retroOld, newerVisit], '2026-12-01', undefined, visitDates);
    expect(pic?.lastSession?.noteId).toBe('s-new');
    expect(pic?.lastSession?.date).toBe('2026-11-28');
    expect(pic?.lastSession?.oneLiner).toBe('Latest clinical visit');
    // Only s-new (Nov 28) is after the Nov 25 progress review; retroOld (Nov 10) does not count.
    expect(pic?.progressReviewDue?.visitsSince).toBe(1);
    expect(pic?.progressReviewDue?.daysSince).toBe(6);
  });

  it('exposes trackedSymptoms with latest value and clinical date across assessment and sessions (C10)', () => {
    const assess = note(
      'a1',
      '2026-11-01T10:00:00Z',
      {
        version: '1.4',
        chiefComplaint: {
          presentingProblem: 'Bloating',
          anatomicalRegion: '',
          trackedSymptoms: [
            { id: 'ts-1', label: 'Bloating after meals', measure: '0-10', value: 7 },
            { id: 'ts-2', label: 'Headache days', measure: 'per-week', value: 4 },
          ],
        },
        plan: { goals: [] },
      },
      { visitId: 'v1' }
    );
    const sess = note(
      's1',
      '2026-11-10T10:00:00Z',
      {
        ...emptySessionPayload('e1'),
        trackedSymptoms: [{ id: 'ts-1', label: 'Bloating after meals', measure: '0-10', value: 4, previousValue: 7 }],
      },
      { noteMode: 'session', visitId: 'v2' }
    );
    const dates = new Map([
      ['v1', '2026-11-01'],
      ['v2', '2026-11-10'],
    ]);
    const pic = clinicalPicture([assess, sess], '2026-11-15', undefined, dates);
    expect(pic?.trackedSymptoms).toEqual([
      { id: 'ts-1', label: 'Bloating after meals', measure: '0-10', lastValue: 4, lastDate: '2026-11-10' },
      { id: 'ts-2', label: 'Headache days', measure: 'per-week', lastValue: 4, lastDate: '2026-11-01' },
    ]);
  });

  it('surfaces latest assessment loadManagement as loadStatus with its clinical date (C8)', () => {
    const assess = note(
      'a-load',
      '2026-11-12T10:00:00Z',
      {
        version: '1.4',
        chiefComplaint: { presentingProblem: 'Post-op ACL', anatomicalRegion: 'Knee', onset: 'Post-Surgical' },
        treatment: {
          loadManagement: {
            weightBearing: 'PWB',
            brace: 'hinged brace',
            romLimit: '0–90°',
          },
        },
        plan: { goals: [] },
      },
      { visitId: 'v-load' }
    );
    const pic = clinicalPicture([assess], '2026-11-20', undefined, new Map([['v-load', '2026-11-12']]));
    expect(pic?.loadStatus).toEqual({
      text: 'PWB · hinged brace · 0–90°',
      date: '2026-11-12',
    });
  });
});

describe('progressReviewStatus: only a progress review anchors the cadence (A1)', () => {
  const assess = note('a', '2026-11-01T09:00:00Z', kneePayload(90));
  const v11 = (id: string, at: string, noteDepth: 'visit' | 'progress') =>
    note(id, at, { ...emptySessionPayload('e'), noteDepth }, { noteMode: 'session' });

  it('visit-depth sessions are not reviews: the cadence still counts from the assessment', () => {
    const st = progressReviewStatus([assess, v11('l1', '2026-11-10T09:00:00Z', 'visit'), v11('l2', '2026-11-20T09:00:00Z', 'visit')], '2026-11-25');
    expect(st.visitsSince).toBe(2);
    expect(st.daysSince).toBe(24);
  });

  it('a progress-depth session is the anchor', () => {
    const st = progressReviewStatus(
      [assess, v11('r1', '2026-11-10T09:00:00Z', 'progress'), v11('v2', '2026-11-20T09:00:00Z', 'visit')],
      '2026-11-25'
    );
    expect(st.visitsSince).toBe(1);
    expect(st.daysSince).toBe(15);
  });
});

describe('clinic time zone for note dates (A8)', () => {
  it('reads an early-morning IST save as that IST day, not the UTC day before', () => {
    // 2026-11-30 05:00 IST = 2026-11-29T23:30:00Z
    expect(clinicalDateFor({ visitId: null, updatedAt: '2026-11-29T23:30:00Z' })).toBe('2026-11-29');
    expect(clinicalDateFor({ visitId: null, updatedAt: '2026-11-29T23:30:00Z' }, undefined, 'Asia/Kolkata')).toBe('2026-11-30');
    expect(dateInZone('2026-11-29T23:30:00Z', 'Asia/Kolkata')).toBe('2026-11-30');
  });
});

describe('clinicalPicture — carried goals (A1)', () => {
  it('a re-assessment saved with carried goals still shows Active goals; Met and Dropped stay out of the picture', () => {
    const first = emptyPayloadV14();
    first.plan.goals = [
      { description: 'Walk 1 km', term: 'Short-term', status: 'Active' },
      { description: 'Stairs', term: 'Short-term', status: 'Progressing' },
    ];
    const fresh = buildFreshAssessment({
      enrollmentId: 'e',
      mode: 'followup',
      latestSigned: note('a', '2026-11-01T09:00:00Z', first),
    });
    const reassessment = fresh.payload;
    reassessment.plan.goals = reassessment.plan.goals?.map((g) => (g.description === 'Stairs' ? { ...g, status: 'Met' as const } : g));
    const pic = clinicalPicture([note('b', '2026-11-20T09:00:00Z', reassessment, { noteMode: 'followup' })], TODAY);
    expect(pic?.goals.map((g) => g.description)).toEqual(['Walk 1 km']);
    expect(reassessment.plan.goals).toHaveLength(2);
  });
});
