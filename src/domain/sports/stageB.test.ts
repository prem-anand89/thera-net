/** Stage B (2026-12-23): goals in place of the phase check, entered in any visit, with one way to move on. */
import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '../assessment/catalogs';
import { latestPathwayNote } from '../assessment/freshAssessment';
import type { AssessmentPayloadV14 } from '../assessment/payload';
import { emptySessionPayload } from '../sessionNote';
import type { ConsultationNote } from '../types';
import { loadEpisodeNotes, type EpisodeNote } from './episode';
import { row } from './__fixtures__/aclEpisode';
import { noteReading, testRowOf, writeEffusion, writeLeg, writeNumber, writeSquat, writeTestRow } from './goalEntry';
import { goalCount, goalRows, testsLeft } from './goals';
import { canMoveOn, moveMadeHere, moveOn, undoMove } from './overrides';
import type { PathwayRecord } from './pathway';
import { buildPathwayStatus } from './pathwayStatus';
import { readMeasure } from './readMeasure';
import { pathwayReminders } from './reminders';
import { buildPhaseReport } from './report';
import { applyMeasures, applyToSession, reportPayloadOf, sessionAsAssessment } from './sessionPathway';

const DATE = '2026-06-20';
const path = (over: Partial<PathwayRecord> = {}): PathwayRecord => ({
  kind: 'aclr', status: 'active', side: 'R', phase: 1, templateVersion: 'aclTemplate@1',
  surgeryDate: '2026-06-01', attachedAt: '2026-06-02T00:00:00Z', milestones: [], events: [], ...over,
});
const payload = (p: PathwayRecord, change: (x: AssessmentPayloadV14) => AssessmentPayloadV14 = (x) => x) => change({ ...emptyPayloadV14(), pathway: p });
const ep = (date: string, p: Record<string, unknown>, id = `n-${date}`): EpisodeNote => ({ note: { id, updatedAt: `${date}T09:00:00Z`, assessmentPayload: p }, date });
const gates = (p: AssessmentPayloadV14, episode: EpisodeNote[] = [], onDate = DATE) => buildPathwayStatus({ payload: p, episode, onDate }).gates!;
const goal = (p: AssessmentPayloadV14, id: string, episode: EpisodeNote[] = [], onDate = DATE) => goalRows(gates(p, episode, onDate)).find((g) => g.gateId === id)!;
const by = { by: 'AK', at: `${DATE}T09:00:00Z`, onDate: DATE };

/** Phase 1 with every goal met. */
const recovered = (x: AssessmentPayloadV14) => {
  let p = writeLeg(x, 'assessment', 'knee.ext.rom', 'L', 0);
  p = writeLeg(p, 'assessment', 'knee.ext.rom', 'R', -2);
  p = writeLeg(p, 'assessment', 'knee.flex.rom', 'R', 95);
  p = writeEffusion(p, 'assessment', '1+');
  return writeLeg(p, 'assessment', 'knee.quadlag', 'R', 0);
};

