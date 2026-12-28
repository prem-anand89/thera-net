/** What the owner wrote in the admin panel, sent as TheraNet. Pure, so the app's tests can read it. */
import { emailShell, escapeHtml } from './staffEmails.ts';
import { oneLine, type SupportEmail } from './supportEmails.ts';

/** One row of `claim_owner_messages`. */
export interface OwnerMessageRow {
  message_id: string;
  /** Null for a login without a clinic. */
  clinic_name: string | null;
  to_email: string;
  to_name: string | null;
  subject: string;
  body: string;
  attempt: number;
}

/** A blank line starts a paragraph, and a web address can be pressed. Everything else stays as typed. */
const toHtml = (body: string) =>
  body
    .split(/\n\s*\n/)
    .map((para) => {
      const line = escapeHtml(para.trim())
        .replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, (url) => `<a href="${url}" style="color:#2c5f63;word-break:break-all;">${url}</a>`)
        .replace(/\n/g, '<br />');
      return `<p style="margin:0 0 14px;">${line}</p>`;
    })
    .join('\n    ');

export function ownerMessageEmail(r: OwnerMessageRow, supportEmail: string): SupportEmail {
  const subject = oneLine(r.subject);
  const body = r.body.replace(/\r\n?/g, '\n').trim();
  const why = r.clinic_name ? `You're receiving this because you are an admin of ${escapeHtml(oneLine(r.clinic_name))} on TheraNet.` : "You're receiving this because you have a TheraNet login.";
  return {
    to: { email: r.to_email, ...(r.to_name ? { name: oneLine(r.to_name) } : {}) },
    replyTo: { email: supportEmail, name: 'TheraNet' },
    subject,
    html: emailShell({ preview: oneLine(body).slice(0, 120), title: subject, body: toHtml(body), footer: why }),
    text: body,
  };
}
