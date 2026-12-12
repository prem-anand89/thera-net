import { describe, expect, it } from 'vitest';
import { loadEpisodeNotes } from './episode';
import { ENROLLMENT, note, row, tests } from './__fixtures__/aclEpisode';
import type { NoteLike } from './readMeasure';
import type { PathwayRecord } from './pathway';
import { daysUntil, pathwayReminders, suggestedFollowUp } from './reminders';

const base = (over: Partial<PathwayRecord> = {}): PathwayRecord => ({
  kind: 'aclr', status: 'active', side: 'R', phase: 3, templateVersion: 'aclTemplate@1',
  surgeryDate: '2026-03-02', attachedAt: '2026-03-10T08:00:00Z', milestones: [], events: [], ...over,
});
const ep = (...n: ReturnType<typeof note>[]) => loadEpisodeNotes<NoteLike>(n, ENROLLMENT);
const withScore = (id: string, date: string, id2: string, score: number) =>
  ({ ...note(id, date, {}), assessmentPayload: { outcomes: [{ id: id2, score }] } }) as never;
const hop = (r: number, l: number, extra: Record<string, unknown> = {}) => ({ ...row('acl.hop.single', [r], [l]), ...extra });
const at = (p: PathwayRecord, today: string, episode = ep()) => pathwayReminders({ pathway: p, episode, today });
const kinds = (r: ReturnType<typeof at>) => r.map((x) => `${x.kind}:${x.label}`);

describe('phase check due', () => {
  it('is the last confirmed phase move plus the phase interval', () => {
    const p = base({ events: [{ type: 'phase_confirmed', date: '2026-09-01', phase: 3 }] });
    const r = at(p, '2026-09-10').find((x) => x.kind === 'phase_check')!;
    expect(r).toMatchObject({ dueOn: '2026-09-29', label: 'Phase check due' });
  });

  it('a phase check done since then pushes it out (read from the notes of the episode)', () => {
    const p = base({ events: [{ type: 'phase_confirmed', date: '2026-09-01', phase: 3 }] });
    const e = ep({ ...note('a', '2026-09-22', {}), assessmentPayload: { phaseCheck: { phase: 3, startedOn: '2026-09-22' } } } as never);
    expect(at(p, '2026-09-25', e).find((x) => x.kind === 'phase_check')!.dueOn).toBe('2026-10-20');
  });

  it('phase 1 is two weeks; pre-op and prevention have none', () => {
    expect(at(base({ phase: 1, attachedAt: '2026-03-01T08:00:00Z', events: [{ type: 'phase_confirmed', date: '2026-03-02', phase: 1 }] }), '2026-03-05').find((x) => x.kind === 'phase_check')!.dueOn).toBe('2026-03-16');
    expect(at(base({ phase: 0 }), '2026-02-01').some((x) => x.kind === 'phase_check')).toBe(false);
    expect(at(base({ phase: 5 }), '2026-12-01').some((x) => x.kind === 'phase_check')).toBe(false);
  });

  it('falls back to the day the pathway was attached', () => {
    expect(at(base({ phase: 2 }), '2026-03-12').find((x) => x.kind === 'phase_check')!.dueOn).toBe('2026-04-07');
  });
});

describe('return-to-sport session 2', () => {
  const p4 = base({ phase: 4, events: [{ type: 'phase_confirmed', date: '2026-10-05', phase: 4 }] });

  it('is due 3 days after session 1 (a phase 4 hop test) until fatigued hops are done', () => {
    const e = ep(note('a', '2026-11-02', tests(hop(180, 200))));
    expect(at(p4, '2026-11-03', e).find((x) => x.kind === 'rts_session_2')).toMatchObject({ dueOn: '2026-11-05' });
    const done = ep(note('a', '2026-11-02', tests(hop(180, 200))), note('b', '2026-11-06', tests(hop(170, 200, { fatigued: true }))));
    expect(at(p4, '2026-11-07', done).some((x) => x.kind === 'rts_session_2')).toBe(false);
  });

  it('is not shown before session 1, in other phases, or from hops of an earlier phase', () => {
    expect(at(p4, '2026-11-03').some((x) => x.kind === 'rts_session_2')).toBe(false);
    const earlier = ep(note('a', '2026-09-20', tests(hop(180, 200))));
    expect(at(p4, '2026-11-03', earlier).some((x) => x.kind === 'rts_session_2')).toBe(false);
    const e = ep(note('a', '2026-11-02', tests(hop(180, 200))));
    expect(at(base({ phase: 3 }), '2026-11-03', e).some((x) => x.kind === 'rts_session_2')).toBe(false);
  });
});