describe('goals typed in the list', () => {
  it('phase 1 goes from to do to all met, in plain words', () => {
    const start = goalRows(gates(payload(path())));
    expect(start.map((g) => [g.label, g.need, g.state])).toEqual([
      ['Full knee extension', 'within 3° of the other knee', 'todo'],
      ['Knee flexion', 'at least 90°', 'todo'],
      ['Swelling', '1+ or less', 'todo'],
      ['Quad lag', 'none', 'todo'],
    ]);
    const done = payload(path(), recovered);
    expect(goalRows(gates(done)).map((g) => [g.state, g.value])).toEqual([['met', '2° difference'], ['met', '95°'], ['met', '1+'], ['met', '0°']]);
    expect(goalCount(gates(done))).toEqual({ met: 4, total: 4, all: true });
  });

  it('in an assessment a result lands on its own card, and clearing it leaves nothing behind', () => {
    const p = payload(path(), recovered);
    expect(p.objective.rom).toHaveLength(4);
    expect(p.objective.rom).toContainEqual({ region: 'Knee', movement: 'Extension', side: 'R', unit: 'deg', passive: -2 });
    expect(p.objective.swellingIncision?.sweepTest).toBe('1+');
    expect(p.objective.tests).toBeUndefined();
    const cleared = writeEffusion(writeLeg(p, 'assessment', 'knee.quadlag', 'R', null), 'assessment', null);
    expect(cleared.objective.rom).toHaveLength(3);
    expect(cleared.objective.swellingIncision).toBeUndefined();
  });

  it('typing here replaces an old test row of the same measure, so the last figure typed is the one that counts', () => {
    const p = payload(path());
    p.objective.tests = [{ measureId: 'knee.flex.rom', right: { value: 60 } }];
    expect(noteReading(writeLeg(p, 'assessment', 'knee.flex.rom', 'R', 100), 'knee.flex.rom')?.right?.value).toBe(100);
  });

  it('a squat rating already on Functional screening is changed there', () => {
    const p = payload(path({ phase: 2 }));
    p.objective.functionalScreen = [{ name: 'Single-leg squat', side: 'R', value: 'Fair' }];
    const q = writeSquat(p, 'R', 'good');
    expect(q.objective.functionalScreen).toEqual([{ name: 'Single-leg squat', side: 'R', value: 'Good' }]);
    expect(goal(q, 'squat').state).toBe('met');
    expect(writeSquat(payload(path({ phase: 2 })), 'R', 'fair').objective.tests).toEqual([{ measureId: 'movement.slsquat', unit: 'rating', landing: { R: { quality: 'fair' } } }]);
  });

  it.each(['assessment', 'session'] as const)('a squat rated on one leg from the goals list is read back and decides the goal (%s)', (place) => {
    const rated = (q: 'good' | 'fair' | null, from = payload(path({ phase: 2 }))) => writeSquat(from, 'R', q);
    const store = (p: AssessmentPayloadV14) => (place === 'assessment'
      ? (p as unknown as Record<string, unknown>)
      : { kind: 'session', tests: p.objective.tests });
    const read = (p: AssessmentPayloadV14) => readMeasure({ id: 'x', updatedAt: DATE, assessmentPayload: store(p) }, 'movement.slsquat');
    expect(read(rated('good'))?.right?.landing?.quality).toBe('good');
    expect(read(rated('good'))?.left).toBeUndefined();
    expect(goal(rated('good'), 'squat')).toMatchObject({ state: 'met', value: 'Good' });
    expect(goal(rated('fair'), 'squat')).toMatchObject({ state: 'not_yet', value: 'Fair' });
    expect(goal(rated(null, rated('fair')), 'squat').state).toBe('todo');
    // A rating is not a number: it must not be compared as one.
    expect(read(rated('good'))?.right?.trials).toEqual([]);
  });

  it('a questionnaire total goes to Outcome measures and keeps last time beside it', () => {
    const p = payload(path({ phase: 4 }));
    p.outcomes = [{ id: 'aclrsi', last: { score: 60 } }];
    const q = writeNumber(p, 'assessment', 'acl.rsi', 78);
    expect(q.outcomes).toEqual([{ id: 'aclrsi', last: { score: 60 }, score: 78, entered: 'total' }]);
    expect(goal(q, 'rsi').state).toBe('met');
    expect(writeNumber(q, 'assessment', 'acl.rsi', null).outcomes).toEqual([{ id: 'aclrsi', last: { score: 60 } }]);
  });

  it('the ACL-RSI is typed once, on the later of its two rows', () => {
    const rows = goalRows(gates(payload(path({ phase: 4 }))));
    expect(rows.find((g) => g.gateId === 'rsi_floor')!.enteredOn).toBe('Confidence (ACL-RSI)');
    expect(rows.find((g) => g.gateId === 'rsi')!.enteredOn).toBeUndefined();
  });

  it('shows what was there before, also when it no longer counts', () => {
    const before = ep('2026-05-20', { objective: { rom: [{ region: 'Knee', movement: 'Flexion', side: 'R', passive: 120 }] } });
    expect(goal(payload(path()), 'flexion', [before])).toMatchObject({ state: 'retest', last: { text: '120°', on: '2026-05-20' } });
    const after = ep('2026-06-10', { objective: { rom: [{ region: 'Knee', movement: 'Flexion', side: 'R', passive: 82 }] } });
    expect(goal(payload(path()), 'flexion', [before, after])).toMatchObject({ state: 'not_yet', value: '82°', on: '2026-06-10' });
  });

  it('extension tested both ways: the later test decides, the same day the prone hang does', () => {
    const hang = ep('2026-06-10', { objective: { rom: [{ movement: 'Prone hang (heel height)', side: 'R', passive: 5, unit: 'cm' }, { movement: 'Prone hang (heel height)', side: 'L', passive: 0, unit: 'cm' }] } });
    expect(goal(payload(path()), 'extension', [hang])).toMatchObject({ state: 'not_yet', value: '5 cm heel height difference' });
    expect(goal(payload(path(), recovered), 'extension', [hang])).toMatchObject({ state: 'met', value: '2° difference', on: DATE });
    expect(goal(payload(path(), recovered), 'extension', [{ ...hang, date: DATE }])).toMatchObject({ state: 'not_yet' });
  });
});

