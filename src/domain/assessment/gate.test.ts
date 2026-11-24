import { describe, expect, it } from 'vitest';
import { assessmentAvailableForClinic } from './gate';

describe('assessmentAvailableForClinic', () => {
  it('enables the v1.4 Assessment editor for the two pilot clinics only', () => {
    expect(assessmentAvailableForClinic({ name: 'Beyond Mechanics' })).toBe(true);
    expect(assessmentAvailableForClinic({ name: '  beyond mechanics  ' })).toBe(true);
    expect(assessmentAvailableForClinic({ name: 'Physio Clinic' })).toBe(true);
    expect(assessmentAvailableForClinic({ name: 'physio clinic' })).toBe(true);
    expect(assessmentAvailableForClinic({ name: 'Sunrise Physio' })).toBe(false);
    expect(assessmentAvailableForClinic({ name: '' })).toBe(false);
    expect(assessmentAvailableForClinic(null)).toBe(false);
    expect(assessmentAvailableForClinic(undefined)).toBe(false);
  });
});