describe('questionnaires due', () => {
  it('names the latest passed slot of each scale that has no result near it', () => {
    // surgery 2 Mar: 13 weeks = 1 Jun, 17 weeks = 29 Jun, 26 weeks = 31 Aug
    expect(kinds(at(base({ events: [] }), '2026-06-05')).filter((k) => k.startsWith('questionnaire'))).toEqual([
      'questionnaire:KOOS due (3 months)', 'questionnaire:IKDC due (3 months)',
    ]);
    expect(kinds(at(base(), '2026-07-01')).filter((k) => k.startsWith('questionnaire'))).toContain('questionnaire:ACL-RSI due (4 months)');
  });

  it('a result within two weeks before the slot, or after it, clears it', () => {
    const e = ep(withScore('a', '2026-05-20', 'koos', 70), withScore('b', '2026-06-03', 'ikdc', 65));
    expect(kinds(at(base(), '2026-06-05', e)).filter((k) => k.startsWith('questionnaire'))).toEqual([]);
  });

  it('an older result does not cover a later slot', () => {
    const e = ep(withScore('a', '2026-06-03', 'koos', 70));
    expect(kinds(at(base(), '2026-09-05', e)).filter((k) => k.includes('KOOS'))).toEqual(['questionnaire:KOOS due (6 months)']);
  });

  it('a slot missed by more than 13 weeks is dropped', () => {
    // 12 months = 1 Mar 2027; still shown 12 weeks later, gone after 13
    expect(at(base(), '2027-05-20').some((x) => x.label === 'KOOS due (12 months)')).toBe(true);
    expect(at(base(), '2027-06-05').some((x) => x.kind === 'questionnaire')).toBe(false);
  });

  it('needs a surgery date; none before the first slot', () => {
    expect(at(base({ surgeryDate: undefined }), '2026-09-05').some((x) => x.kind === 'questionnaire')).toBe(false);
    expect(at(base({ phase: 1 }), '2026-02-20').some((x) => x.label.includes('ACL-RSI'))).toBe(false);
  });
});

describe('who gets reminders', () => {
  it('only an active pathway', () => {
    for (const status of ['paused', 'cleared', 'discharged', 'planned_surgery', 'reinjury', 'referred_back'] as const) {
      expect(at(base({ status }), '2026-09-05')).toEqual([]);
    }
  });
});

describe('suggestedFollowUp', () => {
  const r = [
    { kind: 'phase_check' as const, dueOn: '2026-09-29', label: 'Phase check due' },
    { kind: 'questionnaire' as const, dueOn: '2026-09-01', label: 'KOOS due (6 months)' },
  ];
  it('is the soonest date, never before today, with every reminder within a week of it in the note', () => {
    expect(suggestedFollowUp(r, '2026-09-10')).toEqual({ on: '2026-09-10', note: 'ACL rehab: KOOS due (6 months)' });
    expect(suggestedFollowUp(r, '2026-09-25')).toEqual({ on: '2026-09-25', note: 'ACL rehab: KOOS due (6 months); Phase check due' });
  });
  it('nothing due, nothing suggested; the note stays within 200 characters', () => {
    expect(suggestedFollowUp([], '2026-09-10')).toBeNull();
    const many = Array.from({ length: 12 }, (_, i) => ({ kind: 'questionnaire' as const, dueOn: '2026-09-01', label: `Scale number ${i} due (6 months) for a long reminder` }));
    expect(suggestedFollowUp(many, '2026-09-10')!.note.length).toBeLessThanOrEqual(200);
  });
  it('daysUntil is negative when overdue', () => {
    expect(daysUntil(r[1]!, '2026-09-10')).toBe(-9);
  });
});
