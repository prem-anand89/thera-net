import { describe, expect, it } from 'vitest';
import {
  JOINT_MOBILITY_BY_REGION,
  MUSCLE_LENGTH_BY_REGION,
  SPECIAL_TESTS_BY_REGION,
} from '@/features/patients/assessment/objectiveCatalogs';
import { orderByArea, splitByArea, splitExamItems } from './areaExamItems';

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

describe('splitExamItems — problem-aware filtering (C2)', () => {
  it('Headache only leads with upper-cervical & headache tests and moves TMJ / Masseter to more', () => {
    const sp = splitExamItems(SPECIAL_TESTS_BY_REGION['Head / Face'], {
      region: 'Head / Face',
      problems: ['Headache'],
    });
    expect(sp.first).toEqual(['Cervical Flexion–Rotation Test', 'Cranial Nerves (Screen)']);
    expect(sp.more).toContain('TMJ Click/Crepitus (Palpation)');

    const jm = splitExamItems(JOINT_MOBILITY_BY_REGION['Head / Face'], {
      region: 'Head / Face',
      problems: ['Headache'],
    });
    expect(jm.first).toEqual(['C0-C1 (Occiput)']);
    expect(jm.more).toEqual(['TMJ Bilateral']);

    const ml = splitExamItems(MUSCLE_LENGTH_BY_REGION['Head / Face'], {
      region: 'Head / Face',
      problems: ['Headache'],
    });
    expect(ml.first).toEqual(['Suboccipitals', 'Sternocleidomastoid']);
    expect(ml.more).toEqual(['Masseter', 'Temporalis']);
  });

  it('TMJ only leads with TMJ/Masseter; Headache + TMJ shows the union; Facial palsy leads with Cranial Nerves', () => {
    const tmj = splitExamItems(SPECIAL_TESTS_BY_REGION['Head / Face'], {
      region: 'Head / Face',
      problems: ['Jaw (TMJ)'],
    });
    expect(tmj.first).toEqual(['TMJ Click/Crepitus (Palpation)']);

    const both = splitExamItems(SPECIAL_TESTS_BY_REGION['Head / Face'], {
      region: 'Head / Face',
      problems: ['Headache', 'Jaw (TMJ)'],
    });
    expect(both.first).toEqual([
      'Cervical Flexion–Rotation Test',
      'Cranial Nerves (Screen)',
      'TMJ Click/Crepitus (Palpation)',
    ]);

    const palsy = splitExamItems(SPECIAL_TESTS_BY_REGION['Head / Face'], {
      region: 'Head / Face',
      problems: ['Facial palsy'],
    });
    expect(palsy.first).toEqual(['Cranial Nerves (Screen)']);
    expect(palsy.more).toContain('TMJ Click/Crepitus (Palpation)');
  });

  it('never hides a test that already has a recorded result even after its problem is un-picked', () => {
    const sp = splitExamItems(SPECIAL_TESTS_BY_REGION['Head / Face'], {
      region: 'Head / Face',
      problems: ['Headache'],
      recorded: ['TMJ Click/Crepitus (Palpation)'],
    });
    expect(sp.first).toContain('TMJ Click/Crepitus (Palpation)');
    expect(sp.more).not.toContain('TMJ Click/Crepitus (Palpation)');
  });
});
