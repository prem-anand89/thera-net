import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '../assessment/catalogs';
import type { AssessmentPayloadV14 } from '../assessment/payload';
import { loadEpisodeNotes } from './episode';
import { ENROLLMENT, row } from './__fixtures__/aclEpisode';
import { applyConfirmation, manualTicksOf, proceededAnyway, OVERRIDE_REASONS } from './overrides';
import { buildPathwayStatus } from './pathwayStatus';
import type { NoteLike } from './readMeasure';
import type { PathwayRecord } from './pathway';

const DATE = '2026-12-10';
function record(over: Partial<PathwayRecord> = {}): PathwayRecord {
  return {
    kind: 'aclr', status: 'active', side: 'R', phase: 3, templateVersion: 'aclTemplate@1',
    surgeryDate: '2026-03-01', attachedAt: '2026-12-01T00:00:00Z', milestones: [], events: [], ...over,
  };
}
function status(p: PathwayRecord, rows: unknown[] = []) {
  const payload = emptyPayloadV14() as AssessmentPayloadV14;
  payload.pathway = p;
  if (rows.length) payload.objective.tests = rows as AssessmentPayloadV14['objective']['tests'];
  return buildPathwayStatus({ payload, episode: loadEpisodeNotes<NoteLike>([], ENROLLMENT), onDate: DATE });
}
const base = { by: 'AK', at: '2026-12-10T09:00:00Z', onDate: DATE } as const;

