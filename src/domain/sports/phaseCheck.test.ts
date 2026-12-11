import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '../assessment/catalogs';
import type { AssessmentPayloadV14 } from '../assessment/payload';
import { canStartPhaseCheck, startPhaseCheck } from './phaseCheck';
import type { PathwayRecord } from './pathway';

const withPathway = (over: Partial<PathwayRecord> = {}): AssessmentPayloadV14 => ({
  ...emptyPayloadV14(),
  pathway: { kind: 'aclr', status: 'active', side: 'R', phase: 3, templateVersion: 'aclTemplate@1', attachedAt: 'x', milestones: [], events: [], ...over },
});

describe('phase check', () => {
  it('starts at the current phase and confirms carried sections, leaving everything else alone', () => {
    const p = { ...withPathway(), chiefComplaintCarried: { from: '2026-11-01', confirmed: false }, historyCarried: { from: '2026-11-01', confirmed: false } };
    const r = startPhaseCheck(p, '2026-12-10', 'AK');
    expect(r.phaseCheck).toEqual({ phase: 3, startedOn: '2026-12-10', by: 'AK' });
    expect(r.chiefComplaintCarried).toEqual({ from: '2026-11-01', confirmed: true });
    expect(r.historyCarried).toEqual({ from: '2026-11-01', confirmed: true });
    expect(r.pathway).toBe(p.pathway);
  });
  it('adds no carried marker where there was none', () => {
    const r = startPhaseCheck(withPathway(), '2026-12-10', 'AK');
    expect(r.chiefComplaintCarried).toBeUndefined();
    expect(r.historyCarried).toBeUndefined();
  });
  it('is a no-op without a pathway, once started, in Prevention, or after leaving', () => {
    const none = emptyPayloadV14();
    expect(startPhaseCheck(none, 'd', 'AK')).toBe(none);
    const started = startPhaseCheck(withPathway(), '2026-12-10', 'AK');
    expect(startPhaseCheck(started, '2026-12-11', 'BK')).toBe(started);
    expect(canStartPhaseCheck(withPathway({ phase: 5 }))).toBe(false);
    for (const status of ['discharged', 'cleared', 'referred_back'] as const) expect(canStartPhaseCheck(withPathway({ status }))).toBe(false);
    expect(canStartPhaseCheck(withPathway({ status: 'planned_surgery', phase: 0 }))).toBe(true);
    expect(canStartPhaseCheck(withPathway({ status: 'paused' }))).toBe(true);
  });
});