describe('test day', () => {
  const day = '2026-10-20';
  const p3 = path({ phase: 3 });
  const none = () => 'none' as const;

  it('lists only what is left, in station order', () => {
    const start = testsLeft(gates(payload(p3), [], day), none);
    expect(start.queue.map((t) => t.measureId)).toEqual([
      'strength.quad', 'endurance.bridge', 'endurance.calfraise', 'endurance.sidebridge', 'endurance.slrise', 'acl.hop.single', 'acl.hop.triple',
    ]);
    const good = { landing: { R: { quality: 'good' }, L: { quality: 'good' } } };
    const p = payload(p3);
    p.objective.tests = [row('acl.hop.single', [95], [100], good), row('acl.hop.triple', [70], [100], good)] as never;
    const g = gates(p, [], day);
    expect(goalRows(g).find((x) => x.gateId === 'hops')).toMatchObject({ state: 'not_yet', value: 'Single hop 95% · Triple hop 70%' });
    expect(testsLeft(g, none).queue.map((t) => t.measureId)).toContain('acl.hop.triple');
    expect(testsLeft(g, none).queue.map((t) => t.measureId)).not.toContain('acl.hop.single');
    expect(testsLeft(g, (t) => (t.measureId === 'acl.hop.triple' ? 'done' : 'none')).queue.map((t) => t.measureId)).not.toContain('acl.hop.triple');
    expect(testsLeft(g, (t) => (t.measureId === 'acl.hop.single' ? 'begun' : 'none')).queue.map((t) => t.measureId)).toContain('acl.hop.single');
  });

  it('phase 4 counts two fitness tests, offers all of them, and puts the fatigued hops last', () => {
    const t = testsLeft(gates(payload(path({ phase: 4 })), [], day), none);
    expect(t.queue.filter((x) => x.fatigued).map((x) => x.measureId)).toEqual(['acl.hop.single', 'acl.hop.triple']);
    expect(t.queue.at(-1)!.fatigued).toBe(true);
    expect(t.queue).toHaveLength(11);
    expect(t.left).toBe(8);
  });

  it('strength in an assessment is saved on the Strength card and read back from it', () => {
    const start = payload(p3);
    start.objective.tests = [row('strength.quad', [10], [20])] as never;
    const p = writeTestRow(start, 'assessment', { measureId: 'strength.quad', unit: 'kg', tool: 'hhd', right: { trials: [30, 32] }, left: { trials: [40, 41, 39] } });
    expect(p.objective.tests).toBeUndefined();
    expect(p.objective.strength).toEqual([
      { region: 'Knee', muscle: 'Quadriceps', side: 'R', gradeHidden: true, trials: [30, 32], peak: 32, unit: 'kg', tool: 'hhd' },
      { region: 'Knee', muscle: 'Quadriceps', side: 'L', gradeHidden: true, trials: [40, 41, 39], peak: 41, unit: 'kg', tool: 'hhd' },
    ]);
    expect(testRowOf(p, 'assessment', 'strength.quad', false)).toMatchObject({ right: { trials: [30, 32] }, unit: 'kg', tool: 'hhd' });
    expect(goal(p, 'quad', [], day)).toMatchObject({ state: 'met', value: '78%' });
  });

  it('a graded strength row keeps its grade when the force is cleared', () => {
    const p = payload(p3);
    p.objective.strength = [{ region: 'Knee', muscle: 'Quadriceps', side: 'R', grade: '4', trials: [30], peak: 30, unit: 'N' }];
    expect(writeTestRow(p, 'assessment', { measureId: 'strength.quad' }).objective.strength).toEqual([{ region: 'Knee', muscle: 'Quadriceps', side: 'R', grade: '4' }]);
  });
});

