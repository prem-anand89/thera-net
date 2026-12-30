import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '../assessment/catalogs';
import { loadEpisodeNotes } from './episode';
import { ENROLLMENT } from './__fixtures__/aclEpisode';
import { canRecordClearance, canUndoClearance, clearanceOutcomeLabel, clearanceTime, clearedEarly, clearedWithGoalsOpen, isCleared, recordClearance, undoClearance } from './clearance';
import { buildPathwayStatus } from './pathwayStatus';
import type { NoteLike } from './readMeasure';
import type { PathwayRecord } from './pathway';
import { buildTimeline, timeInPhases } from './timeline';
import { applyConfirmation } from './overrides';

const DATE = '2026-12-10';
const rec = (over: Partial<PathwayRecord> = {}): PathwayRecord => ({
  kind: 'aclr', status: 'active', side: 'R', phase: 4, templateVersion: 'aclTemplate@1', surgeryDate: '2026-03-02',
  attachedAt: '2026-03-10T08:00:00Z', milestones: [], events: [{ type: 'phase_confirmed', date: '2026-10-05', phase: 4 }], ...over,
});
const results = (p: PathwayRecord) => {
  const payload = emptyPayloadV14();
  payload.pathway = p;
  return buildPathwayStatus({ payload, episode: loadEpisodeNotes<NoteLike>([], ENROLLMENT), onDate: DATE }).gates!.results;
};
/** No goal is met here, so clearing needs the reason. */
const base = (p: PathwayRecord) => ({ results: results(p), by: 'AK', at: '2026-12-10T09:00:00Z', onDate: DATE, reasonCode: 'surgeon_agreed' });

describe('recordClearance', () => {
  it('clears with a level: status cleared, phase 5, a record, a timeline event and a gate snapshot', () => {
    const p = rec();
    const r = recordClearance(p, { ...base(p), outcome: 'cleared', level: 'sport', reviewOn: '2027-03-10' });
    if (!r.ok) throw new Error(r.error);
    expect(r.pathway).toMatchObject({ status: 'cleared', phase: 5, clearance: { outcome: 'cleared', level: 'sport', reviewOn: '2027-03-10', date: DATE, by: 'AK' } });
    expect(r.pathway.events!.at(-1)).toMatchObject({ type: 'clearance', date: DATE, phase: 5 });
    expect(r.pathway.confirmations!.at(-1)).toMatchObject({ kind: 'clearance', phase: 4, toPhase: 5, by: 'AK' });
    expect(r.pathway.confirmations!.at(-1)!.gates.length).toBeGreaterThan(0);
    expect(isCleared(r.pathway)).toBe(true);
  });

  it('needs a level; "with limits" needs the limits; "not yet" needs a next step', () => {
    const p = rec();
    expect(recordClearance(p, { ...base(p), outcome: 'cleared' })).toMatchObject({ ok: false, error: 'Pick the level' });
    expect(recordClearance(p, { ...base(p), outcome: 'cleared_with_limits', level: 'participation' })).toMatchObject({ ok: false, error: 'Say what the limits are' });
    expect(recordClearance(p, { ...base(p), outcome: 'not_yet' })).toMatchObject({ ok: false });
    const ok = recordClearance(p, { ...base(p), outcome: 'cleared_with_limits', level: 'participation', limits: ' no contact until 20 Apr ' });
    if (!ok.ok) throw new Error(ok.error);
    expect(ok.pathway.clearance!.limits).toBe('no contact until 20 Apr');
  });

  it('"not yet" keeps the athlete in phase 4, active, with the decision on the timeline', () => {
    const p = rec();
    const r = recordClearance(p, { ...base(p), outcome: 'not_yet', note: 'Re-test hops on 20 Dec' });
    if (!r.ok) throw new Error(r.error);
    expect(r.pathway).toMatchObject({ status: 'active', phase: 4, clearance: { outcome: 'not_yet' } });
    expect(isCleared(r.pathway)).toBe(false);
    expect(buildTimeline(r.pathway).at(-1)!.label).toBe('Return to sport: not yet (Re-test hops on 20 Dec)');
    // a clearance can follow it
    const again = recordClearance(r.pathway, { ...base(r.pathway), outcome: 'cleared', level: 'sport' });
    expect(again.ok).toBe(true);
  });

  it('the review date cannot be in the past or malformed', () => {
    const p = rec();
    expect(recordClearance(p, { ...base(p), outcome: 'cleared', level: 'sport', reviewOn: '2026-12-01' })).toMatchObject({ ok: false });
    expect(recordClearance(p, { ...base(p), outcome: 'cleared', level: 'sport', reviewOn: 'soon' })).toMatchObject({ ok: false });
  });

  it('is only available in phase 4 of an active pathway, or to edit a clearance', () => {
    expect(canRecordClearance(rec({ phase: 3 }))).toBe(false);
    expect(canRecordClearance(rec({ status: 'paused' }))).toBe(false);
    expect(canRecordClearance(rec())).toBe(true);
    const p = rec({ phase: 3 });
    expect(recordClearance(p, { ...base(p), outcome: 'cleared', level: 'sport' })).toMatchObject({ ok: false });
  });

  it('editing a clearance keeps phase 5 and the first date, replaces the record, and cannot become "not yet"', () => {
    const p = rec();
    const first = recordClearance(p, { ...base(p), outcome: 'cleared', level: 'participation' });
    if (!first.ok) throw new Error(first.error);
    const later = { ...base(first.pathway), onDate: '2026-12-20', at: '2026-12-20T09:00:00Z' };
    const e = recordClearance(first.pathway, { ...later, outcome: 'cleared_with_limits', level: 'sport', limits: 'no pivoting' });
    if (!e.ok) throw new Error(e.error);
    expect(e.pathway).toMatchObject({ status: 'cleared', phase: 5, clearance: { level: 'sport', date: DATE } });
    expect(e.pathway.events!.at(-1)!.note).toContain('Clearance updated');
    expect(recordClearance(first.pathway, { ...later, outcome: 'not_yet', note: 'x' })).toMatchObject({ ok: false });
  });
});

