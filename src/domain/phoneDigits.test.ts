import { describe, expect, it } from 'vitest';
import { lastTenDigits, phoneKey } from './phoneDigits';

describe('lastTenDigits', () => {
  it('ignores the country code, spaces, dashes and a leading trunk 0', () => {
    for (const phone of ['+91 98765 43210', '098765-43210', '0091 9876543210', '9876543210']) {
      expect(lastTenDigits(phone)).toBe('9876543210');
    }
  });

  it('keeps short numbers whole and treats empty values as empty', () => {
    expect(lastTenDigits('12345')).toBe('12345');
    expect(lastTenDigits(null)).toBe('');
    expect(lastTenDigits(undefined)).toBe('');
  });
});

describe('phoneKey', () => {
  it('ignores the country code and a leading trunk 0, for a clinic whose numbers are not 10 digits long', () => {
    expect(phoneKey('+971 50 123 4567', '+971')).toBe('501234567');
    expect(phoneKey('050 123 4567', '+971')).toBe('501234567');
    expect(phoneKey('501234567', '+971')).toBe('501234567');
  });
  it('matches the Indian forms the same way', () => {
    expect(phoneKey('+91 98765 43210', '+91')).toBe('9876543210');
    expect(phoneKey('09876543210', '+91')).toBe('9876543210');
    expect(phoneKey('919876543210', '+91')).toBe('9876543210');
  });
  it('is empty for nothing', () => {
    expect(phoneKey(null, '+91')).toBe('');
  });
});
