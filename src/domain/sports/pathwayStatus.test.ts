import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '../assessment/catalogs';
import type { AssessmentPayloadV14 } from '../assessment/payload';
import { buildPathwayStatus, phaseSummaryLine } from './pathwayStatus';
import { loadEpisodeNotes } from './episode';
import { ENROLLMENT, note, row, tests } from './__fixtures__/aclEpisode';
import type { NoteLike } from './readMeasure';
import type { Pathway } from './types';

function payload(pathway?: Partial<Pathway>, rows: unknown[] = [], extra: (p: AssessmentPayloadV14) => void = () => {}): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  if (pathway) {
    p.pathway = {
      kind: 'aclr', status: 'active', side: 'R', phase: 3, templateVersion: 'aclTemplate@1',
      surgeryDate: '2026-03-01', attachedAt: '2026-12-01T00:00:00Z', ...pathway,
    } as AssessmentPayloadV14['pathway'];
  }
  if (rows.length) p.objective.tests = rows as AssessmentPayloadV14['objective']['tests'];
  extra(p);
  return p;
}
const hop = (r: number, l: number) => row('acl.hop.single', [r], [l]);
const hops = (r: number, l: number) => [hop(r, l), row('acl.hop.triple', [r * 3], [l * 3])];
const DATE = '2026-12-10';
const build = (p: AssessmentPayloadV14, episode = loadEpisodeNotes<NoteLike>([], ENROLLMENT)) => buildPathwayStatus({ payload: p, episode, onDate: DATE });

describe('buildPathwayStatus', () => {
  it('has no gates without a pathway, but still gives the side and injury date', () => {
    const p = payload(undefined, [], (x) => { x.chiefComplaint.side = 'Left'; x.chiefComplaint.injuryDate = '2026-02-01'; });
    const s = build(p);
    expect(s.gates).toBeNull();
    expect(s.rowPathway).toBeUndefined();
    expect(s.involved).toBe('L');
    expect(s.injuryDate).toBe('2026-02-01');
  });

  it('has no gates when no side is known; the saved battery side fills the gap', () => {
    const p = payload({ side: undefined as never });
    expect(build(p).involved).toBeNull();
    expect(build(p).gates).toBeNull();
    p.objective.testsInvolvedSide = 'L';
    const s = build(p);
    expect(s.involved).toBe('L');
    expect(s.gates?.ctx.involved).toBe('L');
  });

  it('side order: pathway, then complaint, then saved', () => {
    const p = payload({ side: 'L' }, [], (x) => { x.chiefComplaint.side = 'Right'; x.objective.testsInvolvedSide = 'R'; });
    expect(build(p).involved).toBe('L');
    const q = payload(undefined, [], (x) => { x.chiefComplaint.side = 'Right'; x.objective.testsInvolvedSide = 'L'; });
    expect(build(q).involved).toBe('R');
  });

  it('injury date: the pathway wins, the complaint is the fallback, and both reach the context', () => {
    const a = build(payload({ injuryDate: '2026-01-05' }, [], (x) => { x.chiefComplaint.injuryDate = '2026-02-01'; }));
    expect(a.injuryDate).toBe('2026-01-05');
    const b = build(payload({}, [], (x) => { x.chiefComplaint.injuryDate = '2026-02-01'; }));
    expect(b.gates?.ctx.injuryDate).toBe('2026-02-01');
  });

  it('counts the live note: a hop typed today is seen by the gates', () => {
    const s = build(payload({}, hops(85, 100)));
    const gate = s.gates!.results.find((r) => r.gateId === 'hops')!;
    expect(gate.status).toBe('not_met');
    expect(gate.value).toBe(85);
    expect(s.gates!.ctx.episode.at(-1)!.note.id).toBe('live');
  });

  it('adds the live note to earlier notes of the episode', () => {
    const earlier = loadEpisodeNotes<NoteLike>([note('n1', '2026-11-01', tests(...hops(100, 100)))], ENROLLMENT);
    const s = build(payload({}), earlier);
    expect(s.gates!.ctx.episode).toHaveLength(2);
    expect(s.gates!.results.find((r) => r.gateId === 'hops')!.status).toBe('met');
  });

  it('an lsiTarget of 95 raises the phase 4 hops, not the phase 3 exit hops', () => {
    const p3 = build(payload({ lsiTarget: 95 }, hops(92, 100)));
    expect(p3.gates!.results.find((r) => r.gateId === 'hops')!.status).toBe('met');
    const p90 = build(payload({ phase: 4 }, hops(92, 100)));
    expect(p90.gates!.results.find((r) => r.gateId === 'hops')!.status).toBe('met');
    const p95 = build(payload({ phase: 4, lsiTarget: 95 }, hops(92, 100)));
    const gate = p95.gates!.results.find((r) => r.gateId === 'hops')!;
    expect(gate.status).toBe('not_met');
    expect(gate.reason).toMatch(/95%/);
    expect(p95.rowPathway).toMatchObject({ lsiTarget: 95 });
  });
});

describe('phaseSummaryLine', () => {
  it('keeps not tested apart from not met', () => {
    const none = phaseSummaryLine(build(payload({})).gates!)!;
    expect(none).toMatchObject({ metCount: 0, blockingCount: 3, notTestedCount: 3, notMetCount: 0 });
    expect(none.text).toContain('Phase 3: 0 of 3 gates met');
    expect(none.text).toContain('3 not tested');
    expect(none.text).not.toContain('not met ·');
    expect(none.hurdles.length).toBeGreaterThan(0);

    const some = phaseSummaryLine(build(payload({}, hops(85, 100))).gates!)!;
    expect(some.notMetCount).toBe(1);
    expect(some.notTestedCount).toBe(2);
    expect(some.text).toContain('1 not met');
    expect(some.text).toContain('2 not tested');
  });

  it('names the next gate with its value and target', () => {
    const line = phaseSummaryLine(build(payload({ phase: 4, lsiTarget: 95 }, hops(85, 100))).gates!)!;
    expect(line.next).toMatch(/85%; needs at least 95%/);
  });

  it('pre-op counts targets, not gates', () => {
    const line = phaseSummaryLine(build(payload({ phase: 0 }, [hop(95, 100)])).gates!)!;
    expect(line.kind).toBe('targets');
    expect(line.text).toMatch(/^Pre-op targets: 1 of 5 met/);
    expect(line.blockingCount).toBe(5);
  });

  it('phase 5 has nothing to check, so no line', () => {
    expect(phaseSummaryLine(build(payload({ phase: 5 })).gates!)).toBeNull();
  });

  it('flags a gate met by symmetry but below an endurance floor', () => {
    const endurance = [
      row('endurance.bridge', [10], [11]),
      row('endurance.calfraise', [10], [11]),
      row('endurance.sidebridge', [20], [22]),
      row('endurance.slrise', [5], [5]),
    ];
    const line = phaseSummaryLine(build(payload({ phase: 2 }, endurance)).gates!)!;
    const gate = build(payload({ phase: 2 }, endurance)).gates!.results.find((r) => r.gateId === 'endurance')!;
    expect(gate.status).toBe('met');
    expect(gate.amber).toBe(true);
    expect(line.amberCount).toBe(1);
    expect(line.text).toContain('1 met with a note');
  });
});
