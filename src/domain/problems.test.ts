import { describe, expect, it } from 'vitest';
import { progressReviewStatus, sessionFollowUp } from './assessment/clinicalPicture';
import { emptyPayloadV14 } from './assessment/catalogs';
import type { ChiefComplaintV14 } from './assessment/payload';
import { noteSummary } from './noteEntry';
import { problemFor, problemList, problemPainRows, problemsLine, startingProblems, withProblems } from './problems';
import { emptySessionPayload, upcastSessionPayload, type SessionProblem } from './sessionNote';
import type { ConsultationNote } from './types';

const KNEE = problemFor('knee', 'Right');
const BACK = problemFor('lowBack', 'Central');

const note = (id: string, on: string, over: Partial<ConsultationNote>): ConsultationNote =>
  ({ id, status: 'completed', visitId: null, updatedAt: `${on}T08:00:00Z`, therapistId: 't', nrsScore: null, ...over }) as ConsultationNote;
const session = (id: string, on: string, problems: SessionProblem[]) => {
  const p = withProblems(emptySessionPayload('e'), problems);
  return note(id, on, { noteMode: 'session', assessmentPayload: p as unknown as Record<string, unknown>, nrsScore: p.subjective.painNrs });
};
const assessment = (id: string, on: string, cc: Partial<ChiefComplaintV14>) => {
  const p = emptyPayloadV14('e', 'initial');
  p.chiefComplaint = { ...p.chiefComplaint, ...cc };
  return note(id, on, { noteMode: 'initial', assessmentPayload: p as unknown as Record<string, unknown> });
};

describe('problem list', () => {
  it('keeps each problem’s own scores; a new one never closes the others', () => {
    const list = problemList([
      session('1', '2026-12-01', [{ ...KNEE, painNrs: 7 }]),
      session('2', '2026-12-07', [{ ...BACK, painNrs: 5 }]),
      session('3', '2026-12-14', [{ ...KNEE, painNrs: 4 }]),
    ]);
    expect(list.map((p) => [p.label, p.status, p.pain.map((s) => s.value)])).toEqual([
      ['Right knee', 'active', [7, 4]],
      ['Low back', 'active', [5]],
    ]);
  });

  it('starts from the assessment’s chief and secondary complaints, and matches them to later sessions', () => {
    const list = problemList([
      assessment('a', '2026-12-01', {
        complaintAreas: ['knee'],
        side: 'Right',
        anatomicalRegion: 'Knee',
        secondaryComplaints: [{ id: 's', complaintAreas: ['lowBack'], relation: 'Compensatory', nrs: { current: 3 } }],
      }),
      session('1', '2026-12-05', [{ ...KNEE, painNrs: 6 }]),
    ]);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ label: 'Right knee', main: true, lastFrom: 'session' });
    expect(list[1]).toMatchObject({ label: 'Low back', linkedTo: { label: 'Right knee' }, pain: [{ value: 3 }] });
  });

  it('an older region-only assessment is the same problem as its area', () => {
    const list = problemList([
      assessment('a', '2026-12-01', { anatomicalRegion: 'Knee', side: 'Right' }),
      session('1', '2026-12-05', [{ ...KNEE, painNrs: 6 }]),
    ]);
    expect(list.map((p) => p.key)).toEqual(['knee:Right']);
  });

  it('settles, comes back when treated again, changes the main one, and unlinks', () => {
    const one = session('1', '2026-12-01', [{ ...KNEE, settled: true }, { ...BACK, linkedTo: KNEE.key }]);
    const first = problemList([one]);
    expect(first.map((p) => [p.label, p.status, p.main])).toEqual([
      ['Low back', 'active', true],
      ['Right knee', 'settled', false],
    ]);
    expect(first[0].linkedTo?.label).toBe('Right knee');
    const second = problemList([one, session('2', '2026-12-08', [{ ...KNEE, main: true }, { ...BACK, linkedTo: null }])]);
    expect(second[0]).toMatchObject({ label: 'Right knee', status: 'active', main: true });
    expect(second[1].linkedTo).toBeUndefined();
  });

  it('ignores drafts', () => {
    expect(problemList([{ ...session('1', '2026-12-01', [KNEE]), status: 'draft' }])).toEqual([]);
  });
});

describe('startingProblems', () => {
  const notes = [session('1', '2026-12-01', [KNEE]), session('2', '2026-12-07', [{ ...BACK, painNrs: 5 }])];
  it('repeats the last visit’s problems, without their scores', () => {
    expect(startingProblems(problemList(notes), '2026-12-10')).toEqual([BACK]);
  });
  it('is empty after a long gap, unless visits without notes filled it', () => {
    expect(startingProblems(problemList(notes), '2027-05-10')).toEqual([]);
    expect(startingProblems(problemList(notes), '2027-05-10', '2027-05-01')).toEqual([BACK]);
  });
});

