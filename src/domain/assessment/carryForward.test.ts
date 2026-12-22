import { describe, expect, it } from 'vitest';
import { carryChiefComplaint, hasCarriableComplaint } from './carryForward';
import type { ChiefComplaintV14 } from './payload';

const base = (): ChiefComplaintV14 => ({
  presentingProblem: 'Right knee pain on stairs',
  anatomicalRegion: 'Knee',
  side: 'Right',
  primaryComplaint: ['Pain'],
  onset: 'Insidious',
  since: '1-4 weeks',
  episodePattern: 'First',
  trend: 'Worsening',
  painProfile: { nrs: { current: 5, worst: 7 }, aggravating: ['Stairs'], easing: ['Rest'] },
  limitedActivities: ['Running 5 km'],
  secondaryComplaints: [{ id: 's1', region: 'Hip' }],
});

describe('carryChiefComplaint', () => {
  it('copies the complaint but asks pain now and course fresh', () => {
    const prev = base();
    const out = carryChiefComplaint(prev);
    expect(out.trend).toBeUndefined();
    expect(out.painProfile?.nrs).toEqual({ worst: 7 });
    expect(out.painProfile?.aggravating).toEqual(['Stairs']);
    expect(out.presentingProblem).toBe('Right knee pain on stairs');
    expect(out.episodePattern).toBe('First');
    expect(out.secondaryComplaints).toEqual([{ id: 's1', region: 'Hip' }]);
    expect(out.since).toBe('1-4 weeks');
    // the previous note is untouched
    expect(prev.trend).toBe('Worsening');
    expect(prev.painProfile?.nrs.current).toBe(5);
  });

  it('works Since out again from the surgery or injury date', () => {
    const prev: ChiefComplaintV14 = {
      ...base(),
      onset: 'Post-Surgical',
      postSurgical: { surgeryDate: '2026-10-01' },
      since: '1-4 weeks',
      sinceExact: { n: 3, unit: 'weeks' },
      sinceDerivedFrom: 'surgeryDate',
    };
    const out = carryChiefComplaint(prev, new Date(2026, 10, 27));
    expect(out.since).toBe('1-3 months');
    expect(out.sinceExact).toEqual({ n: 8, unit: 'weeks' });
  });

  it('keeps a typed duration that had no date', () => {
    const prev: ChiefComplaintV14 = { ...base(), sinceExact: { n: 2, unit: 'weeks' } };
    expect(carryChiefComplaint(prev).sinceExact).toEqual({ n: 2, unit: 'weeks' });
  });

  it('preserves firstEpisode and firstEpisodeAsOf on primary and secondary without recalculating or copying injuryDate (C4)', () => {
    const prev: ChiefComplaintV14 = {
      ...base(),
      onset: 'Sudden',
      injuryDate: '2026-10-01',
      sinceDerivedFrom: 'injuryDate',
      episodePattern: 'Recurrent',
      firstEpisode: { n: 2, unit: 'years' },
      firstEpisodeAsOf: '2026-03-12',
      secondaryComplaints: [
        {
          id: 's1',
          region: 'Hip',
          firstEpisode: { n: 6, unit: 'months' },
          firstEpisodeAsOf: '2026-03-12',
        },
      ],
    };
    const out = carryChiefComplaint(prev, new Date(2026, 11, 5));
    expect(out.firstEpisode).toEqual({ n: 2, unit: 'years' });
    expect(out.firstEpisodeAsOf).toBe('2026-03-12');
    expect(out.secondaryComplaints?.[0]?.firstEpisode).toEqual({ n: 6, unit: 'months' });
    expect(out.secondaryComplaints?.[0]?.firstEpisodeAsOf).toBe('2026-03-12');
  });

  it('preserves suddenCause: Medical on carry-forward (C3)', () => {
    const prev: ChiefComplaintV14 = {
      ...base(),
      onset: 'Sudden',
      suddenCause: 'Medical',
      mechanism: "Bell's palsy",
      injuryDate: '2026-11-12',
      sinceDerivedFrom: 'injuryDate',
    };
    const out = carryChiefComplaint(prev, new Date(2026, 11, 5));
    expect(out.onset).toBe('Sudden');
    expect(out.suddenCause).toBe('Medical');
    expect(out.mechanism).toBe("Bell's palsy");
  });

  it('recomputes approximate Since from a partial onset date using the clinic date string (C12)', () => {
    const prev: ChiefComplaintV14 = {
      ...base(),
      onset: 'Post-Surgical',
      postSurgical: { surgeryDate: '2026-06' },
      sinceDerivedFrom: 'surgeryDate',
    };
    const out = carryChiefComplaint(prev, '2026-12-05');
    expect(out.sinceExact).toEqual({ n: 6, unit: 'months', approx: true });
    expect(out.since).toBe('3-6 months');
  });

  it('carries tracked symptoms as labels and measures without last visit values (C10)', () => {
    const prev: ChiefComplaintV14 = {
      ...base(),
      trackedSymptoms: [
        { id: 'ts-1', label: 'Bloating after meals', measure: '0-10', value: 7 },
        { id: 'ts-2', label: 'Headache days', measure: 'per-week', value: 4 },
      ],
    };
    const out = carryChiefComplaint(prev);
    expect(out.trackedSymptoms).toEqual([
      { id: 'ts-1', label: 'Bloating after meals', measure: '0-10' },
      { id: 'ts-2', label: 'Headache days', measure: 'per-week' },
    ]);
  });
});

describe('hasCarriableComplaint', () => {
  it('needs something recorded', () => {
    expect(hasCarriableComplaint(undefined)).toBe(false);
    expect(hasCarriableComplaint({ anatomicalRegion: '' })).toBe(false);
    expect(hasCarriableComplaint(base())).toBe(true);
  });
});

describe('hasCarriableComplaint — complaint areas', () => {
  it('an area-only complaint (abdomen, no exam region) is carried', () => {
    expect(hasCarriableComplaint({ complaintAreas: ['abdomen'], anatomicalRegion: '' } as never)).toBe(true);
  });
});
