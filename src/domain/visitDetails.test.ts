import { describe, expect, it } from 'vitest';
import { knownConditions, missingVisitDetails, visitsBefore } from './visitDetails';

describe('missingVisitDetails', () => {
  it('names what is missing; blank text counts as missing, a typed treatment does not', () => {
    expect(missingVisitDetails({ condition: ' ', treatmentNames: [], treatmentNotes: null })).toBe('both');
    expect(missingVisitDetails({ condition: null, treatmentNames: ['MFR'], treatmentNotes: null })).toBe('condition');
    expect(missingVisitDetails({ condition: 'Knee pain', treatmentNames: [], treatmentNotes: '' })).toBe('treatment');
    expect(missingVisitDetails({ condition: 'Knee pain', treatmentNames: [], treatmentNotes: 'FM' })).toBeNull();
  });
});

it('knownConditions keeps each name once, in the calmer spelling', () => {
  expect(knownConditions(['KNEE PAIN', null, 'Knee pain ', 'Neck pain', ''])).toEqual(['Knee pain', 'Neck pain']);
});

it('visitsBefore leaves out this visit, later ones and deleted ones, newest first', () => {
  const v = (id: string, visitDate: string, deleted = false) => ({ id, visitDate, deleted });
  const all = [v('a', '2026-12-01'), v('b', '2026-12-10'), v('c', '2026-12-05', true), v('d', '2026-12-12'), v('e', '2026-12-10')];
  expect(visitsBefore(all[1], all).map((x) => x.id)).toEqual(['a']);
  expect(visitsBefore(all[3], all).map((x) => x.id)).toEqual(['b', 'e', 'a']);
});
