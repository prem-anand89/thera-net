import { describe, expect, it } from 'vitest';
import {
  canAddArea,
  canRemoveArea,
  cleanAreas,
  COMPLAINT_AREAS,
  derivePrimaryRegion,
  fmSegmentsForComplaint,
  needsRadiationSide,
  neighbourRegions,
  radiationDestinations,
  radiationPath,
  regionsForAreas,
  segmentsOf,
} from './complaintAreas';
import { COMPLAINT_AREA_KEYS, REGION_KEYS } from './payload';

describe('complaint area table', () => {
  it('has 25 areas, each with a known segment and a region (or null for abdomen)', () => {
    expect(COMPLAINT_AREA_KEYS).toHaveLength(25);
    for (const k of COMPLAINT_AREA_KEYS) {
      const a = COMPLAINT_AREAS[k];
      expect(a.key).toBe(k);
      if (k === 'abdomen') expect(a.region).toBeNull();
      else expect(REGION_KEYS).toContain(a.region);
    }
  });
  it('ankle and foot are separate segments (TA vs PE); hip, groin, buttock share CX', () => {
    expect(COMPLAINT_AREAS.ankle.segment).toBe('TA');
    expect(COMPLAINT_AREAS.foot.segment).toBe('PE');
    expect(segmentsOf(['hip', 'groin', 'buttock'])).toEqual(['CX']);
  });
  it('cleanAreas drops unknown and repeated keys', () => {
    expect(cleanAreas(['knee', 'nope', 'knee', 3, 'foot'])).toEqual(['knee', 'foot']);
    expect(cleanAreas(undefined)).toEqual([]);
  });
});

describe('canAddArea — a connected run of at most 3 segments', () => {
  it('neighbouring areas join; areas on one segment count once', () => {
    expect(canAddArea(['shoulder'], [], 'scapula')).toEqual({ ok: true });
    expect(canAddArea(['hip', 'groin', 'buttock'], [], 'knee')).toEqual({ ok: true }); // CX + GE
    expect(canAddArea(['elbow'], [], 'forearm')).toEqual({ ok: true }); // same CU
  });
  it('the run may extend from the spine into the head or a limb next to it', () => {
    expect(canAddArea(['head', 'neck'], [], 'shoulder')).toEqual({ ok: true });
    expect(canAddArea(['lowBack'], [], 'buttock')).toEqual({ ok: true });
    expect(canAddArea(['sij'], [], 'hip')).toEqual({ ok: true });
    expect(canAddArea(['chest'], [], 'shoulder')).toEqual({ ok: true });
    expect(canAddArea(['abdomen'], [], 'groin')).toEqual({ ok: true });
  });
  it('far-apart areas are refused as off-chain', () => {
    expect(canAddArea(['shoulder'], [], 'knee')).toEqual({ ok: false, why: 'chain' });
    expect(canAddArea(['neck'], [], 'lowBack')).toEqual({ ok: false, why: 'chain' }); // spine: neighbouring levels only
    expect(canAddArea(['head'], [], 'shoulder')).toEqual({ ok: false, why: 'chain' });
  });
  it('a 4th segment is refused as over the cap; radiation destinations count toward it', () => {
    expect(canAddArea(['neck', 'upperBack', 'lowBack'], [], 'pelvis')).toEqual({ ok: false, why: 'cap' });
    expect(canAddArea(['lowBack', 'pelvis'], ['foot'], 'buttock')).toEqual({ ok: false, why: 'cap' });
  });
  it('the first area is always accepted', () => {
    expect(canAddArea([], [], 'abdomen')).toEqual({ ok: true });
  });
});

describe('canRemoveArea', () => {
  it('refuses to remove the area that joins the others', () => {
    expect(canRemoveArea(['head', 'neck', 'shoulder'], 'neck')).toEqual({ ok: false, bridge: 'neck' });
    expect(canRemoveArea(['head', 'neck', 'shoulder'], 'head')).toEqual({ ok: true });
    expect(canRemoveArea(['hip', 'groin', 'knee'], 'hip')).toEqual({ ok: true }); // groin still holds CX
  });
});

