import { describe, expect, it } from 'vitest';
import { hrAvailableForClinic } from './hrAccess';

describe('hrAvailableForClinic', () => {
  it('allows only the testing clinics, ignoring case and spaces', () => {
    expect(hrAvailableForClinic({ name: 'Beyond Mechanics' })).toBe(true);
    expect(hrAvailableForClinic({ name: ' physio CLINIC ' })).toBe(true);
    expect(hrAvailableForClinic({ name: 'BM Physio' })).toBe(false);
    expect(hrAvailableForClinic({ name: 'Apex Physio' })).toBe(false);
    expect(hrAvailableForClinic(null)).toBe(false);
  });
});
