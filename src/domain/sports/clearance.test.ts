import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '../assessment/catalogs';
import { loadEpisodeNotes } from './episode';
import { ENROLLMENT } from './__fixtures__/aclEpisode';
import { canRecordClearance, clearanceOutcomeLabel, isCleared, recordClearance } from './clearance';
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
const base = (p: PathwayRecord) => ({ results: results(p), by: 'AK', at: '2026-12-10T09:00:00Z', onDate: DATE });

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
