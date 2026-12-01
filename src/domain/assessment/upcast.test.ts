import { describe, expect, it } from 'vitest';
import { emptyPayload } from '../coreAssessment';
import { upcastToV14, upcastRegion } from './upcast';
import { computeDerivedFieldsV14 } from './catalogs';

const v13 = (patch: Record<string, unknown> = {}) => ({ ...(emptyPayload() as unknown as Record<string, unknown>), ...patch });

describe('upcastRegion', () => {
  it('adds the spaces around the slash and leaves other values alone', () => {
    expect(upcastRegion('Wrist/Hand')).toBe('Wrist / Hand');
    expect(upcastRegion('Ankle/Foot')).toBe('Ankle / Foot');
    expect(upcastRegion('Knee')).toBe('Knee');
    expect(upcastRegion('Pelvis')).toBe('Pelvis');
    expect(upcastRegion('')).toBe('');
  });
});

describe('upcastToV14', () => {
  it('labels the payload 1.4 and fixes the region key', () => {
    const base = emptyPayload() as unknown as { chiefComplaint: Record<string, unknown> };
    const out = upcastToV14(v13({ chiefComplaint: { ...base.chiefComplaint, anatomicalRegion: 'Wrist/Hand', presentingProblem: 'sore' } }));
    expect(out.version).toBe('1.4');
    expect(out.chiefComplaint.anatomicalRegion).toBe('Wrist / Hand');
    expect(out.chiefComplaint.presentingProblem).toBe('sore');
  });

  it('keeps data it does not recognise', () => {
    const out = upcastToV14(v13({ somethingNew: { a: 1 }, referral: { diagnosis: 'x', referringPhysician: 'Dr A' } }));
    expect((out as unknown as Record<string, unknown>).somethingNew).toEqual({ a: 1 });
    expect(out.referral).toEqual({ diagnosis: 'x', referringPhysician: 'Dr A' });
  });

  it('maps the treatment response to Better / Same / Worse and drops "unclear"', () => {
    const t = (response: string) => upcastToV14(v13({ treatment: { session: { response }, notes: 'n' } })).treatment;
    expect(t('improved').session?.response).toBe('Better');
    expect(t('unchanged').session?.response).toBe('Same');
    expect(t('worse').session?.response).toBe('Worse');
    expect(t('unclear').session).not.toHaveProperty('response');
    expect(t('improved').notes).toBe('n');
  });

  it('moves v1.3 red flags to legacy and leaves screening skipped', () => {
    const out = upcastToV14(v13({ screening: { redFlags: { DVT: 'yes' }, yellowFlags: {} } }));
    expect(out.screening.redFlags).toBeUndefined();
    expect(out.legacy).toEqual({ redFlagsV13: { DVT: 'yes' } });
  });

  it('maps the v1.3 pain profile into chiefComplaint.painProfile so the NRS column survives', () => {
    const out = upcastToV14(
      v13({
        chiefComplaint: { anatomicalRegion: 'Knee' },
        painProfile: {
          nrs: { current: 6, best: null, worst: 9 },
          pattern: 'constant',
          sleepDisturbed: 'wakes-occasionally',
          aggravating: 'Stairs',
          easing: 'Rest',
          twentyFourHourPattern: '',
        },
        screening: { redFlags: { DVT: 'yes' } },
      }),
    );
    expect(out.chiefComplaint.painProfile).toEqual({
      nrs: { current: 6, worst: 9 },
      aggravating: ['Stairs'],
      easing: ['Rest'],
      pattern: 'Constant',
      sleepDisturbed: true,
    });
    expect(computeDerivedFieldsV14(out).nrsScore).toBe(6);
    // Red flags are deliberately NOT mapped: the v1.3 items are not the v1.4 items; they stay as read-only history.
    expect(out.legacy).toEqual({ redFlagsV13: { DVT: 'yes' } });
  });

  it('leaves the pain profile absent when v1.3 recorded nothing, and keeps an existing v1.4 one', () => {
    expect(upcastToV14(v13()).chiefComplaint.painProfile).toBeUndefined();
    const v14 = upcastToV14(v13({ chiefComplaint: { painProfile: { nrs: { current: 3 }, aggravating: [], easing: [] } }, painProfile: { nrs: { current: 8 } } }));
    expect(v14.chiefComplaint.painProfile?.nrs.current).toBe(3);
  });

  it('splits the old combined sinus / throat symptom', () => {
    const out = upcastToV14(v13({ chiefComplaint: { anatomicalRegion: 'Head / Face', systemicSymptoms: ['Sinus congestion / throat tightness', 'Fatigue'] } }));
    expect(out.chiefComplaint.systemicSymptoms).toEqual(['Sinus congestion', 'Throat tightness / dysphagia', 'Fatigue']);
  });

  it('does not invent values for fields that are new in 1.4', () => {
    const out = upcastToV14(v13());
    for (const k of ['impression', 'pinnedFindingIds', 'template', 'statements', 'narrativeOverrides', 'modules']) {
      expect(out).not.toHaveProperty(k);
    }
  });

  it('is idempotent, and a 1.4 note passes through unchanged', () => {
    const once = upcastToV14(v13({ screening: { redFlags: { DVT: 'yes' } } }));
    expect(upcastToV14(once as unknown as Record<string, unknown>)).toEqual(once);
    const v14 = { ...(once as unknown as Record<string, unknown>), screening: { redFlags: { dvt: 'No' } }, treatment: { session: { response: 'Better' } } };
    const out = upcastToV14(v14);
    expect(out.screening.redFlags).toEqual({ dvt: 'No' });
    expect(out.treatment.session?.response).toBe('Better');
  });

  it('converts v1.3 exam rows to the v1.4 shape', () => {
    const out = upcastToV14(v13({ objective: {
      rom: [{ movement: 'Flexion', side: 'R', active: 100, passive: null, unit: 'deg', painProvoked: true }],
      strength: [{ movement: 'Quadriceps', side: 'L', grade: '4/5' }, { movement: 'Hamstrings', grade: 'not-tested' }],
      specialTests: [{ testId: 'Lachman', side: 'bilateral', result: 'inconclusive' }],
    } }));
    expect(out.objective.rom).toEqual([{ movement: 'Flexion', side: 'R', active: 100, unit: 'deg', painful: true }]);
    expect(out.objective.strength).toEqual([{ muscle: 'Quadriceps', side: 'L', grade: '4' }, { muscle: 'Hamstrings' }]);
    expect(out.objective.specialTests).toEqual([{ test: 'Lachman', result: 'Equivocal' }]);
  });
});
