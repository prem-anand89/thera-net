/**
 * The emails the app sends to clinic staff, in one look (the same card as the Supabase Auth emails, which are pasted into
 * the Supabase dashboard). Pure, and with no imports on purpose: the app's TypeScript check also reads it through its tests.
 */

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');

/** Pads the inbox preview so it stops after `preview` instead of running on into the body (which can name a patient). */
const PREVIEW_PAD = '&#847;&zwnj;&nbsp;'.repeat(90);

/**
 * The logo at the top of every email. A PNG, because Gmail and Outlook do not show SVG, on white so that a dark mail app
 * cannot hide the name. Where pictures are off, the name shows instead. Mail apps keep a copy by address: a changed
 * picture needs a new file name.
 */
const LOGO_URL = 'https://thera-net-three.vercel.app/logo-email-card.png';

/** The card every staff email sits in. `body` and `footer` are HTML: escape what goes in them. */
export function emailShell(input: { preview: string; title: string; body: string; button?: { label: string; url: string }; footer: string }): string {
  const button = input.button
    ? `<p style="margin:24px 0 0;"><a href="${escapeHtml(input.button.url)}" style="display:inline-block;background-color:#2c5f63;color:#ffffff;text-decoration:none;font-size:16px;font-weight:600;padding:12px 22px;border-radius:8px;">${escapeHtml(input.button.label)}</a></p>`
    : '';
  return `<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(input.preview)}${PREVIEW_PAD}</div>
<div style="background-color:#f5f5f4;padding:24px 12px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="max-width:480px;margin:0 auto;background-color:#ffffff;border:1px solid #e2e2df;border-radius:12px;padding:28px 24px;font-size:16px;line-height:1.5;color:#262626;">
    <p style="margin:0 0 20px;font-size:18px;font-weight:700;color:#2c5f63;"><img src="${LOGO_URL}" alt="TheraNet" width="148" height="28" style="display:block;border:0;" /></p>
    <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:#262626;">${escapeHtml(input.title)}</h1>
    ${input.body}
    ${button}
  </div>
  <p style="max-width:480px;margin:16px auto 0;font-size:12px;line-height:1.5;color:#777777;text-align:center;">${input.footer}</p>
</div>`;
}

// ---------- added to a clinic ----------

/**
 * No password yet (invited earlier, never finished): a "sign in" email is no use to them, they need a link that lets
 * them choose one.
 */
export function needsPasswordLink(
  user: { last_sign_in_at?: string | null; user_metadata?: Record<string, unknown> | null } | null | undefined
): boolean {
  return !user?.last_sign_in_at || user.user_metadata?.require_password_setup === true;
}

/**
 * To someone who already has a TheraNet account and was just added to another clinic. `appOrigin` is the app's address.
 * The link opens the app, never /reset-password: that page needs an emailed token.
 */
export function relinkEmail(input: { clinicName: string; inviterName: string; appOrigin: string }) {
  const url = `${input.appOrigin.replace(/\/+$/, '')}/workspace`;
  const clinic = escapeHtml(input.clinicName);
  return {
    subject: `You've been added to ${input.clinicName}`,
    html: emailShell({
      preview: `Sign in to TheraNet to open ${input.clinicName}.`,
      title: `You've been added to ${input.clinicName}`,
      body: `<p style="margin:0;"><strong>${escapeHtml(input.inviterName)}</strong> added your TheraNet account to <strong>${clinic}</strong>. Sign in with the email and password (or Google account) you already use.</p>`,
      button: { label: 'Open TheraNet', url },
      footer: `You're receiving this because you were added to a clinic on TheraNet. Need help? support@theranet.in`,
    }),
    text: `You've been added to ${input.clinicName}\n\n${input.inviterName} added your TheraNet account.\n\nSign in with the email and password (or Google account) you already use: ${url}`,
  };
}

// ---------- a new or moved appointment ----------

/** To the therapist. The patient's name is in the email only: a subject shows on a locked phone. */
export function appointmentEmail(input: {
  /** From `emailWording`. */
  subject: string;
  heading: string;
  patientName: string;
  /** Already written in the clinic's own zone. */
  when: string;
  durationMinutes: number;
  clinicName: string;
}) {
  const row = (label: string, value: string) =>
    `<tr><td style="padding:6px 16px 6px 0;color:#666666;white-space:nowrap;vertical-align:top;">${label}</td><td style="padding:6px 0;"><strong>${escapeHtml(value)}</strong></td></tr>`;
  const length = `${input.durationMinutes} minutes`;
  return {
    subject: `${input.subject}: ${input.when}`,
    html: emailShell({
      preview: `${input.when} · ${input.clinicName}`,
      title: input.heading,
      body: `<table role="presentation" style="border-collapse:collapse;font-size:16px;">${row('Patient', input.patientName)}${row('When', input.when)}${row('Length', length)}</table>
    <p style="margin:16px 0 0;font-size:13px;color:#666666;">Open the attached file to add it to your calendar.</p>`,
      footer: `${escapeHtml(input.clinicName)} · via TheraNet`,
    }),
    text: `${input.heading}\n\nPatient: ${input.patientName}\nWhen: ${input.when}\nLength: ${length}\n\n${input.clinicName} · via TheraNet`,
  };
}