describe('radiationDestinations', () => {
  it('low back: down the leg, nearest first; the abdomen (same segment) last', () => {
    expect(radiationDestinations('lowBack')).toEqual([
      'hip', 'groin', 'buttock', 'thigh', 'pelvis', 'sij', 'knee', 'lowerLeg', 'ankle', 'foot', 'heel', 'abdomen',
    ]);
  });
  it('neck: arm first, then head and upper back; never the leg', () => {
    const d = radiationDestinations('neck');
    expect(d.slice(0, 3)).toEqual(['scapula', 'shoulder', 'upperArm']);
    expect(d).toContain('hand');
    expect(d).toContain('head');
    expect(d).not.toContain('foot');
  });
  it('never crosses from one limb into the other; chosen areas are left out', () => {
    expect(radiationDestinations('shoulder')).not.toContain('knee');
    expect(radiationDestinations('buttock')).not.toContain('hand');
    expect(radiationDestinations('buttock', ['thigh'])).not.toContain('thigh');
    expect(radiationDestinations('sij')).toEqual(expect.arrayContaining(['ankle', 'heel']));
  });
});

describe('needsRadiationSide', () => {
  it('central low back radiating to a leg needs a radiation side', () => {
    expect(needsRadiationSide({ complaintAreas: ['lowBack'], side: 'Central', radiatesTo: ['foot'] })).toBe(true);
    expect(needsRadiationSide({ complaintAreas: ['lowBack'], radiatesTo: ['foot'] })).toBe(true);
  });
  it('not when the complaint has its own side, the main area is a limb, or the destination is midline', () => {
    expect(needsRadiationSide({ complaintAreas: ['lowBack'], side: 'Right', radiatesTo: ['foot'] })).toBe(false);
    expect(needsRadiationSide({ complaintAreas: ['buttock'], radiatesTo: ['foot'] })).toBe(false);
    expect(needsRadiationSide({ complaintAreas: ['lowBack'], side: 'Central', radiatesTo: ['abdomen'] })).toBe(false);
  });
});

describe('regions', () => {
  it('the main area sets the exam region; abdomen sets none', () => {
    expect(derivePrimaryRegion(['scapula', 'shoulder'])).toBe('Shoulder');
    expect(derivePrimaryRegion(['abdomen'])).toBe('');
    expect(derivePrimaryRegion([])).toBe('');
  });
  it('regionsForAreas lists each region once, main first', () => {
    expect(regionsForAreas(['elbow', 'forearm', 'wrist'])).toEqual(['Elbow', 'Wrist / Hand']);
  });
  it('neighbourRegions drops regions already open (ankle does not suggest foot)', () => {
    expect(neighbourRegions(['ankle'])).toEqual(['Knee']);
    expect(neighbourRegions(['shoulder'], ['Elbow'])).toEqual(['Cervical Spine']);
  });
});

describe('fmSegmentsForComplaint', () => {
  it('every primary segment is SiPa (main first, radiation too); secondary complaints are PaConc', () => {
    const rows = fmSegmentsForComplaint(
      {
        complaintAreas: ['lowBack', 'buttock'],
        side: 'Central',
        radiationSide: 'Right',
        radiatesTo: ['foot'],
        primaryComplaint: ['Radiating pain'],
      },
      [{ complaintAreas: ['knee'], side: 'Left' }],
    );
    expect(rows).toEqual([
      { segment: 'LU', side: '', role: 'SiPa', main: true },
      { segment: 'CX', side: '', role: 'SiPa' },
      { segment: 'PE', side: 'Right', role: 'SiPa', radiates: true },
      { segment: 'GE', side: 'Left', role: 'PaConc' },
    ]);
  });
  it('without the Radiating pain symptom, stored destinations are not seeded; one row per segment', () => {
    expect(
      fmSegmentsForComplaint({ complaintAreas: ['hip', 'groin'], side: 'Right', radiatesTo: ['foot'] }),
    ).toEqual([{ segment: 'CX', side: 'Right', role: 'SiPa', main: true }]);
  });
});

describe('radiationPath', () => {
  it('the segments between the complaint and the destination', () => {
    expect(radiationPath(['lowBack'], 'foot')).toEqual(['CX', 'GE', 'TA']);
    expect(radiationPath(['lowBack', 'buttock'], 'foot')).toEqual(['GE', 'TA']);
    expect(radiationPath(['neck'], 'hand')).toEqual(['HU', 'CU', 'CA']);
    expect(radiationPath(['knee'], 'lowerLeg')).toEqual([]);
  });
});
