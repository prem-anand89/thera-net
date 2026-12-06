/**
 * Pure parse/format helpers for structured clinic addresses stored in the
 * single `clinics.address` text column (no DB schema migration required).
 *
 * Output format:
 *   Line 1: Street / Building
 *   Line 2: City, State — PIN
 *
 * Structured fields are only used when `formatClinicAddress(parseClinicAddress(raw).structured) === raw`
 * (or the saved address is empty), so untouched or custom addresses are never rewritten or truncated.
 */

export interface StructuredClinicAddress {
  street: string;
  city: string;
  state: string;
  postalCode: string;
}

export interface ParsedClinicAddress {
  structured: StructuredClinicAddress;
  /** True only when empty or formatting the parsed parts reproduces `raw` byte-for-byte. */
  roundTrips: boolean;
}

/**
 * Postal codes must be 3–10 characters, contain at least one digit, and consist
 * of letters/digits with at most one space (e.g. `638001`, `SW1A 1AA`, `K1A 0B1`).
 * Rejects region names like `Tamil Nadu` so `Erode - Tamil Nadu` is never misparsed.
 */
const POSTAL_CODE_PATTERN = /^(?=.*\d)[A-Za-z0-9]+(?: [A-Za-z0-9]+)?$/;

export function isLikelyPostalCode(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length >= 3 && trimmed.length <= 10 && POSTAL_CODE_PATTERN.test(trimmed);
}

export function formatClinicAddress(addr: StructuredClinicAddress): string | null {
  const street = addr.street.trim();
  const city = addr.city.trim();
  const state = addr.state.trim();
  const postalCode = addr.postalCode.trim();

  const cityState = [city, state].filter(Boolean).join(', ');
  const line2 = cityState && postalCode ? `${cityState} — ${postalCode}` : cityState || postalCode;

  const lines = [street, line2].filter(Boolean);
  return lines.length > 0 ? lines.join('\n') : null;
}

export function parseClinicAddress(raw: string | null | undefined): ParsedClinicAddress {
  const empty: StructuredClinicAddress = { street: '', city: '', state: '', postalCode: '' };
  if (raw == null || raw === '') {
    return { structured: empty, roundTrips: true };
  }
  if (!raw.trim()) {
    return { structured: empty, roundTrips: false };
  }

  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0 || lines.length > 2) {
    return { structured: empty, roundTrips: false };
  }

  if (lines.length === 1) {
    const structured: StructuredClinicAddress = { street: lines[0], city: '', state: '', postalCode: '' };
    return {
      structured,
      roundTrips: formatClinicAddress(structured) === raw,
    };
  }

  // 2 lines: Line 1 = street, Line 2 = "City, State — PIN" (or subset)
  const street = lines[0];
  let rest = lines[1];
  let postalCode = '';

  const dashMatch = rest.match(/^(.*?)\s+[—–-]\s+(.+)$/);
  if (dashMatch) {
    if (isLikelyPostalCode(dashMatch[2])) {
      rest = dashMatch[1].trim();
      postalCode = dashMatch[2].trim();
    } else {
      return { structured: empty, roundTrips: false };
    }
  }

  const parts = rest
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  let city = '';
  let state = '';
  if (parts.length >= 2) {
    city = parts[0];
    state = parts.slice(1).join(', ');
  } else if (parts.length === 1) {
    if (isLikelyPostalCode(parts[0]) && !postalCode) {
      postalCode = parts[0];
    } else {
      city = parts[0];
    }
  }

  const structured: StructuredClinicAddress = { street, city, state, postalCode };
  return {
    structured,
    roundTrips: formatClinicAddress(structured) === raw,
  };
}

export function canUseStructuredAddress(raw: string | null | undefined): boolean {
  return parseClinicAddress(raw).roundTrips;
}
