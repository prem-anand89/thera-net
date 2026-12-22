import { describe, expect, it } from 'vitest';
import {
  BC_CLIP_PATHS,
  BC_SEGMENTS,
  polygonPathD,
  REGION_TO_SEGMENTS,
  segmentKeysForRegion,
} from './bodyChartSegments';
import { REGION_KEYS } from './payload';

describe('bodyChartSegments', () => {
  it('defines front & back clip paths and polygons for every region key', () => {
    expect(BC_CLIP_PATHS.front.startsWith('M')).toBe(true);
    expect(BC_CLIP_PATHS.back.startsWith('M')).toBe(true);

    for (const region of REGION_KEYS) {
      const codes = REGION_TO_SEGMENTS[region];
      expect(codes.length).toBeGreaterThan(0);
      for (const key of segmentKeysForRegion(region, 'Right')) {
        expect(BC_SEGMENTS[key], `missing BC_SEGMENTS[${key}]`).toBeDefined();
      }
      for (const key of segmentKeysForRegion(region, 'Left')) {
        expect(BC_SEGMENTS[key], `missing BC_SEGMENTS[${key}]`).toBeDefined();
      }
    }
  });

  it('maps midline regions to |N/A and limb regions by side (or both sides when bilateral/unset)', () => {
    expect(segmentKeysForRegion('Lumbar Spine', 'Right')).toEqual(['LU|N/A']);
    expect(segmentKeysForRegion('Knee', 'Right')).toEqual(['GE|Right']);
    expect(segmentKeysForRegion('Knee', 'Bilateral')).toEqual(['GE|Right', 'GE|Left']);
    expect(segmentKeysForRegion('Shoulder', 'Left')).toEqual(['HU|Left', 'SC|Left']);
    expect(segmentKeysForRegion('Hip', 'Right')).toEqual(['CX|Right', 'PV|N/A']);
  });

  it('formats polygon coordinates into closed SVG path data', () => {
    expect(polygonPathD([[0, 0], [10, 0], [10, 10]])).toBe('M0,0 L10,0 L10,10 Z');
    expect(polygonPathD([[0, 0]])).toBe('');
  });
});
