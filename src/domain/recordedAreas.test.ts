import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from './assessment/catalogs';
import { areasInText, recordedAreas } from './recordedAreas';
import type { ConsultationNote } from './types';

const labels = (t: string) => areasInText(t).map((a) => a.label);

describe('areas named in a visit condition', () => {
  it.each([
    ['ORIF rt shoulder', ['Right shoulder']],
    ['L Frozen Shoulder', ['Left shoulder']],
    ['Shoulder Pain', ['Shoulder']],
    ['Knee and Back Pain', ['Knee', 'Low back']],
    ['LBA, L Shoulder', ['Low back', 'Left shoulder']],
    ['Bil shoulder pain, back pain', ['Shoulder (both)', 'Low back']],
    ['Back Pain radiating to right LL', ['Low back']],
    ['Neck pain and upper back pain', ['Neck', 'Upper back']],
    ['Post ACLR Right', ['Right knee']],
    ['Inter scapular pain', ['Upper back']],
    ['L Scapular Dyskinesia', ['Left scapula']],
    ['AVN both Hips', ['Hip (both)']],
    ['RIGHT SHAFT OF FEMUR FRACTURE + LEFT PROXIMAL FEMUR INTERTROCHANTERIC FRACTURE', ['Right thigh', 'Left thigh']],
    ['Headache, L Leg Pain', ['Head', 'Left lower leg']],
    ['Low back pain SI', ['Low back']],
    ['R SIJ pain', ['Right SIJ']],
    ['Right hip impingement (FAI)', ['Right hip']],
    ['Ankle impingement', ['Ankle']],
    ['Lt subacromial impingement', ['Left shoulder']],
    ['Nerve impingement', []],
    ['General fitness', []],
    ['Constipation', []],
    ['', []],
  ])('%s', (text, want) => expect(labels(text)).toEqual(want));
});

describe('recordedAreas', () => {
  const draft = (region: string, side: string): ConsultationNote => {
    const p = emptyPayloadV14('e', 'initial');
    p.chiefComplaint = { ...p.chiefComplaint, anatomicalRegion: region as never, side: side as never };
    return { id: region, status: 'draft', noteMode: 'initial', visitId: null, updatedAt: '2026-12-01T08:00:00Z', assessmentPayload: p } as unknown as ConsultationNote;
  };
  const base = { drafts: [], conditions: [], seenBefore: true, known: [] };

  it('reads unfinished notes and earlier visits, each area once', () => {
    const r = recordedAreas({
      ...base,
      drafts: [draft('Knee', 'Right')],
      conditions: [{ text: 'Knee pain', earlier: true }, { text: 'R knee, neck pain', earlier: true }],
    });
    // "Knee pain" without a side adds nothing once the right knee is known.
    expect(r.map((a) => a.label)).toEqual(['Right knee', 'Neck']);
  });
  it('leaves out what the problem list already has', () => {
    const conditions = [{ text: 'Shoulder pain, neck pain', earlier: true }];
    expect(recordedAreas({ ...base, conditions, known: ['shoulder:Left', 'neck'] })).toEqual([]);
  });
  it('an area named only on this visit is not an earlier one', () => {
    expect(recordedAreas({ ...base, conditions: [{ text: 'Neck pain', earlier: false }] })[0].earlier).toBe(false);
    expect(
      recordedAreas({ ...base, conditions: [{ text: 'Neck pain', earlier: false }, { text: 'neck stiffness', earlier: true }] })[0].earlier
    ).toBe(true);
  });
});
