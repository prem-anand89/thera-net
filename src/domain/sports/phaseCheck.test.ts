import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '../assessment/catalogs';
import type { AssessmentPayloadV14 } from '../assessment/payload';
import { canCancelPhaseCheck, canStartPhaseCheck, cancelPhaseCheck, checkCanMoveForward, startPhaseCheck } from './phaseCheck';
import type { PathwayRecord } from './pathway';

const withPathway = (over: Partial<PathwayRecord> = {}): AssessmentPayloadV14 => ({
  ...emptyPayloadV14(),
  pathway: { kind: 'aclr', status: 'active', side: 'R', phase: 3, templateVersion: 'aclTemplate@1', attachedAt: 'x', milestones: [], events: [], ...over },
});

describe('phase check', () => {
  it('starts at the current phase and confirms carried sections, leaving everything else alone', () => {
    const p = { ...withPathway(), chiefComplaintCarried: { from: '2026-11-01', confirmed: false }, historyCarried: { from: '2026-11-01', confirmed: false } };
    const r = startPhaseCheck(p, '2026-12-10', 'AK');
    expect(r.phaseCheck).toEqual({ phase: 3, startedOn: '2026-12-10', by: 'AK', marked: ['chiefComplaint', 'history'], confirmationsAtStart: 0 });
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

  it('cancel puts back only the marks it made, and is refused once something was confirmed', () => {
    const p = { ...withPathway(), chiefComplaintCarried: { from: 'a', confirmed: false }, historyCarried: { from: 'a', confirmed: true } };
    const started = startPhaseCheck(p, '2026-12-10', 'AK');
    const back = cancelPhaseCheck(started);
    expect(back.phaseCheck).toBeUndefined();
    expect(back.chiefComplaintCarried).toEqual({ from: 'a', confirmed: false });
    expect(back.historyCarried).toEqual({ from: 'a', confirmed: true });
    const confirmed = { ...started, pathway: { ...started.pathway!, confirmations: [{} as never] } };
    expect(canCancelPhaseCheck(confirmed)).toBe(false);
    expect(cancelPhaseCheck(confirmed)).toBe(confirmed);
  });
  it('allows one forward move per check', () => {
    const started = startPhaseCheck(withPathway(), '2026-12-10', 'AK');
    expect(checkCanMoveForward(started)).toBe(true);
    expect(checkCanMoveForward({ ...started, pathway: { ...started.pathway!, phase: 4 } })).toBe(false);
    expect(checkCanMoveForward(withPathway())).toBe(false);
  });
});