describe('applyConfirmation', () => {
  it('a tick needs a reason chip, and "other" needs a note', () => {
    const p = record();
    const r = status(p).gates!.results;
    expect(applyConfirmation(p, { ...base, kind: 'manual_tick', results: r, gateId: 'landing' })).toMatchObject({ ok: false, error: 'Pick a reason' });
    expect(applyConfirmation(p, { ...base, kind: 'manual_tick', results: r, gateId: 'landing', reasonCode: 'other' })).toMatchObject({ ok: false });
    const ok = applyConfirmation(p, { ...base, kind: 'manual_tick', results: r, gateId: 'landing', reasonCode: 'other', note: 'Wet pitch' });
    expect(ok.ok).toBe(true);
  });

  it('a tick counts the gate as met, scoped to the phase, with a snapshot and a timeline event', () => {
    const p = record();
    const res = applyConfirmation(p, { ...base, kind: 'manual_tick', results: status(p).gates!.results, gateId: 'landing', reasonCode: 'fair_acceptable' });
    if (!res.ok) throw new Error(res.error);
    expect(manualTicksOf(res.pathway)).toEqual(['3:landing']);
    expect(res.pathway.confirmations![0]).toMatchObject({ kind: 'manual_tick', gateId: 'landing', reasonCode: 'fair_acceptable', thresholdVersion: 'aclTemplate@1', by: 'AK' });
    expect(res.pathway.events!.at(-1)).toMatchObject({ type: 'override', phase: 3 });
    const after = status(res.pathway).gates!.results.find((g) => g.gateId === 'landing')!;
    expect(after.status).toBe('met');
    expect(after.manualTick).toBe(true);
  });

  it('refuses a tick on a gate that is already met or unknown', () => {
    const p = record();
    const r = status(p, [row('acl.hop.single', [100], [100]), row('acl.hop.triple', [300], [300])]).gates!.results;
    expect(applyConfirmation(p, { ...base, kind: 'manual_tick', results: r, gateId: 'hops', reasonCode: 'clinical_judgement' })).toMatchObject({ ok: false });
    expect(applyConfirmation(p, { ...base, kind: 'manual_tick', results: r, gateId: 'nope', reasonCode: 'clinical_judgement' })).toMatchObject({ ok: false });
  });

  it('proceed anyway needs a paused hurdle and a reason, and lets the next phase be suggested', () => {
    const p = record({ phase: 4 });
    const s = status(p);
    expect(s.gates!.results.some((g) => g.pauses)).toBe(true);
    expect(applyConfirmation(p, { ...base, kind: 'proceed_anyway', results: s.gates!.results })).toMatchObject({ ok: false });
    const res = applyConfirmation(p, { ...base, kind: 'proceed_anyway', results: s.gates!.results, reasonCode: 'surgeon_agreed' });
    if (!res.ok) throw new Error(res.error);
    expect(proceededAnyway(res.pathway)).toBe(true);
    expect(status(res.pathway).gates!.proceeded).toBe(true);
    expect(status(res.pathway).gates!.summary.paused).toBe(false);
    expect(applyConfirmation(res.pathway, { ...base, kind: 'proceed_anyway', results: s.gates!.results, reasonCode: 'surgeon_agreed' })).toMatchObject({ ok: false });
  });

  it('nothing to proceed past in a phase with no paused hurdle', () => {
    const p = record({ phase: 3 });
    const r = status(p).gates!.results.filter((g) => !g.pauses);
    expect(applyConfirmation(p, { ...base, kind: 'proceed_anyway', results: r, reasonCode: 'surgeon_agreed' })).toMatchObject({ ok: false, error: 'Nothing is paused' });
  });

  it('step back needs a reason, goes to an earlier phase, and clears the old ticks and proceed', () => {
    let p = record({ phase: 3 });
    const tick = applyConfirmation(p, { ...base, kind: 'manual_tick', results: status(p).gates!.results, gateId: 'landing', reasonCode: 'fair_acceptable' });
    if (!tick.ok) throw new Error(tick.error);
    p = tick.pathway;
    expect(applyConfirmation(p, { ...base, kind: 'step_back', results: [] })).toMatchObject({ ok: false });
    expect(applyConfirmation(p, { ...base, kind: 'step_back', results: [], toPhase: 3, reasonCode: 'effusion_flare' })).toMatchObject({ ok: false });
    const back = applyConfirmation(p, { ...base, kind: 'step_back', results: status(p).gates!.results, reasonCode: 'effusion_flare' });
    if (!back.ok) throw new Error(back.error);
    expect(back.pathway.phase).toBe(2);
    expect(back.pathway.events!.at(-1)).toMatchObject({ type: 'step_back', phase: 2 });
    expect(back.pathway.confirmations!.at(-1)).toMatchObject({ kind: 'step_back', phase: 3, toPhase: 2 });
    expect(manualTicksOf(back.pathway)).toEqual([]);
  });

  it('a non-operative pathway cannot step back to pre-op', () => {
    const p = record({ kind: 'nonop', surgeryDate: undefined, phase: 1 });
    expect(applyConfirmation(p, { ...base, kind: 'step_back', results: [], reasonCode: 'new_pain' })).toMatchObject({ ok: false });
  });

  it('a phase change needs no reason, moves forward only, and records the gates', () => {
    const p = record({ phase: 2 });
    const res = applyConfirmation(p, { ...base, kind: 'phase_change', results: status(p).gates!.results });
    if (!res.ok) throw new Error(res.error);
    expect(res.pathway.phase).toBe(3);
    expect(res.pathway.events!.at(-1)).toMatchObject({ type: 'phase_confirmed', phase: 3 });
    expect(res.pathway.confirmations![0].gates.length).toBeGreaterThan(0);
    expect(applyConfirmation(res.pathway, { ...base, kind: 'phase_change', results: [], toPhase: 3 })).toMatchObject({ ok: false });
  });

  it('a plain phase change cannot reach phase 5 (clearance only)', () => {
    const p = record({ phase: 4 });
    expect(applyConfirmation(p, { ...base, kind: 'phase_change', results: [] })).toMatchObject({ ok: false });
    expect(applyConfirmation(record({ phase: 3 }), { ...base, kind: 'phase_change', results: [], toPhase: 5 })).toMatchObject({ ok: false });
  });

  it('every override kind offers an "other" chip', () => {
    for (const k of Object.keys(OVERRIDE_REASONS) as (keyof typeof OVERRIDE_REASONS)[]) {
      expect(OVERRIDE_REASONS[k].some((c) => c.code === 'other')).toBe(true);
    }
  });
});