describe('moving on', () => {
  it('needs nothing more when every goal is met', () => {
    const p = payload(path(), recovered);
    const r = moveOn(p.pathway!, { ...by, results: gates(p).results });
    expect(r).toMatchObject({ ok: true, pathway: { phase: 2 } });
    if (!r.ok) return;
    expect(r.pathway.events).toEqual([{ type: 'phase_confirmed', date: DATE, phase: 2 }]);
  });

  it('asks for one reason when a goal is open, and saves what still needs work', () => {
    const p = payload(path());
    const input = { ...by, results: gates(p).results };
    expect(moveOn(p.pathway!, input)).toEqual({ ok: false, error: 'Pick a reason' });
    expect(moveOn(p.pathway!, { ...input, reasonCode: 'other' })).toEqual({ ok: false, error: 'Say why in a few words' });
    const r = moveOn(p.pathway!, { ...input, reasonCode: 'surgeon_agreed' });
    if (!r.ok) throw new Error(r.error);
    expect(r.pathway.confirmations![0]).toMatchObject({ kind: 'phase_change', phase: 1, toPhase: 2, reasonCode: 'surgeon_agreed' });
    expect(r.pathway.events![0]!.note).toBe('Moved on anyway: surgeon agreed. Still to work on: Full knee extension, Knee flexion, Effusion trace or 1+, No quad lag');
  });

  it('pre-op targets never ask for a reason; undo puts back the phase and the planned surgery', () => {
    const start = path({ phase: 0, status: 'planned_surgery' });
    const r = moveOn(start, { ...by, results: gates(payload(start)).results });
    if (!r.ok) throw new Error(r.error);
    expect(r.pathway).toMatchObject({ phase: 1, status: 'active' });
    expect(undoMove(r.pathway)).toEqual(start);
  });

  it('phase 4 and a closed pathway cannot move on', () => {
    expect(canMoveOn(path({ phase: 4 }))).toBe(false);
    expect(canMoveOn(path({ status: 'discharged' }))).toBe(false);
  });

  it('undo is offered only in the note that made the move', () => {
    const p = payload(path(), recovered);
    const r = moveOn(p.pathway!, { ...by, results: gates(p).results });
    if (!r.ok) throw new Error(r.error);
    expect(moveMadeHere(r.pathway, [])?.toPhase).toBe(2);
    expect(moveMadeHere(r.pathway, [{ assessmentPayload: { pathway: r.pathway } }])).toBeNull();
    expect(undoMove(r.pathway)).toEqual({ ...p.pathway, events: [] });
  });

  it('the report of that note is about the phase just finished; a later note reports the new phase', () => {
    const p = payload(path(), recovered);
    const r = moveOn(p.pathway!, { ...by, results: gates(p).results });
    if (!r.ok) throw new Error(r.error);
    const after = { ...p, pathway: r.pathway };
    const here = ep(DATE, after as never, 'a');
    expect(buildPhaseReport({ payload: after, episode: [here], noteId: 'a', noteDate: DATE })).toMatchObject({ phase: 1, movedTo: 2 });
    const later = buildPhaseReport({ payload: after, episode: [here, ep('2026-07-01', after as never, 'b')], noteId: 'b', noteDate: '2026-07-01' })!;
    expect(later.phase).toBe(2);
    expect(later.movedTo).toBeUndefined();
  });
});

