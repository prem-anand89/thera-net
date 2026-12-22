import { describe, expect, it } from 'vitest';
import {
  bandFromExact,
  computeDerivedFieldsV14,
  deriveSinceFromIsoDate,
  emptyPayloadV14,
  isSurgeryAtComplaintSite,
  parsePresentingProblem,
} from './catalogs';
import { PAYLOAD_VERSION_V14 } from './payload';

describe('parsePresentingProblem', () => {
  it('extracts region, side, onset, and duration as suggestions without mutating anything', () => {
    expect(parsePresentingProblem('Right knee pain on stairs for 3 months after a fall')).toEqual([
      { kind: 'region', val: 'Knee', label: 'Knee' },
      { kind: 'side', val: 'Right', label: 'Right' },
      { kind: 'onset', val: 'Sudden', label: 'Injury' },
      { kind: 'since', val: '3|months', label: '3 months' },
    ]);

    expect(parsePresentingProblem('Post op L shoulder repair 5 weeks ago')).toEqual([
      { kind: 'region', val: 'Shoulder', label: 'Shoulder / Scapula' },
      { kind: 'side', val: 'Left', label: 'Left' },
      { kind: 'onset', val: 'Post-Surgical', label: 'After surgery' },
      { kind: 'since', val: '5|weeks', label: '5 weeks' },
    ]);

    expect(parsePresentingProblem('Chronic low back pain for many years')).toEqual([
      { kind: 'region', val: 'Lumbar Spine', label: 'Lumbar Spine' },
      { kind: 'since', val: 'Years', label: 'years' },
    ]);
  });

  it('ignores lowercase standalone r/l and returns empty for vague prose', () => {
    expect(parsePresentingProblem('general stiffness')).toEqual([]);
  });
});

describe('bandFromExact and deriveSinceFromIsoDate', () => {
  it('maps exact durations to the six spec 3.1 bands', () => {
    expect(bandFromExact(5, 'days')).toBe('<1 week');
    expect(bandFromExact(2, 'weeks')).toBe('1-4 weeks');
    expect(bandFromExact(2, 'months')).toBe('1-3 months');
    expect(bandFromExact(5, 'months')).toBe('3-6 months');
    expect(bandFromExact(8, 'months')).toBe('6+ months');
    expect(bandFromExact(2, 'years')).toBe('Years');
  });

  it('derives natural-unit Since from a past ISO date', () => {
    const today = new Date(2026, 10, 24); // 2026-11-24
    const tenDays = deriveSinceFromIsoDate('2026-11-14', today);
    expect(tenDays?.since).toBe('1-4 weeks');
    expect(tenDays?.sinceExact).toEqual({ n: 10, unit: 'days' });

    const threeWeeks = deriveSinceFromIsoDate('2026-11-03', today);
    expect(threeWeeks?.since).toBe('1-4 weeks');
    expect(threeWeeks?.sinceExact).toEqual({ n: 3, unit: 'weeks' });

    // Future date returns null
    expect(deriveSinceFromIsoDate('2026-12-01', today)).toBeNull();
  });

  it('accepts partial dates (YYYY-MM and YYYY) and clinic YYYY-MM-DD today strings, marking approx and skipping current-year-only (C12)', () => {
    // Full date with string clinic today -> exact, includes post-op week when < 180d
    const full = deriveSinceFromIsoDate('2026-11-12', '2026-12-05');
    expect(full?.sinceExact).toEqual({ n: 3, unit: 'weeks' });
    expect(full?.readout).toContain('week 4');

    // Year + month -> mid-month, approx: true, no post-op week
    const ym = deriveSinceFromIsoDate('2026-06', '2026-12-05');
    expect(ym?.sinceExact).toEqual({ n: 6, unit: 'months', approx: true });
    expect(ym?.readout).toBe('≈ 6 months ago');
    expect(ym?.readout).not.toContain('week');

    // Year only (past year) -> mid-year, approx: true, no post-op week
    const yr = deriveSinceFromIsoDate('2019', '2026-12-05');
    expect(yr?.sinceExact).toEqual({ n: 7, unit: 'years', approx: true });
    expect(yr?.readout).toBe('≈ 7 years ago');

    // Year only in the current year -> does not derive
    expect(deriveSinceFromIsoDate('2026', '2026-12-05')).toBeNull();
  });
});

describe('isSurgeryAtComplaintSite', () => {
  it('is true for same-region surgery and false for surgery at another site', () => {
    expect(
      isSurgeryAtComplaintSite({
        anatomicalRegion: 'Knee',
        onset: 'Post-Surgical',
        postSurgical: { category: 'Knee', procedure: 'Total Knee Replacement (TKR)' },
      }),
    ).toBe(true);

    expect(
      isSurgeryAtComplaintSite({
        anatomicalRegion: 'Lumbar Spine',
        onset: 'Post-Surgical',
        postSurgical: { category: 'Abdomen', procedure: 'C-section' },
      }),
    ).toBe(false);

    expect(
      isSurgeryAtComplaintSite({
        anatomicalRegion: 'Knee',
        onset: 'Insidious',
      }),
    ).toBe(false);
  });
});

describe('emptyPayloadV14 and computeDerivedFieldsV14', () => {
  it('starts with version 1.4 and leaves untouched fields absent', () => {
    const p = emptyPayloadV14('enr-1', 'initial');
    expect(p.version).toBe(PAYLOAD_VERSION_V14);
    expect(p.chiefComplaint.anatomicalRegion).toBe('');
    expect(p.chiefComplaint.painProfile).toBeUndefined();
    expect(p.screening.redFlags).toBeUndefined();
    expect(computeDerivedFieldsV14(p)).toEqual({
      nrsScore: null,
      psfsMean: null,
      redFlagCount: 0,
      yellowConcernCount: 0,
    });
  });

  it('computes NRS, Yes red flags, and psychosocial count', () => {
    const p = emptyPayloadV14('enr-1', 'initial');
    p.chiefComplaint.painProfile = { nrs: { current: 6 }, aggravating: [], easing: [] };
    p.chiefComplaint.psychosocial = [{ label: 'Catastrophizing', level: 'Significant' }];
    p.screening.redFlags = { 'constant-night-pain': 'Yes', 'cancer-weight': 'No' };
    expect(computeDerivedFieldsV14(p)).toEqual({
      nrsScore: 6,
      psfsMean: null,
      redFlagCount: 1,
      yellowConcernCount: 1,
    });
  });
});
