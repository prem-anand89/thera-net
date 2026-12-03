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
  goalCheckinId,
  isProgressReviewPayload,
  upcastSessionPayload,
  withoutReviewFields,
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

describe('v1.0 is not a progress review (A1)', () => {
  const legacy = {
    version: '1.0',
    kind: 'session',
    enrollmentId: 'e',
    subjective: { painNrs: 4, oneLiner: '' },
    objective: '',
    intervention: { treatments: [] },
    assessment: 'improving',
    plan: 'continue',
  };

  it('keeps version 1.0 on upcast, so it never counts as a review', () => {
    const up = upcastSessionPayload(legacy);
    expect(up.version).toBe('1.0');
    expect(up.noteDepth).toBe('progress');
    expect(isProgressReviewPayload(up)).toBe(false);
  });

  it('treats a versionless payload with no depth as legacy, and an explicit depth as v1.1', () => {
    const { version: _v, ...noVersion } = legacy;
    void _v;
    expect(isProgressReviewPayload(upcastSessionPayload(noVersion))).toBe(false);
    expect(isProgressReviewPayload(upcastSessionPayload({ ...noVersion, noteDepth: 'progress' }))).toBe(true);
    expect(isProgressReviewPayload(upcastSessionPayload({ ...legacy, version: '1.1', noteDepth: 'visit' }))).toBe(false);
  });
});

describe('a removed progress review leaves no review fields (A12)', () => {
  it('upcast drops review-only fields from a visit-depth note, keeps them on a review', () => {
    const stored = {
      version: '1.1',
      kind: 'session',
      enrollmentId: 'e',
      subjective: { painNrs: null, oneLiner: '' },
      objective: '',
      intervention: { treatments: ['IFT'] },
      assessment: 'plateaued',
      plan: 'discharge',
      goalCheckins: [{ goalId: 'g', status: 'behind' }],
      planOfCare: { dischargeReason: 'Goals achieved' },

describe('session note — FM data', () => {
  it('a session payload keeps valid FM data and drops junk', () => {
    const ok = upcastSessionPayload({ enrollmentId: 'e1', fm: { version: '1.0', cells: [{ segment: 'GE', side: 'Right', plane: 'La', grade: '2', treated: true }] } });
    expect(ok.fm?.cells).toEqual([{ segment: 'GE', side: 'Right', plane: 'La', grade: '2', treated: true }]);
    expect('fm' in upcastSessionPayload({ enrollmentId: 'e1', fm: 'junk' })).toBe(false);
    expect('fm' in upcastSessionPayload({ enrollmentId: 'e1' })).toBe(false);
  });
});
      outcomes: [{ id: 'lefs' }],
    };
    const visit = upcastSessionPayload({ ...stored, noteDepth: 'visit' });
    expect(visit.assessment).toBe('');
    expect(visit.plan).toBe('');
    expect(visit.goalCheckins).toBeUndefined();
    expect(visit.planOfCare).toBeUndefined();
    expect(visit.outcomes).toBeUndefined();
    expect(visit.intervention.treatments).toEqual(['IFT']);
    const review = upcastSessionPayload({ ...stored, noteDepth: 'progress' });
    expect(review.assessment).toBe('plateaued');
    expect(review.goalCheckins).toHaveLength(1);
    expect(withoutReviewFields(review).planOfCare).toBeUndefined();
  });
});

describe('goalCheckinId (A7)', () => {
  it('is stable, position-aware and distinct for two goals with the same wording', () => {
    const g = { description: 'Walk 1 km' };
    expect(goalCheckinId(g, 0)).toBe(goalCheckinId({ description: 'Walk 1 km' }, 0));
    expect(goalCheckinId(g, 0)).not.toBe(goalCheckinId(g, 1));
    expect(goalCheckinId(g, 0)).not.toBe(goalCheckinId({ description: 'Climb stairs' }, 0));
  });
});

