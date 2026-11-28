import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from './catalogs';
import { makePinId, pinnedMeasures } from './pins';

describe('pinnedMeasures', () => {
  it('names pins and shows today\'s values, R before L, painful marked', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    p.objective = {
      rom: [
        { movement: 'Knee flexion', side: 'L', active: 135, unit: 'deg' },
        { movement: 'Knee flexion', side: 'R', active: 110, painful: true, unit: 'deg' },
      ],
      strength: [
        { muscle: 'Quadriceps', side: 'R', peak: 198, unit: 'N', region: 'Knee' },
        { muscle: 'Quadriceps', side: 'L', peak: 268, unit: 'N', region: 'Knee' },
      ],
      functionalScreen: [{ name: 'Single-leg squat', value: 'Poor' }],
    };
    p.pinnedFindingIds = [
      makePinId('rom', 'Knee', 'Knee flexion'),
      makePinId('mmt', 'Knee', 'Quadriceps'),
      makePinId('func', 'Knee', 'Single-leg squat'),
    ];
    expect(pinnedMeasures(p).map(({ name, value }) => `${name}: ${value}`)).toEqual([
      'Knee flexion: R 110°* · L 135°',
      'Quadriceps: R 198 N · L 268 N',
      'Single-leg squat: Poor',
    ]);
    expect(pinnedMeasures(p)[0].region).toBe('Knee');
  });

  it('keeps a pin whose finding was removed, named from its id, with no value', () => {
    const p = emptyPayloadV14();
    p.pinnedFindingIds = ['rom:knee:knee-flexion'];
    expect(pinnedMeasures(p)).toEqual([{ id: 'rom:knee:knee-flexion', kind: 'rom', name: 'Knee flexion', value: '' }]);
  });
  it('a row taken under another region is pinned by its plain name', () => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    p.objective = {
      rom: [
        { region: 'Knee', movement: 'Flexion', side: 'R', active: 110, unit: 'deg' },
        { region: 'Lumbar Spine', movement: 'Lumbar Spine — Flexion', active: 40, unit: 'cm' },
      ],
    };
    p.pinnedFindingIds = [makePinId('rom', 'Lumbar Spine', 'Flexion'), makePinId('rom', 'Knee', 'Flexion')];
    const pins = pinnedMeasures(p);
    expect(pins.map(({ name, value, region }) => `${region}: ${name}: ${value}`)).toEqual([
      'Lumbar Spine: Flexion: 40 cm',
      'Knee: Flexion: R 110°',
    ]);
  });
});