describe('in a session note', () => {
  const session = emptySessionPayload('e');

  it('results go to test rows and count the same; the pathway is not copied', () => {
    const inherited = path();
    const s = applyToSession(session, inherited, (p) => {
      let q = writeLeg(p, 'session', 'knee.ext.rom', 'L', 0);
      q = writeLeg(q, 'session', 'knee.ext.rom', 'R', -2);
      q = writeLeg(q, 'session', 'knee.flex.rom', 'R', 95);
      q = writeEffusion(q, 'session', 'Trace');
      return writeLeg(q, 'session', 'knee.quadlag', 'R', 0);
    });
    expect(s.pathway).toBeUndefined();
    expect(s.tests).toHaveLength(4);
    expect(s.testsInvolvedSide).toBe('R');
    expect(goalCount(gates(sessionAsAssessment(s, inherited)!)).all).toBe(true);
    // The saved session is read back the same way by a later note.
    const later = goalRows(gates(payload(inherited), [ep('2026-06-18', s as never)]));
    expect(later.every((g) => g.state === 'met' && g.on === '2026-06-18')).toBe(true);
    const cleared = applyToSession(s, inherited, (p) => writeEffusion(p, 'session', null));
    expect(cleared.tests).toHaveLength(3);
  });

  it('a move is kept in the session, and undoing it leaves no copy', () => {
    const inherited = path();
    const moved = applyToSession(session, inherited, (p) => {
      const r = moveOn(p.pathway!, { ...by, results: gates(p).results, reasonCode: 'pain_limited' });
      return r.ok ? { ...p, pathway: r.pathway } : p;
    });
    expect(moved.pathway?.phase).toBe(2);
    const back = applyToSession(moved, inherited, (p) => ({ ...p, pathway: undoMove(p.pathway!) }));
    expect(back.pathway).toBeUndefined();
  });

  it('a pinned measure and a test row of the same test never disagree: the last one typed stays', () => {
    const pinned = { ...session, measures: [{ measureId: 'strength.quad', name: 'Quad', value: '30', right: '30', left: '40', unit: 'kg' }] };
    const s = applyToSession(pinned, path({ phase: 3 }), (p) => writeTestRow(p, 'session', { measureId: 'strength.quad', unit: 'kg', right: { trials: [35] }, left: { trials: [40] } }));
    expect(s.measures![0]).toMatchObject({ value: '' });
    expect(s.measures![0]!.right).toBeUndefined();
    const again = applyMeasures(s, [{ ...s.measures![0]!, value: '38', right: '38', left: '40' }]);
    expect(again.tests).toBeUndefined();
    expect(again.testsInvolvedSide).toBeUndefined();
  });

  it('a questionnaire score in an ordinary session is kept as a test row (a review keeps it with its outcomes)', () => {
    const s = applyToSession(session, path({ phase: 4 }), (p) => writeNumber(p, 'session', 'acl.rsi', 80));
    expect(s.outcomes).toBeUndefined();
    expect(s.tests).toEqual([{ measureId: 'acl.rsi', value: 80 }]);
    const review = applyToSession({ ...session, noteDepth: 'progress', outcomes: [{ id: 'aclrsi' }] }, path({ phase: 4 }), (p) => writeNumber(p, 'session', 'acl.rsi', 80));
    expect(review.outcomes).toEqual([{ id: 'aclrsi', score: 80, entered: 'total' }]);
  });
});

