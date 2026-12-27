import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { appointmentEmail, needsPasswordLink, relinkEmail } from '../../supabase/functions/_shared/staffEmails';

describe('relinkEmail', () => {
  const mail = relinkEmail({ clinicName: 'Bone & <b>Joint</b>', inviterName: 'Dr. A', appOrigin: 'https://app.example/' });

  it('opens the app to sign in, not the reset page, which needs an emailed token', () => {
    for (const body of [mail.html, mail.text]) {
      expect(body).toContain('https://app.example/workspace');
      expect(body).not.toContain('reset-password');
    }
  });

  it('shows the logo as a PNG that exists, with the name where pictures are off', () => {
    const file = mail.html.match(/<img src="https:\/\/[^/]+\/([\w-]+\.png)" alt="TheraNet"/)?.[1];
    expect(existsSync(`public/${file}`)).toBe(true);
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

describe('appointmentEmail', () => {
  const mail = appointmentEmail({
    subject: 'New appointment', heading: 'New appointment confirmed', patientName: 'Asha <Rao>', when: 'Wed, 21 Oct, 10:00 am', durationMinutes: 45, clinicName: 'Physio Clinic',
  });

  it('keeps the patient out of the subject and the inbox preview, which show on a locked phone', () => {
    expect(mail.subject).toBe('New appointment: Wed, 21 Oct, 10:00 am');
    const preview = mail.html.slice(0, mail.html.indexOf('</div>'));
    expect(preview).toContain('Wed, 21 Oct, 10:00 am');
    expect(preview).not.toContain('Asha');
  });

  it('names the patient, time and length inside, escaped', () => {
    expect(mail.html).toContain('Asha &lt;Rao&gt;');
    expect(mail.html).not.toContain('<Rao>');
    expect(mail.text).toContain('Patient: Asha <Rao>');
    expect(mail.text).toContain('Length: 45 minutes');
  });
});
