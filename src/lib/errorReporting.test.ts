import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportError, scrubText, sanitizeUrl } from './errorReporting';

const invoke = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({ auth: { getSession: async () => ({ data: { session: {} } }) }, functions: { invoke } }),
}));

describe('sanitizeUrl', () => {
  it('hides feedback, patient-page and booking tokens', () => {
    expect(sanitizeUrl('/f/abc123secret')).toBe('/f/[token]');
    expect(sanitizeUrl('/p/tok_9XyZ')).toBe('/p/[token]');
    expect(sanitizeUrl('/book/sunrise-physio')).toBe('/book/[clinic]');
  });
  it('replaces ids and drops the query and hash', () => {
    expect(sanitizeUrl('/patients/3f2b8c1e-1111-4222-8333-444455556666/visits?x=1#top')).toBe('/patients/[id]/visits');
    expect(sanitizeUrl('/ledger?token=secret')).toBe('/ledger');
  });
});

describe('scrubText', () => {
  it('hides phone numbers however they are typed', () => {
    for (const phone of ['9876543210', '+91 98765 43210', '+91-98765-43210', '(987) 654-3210', '0065 9123 4567', '+65 91234567']) {
      expect(scrubText(`No match for ${phone} here`)).toBe('No match for [number] here');
    }
  });
  it('hides email addresses, ids, sign-in tokens and page tokens', () => {
    expect(scrubText('asha.k+1@mail.example.com not found')).toBe('[email] not found');
    expect(scrubText('row 3f2b8c1e-1111-4222-8333-444455556666 missing')).toBe('row [id] missing');
    expect(scrubText('bad jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.abc-DEF_123')).toBe('bad jwt [token]');
    expect(scrubText('at https://app.example.com/p/tok_9XyZ?x=1')).toBe('at https://app.example.com/p/[token]');
  });
  it('drops the data out of a dumped record, and what the database quotes back', () => {
    expect(scrubText('Failed to save {"name":"Asha","complaint":{"pain":7}} now')).toBe('Failed to save [data] now');
    expect(scrubText('Bad rows [{"name":"Asha"},{"name":"Ravi"}]')).toBe('Bad rows [data]');
    expect(scrubText('Failed {"name":"Asha","note":"cut off he')).toBe('Failed [data]');
    expect(scrubText('Key (name, phone)=(Asha Rao, 98765) already exists.')).toBe('Key (name, phone)=([value]) already exists.');
    expect(scrubText('invalid input syntax for type date: "Asha Rao"')).toBe('invalid input syntax for type date: "[value]"');
  });
  it('leaves an ordinary error and its stack readable', () => {
    const plain = "TypeError: Cannot read properties of undefined (reading 'count')\n    at Le (https://app.example.com/assets/index-B1x2y3.js:12:345678)";
    expect(scrubText(plain)).toBe(plain);
    expect(scrubText('duplicate key value violates unique constraint "visits_pkey"')).toBe('duplicate key value violates unique constraint "visits_pkey"');
    expect(scrubText('Timed out after 30000 ms on 2026-12-24')).toBe('Timed out after 30000 ms on 2026-12-24');
  });
});

describe('reportError', () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    invoke.mockClear();
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    'ResizeObserver loop completed with undelivered notifications.',
    'ResizeObserver loop limit exceeded',
  ])('does not report "%s", and a real error right after it still goes out', async (notice) => {
    reportError(notice, 'window.onerror');
    reportError(new Error(notice), 'window.onerror');
    reportError(new Error('A real fault'), 'window.onerror');
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(invoke).toHaveBeenCalledWith('brevo-mailer', { body: expect.objectContaining({ type: 'error', message: 'A real fault' }) });
  });

  it('still reports another error that only mentions ResizeObserver', async () => {
    reportError(new Error("can't access property offsetWidth in ResizeObserver loop"), 'window.onerror');
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
  });
});
