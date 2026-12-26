import { describe, expect, it } from 'vitest';
import { AREA_SPOT_OPTIONS, cleanSpot, fmLocation, isAbdominalComplaint, sitePhrase, tidySpots, withAreaSpot } from './areaSpots';
import { carryChiefComplaint } from './carryForward';
import { promoteAreaToPrimary, withPrimaryAreas, withSecondaryAreas } from './complaintSiteEdit';
import { COMPLAINT_AREA_KEYS, type ChiefComplaintV14, type ComplaintSiteV14 } from './payload';
import { chiefComplaintParts } from './sentences/chiefComplaint';
import { secondarySentence } from './sentences/secondary';

const knee: ComplaintSiteV14 = { complaintAreas: ['knee'], areaSpots: { knee: { faces: ['Me', 'An'], spots: ['Joint line'] } } };
const cc = (over: Partial<ChiefComplaintV14>) => ({ primaryComplaint: ['Pain'], side: 'Right', ...over }) as ChiefComplaintV14;
const payload = (c: ChiefComplaintV14) => ({ chiefComplaint: c, history: {}, screening: {}, objective: {} }) as never;

describe('area spots', () => {
  it('has choices for every area, none repeated', () => {
    for (const k of COMPLAINT_AREA_KEYS) {
      const { faces, spots } = AREA_SPOT_OPTIONS[k];
      const words = [...faces.map((f) => f.label), ...spots];
      expect(new Set(words).size, k).toBe(words.length);
    }
  });

  it('reads as front to outer, then spots, then typed words', () => {
    expect(sitePhrase(knee)).toBe('front, inner side, joint line');
    expect(sitePhrase({ ...knee, areaSpots: { knee: { spots: ['Kneecap'], other: ' near the ITB ' } } })).toBe('kneecap, near the ITB');
    expect(sitePhrase({ complaintAreas: ['wrist'], areaSpots: { wrist: { faces: ['La'] } } })).toBe('thumb side');
  });

  it('names the area when there are several, or when the pain radiates', () => {
    const two: ComplaintSiteV14 = { complaintAreas: ['knee', 'lowerLeg'], areaSpots: { knee: { faces: ['Me'] }, lowerLeg: { faces: ['Re'] } } };
    expect(sitePhrase(two)).toBe('knee: inner side; lower leg: calf');
    expect(sitePhrase({ ...knee, radiatesTo: ['foot'] }, ['Radiating pain'])).toBe('knee: front, inner side, joint line');
  });

  it('gives FM shorthand per segment, from every area on it', () => {
    expect(fmLocation(knee, 'GE')).toBe('an me');
    expect(fmLocation(knee, 'TA')).toBe('');
    expect(fmLocation({ complaintAreas: ['hip', 'thigh'], areaSpots: { hip: { faces: ['La'] }, thigh: { faces: ['An'] } } }, 'CX')).toBe('an la');
  });

  it('ignores junk and removes an emptied answer', () => {
    expect(cleanSpot({ faces: ['Up'], spots: [3, ' '], other: '  ' })).toBeUndefined();
    expect(withAreaSpot(knee, 'knee', { faces: [] }).areaSpots).toBeUndefined();
  });

  it('drops the answer with its area, but not when the last area is cleared by accident', () => {
    const two = cc({ ...knee, complaintAreas: ['knee', 'thigh'] });
    expect(withPrimaryAreas(two, ['thigh']).areaSpots).toBeUndefined();
    expect(withPrimaryAreas(two, []).areaSpots).toEqual(knee.areaSpots);
    expect(withSecondaryAreas({ id: 's', ...knee }, ['thigh']).areaSpots).toBeUndefined();
    expect(tidySpots(knee)).toBe(knee);
  });

  it('moves with the old primary when another area is promoted, and carries to a re-assessment', () => {
    const next = promoteAreaToPrimary(cc(knee), 'shoulder', 'x');
    expect(next.areaSpots).toBeUndefined();
    expect(next.secondaryComplaints?.[0].areaSpots).toEqual(knee.areaSpots);
    expect(carryChiefComplaint(cc(knee)).areaSpots).toEqual(knee.areaSpots);
  });
});

describe('area spots in the note', () => {
  it('follows the complaint in the sentence', () => {
    expect(chiefComplaintParts(payload(cc(knee)), 'print').hpi).toBe('right knee pain (front, inner side, joint line)');
  });
  it('is still printed when the typed words already name the knee', () => {
    expect(chiefComplaintParts(payload(cc({ ...knee, presentingProblem: 'Right knee pain on stairs' })), 'print').hpi).toBe('felt at: front, inner side, joint line');
  });
  it('changes nothing for a note without it', () => {
    expect(chiefComplaintParts(payload(cc({ complaintAreas: ['knee'] })), 'print').hpi).toBe('right knee pain');
  });
  it('follows a secondary complaint, after its pain score', () => {
    const p = payload(cc({ secondaryComplaints: [{ id: 's', side: 'Left', symptoms: ['Pain'], nrs: { current: 4 }, complaintAreas: ['hip'], areaSpots: { hip: { faces: ['La'] } } }] }));
    expect(secondarySentence(p, 'print')).toContain('left hip pain 4/10 (outer side)');
    expect(secondarySentence(p, 'fold')).toContain('left hip pain (outer side)');
  });

  it('lists the lower abdomen under Pelvis, which then counts as an abdominal complaint', () => {
    expect(AREA_SPOT_OPTIONS.pelvis.spots[0]).toBe('Lower abdomen');
    expect(AREA_SPOT_OPTIONS.abdomen.spots).not.toContain('Lower');
    expect(isAbdominalComplaint({ complaintAreas: ['abdomen'] })).toBe(true);
    expect(isAbdominalComplaint({ complaintAreas: ['pelvis'] })).toBe(false);
    expect(isAbdominalComplaint({ complaintAreas: ['pelvis'], areaSpots: { pelvis: { spots: ['Lower abdomen'] } } })).toBe(true);
  });

  it('gives the FM side for the top of the foot and the back of the heel', () => {
    expect(fmLocation({ complaintAreas: ['foot'], areaSpots: { foot: { faces: ['An'] } } }, 'PE')).toBe('an');
    expect(fmLocation({ complaintAreas: ['heel'], areaSpots: { heel: { faces: ['Re'] } } }, 'PE')).toBe('re');
  });

  it('never lists the same place twice in one region', () => {
    for (const { faces, spots } of Object.values(AREA_SPOT_OPTIONS)) {
      const all = [...faces.map((f) => f.label), ...spots];
      expect(new Set(all).size).toBe(all.length);
    }
  });
});
