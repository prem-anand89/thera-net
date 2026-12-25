import { describe, expect, it } from 'vitest';
import { needsPasswordLink, relinkEmail } from '../../supabase/functions/_shared/relinkEmail';

describe('relinkEmail', () => {
  const mail = relinkEmail({ clinicName: 'Bone & <b>Joint</b>', inviterName: 'Dr. A', appOrigin: 'https://app.example/' });

  it('opens the app to sign in, not the reset page, which needs an emailed token', () => {
    for (const body of [mail.html, mail.text]) {
      expect(body).toContain('https://app.example/workspace');
      expect(body).not.toContain('reset-password');
    }
  });

  it('escapes the clinic name in the HTML', () => {
    expect(mail.html).toContain('Bone &amp; &lt;b&gt;Joint&lt;/b&gt;');
    expect(mail.html).not.toContain('<b>Joint</b>');
  });
});

describe('needsPasswordLink', () => {
  it('only someone who has signed in and finished setup can simply sign in', () => {
    expect(needsPasswordLink({ last_sign_in_at: null })).toBe(true);
    expect(needsPasswordLink({ last_sign_in_at: '2026-12-01', user_metadata: { require_password_setup: true } })).toBe(true);
    expect(needsPasswordLink(null)).toBe(true);
    expect(needsPasswordLink({ last_sign_in_at: '2026-12-01', user_metadata: {} })).toBe(false);
  });
});