describe('clearing with goals not met', () => {
  const noReason = (p: PathwayRecord) => ({ ...base(p), reasonCode: undefined, outcome: 'cleared' as const, level: 'sport' as const });

  it('needs a reason, in words when it is "Other", and keeps it with the decision, the snapshot and the timeline', () => {
    const p = rec();
    const n = results(p).length;
    expect(recordClearance(p, noReason(p))).toEqual({ ok: false, error: 'Pick a reason' });
    expect(recordClearance(p, { ...noReason(p), outcome: 'cleared_with_limits', limits: 'no contact' })).toEqual({ ok: false, error: 'Pick a reason' });
    expect(recordClearance(p, { ...noReason(p), reasonCode: 'made_up' }).ok).toBe(false);
    expect(recordClearance(p, { ...noReason(p), reasonCode: 'other', reason: ' ' }).ok).toBe(false);
    const r = recordClearance(p, { ...noReason(p), reasonCode: 'other', reason: ' tested at the club ' });
    if (!r.ok) throw new Error(r.error);
    expect(r.pathway.clearance).toMatchObject({ goalsOpen: n, reasonCode: 'other', reason: 'tested at the club' });
    expect(clearedWithGoalsOpen(r.pathway.clearance!)).toBe(`${n} goals not met (tested at the club)`);
    expect(r.pathway.confirmations!.at(-1)).toMatchObject({ reasonCode: 'other', reason: 'tested at the club' });
    expect(r.pathway.events!.at(-1)!.note).toContain(`${n} goals not met (tested at the club)`);
  });

  it('asks for nothing when every goal is met, or for "not yet"', () => {
    const p = rec();
    const met = results(p).map((r) => ({ ...r, status: 'met' as const }));
    const r = recordClearance(p, { ...noReason(p), results: met });
    if (!r.ok) throw new Error(r.error);
    expect(r.pathway.clearance).not.toHaveProperty('goalsOpen');
    expect(clearedWithGoalsOpen(r.pathway.clearance!)).toBeNull();
    expect(recordClearance(p, { ...noReason(p), outcome: 'not_yet', note: 'hops' }).ok).toBe(true);
  });

  it('an edit later keeps what was said when the athlete was cleared', () => {
    const p = rec();
    const first = recordClearance(p, { ...base(p), outcome: 'cleared', level: 'sport' });
    if (!first.ok) throw new Error(first.error);
    const e = recordClearance(first.pathway, { ...noReason(first.pathway), at: '2026-12-20T09:00:00Z', onDate: '2026-12-20', level: 'performance' });
    if (!e.ok) throw new Error(e.error);
    expect(e.pathway.clearance).toMatchObject({ level: 'performance', goalsOpen: results(p).length, reasonCode: 'surgeon_agreed' });
  });
});

describe('undoing a clearance', () => {
  const cleared = (p: PathwayRecord) => {
    const r = recordClearance(p, { ...base(p), outcome: 'cleared', level: 'sport' });
    if (!r.ok) throw new Error(r.error);
    return r.pathway;
  };

  it('gives back the pathway as it was, with an edit made since, and the "not yet" before it', () => {
    const p = rec();
    expect(undoClearance(cleared(p), [])).toEqual(p);
    const edit = recordClearance(cleared(p), { ...base(p), at: '2026-12-10T10:00:00Z', outcome: 'cleared_with_limits', level: 'sport', limits: 'no contact' });
    if (!edit.ok) throw new Error(edit.error);
    expect(undoClearance(edit.pathway, [])).toEqual(p);
    const notYet = recordClearance(p, { ...base(p), at: '2026-12-10T08:00:00Z', outcome: 'not_yet', note: 'hops first' });
    if (!notYet.ok) throw new Error(notYet.error);
    expect(undoClearance(cleared(notYet.pathway), [])).toEqual(notYet.pathway);
  });

  it('only in the note that made it, and only while it still stands', () => {
    const p = cleared(rec());
    expect(canUndoClearance(p, [])).toBe(true);
    const held = [{ assessmentPayload: { pathway: p } as unknown as Record<string, unknown> }];
    expect(canUndoClearance(p, held)).toBe(false);
    expect(undoClearance(p, held)).toBe(p);
    expect(canUndoClearance(rec(), [])).toBe(false);
    expect(canUndoClearance({ ...p, status: 'active', phase: 3 }, [])).toBe(false);
  });
});

