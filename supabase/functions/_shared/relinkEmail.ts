/** The email to someone who already has a TheraNet account and was just added to another clinic. Pure. */

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * No password yet (invited earlier, never finished): a "sign in" email is no use to them, they need a link that lets
 * them choose one.
 */
export function needsPasswordLink(
  user: { last_sign_in_at?: string | null; user_metadata?: Record<string, unknown> | null } | null | undefined
): boolean {
  return !user?.last_sign_in_at || user.user_metadata?.require_password_setup === true;
}

/** `appOrigin` is the app's address. The link opens the app, never /reset-password: that page needs an emailed token. */
export function relinkEmail(input: { clinicName: string; inviterName: string; appOrigin: string }) {
  const url = `${input.appOrigin.replace(/\/+$/, '')}/workspace`;
  const clinic = escapeHtml(input.clinicName);
  const inviter = escapeHtml(input.inviterName);
  const href = escapeHtml(url);
  return {
    subject: `You've been added to ${input.clinicName}`,
    html: `
          <h2>You've been added to ${clinic}</h2>
          <p><strong>${inviter}</strong> added your TheraNet account to <strong>${clinic}</strong>.</p>
          <p>Sign in with the email and password (or Google account) you already use: <a href="${href}">${href}</a></p>
          <p style="color: #666; font-size: 12px; margin-top: 20px;">You're receiving this because you were added to a clinic on TheraNet.</p>
        `,
    text: `You've been added to ${input.clinicName}\n\n${input.inviterName} added your TheraNet account.\n\nSign in with the email and password (or Google account) you already use: ${url}`,
  };
}
