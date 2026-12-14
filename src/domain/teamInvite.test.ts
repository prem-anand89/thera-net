import { describe, expect, it } from 'vitest';
import { buildInviteWhatsAppUrl } from './teamInvite';

const base = { name: ' Asha Rao ', phone: '98765 43210', email: 'a@x.com', clinicName: 'Cure', countryCode: '+91' };
describe('buildInviteWhatsAppUrl', () => {
  it('uses first name, email and clinic country code', () => {
    const u = buildInviteWhatsAppUrl(base);
    expect(u.startsWith('https://wa.me/919876543210?text=')).toBe(true);
    const text = decodeURIComponent(u.split('text=')[1]);
    expect(text).toContain('Hi Asha,');
    expect(text).toContain('a@x.com');
  });
  it('is empty without a phone', () => {
    expect(buildInviteWhatsAppUrl({ ...base, phone: '' })).toBe('');
  });
});
