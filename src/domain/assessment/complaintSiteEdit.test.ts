import { describe, expect, it } from 'vitest';
import { emptyPayloadV14, HEAD_FACE_PROBLEMS } from './catalogs';
import {
  canAddDestination,
  headFaceProblemsFor,
  promoteAreaToPrimary,
  secondaryFromArea,
  tidyRadiation,
  withPrimaryAreas,
  withSecondaryAreas,
} from './complaintSiteEdit';
import type { ChiefComplaintV14 } from './payload';
import { firstAreaMentioned } from './sentences/complaintSite';

function cc(patch: Partial<ChiefComplaintV14>): ChiefComplaintV14 {
  return { ...emptyPayloadV14().chiefComplaint, ...patch };
}

describe('withPrimaryAreas', () => {
  it('the main area sets the exam region; abdomen alone sets none', () => {
    expect(withPrimaryAreas(cc({}), ['scapula', 'shoulder']).anatomicalRegion).toBe('Shoulder');
    expect(withPrimaryAreas(cc({}), ['abdomen']).anatomicalRegion).toBe('');
    const cleared = withPrimaryAreas(cc({ complaintAreas: ['knee'], anatomicalRegion: 'Knee' }), []);
    expect(cleared.anatomicalRegion).toBe('');
    expect('complaintAreas' in cleared).toBe(false);
  });

  it('a new main region drops aggravating movements it does not offer; typed "other" stays', () => {
    const before = cc({
      complaintAreas: ['knee', 'thigh'],
      anatomicalRegion: 'Knee',
      painProfile: { nrs: {}, aggravating: ['Squat', 'Kneeling'], aggravatingOther: 'long drives', easing: [] },
    });
    const after = withPrimaryAreas(before, ['thigh', 'knee']);
    expect(after.anatomicalRegion).toBe('Hip');
    expect(after.painProfile?.aggravating).toEqual(['Squat']);
    expect(after.painProfile?.aggravatingOther).toBe('long drives');
    // Clearing the last area (an accidental ✕) keeps the answers.
    expect(withPrimaryAreas(before, []).painProfile?.aggravating).toEqual(['Squat', 'Kneeling']);
    // Same main region: nothing is dropped.
    expect(withPrimaryAreas(before, ['knee']).painProfile?.aggravating).toEqual(['Squat', 'Kneeling']);
  });

  it('Head / Face problems follow the head and face areas', () => {
    const before = cc({ complaintAreas: ['head', 'face'], headFaceProblems: ['Headache', 'Jaw (TMJ)'] });
    expect(withPrimaryAreas(before, ['head']).headFaceProblems).toEqual(['Headache']);
    expect('headFaceProblems' in withPrimaryAreas(before, ['neck'])).toBe(false);
    expect(headFaceProblemsFor(['face'], HEAD_FACE_PROBLEMS)).toEqual(['Jaw (TMJ)', 'Facial palsy', 'Facial pain / TN']);
    expect(headFaceProblemsFor(['head'], HEAD_FACE_PROBLEMS)).toEqual(['Headache', 'Dizziness / vertigo']);
  });

  it('destinations the new main area cannot reach are dropped, and destinations that became areas', () => {
    const before = cc({ complaintAreas: ['lowBack'], radiatesTo: ['buttock', 'foot'], radiationSide: 'Right' });
    const withButtock = withPrimaryAreas(before, ['lowBack', 'buttock']);
    expect(withButtock.radiatesTo).toEqual(['foot']);
    expect(withButtock.radiationSide).toBe('Right');
    const toNeck = withPrimaryAreas(before, ['neck']);
    expect('radiatesTo' in toNeck).toBe(false);
    expect('radiationSide' in toNeck).toBe(false);
  });
});

describe('tidyRadiation', () => {
  it('drops the radiation side once the complaint has its own side', () => {
    const t = tidyRadiation({ complaintAreas: ['lowBack'], side: 'Left', radiatesTo: ['foot'], radiationSide: 'Right' });
    expect('radiationSide' in t).toBe(false);
    expect(t.radiatesTo).toEqual(['foot']);
  });
});

describe('canAddDestination', () => {
  it('destinations count toward the 3-segment cap', () => {
    expect(canAddDestination(['lowBack', 'buttock'], [], 'foot')).toBe(true); // LU CX PE
    expect(canAddDestination(['lowBack', 'buttock'], ['foot'], 'knee')).toBe(false); // + GE
    expect(canAddDestination(['lowBack', 'buttock'], ['foot'], 'heel')).toBe(true); // PE again
  });
});

