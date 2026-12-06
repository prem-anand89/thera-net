import { describe, expect, it } from 'vitest';
import { canUseStructuredAddress, formatClinicAddress, parseClinicAddress } from './clinicAddress';

describe('clinicAddress', () => {
  it('formats full structured address into two deterministic lines', () => {
    expect(
      formatClinicAddress({
        street: 'Vidyal Commercial Space, Perundurai Road',
        city: 'Erode',
        state: 'Tamil Nadu',
        postalCode: '638001',
      })
    ).toBe('Vidyal Commercial Space, Perundurai Road\nErode, Tamil Nadu — 638001');
  });

  it('omits empty parts without stray commas or dashes', () => {
    expect(formatClinicAddress({ street: '1 Main Road', city: 'Bengaluru', state: '', postalCode: '' })).toBe(
      '1 Main Road\nBengaluru'
    );
    expect(formatClinicAddress({ street: '', city: 'Erode', state: 'Tamil Nadu', postalCode: '' })).toBe(
      'Erode, Tamil Nadu'
    );
    expect(formatClinicAddress({ street: '', city: '', state: '', postalCode: '' })).toBeNull();
  });

  it('round-trips a formatted 2-line address cleanly (India PIN and alphanumeric postal codes)', () => {
    const formatted = '12 MG Road\nBengaluru, Karnataka — 560001';
    const parsed = parseClinicAddress(formatted);
    expect(parsed.roundTrips).toBe(true);
    expect(canUseStructuredAddress(formatted)).toBe(true);
    expect(parsed.structured).toEqual({
      street: '12 MG Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560001',
    });
    expect(formatClinicAddress(parsed.structured)).toBe(formatted);

    const uk = '10 Downing Street\nLondon, Greater London — SW1A 1AA';
    expect(canUseStructuredAddress(uk)).toBe(true);
    expect(parseClinicAddress(uk).structured.postalCode).toBe('SW1A 1AA');
  });

  it('rejects 3+ line custom addresses from structured mode so lines are never dropped', () => {
    const custom = '2nd Floor, Vidyal Complex\nPerundurai Road\nErode, TN 638001';
    const parsed = parseClinicAddress(custom);
    expect(parsed.roundTrips).toBe(false);
    expect(canUseStructuredAddress(custom)).toBe(false);
  });

  it('does not misparse "Erode - Tamil Nadu" as a postal code and keeps it in free text', () => {
    const raw = 'Vidyal Commercial Space\nErode - Tamil Nadu';
    const parsed = parseClinicAddress(raw);
    expect(parsed.structured.postalCode).toBe('');
    expect(parsed.roundTrips).toBe(false);
    expect(canUseStructuredAddress(raw)).toBe(false);
  });

  it('keeps non-canonical punctuation in free text so untouched addresses are never rewritten', () => {
    const asciiDash = '12 MG Road\nBengaluru, Karnataka - 560001';
    expect(canUseStructuredAddress(asciiDash)).toBe(false);
  });

  it('allows structured mode for empty/null and single-line addresses that round-trip', () => {
    expect(canUseStructuredAddress(null)).toBe(true);
    expect(canUseStructuredAddress('')).toBe(true);
    expect(canUseStructuredAddress('1 Main Road')).toBe(true);
    expect(parseClinicAddress('1 Main Road').structured).toEqual({
      street: '1 Main Road',
      city: '',
      state: '',
      postalCode: '',
    });
  });
});