describe('the newest pathway', () => {
  const n = (id: string, updatedAt: string, pathway: PathwayRecord | undefined, over: Partial<ConsultationNote> = {}) =>
    ({ id, status: 'completed', enrollmentId: 'e', updatedAt, assessmentPayload: { ...(pathway ? { pathway } : {}) }, ...over }) as unknown as ConsultationNote;
  const start = path();
  const moved = path({ phase: 2, events: [{ type: 'phase_confirmed', date: DATE, phase: 2 }] });

  it('comes from a session that moved it on, even when an older assessment is saved again later', () => {
    const all = [
      n('assessment', '2026-07-01T09:00:00Z', start),
      n('session', '2026-06-20T09:00:00Z', moved, { noteMode: 'session' }),
      n('plain', '2026-06-25T09:00:00Z', undefined, { noteMode: 'session' }),
    ];
    expect(latestPathwayNote(all, 'e')?.id).toBe('session');
    expect(latestPathwayNote(all, 'e', 'session')?.id).toBe('assessment');
    expect(latestPathwayNote([{ ...all[1]!, status: 'draft' } as ConsultationNote, all[0]!], 'e')?.id).toBe('assessment');
  });

  it('a pathway the patient left is not brought into a new episode through an older copy of it', () => {
    const left = path({ status: 'discharged', events: [{ type: 'status_change', date: DATE }] });
    expect(latestPathwayNote([n('a', '2026-06-10T09:00:00Z', start), n('b', '2026-06-20T09:00:00Z', left)], 'new')).toBeUndefined();
  });
});

describe('Testing due', () => {
  it('counts from the last time the goals were tested, in any note', () => {
    const at = (episode: EpisodeNote[]) => pathwayReminders({ pathway: path(), episode, today: '2026-06-25' }).find((r) => r.kind === 'phase_check');
    expect(at([])).toMatchObject({ label: 'Testing due', dueOn: '2026-06-16' });
    expect(at([ep('2026-06-20', { kind: 'session', tests: [{ measureId: 'knee.effusion', grade: 'Trace' }] })])!.dueOn).toBe('2026-07-04');
  });
});

describe('the report of a session note', () => {
  it('uses the pathway, impression and limits as they stood before that visit', () => {
    const at = (id: string, day: string, noteMode: string, assessmentPayload: unknown) =>
      ({ id, clinicId: 'c', patientId: 'p', enrollmentId: 'enr', therapistId: 't', noteMode, status: 'completed', updatedAt: `${day}T10:00:00Z`, assessmentPayload }) as unknown as ConsultationNote;
    const a = emptyPayloadV14('enr');
    a.pathway = { kind: 'aclr', status: 'active', side: 'R', surgeryDate: '2026-05-12', procedures: [], phase: 2, templateVersion: 'aclTemplate@1', attachedAt: '2026-05-20', events: [], confirmations: [] } as unknown as NonNullable<typeof a.pathway>;
    a.impression = { ...a.impression, workingDiagnosis: 'ACL reconstruction' } as typeof a.impression;
    a.treatment.loadManagement = { restrictions: 'No pivoting' };
    const session = at('s', '2026-08-10', 'session', { ...emptySessionPayload('enr'), tests: [{ measureId: 'strength.quad', unit: 'N', right: { trials: [300] }, left: { trials: [400] } }] });
    const upTo = loadEpisodeNotes([at('a', '2026-08-01', 'initial', a), session], 'enr');
    const payload = reportPayloadOf(session, upTo)!;
    const r = buildPhaseReport({ payload, episode: upTo, noteId: 's', noteDate: '2026-08-10' })!;
    expect(r).toMatchObject({ phase: 2, limits: 'No pivoting', impression: { workingDiagnosis: 'ACL reconstruction' } });
    expect(r.tests.find((t) => t.measureId === 'strength.quad')).toMatchObject({ involved: 300, lsi: 75 });
  });
});
