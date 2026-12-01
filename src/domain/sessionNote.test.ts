import { describe, expect, it } from 'vitest';
import {
  ALL_SESSION_ASSESSMENT_OPTIONS,
  PROGRESS_ASSESSMENT_OPTIONS,
  PROGRESS_PLAN_OPTIONS,
  SESSION_ASSESSMENT_OPTIONS,
  SESSION_PAYLOAD_VERSION,
  SESSION_PLAN_OPTIONS,
  computeSessionDerivedFields,
  emptySessionPayload,
  upcastSessionPayload,
} from './sessionNote';

describe('sessionNote v1.1', () => {
  it('emptySessionPayload returns v1.1 visit defaults', () => {
    const p = emptySessionPayload('enr-1');
    expect(p.version).toBe(SESSION_PAYLOAD_VERSION);
    expect(p.kind).toBe('session');
    expect(p.noteDepth).toBe('visit');
    expect(p.enrollmentId).toBe('enr-1');
    expect(p.subjective).toEqual({ painNrs: null, oneLiner: '' });
    expect(p.intervention).toEqual({ treatments: [] });
  });

  it('upcastSessionPayload marks v1.0 notes as noteDepth progress so assessment/plan stay visible', () => {
    const legacy = {
      version: '1.0',
      kind: 'session',
      enrollmentId: 'enr-1',
      subjective: { painNrs: 4, oneLiner: 'Less stiffness' },
      objective: 'Flexion 110 deg',
      intervention: { treatments: ['ROM', 'Strengthening'] },
      assessment: 'improving',
      plan: 'continue',
    };
    const up = upcastSessionPayload(legacy);
    expect(up.noteDepth).toBe('progress');
    expect(up.assessment).toBe('improving');
    expect(up.plan).toBe('continue');
    expect(up.subjective).toEqual({ painNrs: 4, oneLiner: 'Less stiffness' });
    expect(computeSessionDerivedFields(up)).toEqual({ nrsScore: 4 });
  });

  it('upcastSessionPayload preserves v1.1 visit depth and additive fields', () => {
    const v11 = {
      version: '1.1',
      kind: 'session',
      enrollmentId: 'enr-1',
      noteDepth: 'visit',
      subjective: { painNrs: 3, oneLiner: '' },
      sinceLast: 'improved',
      hepAdherence: 'doing',
      safety: { ok: true, flags: [] },
      measures: [{ findingId: 'rom:knee:flexion', name: 'Knee flexion', unit: '°', value: '115°', afterValue: '122°' }],
      intervention: { treatments: ['Joint mobilisation'], params: { 'Joint mobilisation': 'Grade III' }, progression: 'progressed' },
      sessionResponse: 'eased',
      nextVisitMemo: 'Re-check flexion',
    };
    const up = upcastSessionPayload(v11);
    expect(up.noteDepth).toBe('visit');
    expect(up.sinceLast).toBe('improved');
    expect(up.safety).toEqual({ ok: true, flags: [] });
    expect(up.measures).toHaveLength(1);
    expect(up.intervention.params?.['Joint mobilisation']).toBe('Grade III');
    expect(up.nextVisitMemo).toBe('Re-check flexion');
  });

  it('keeps v1.0 assessment/plan options alongside v1.1 progress options', () => {
    expect(SESSION_ASSESSMENT_OPTIONS.map((o) => o.value)).toEqual(['improving', 'unchanged', 'regressed', 'flare']);
    expect(PROGRESS_ASSESSMENT_OPTIONS.map((o) => o.value)).toEqual(['on_track', 'slower', 'plateaued', 'deteriorating']);
    expect(ALL_SESSION_ASSESSMENT_OPTIONS).toHaveLength(8);
    expect(SESSION_PLAN_OPTIONS.map((o) => o.value)).toContain('review');
    expect(PROGRESS_PLAN_OPTIONS.map((o) => o.value)).toEqual(['continue', 'modify', 'discharge']);
  });
});
