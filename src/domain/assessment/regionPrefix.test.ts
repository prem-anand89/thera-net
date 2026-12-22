import { describe, expect, it } from 'vitest';
import { regionPrefix, splitRegionPrefix, storedRowName } from './regionPrefix';

describe('splitRegionPrefix', () => {
  it('splits a stored "<Region> — <Name>" into the name and the region', () => {
    expect(splitRegionPrefix('Lumbar Spine — Flexion')).toEqual({
      display: 'Flexion',
      region: 'Lumbar Spine',
    });
    expect(splitRegionPrefix('Ankle / Foot — Dorsiflexion')).toEqual({
      display: 'Dorsiflexion',
      region: 'Ankle / Foot',
    });
  });

  it('leaves a bare name alone', () => {
    expect(splitRegionPrefix('Knee flexion')).toEqual({ display: 'Knee flexion' });
    expect(splitRegionPrefix('')).toEqual({ display: '' });
  });

  it('only a real region counts as a prefix — a dash in a custom name is kept', () => {
    expect(splitRegionPrefix('Pain — worse on stairs')).toEqual({ display: 'Pain — worse on stairs' });
    expect(splitRegionPrefix('lumbar spine — Flexion')).toEqual({ display: 'lumbar spine — Flexion' });
  });

  it('only splits at the first separator (a name may contain its own dash)', () => {
    expect(splitRegionPrefix('Hip — Flexion — passive')).toEqual({
      display: 'Flexion — passive',
      region: 'Hip',
    });
  });

  it('a leading separator is not a prefix', () => {
    expect(splitRegionPrefix(' — Flexion')).toEqual({ display: ' — Flexion' });
  });
});

describe('regionPrefix / storedRowName', () => {
  it('builds the prefix', () => {
    expect(regionPrefix('Lumbar Spine')).toBe('Lumbar Spine — ');
    expect(regionPrefix(undefined)).toBe('');
    expect(regionPrefix('')).toBe('');
  });

  it('the complaint\'s own region and no region stay bare; another region gets its prefix', () => {
    expect(storedRowName('Flexion', 'Knee', 'Knee')).toBe('Flexion');
    expect(storedRowName('Flexion', undefined, 'Knee')).toBe('Flexion');
    expect(storedRowName('Flexion', 'Lumbar Spine', 'Knee')).toBe('Lumbar Spine — Flexion');
    expect(storedRowName('Flexion', 'Lumbar Spine', '')).toBe('Lumbar Spine — Flexion');
  });

  it('never prefixes twice, trims, and keeps an empty name empty', () => {
    expect(storedRowName('Lumbar Spine — Flexion', 'Lumbar Spine', 'Knee')).toBe('Lumbar Spine — Flexion');
    expect(storedRowName('  Flexion  ', 'Hip', 'Knee')).toBe('Hip — Flexion');
    expect(storedRowName('   ', 'Hip', 'Knee')).toBe('');
  });

  it('round-trips with splitRegionPrefix', () => {
    const stored = storedRowName('Extension', 'Cervical Spine', 'Shoulder');
    expect(splitRegionPrefix(stored)).toEqual({ display: 'Extension', region: 'Cervical Spine' });
  });
});