describe('secondary complaints', () => {
  it('a new secondary from one area carries its region, nothing else', () => {
    expect(secondaryFromArea('s1', 'knee')).toEqual({ id: 's1', complaintAreas: ['knee'], region: 'Knee' });
    expect(secondaryFromArea('s2', 'abdomen')).toEqual({ id: 's2', complaintAreas: ['abdomen'] });
  });
  it('withSecondaryAreas keeps region and aggravating in step', () => {
    const row = withSecondaryAreas({ id: 's1', region: 'Knee', complaintAreas: ['knee'], aggravating: ['Kneeling'] }, ['hip']);
    expect(row.region).toBe('Hip');
    expect('aggravating' in row).toBe(false);
  });
});

describe('promoteAreaToPrimary', () => {
  it('moves the old primary to the first secondary and starts the new primary clean', () => {
    const before = cc({
      complaintAreas: ['shoulder'],
      anatomicalRegion: 'Shoulder',
      side: 'Right',
      primaryComplaint: ['Pain'],
      onset: 'Insidious',
      since: '1-3 months',
      trend: 'Worsening',
      painProfile: { nrs: { current: 6, worst: 8 }, aggravating: ['Reaching overhead'], easing: ['Rest'] },
      presentingProblem: 'Shoulder and knee pain',
      secondaryComplaints: [{ id: 'old', complaintAreas: ['hand'] }],
    });
    const after = promoteAreaToPrimary(before, 'knee', 'moved');
    expect(after.complaintAreas).toEqual(['knee']);
    expect(after.anatomicalRegion).toBe('Knee');
    expect(after.presentingProblem).toBe('Shoulder and knee pain');
    for (const k of ['side', 'primaryComplaint', 'painProfile', 'onset', 'since', 'trend'] as const) {
      expect(after[k]).toBeUndefined();
    }
    expect(after.secondaryComplaints?.map((s) => s.id)).toEqual(['moved', 'old']);
    expect(after.secondaryComplaints?.[0]).toEqual({
      id: 'moved',
      complaintAreas: ['shoulder'],
      region: 'Shoulder',
      side: 'Right',
      symptoms: ['Pain'],
      onset: 'Insidious',
      since: '1-3 months',
      trend: 'Worsening',
      nrs: { current: 6, worst: 8 },
      aggravating: ['Reaching overhead'],
      easing: ['Rest'],
    });
  });
  it('with no old primary, nothing is moved', () => {
    expect(promoteAreaToPrimary(cc({}), 'knee', 'x').secondaryComplaints).toBeUndefined();
  });
});

describe('firstAreaMentioned', () => {
  it('finds the first area named in typed text', () => {
    expect(firstAreaMentioned('Right knee pain on stairs')).toBe('knee');
    expect(firstAreaMentioned('pain in the calf and foot')).toBe('lowerLeg');
    expect(firstAreaMentioned('Pain under the shoulder blade')).toBe('scapula');
    expect(firstAreaMentioned('Low back pain with headaches')).toBe('lowBack');
    expect(firstAreaMentioned('feels tired')).toBeUndefined();
  });
});

describe('secondaryFromPainRow', () => {
  it('takes region, side and Since from the row; the area only where the region has one obvious area', async () => {
    const { secondaryFromPainRow } = await import('./complaintSiteEdit');
    expect(secondaryFromPainRow('s', { region: 'Knee', side: 'Left', date: '2026-08' }, '2026-11-27')).toEqual({
      id: 's', region: 'Knee', complaintAreas: ['knee'], side: 'Left', since: '1-3 months',
    });
    expect(secondaryFromPainRow('s', { region: 'Hip', side: 'N/A' }, '2026-11-27')).toEqual({ id: 's', region: 'Hip' });
    expect(secondaryFromPainRow('s', { region: 'Other' }, '2026-11-27')).toEqual({ id: 's' });
  });
});

describe('areaForRegion', () => {
  it('a body-chart tap on a region means one area', async () => {
    const { areaForRegion } = await import('./complaintSiteEdit');
    expect(areaForRegion('Knee')).toBe('knee');
    expect(areaForRegion('Hip')).toBe('hip');
    expect(areaForRegion('Ankle / Foot')).toBe('ankle');
    expect(areaForRegion('Other')).toBeUndefined();
  });
});
