import { describe, expect, it } from 'vitest';
import { complaintSideFor } from './complaintSide';

describe('complaintSideFor', () => {
  const cc = {
    anatomicalRegion: 'Shoulder' as const,
    side: 'Right' as const,
    secondaryComplaints: [
      { id: 'a', region: 'Knee', side: 'Left' as const },
      { id: 'b', region: 'Hip' },
    ],
  };

  it('follows the chief complaint for its region and for unknown regions', () => {
    expect(complaintSideFor(cc, 'Shoulder')).toBe('Right');
    expect(complaintSideFor(cc, undefined)).toBe('Right');
    expect(complaintSideFor(cc, 'Ankle / Foot')).toBe('Right');
  });

  it("follows a secondary complaint's own side for its region", () => {
    expect(complaintSideFor(cc, 'Knee')).toBe('Left');
    expect(complaintSideFor(cc, 'Hip')).toBeUndefined();
  });
});
