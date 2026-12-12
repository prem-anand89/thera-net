import { describe, expect, it } from 'vitest';
import { loadEpisodeNotes } from './episode';
import { ENROLLMENT, note } from './__fixtures__/aclEpisode';
import type { NoteLike } from './readMeasure';
import type { PathwayRecord } from './pathway';
import {
  buildTimeline, milestoneEarlyNote, removeMilestone, setMilestone, timeInPhases, timeToReturnWeeks,
} from './timeline';

const base = (over: Partial<PathwayRecord> = {}): PathwayRecord => ({
  kind: 'aclr', status: 'active', side: 'R', phase: 3, templateVersion: 'aclTemplate@1',
  surgeryDate: '2026-03-02', attachedAt: '2026-03-10T08:00:00Z', milestones: [], events: [], ...over,
});

describe('buildTimeline', () => {
  it('lists surgery, the moves, a step-back and a milestone oldest first with weeks since surgery', () => {
    const p = base({
      events: [
        { type: 'phase_confirmed', date: '2026-04-06', phase: 2 },
        { type: 'step_back', date: '2026-05-04', phase: 1, note: 'Stepped back from phase 2' },
        { type: 'phase_confirmed', date: '2026-06-01', phase: 2 },
      ],
      milestones: [{ kind: 'return_to_running', date: '2026-07-06', note: 'jog on the track' }],
    });
    const t = buildTimeline(p);
    expect(t.map((e) => [e.date, e.kind])).toEqual([
      ['2026-03-02', 'surgery'], ['2026-04-06', 'phase'], ['2026-05-04', 'step_back'], ['2026-06-01', 'phase'], ['2026-07-06', 'milestone'],
    ]);
    expect(t[0]).toMatchObject({ weeks: 0, label: 'Surgery' });
    expect(t[1]).toMatchObject({ weeks: 5, label: 'Moved to phase 2 · Strength and control' });
    expect(t[2]!.detail).toBe('Stepped back from phase 2');
    expect(t[4]).toMatchObject({ label: 'Return to running', detail: 'jog on the track', weeks: 18 });
  });

  it('a month-only surgery date is marked approximate; no surgery date gives no weeks', () => {
    expect(buildTimeline(base({ surgeryDate: '2026-03' }))[0]).toMatchObject({ date: '2026-03-15', approximate: true });
    const none = buildTimeline(base({ surgeryDate: undefined, events: [{ type: 'phase_confirmed', date: '2026-04-06', phase: 2 }] }));
    expect(none).toHaveLength(1);
    expect(none[0]!.weeks).toBeNull();
  });

  it('shows a joined-mid-rehab event, a status change and re-injury', () => {
    const t = buildTimeline(base({
      events: [
        { type: 'joined', date: '2026-06-01', phase: 3, note: 'Joined mid-rehab' },
        { type: 'status_change', date: '2026-08-03', phase: 3, note: 'Re-injury' },
      ],
    }));
    expect(t.map((e) => e.label)).toEqual(['Surgery', 'Joined at phase 3 · Running and landing', 'Re-injury']);
  });

  it('adds questionnaire scores from the episode notes', () => {
    const ep = loadEpisodeNotes<NoteLike>([
      { ...note('a', '2026-07-06', {}), assessmentPayload: { outcomes: [{ id: 'aclrsi', score: 68 }] } } as never,
    ], ENROLLMENT);
    const t = buildTimeline(base(), ep);
    expect(t.find((e) => e.kind === 'questionnaire')).toMatchObject({ label: 'ACL-RSI 68', date: '2026-07-06' });
  });
});

