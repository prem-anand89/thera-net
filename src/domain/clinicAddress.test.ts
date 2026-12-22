import { describe, expect, it } from 'vitest';
import { bestEffortClinicAddress, formatClinicAddress, parseClinicAddress } from './clinicAddress';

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
    expect(parsed.structured).toEqual({
      street: '12 MG Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560001',
    });
    expect(formatClinicAddress(parsed.structured)).toBe(formatted);

    const uk = '10 Downing Street\nLondon, Greater London — SW1A 1AA';
    expect(parseClinicAddress(uk).roundTrips).toBe(true);
    expect(parseClinicAddress(uk).structured.postalCode).toBe('SW1A 1AA');
  });

  it('marks 3+ line custom addresses as non-round-tripping and splits them with bestEffortClinicAddress (S3)', () => {
    const custom = '2nd Floor, Vidyal Complex\nPerundurai Road\nErode, TN 638001';
    expect(parseClinicAddress(custom).roundTrips).toBe(false);
    expect(bestEffortClinicAddress(custom)).toEqual({
      structured: {
        street: '2nd Floor, Vidyal Complex, Perundurai Road',
        city: 'Erode',
        state: 'TN',
        postalCode: '638001',
      },
      moved: true,
    });
  });

  it('does not misparse "Erode - Tamil Nadu" as a postal code', () => {
    const raw = 'Vidyal Commercial Space\nErode - Tamil Nadu';
    const parsed = parseClinicAddress(raw);
    expect(parsed.structured.postalCode).toBe('');
    expect(parsed.roundTrips).toBe(false);
    expect(bestEffortClinicAddress(raw)).toEqual({
      structured: {
        street: 'Vidyal Commercial Space',
        city: 'Erode - Tamil Nadu',
        state: '',
        postalCode: '',
      },
      moved: true,
    });
  });

  it('splits non-canonical ASCII dash 2-line addresses with moved=true (S3)', () => {
    const asciiDash = '12 MG Road\nBengaluru, Karnataka - 560001';
    expect(parseClinicAddress(asciiDash).roundTrips).toBe(false);
    expect(bestEffortClinicAddress(asciiDash)).toEqual({
      structured: {
        street: '12 MG Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001',
      },
      moved: true,
    });
  });

  it('keeps empty/null and single-line addresses in Street with moved=false', () => {
    expect(bestEffortClinicAddress(null)).toEqual({
      structured: { street: '', city: '', state: '', postalCode: '' },
      moved: false,
    });
    expect(bestEffortClinicAddress('1 Main Road')).toEqual({
      structured: { street: '1 Main Road', city: '', state: '', postalCode: '' },
      moved: false,
    });
  });
});
