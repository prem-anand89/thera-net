import { describe, expect, it } from 'vitest';
import { measureName, measureUnit, needsSide } from './sessionMeasureNames';

const name = (o: Partial<Parameters<typeof measureName>[0]>) =>
  measureName({ kind: 'rom', region: 'Knee', item: 'Flexion', side: 'R', listed: true, ...o });

describe('measureName', () => {
  it('names the joint, the movement and the side', () => {
    expect(name({})).toBe('Knee flexion (R)');
    expect(name({ region: 'Shoulder', item: 'External rotation', side: 'both' })).toBe('Shoulder external rotation (both)');
    expect(name({ region: 'Lumbar Spine', side: null })).toBe('Lumbar flexion');
  });
  it('does not add a second side to a movement that names its own', () => {
    expect(name({ region: 'Cervical Spine', item: 'Rotation (L)', side: 'R' })).toBe('Cervical rotation (L)');
  });
  it('names strength by muscle, adding the joint only when the muscle does not say it', () => {
    expect(name({ kind: 'strength', item: 'Quadriceps' })).toBe('Quadriceps strength (R)');
    expect(name({ kind: 'strength', region: 'Shoulder', item: 'Flexors' })).toBe('Shoulder flexors strength (R)');
    expect(name({ kind: 'strength', region: 'Wrist / Hand', item: 'Grip strength' })).toBe('Grip strength (R)');
  });
  it('tells the knee and ankle anterior drawer apart', () => {
    expect(name({ kind: 'special', item: 'Anterior drawer' })).toBe('Anterior drawer, knee (R)');
    expect(name({ kind: 'special', item: 'Anterior drawer', region: 'Ankle / Foot' })).toBe('Anterior drawer, ankle (R)');
  });
  it('takes a typed item as written', () => {
    expect(name({ item: ' Big toe extension ', listed: false })).toBe('Big toe extension (R)');
    expect(name({ item: '  ' })).toBe('');
  });
});

describe('needsSide and measureUnit', () => {
  it('asks for a side on limbs, not on the spine or face', () => {
    expect(needsSide('rom', 'Knee')).toBe(true);
    expect(needsSide('rom', 'Lumbar Spine')).toBe(false);
    expect(needsSide('tone', '')).toBe(true);
    expect(needsSide('balance', '')).toBe(false);
  });
  it('uses degrees, except prone hang (cm) and the jaw (left open)', () => {
    expect(measureUnit('rom', 'Knee', 'Flexion')).toBe('°');
    expect(measureUnit('rom', 'Knee', 'Prone hang (heel height)')).toBe('cm');
    expect(measureUnit('rom', 'Head / Face', 'Protrusion')).toBe('');
    expect(measureUnit('strength', 'Knee', 'Quadriceps')).toBe('/5');
  });
});
