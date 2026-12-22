import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from './catalogs';
import { promoteAreaToPrimary } from './complaintSiteEdit';
import { durationText, normalizeDuration } from './duration';
import type { ChiefComplaintV14 } from './payload';
import { chiefComplaintSentence } from './sentences/chiefComplaint';
import { secondarySentence, sinceExactText } from './sentences/secondary';

describe('normalizeDuration', () => {
  it('keeps a valid range when to > n', () => {
    expect(normalizeDuration({ n: 15, unit: 'years', to: 20 })).toEqual({
      n: 15,
      unit: 'years',
      to: 20,
    });
  });

  it('drops to when to <= n', () => {
    expect(normalizeDuration({ n: 20, unit: 'years', to: 15 })).toEqual({
      n: 20,
      unit: 'years',
    });
    expect(normalizeDuration({ n: 10, unit: 'weeks', to: 10 })).toEqual({
      n: 10,
      unit: 'weeks',
    });
  });

  it('returns null when n is 0, missing, or negative', () => {
    expect(normalizeDuration({ n: 0, unit: 'weeks' })).toBeNull();
    expect(normalizeDuration({ unit: 'weeks' })).toBeNull();
    expect(normalizeDuration(null)).toBeNull();
  });
});

describe('durationText / sinceExactText', () => {
  it('formats ranges with an en-dash and plural unit', () => {
    expect(durationText({ n: 15, unit: 'years', to: 20 })).toBe('15–20 years');
    expect(sinceExactText(3, 'months', 6)).toBe('3–6 months');
  });

  it('formats singular and plural single values', () => {
    expect(durationText({ n: 1, unit: 'weeks' })).toBe('1 week');
    expect(durationText({ n: 6, unit: 'weeks' })).toBe('6 weeks');
    expect(durationText(undefined)).toBe('');
  });
});

describe('firstEpisode in sentences and promoteAreaToPrimary', () => {
  it('HPI includes first episode clause when present', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint = {
      anatomicalRegion: 'Knee',
      complaintAreas: ['knee'],
      side: 'Right',
      primaryComplaint: ['Pain'],
      onset: 'Flare-up',
      since: '1-4 weeks',
      sinceExact: { n: 2, unit: 'weeks' },
      episodePattern: 'Recurrent',
      firstEpisode: { n: 3, unit: 'years' },
    };
    expect(chiefComplaintSentence(p, 'fold')).toContain('first episode 3 years ago');
  });

  it('HPI leaves out a kept first-episode value once the pattern is First', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint = {
      anatomicalRegion: 'Knee',
      complaintAreas: ['knee'],
      side: 'Right',
      primaryComplaint: ['Pain'],
      onset: 'Insidious',
      sinceExact: { n: 2, unit: 'weeks' },
      episodePattern: 'First',
      firstEpisode: { n: 3, unit: 'years' },
    };
    expect(chiefComplaintSentence(p, 'fold')).not.toContain('3 years');
    expect(chiefComplaintSentence(p, 'print')).not.toContain('3 years');
  });

  it('secondary print sentence includes first episode when present', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint = {
      anatomicalRegion: 'Knee',
      secondaryComplaints: [
        {
          id: 's1',
          complaintAreas: ['heel'],
          region: 'Ankle / Foot',
          side: 'Left',
          symptoms: ['Pain'],
          since: '1-4 weeks',
          sinceExact: { n: 2, unit: 'weeks' },
          firstEpisode: { n: 1, unit: 'years', to: 2 },
        },
      ],
    };
    expect(secondarySentence(p, 'print')).toContain('first episode 1–2 years ago');
  });

  it('promoteAreaToPrimary copies firstEpisode and firstEpisodeAsOf to the moved secondary and clears them on primary', () => {
    const cc: ChiefComplaintV14 = {
      anatomicalRegion: 'Knee',
      complaintAreas: ['knee'],
      side: 'Right',
      primaryComplaint: ['Pain'],
      since: '1-4 weeks',
      sinceExact: { n: 2, unit: 'weeks' },
      firstEpisode: { n: 3, unit: 'years' },
      firstEpisodeAsOf: '2026-03-12',
    };
    const next = promoteAreaToPrimary(cc, 'shoulder', 's-moved');
    expect(next.firstEpisode).toBeUndefined();
    expect(next.firstEpisodeAsOf).toBeUndefined();
    expect(next.secondaryComplaints?.[0]?.firstEpisode).toEqual({ n: 3, unit: 'years' });
    expect(next.secondaryComplaints?.[0]?.firstEpisodeAsOf).toBe('2026-03-12');
  });

  it('printed sentence includes "(recorded …)" only when firstEpisode was carried (C4)', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint = {
      anatomicalRegion: 'Knee',
      complaintAreas: ['knee'],
      side: 'Right',
      primaryComplaint: ['Pain'],
      onset: 'Flare-up',
      since: '1-4 weeks',
      sinceExact: { n: 2, unit: 'weeks' },
      episodePattern: 'Recurrent',
      firstEpisode: { n: 2, unit: 'years' },
      firstEpisodeAsOf: '2026-03-12',
      secondaryComplaints: [
        {
          id: 's1',
          complaintAreas: ['heel'],
          region: 'Ankle / Foot',
          side: 'Left',
          symptoms: ['Pain'],
          firstEpisode: { n: 1, unit: 'years' },
          firstEpisodeAsOf: '2026-03-12',
        },
      ],
    };
    // Initial assessment (not carried): no "(recorded …)"
    expect(chiefComplaintSentence(p, 'print')).toContain('first episode 2 years ago');
    expect(chiefComplaintSentence(p, 'print')).not.toContain('recorded');
    expect(secondarySentence(p, 'print')).toContain('first episode 1 year ago');
    expect(secondarySentence(p, 'print')).not.toContain('recorded');

    // Carried into a re-assessment: includes "(recorded 12 Mar 2026)"
    p.chiefComplaintCarried = { from: '2026-03-12', confirmed: false };
    expect(chiefComplaintSentence(p, 'print')).toContain('first episode 2 years ago (recorded 12 Mar 2026)');
    expect(secondarySentence(p, 'print')).toContain('first episode 1 year ago (recorded 12 Mar 2026)');

    // Re-edited fresh on a later re-assessment date: no "(recorded …)"
    p.chiefComplaint.firstEpisodeAsOf = '2026-12-05';
    expect(chiefComplaintSentence(p, 'print')).not.toContain('recorded');

    // Legacy carried payload without firstEpisodeAsOf: displays as today with no "(recorded …)"
    delete p.chiefComplaint.firstEpisodeAsOf;
    expect(chiefComplaintSentence(p, 'print')).toContain('first episode 2 years ago');
    expect(chiefComplaintSentence(p, 'print')).not.toContain('recorded');
  });
});