describe('timeInPhases', () => {
  it('one span in the current phase when nothing has moved', () => {
    const r = timeInPhases(base({ phase: 1 }), '2026-03-30');
    expect(r.spans).toEqual([{ phase: 1, from: '2026-03-02', to: '2026-03-30', days: 28, current: true }]);
  });

  it('splits at each dated move and adds up a phase that was visited twice', () => {
    const p = base({
      phase: 2,
      events: [
        { type: 'phase_confirmed', date: '2026-04-06', phase: 2 },
        { type: 'step_back', date: '2026-05-04', phase: 1 },
        { type: 'phase_confirmed', date: '2026-06-01', phase: 2 },
      ],
      confirmations: [{ kind: 'phase_change', phase: 1, toPhase: 2 }] as never,
    });
    const r = timeInPhases(p, '2026-06-15');
    expect(r.spans.map((s) => [s.phase, s.days])).toEqual([[1, 35], [2, 28], [1, 28], [2, 14]]);
    expect(r.daysByPhase).toEqual({ 1: 63, 2: 42 });
    expect(r.spans.at(-1)!.current).toBe(true);
  });

  it('a pathway that ended stops at its last dated event, not today', () => {
    const p = base({
      phase: 5, status: 'cleared',
      events: [{ type: 'phase_confirmed', date: '2026-09-01', phase: 4 }, { type: 'status_change', date: '2026-12-01', phase: 5, note: 'Cleared' }],
      confirmations: [{ kind: 'phase_change', phase: 3, toPhase: 4 }] as never,
    });
    const r = timeInPhases(p, '2027-03-01');
    expect(r.spans.at(-1)).toMatchObject({ phase: 4, to: '2026-12-01' });
    expect(r.spans.at(-1)!.current).toBeUndefined();
  });

  it('a patient who joined mid-rehab starts at the join date, not before', () => {
    const p = base({ surgeryDate: '2026-01-05', events: [{ type: 'joined', date: '2026-06-01', phase: 3 }] });
    const r = timeInPhases(p, '2026-06-29');
    expect(r.spans).toEqual([{ phase: 3, from: '2026-06-01', to: '2026-06-29', days: 28, current: true }]);
    const moved = timeInPhases({ ...p, events: [...p.events!, { type: 'phase_confirmed', date: '2026-06-15', phase: 4 }] }, '2026-06-29');
    expect(moved.daysByPhase).toEqual({ 3: 14, 4: 14 });
  });
});

describe('milestones', () => {
  const today = '2026-12-10';
  it('records a date, keeps one per kind (re-dating replaces) and sorts by date', () => {
    let p = base();
    const a = setMilestone(p, 'return_to_training', '2026-09-07', today);
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    p = a.pathway;
    const b = setMilestone(p, 'return_to_running', '2026-07-06', today, ' on the track ');
    if (!b.ok) throw new Error('x');
    expect(b.pathway.milestones!.map((m) => m.kind)).toEqual(['return_to_running', 'return_to_training']);
    expect(b.pathway.milestones![0]!.note).toBe('on the track');
    const c = setMilestone(b.pathway, 'return_to_running', '2026-07-13', today);
    if (!c.ok) throw new Error('x');
    expect(c.pathway.milestones!.find((m) => m.kind === 'return_to_running')!.date).toBe('2026-07-13');
    expect(c.pathway.milestones).toHaveLength(2);
  });

  it('refuses a future or invalid date', () => {
    expect(setMilestone(base(), 'first_match', '2027-01-01', today)).toEqual({ ok: false, error: 'A milestone cannot be in the future' });
    expect(setMilestone(base(), 'first_match', '2026-02-30', today).ok).toBe(false);
    expect(setMilestone(base(), 'first_match', '', today).ok).toBe(false);
  });

  it('removes a milestone', () => {
    const r = setMilestone(base(), 'first_match', '2026-11-01', today);
    if (!r.ok) throw new Error('x');
    expect(removeMilestone(r.pathway, 'first_match').milestones).toEqual([]);
  });

  it('gives a soft early note for running before 12 weeks and cutting before about 5 months, never for later', () => {
    expect(milestoneEarlyNote('return_to_running', '2026-03-02', '2026-04-27')).toMatch(/12 weeks/);
    expect(milestoneEarlyNote('return_to_running', '2026-03-02', '2026-07-06')).toBeNull();
    expect(milestoneEarlyNote('return_to_training', '2026-03-02', '2026-06-01')).toMatch(/5 to 6 months/);
    expect(milestoneEarlyNote('first_match', '2026-03-02', '2026-04-01')).toBeNull();
    expect(milestoneEarlyNote('return_to_running', undefined, '2026-04-27')).toBeNull();
  });

  it('time to return is weeks from surgery to the first of return to training and first match', () => {
    expect(timeToReturnWeeks(base())).toBeNull();
    const withM = base({ milestones: [
      { kind: 'first_match', date: '2026-12-01' }, { kind: 'return_to_training', date: '2026-10-05' }, { kind: 'return_to_running', date: '2026-06-01' },
    ] });
    expect(timeToReturnWeeks(withM)).toBe(31);
    expect(timeToReturnWeeks(base({ surgeryDate: undefined, milestones: withM.milestones }))).toBeNull();
  });
});