describe('phase 5 and the rest of the sports code', () => {
  it('a plain phase change still cannot reach phase 5', () => {
    const p = rec();
    expect(applyConfirmation(p, { kind: 'phase_change', toPhase: 5, results: results(p), by: 'AK', at: '2026-12-10T09:00:00Z', onDate: DATE })).toMatchObject({ ok: false, error: 'Phase 5 needs a clearance record' });
  });
  it('time in phase 4 stops on the clearance date', () => {
    const p = rec();
    const r = recordClearance(p, { ...base(p), outcome: 'cleared', level: 'sport' });
    if (!r.ok) throw new Error(r.error);
    const t = timeInPhases(r.pathway, '2027-03-01');
    expect(t.spans.at(-1)).toMatchObject({ phase: 4, to: DATE });
  });
  it('labels', () => {
    expect(clearanceOutcomeLabel('cleared_with_limits')).toBe('Cleared with limits');
  });
});

describe('the time since surgery', () => {
  // Every goal met, so only the time can ask for a reason.
  const input = (p: PathwayRecord, over = {}) => ({
    ...base(p), reasonCode: undefined, results: results(p).map((g) => ({ ...g, status: 'met' as const })), outcome: 'cleared' as const, level: 'sport' as const, ...over,
  });
  const at = (surgeryDate: string | undefined, kind: PathwayRecord['kind'] = 'aclr') => rec({ surgeryDate, kind });

  it('asks why before 9 months, and before 12 after a revision, even with every goal met', () => {
    const early = at('2026-04-20'); // 7.7 months
    expect(recordClearance(early, input(early))).toMatchObject({ ok: false });
    expect(recordClearance(early, input(early, { earlyCode: 'no_device' })).ok).toBe(false);
    expect(recordClearance(early, input(early, { earlyCode: 'other', earlyReason: ' ' })).ok).toBe(false);
    const r = recordClearance(early, input(early, { earlyCode: 'other', earlyReason: ' last season ' }));
    if (!r.ok) throw new Error(r.error);
    expect(r.pathway.clearance!.early).toEqual({ months: 7.7, floorMonths: 9, reasonCode: 'other', reason: 'last season' });
    expect(clearedEarly(r.pathway.clearance!)).toBe('7.7 months after surgery, before the usual 9 (last season)');
    expect(r.pathway.events!.at(-1)!.note).toContain('before the usual 9');

    const ten = at('2026-02-05'); // 10.1 months
    expect(recordClearance(ten, input(ten)).ok).toBe(true);
    const revision = at('2026-02-05', 'revision');
    expect(recordClearance(revision, input(revision)).ok).toBe(false);
    expect(recordClearance(revision, input(revision, { earlyCode: 'surgeon_agreed' })).ok).toBe(true);
  });

  it('nine calendar months is not early', () => {
    expect(clearanceTime(at('2026-03-10'), '2026-12-10')).toMatchObject({ months: 9, early: false });
  });

  it('never asks for participation, "not yet", an unknown surgery date or an ACL managed without surgery', () => {
    const early = at('2026-04-20');
    expect(recordClearance(early, input(early, { level: 'participation' })).ok).toBe(true);
    expect(recordClearance(early, input(early, { outcome: 'not_yet', level: undefined, note: 'hops' })).ok).toBe(true);
    const unknown = at(undefined);
    expect(recordClearance(unknown, input(unknown)).ok).toBe(true);
    const nonop = at(undefined, 'nonop');
    expect(recordClearance(nonop, input(nonop)).ok).toBe(true);
  });

  it('without surgery the goals still decide, giving way included', () => {
    const nonop = at(undefined, 'nonop');
    expect(results(nonop).some((g) => g.gateId === 'giving_way')).toBe(true);
    expect(recordClearance(nonop, { ...base(nonop), reasonCode: undefined, outcome: 'cleared', level: 'sport' })).toEqual({ ok: false, error: 'Pick a reason' });
  });

  it('an edit keeps the reason, and raising participation to sport while still early asks for one', () => {
    const early = at('2026-04-20');
    const part = recordClearance(early, input(early, { level: 'participation' }));
    if (!part.ok) throw new Error(part.error);
    expect(recordClearance(part.pathway, input(part.pathway)).ok).toBe(false);
    const sport = recordClearance(part.pathway, input(part.pathway, { earlyCode: 'surgeon_agreed' }));
    if (!sport.ok) throw new Error(sport.error);
    const later = recordClearance(sport.pathway, input(sport.pathway, { onDate: '2026-12-20', level: 'performance' }));
    expect(later.ok && later.pathway.clearance!.early).toMatchObject({ reasonCode: 'surgeon_agreed', months: 7.7 });
  });
});