describe('withProblems', () => {
  it('keeps the note’s single score and change in step: highest pain, worst change', () => {
    const p = withProblems(emptySessionPayload('e'), [
      { ...KNEE, painNrs: 3, change: 'improved' },
      { ...BACK, painNrs: 6, change: 'worse' },
    ]);
    expect(p.subjective.painNrs).toBe(6);
    expect(p.sinceLast).toBe('worse');
  });
  it('moves an earlier score onto the first problem, and keeps the answers when all are cleared', () => {
    const base = { ...emptySessionPayload('e'), sinceLast: 'improved' as const, subjective: { painNrs: 4, oneLiner: 'x' } };
    const p = withProblems(base, [KNEE]);
    expect(p.problems).toEqual([{ ...KNEE, painNrs: 4, change: 'improved' }]);
    const cleared = withProblems(p, []);
    expect(cleared.problems).toBeUndefined();
    expect(cleared.subjective).toEqual({ painNrs: 4, oneLiner: 'x' });
  });
  it('survives storage, and junk is dropped', () => {
    const p = withProblems(emptySessionPayload('e'), [{ ...KNEE, painNrs: 0 }]);
    expect(upcastSessionPayload(JSON.parse(JSON.stringify(p))).problems).toEqual([{ ...KNEE, painNrs: 0 }]);
    expect(upcastSessionPayload({ problems: [null, 'x', { key: 1 }] }).problems).toBeUndefined();
  });
});

it('writes problems out for summaries and print', () => {
  expect(problemsLine([{ ...KNEE, painNrs: 4 }, { ...BACK, onset: 'Gradual', since: '1-4 weeks' }])).toBe(
    'Right knee 4/10; Low back, began: gradual, 1-4 weeks'
  );
  expect(noteSummary(session('1', '2026-12-01', [{ ...KNEE, painNrs: 4, settled: true }]))).toBe('Right knee 4/10, settled');
});

describe('progress review pain rows', () => {
  const knee = { ...KNEE, painNrs: 7 };
  it('one per problem, first → last → today, with no assessment needed', () => {
    const list = problemList([session('1', '2026-12-01', [knee]), session('2', '2026-12-14', [{ ...KNEE, painNrs: 4 }, { ...BACK, painNrs: 5 }])]);
    expect(problemPainRows(list, [{ ...KNEE, painNrs: 3 }])).toEqual([
      { ...KNEE, first: 7, last: 4, today: 3 },
      { ...BACK, first: 5, last: 5, today: undefined },
    ]);
  });
  it('starts again after a long gap, or at the latest assessment', () => {
    const list = problemList([
      session('1', '2026-01-01', [{ ...KNEE, painNrs: 9 }]),
      session('2', '2026-12-01', [knee]),
      session('3', '2026-12-10', [{ ...KNEE, painNrs: 5 }]),
      session('4', '2026-12-14', [{ ...KNEE, painNrs: 4 }]),
    ]);
    expect(problemPainRows(list, [])[0]).toMatchObject({ first: 7, last: 4 });
    expect(problemPainRows(list, [], '2026-12-10')[0]).toMatchObject({ first: 5, last: 4 });
  });
  it('leaves out settled problems not treated today and problems with no score', () => {
    const list = problemList([session('1', '2026-12-01', [{ ...KNEE, painNrs: 1, settled: true }, BACK])]);
    expect(problemPainRows(list, [])).toEqual([]);
  });
});

it('scores of different problems never make one pain trend', () => {
  const knee = [session('1', '2026-12-01', [{ ...KNEE, painNrs: 7 }]), session('2', '2026-12-05', [{ ...KNEE, painNrs: 5 }])];
  expect(sessionFollowUp(knee, '2026-12-10').painTrend).toEqual([7, 5]);
  expect(sessionFollowUp([...knee, session('3', '2026-12-08', [{ ...BACK, painNrs: 2 }])], '2026-12-10').painTrend).toEqual([]);
});

describe('progress review counts visits, not only notes', () => {
  const cadence = { visits: 6, days: null };
  const visits = ['2026-12-02', '2026-12-04', '2026-12-06', '2026-12-08', '2026-12-10', '2026-12-12'];
  it('since the assessment', () => {
    const notes = [assessment('a', '2026-12-01', {})];
    expect(progressReviewStatus(notes, '2026-12-14', cadence).due).toBe(false);
    expect(progressReviewStatus(notes, '2026-12-14', cadence, undefined, undefined, ['2026-12-01', ...visits])).toMatchObject({
      due: true,
      visitsSince: 6,
    });
  });
  it('a note without a visit link is not counted on top of that day’s visit', () => {
    const notes = [session('1', '2026-12-02', []), session('2', '2026-12-03', [])];
    expect(progressReviewStatus(notes, '2026-12-14', cadence, undefined, undefined, ['2026-12-02']).visitsSince).toBe(2);
  });
  it('with nothing to count from, only the last 90 days count', () => {
    expect(progressReviewStatus([], '2026-12-14', cadence, undefined, undefined, ['2025-01-01', ...visits.slice(1)])).toMatchObject({
      due: false,
      visitsSince: 5,
      noneYet: true,
    });
  });
});
