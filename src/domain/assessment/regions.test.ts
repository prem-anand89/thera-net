import { describe, expect, it } from 'vitest';
import { REGION_OPTIONS, REGION_PROSE, regionLabel, regionPhrase } from './regions';
import { REGION_KEYS } from './payload';

describe('regions', () => {
  it('covers every v1.4 region key with display labels and prose', () => {
    expect(REGION_OPTIONS.map((r) => r.key)).toEqual([...REGION_KEYS]);
    expect(regionLabel('Shoulder')).toBe('Shoulder / Scapula');
    expect(regionLabel('Hip')).toBe('Hip / Pelvis');
    expect(regionLabel('Knee')).toBe('Knee');
    expect(regionLabel('Unknown')).toBe('Unknown');
    expect(REGION_PROSE['Ankle / Foot']).toBe('ankle and foot');
  });

  it('formats regionPhrase identically to the prototype', () => {
    expect(regionPhrase('Knee', 'Right')).toBe('right knee');
    expect(regionPhrase('Lumbar Spine', 'Left')).toBe('left-sided lumbar spine');
    expect(regionPhrase('Lumbar Spine', 'Bilateral')).toBe('bilateral lumbar spine');
    expect(regionPhrase('Other', 'Left')).toBe('left');
  });

  it('central spine pain reads "central", not "central-sided"', () => {
    expect(regionPhrase('Lumbar Spine', 'Central')).toBe('central lumbar spine');
    expect(regionPhrase('Cervical Spine', 'Central')).toBe('central cervical spine');
  });

  it('handles N/A, missing side, and midline head/face', () => {
    expect(regionPhrase('Knee', 'N/A')).toBe('knee');
    expect(regionPhrase('Knee')).toBe('knee');
    expect(regionPhrase('Head / Face', 'Right')).toBe('right-sided head and face');
    expect(regionPhrase('Other', 'N/A')).toBe('');
  });
});
