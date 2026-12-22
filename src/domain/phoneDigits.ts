/**
 * The last 10 digits of a phone number: the part that identifies a person whatever country code or
 * punctuation came with it ("+91 98765 43210" and "09876543210" both end in 9876543210). The one place
 * numbers are compared, so patients, appointments and look-alike checks never disagree about a match.
 */
import { splitPhone } from './countryCodes';

/**
 * The part of a number that identifies a person within the clinic's country: the digits without the country code or a
 * leading trunk 0 ("+971 50 123 4567" and "050 123 4567" both give 501234567 for a +971 clinic). Prefer this to
 * `lastTenDigits` wherever the clinic is at hand: the last 10 digits are wrong for countries whose numbers are not 10 long.
 */
export function phoneKey(value: string | null | undefined, countryCode?: string): string {
  return splitPhone(value ?? '', countryCode).national.replace(/\D/g, '');
}

export const lastTenDigits = (value: string | null | undefined): string => (value ?? '').replace(/\D/g, '').slice(-10);
