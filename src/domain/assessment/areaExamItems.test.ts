import { describe, expect, it } from 'vitest';
import { SPECIAL_TESTS_BY_REGION } from '@/features/patients/assessment/objectiveCatalogs';
import { orderByArea, splitByArea } from './areaExamItems';

describe('splitByArea', () => {
  it('ankle complaint: ankle tests first, Windlass under More; foot complaint the other way round', () => {
    const tests = SPECIAL_TESTS_BY_REGION['Ankle / Foot'];
    expect(splitByArea(tests, 'Ankle / Foot', ['ankle'])).toEqual({
      first: ['Anterior drawer', 'Talar tilt', 'Thompson test'],
      more: ['Windlass test'],
    });
    expect(splitByArea(tests, 'Ankle / Foot', ['heel']).first).toEqual(['Windlass test']);
  });
  it('SIJ: the five provocation tests and FABER, no cluster row; hip tests under More', () => {
    const { first, more } = splitByArea(SPECIAL_TESTS_BY_REGION.Hip, 'Hip', ['sij']);
    expect(first).toEqual(['FABER', 'SIJ distraction', 'Thigh thrust', 'SIJ compression', 'Sacral thrust', "Gaenslen's"]);
    expect(more).toEqual(['Scour test', 'FADIR', 'Trendelenburg']);
    expect(SPECIAL_TESTS_BY_REGION.Hip).not.toContain('SIJ provocation cluster');
  });
  it('scapula: SAT and SRT first', () => {
    expect(splitByArea(SPECIAL_TESTS_BY_REGION.Shoulder, 'Shoulder', ['scapula']).first).toEqual([
      'Scapular Assistance (SAT)',
      'Scapular Retraction (SRT)',
    ]);
  });
  it('both areas of a region, a region with no chosen area, or no areas: everything first', () => {
    const tests = SPECIAL_TESTS_BY_REGION['Ankle / Foot'];
    expect(splitByArea(tests, 'Ankle / Foot', ['ankle', 'foot']).more).toEqual([]);
    expect(splitByArea(tests, 'Ankle / Foot', ['knee']).more).toEqual([]);
    expect(splitByArea(tests, 'Ankle / Foot', undefined).more).toEqual([]);
    expect(splitByArea(SPECIAL_TESTS_BY_REGION.Knee, 'Knee', ['knee']).more).toEqual([]);
  });
});

describe('orderByArea', () => {
  it('puts the area\'s items first, keeps the rest', () => {
    expect(orderByArea(['Talocrural', 'Subtalar', 'Midtarsal'], 'Ankle / Foot', ['heel'])).toEqual([
      'Midtarsal',
      'Talocrural',
      'Subtalar',
    ]);
    expect(orderByArea(['Talocrural', 'Midtarsal'], 'Ankle / Foot', undefined)).toEqual(['Talocrural', 'Midtarsal']);
  });
});
