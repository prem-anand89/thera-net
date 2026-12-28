/** To the main contact of a clinic that was never used, 30 days before TheraNet may delete it. Pure, so the app's tests can read it. */
import { emailShell, escapeHtml } from './staffEmails.ts';
import { oneLine, type SupportEmail } from './supportEmails.ts';

/** One row of `claim_empty_warnings`. */
export interface EmptyWarningRow {
  clinic_id: string;
  clinic_name: string;
  contact_name: string | null;
  contact_email: string;
  /** YYYY-MM-DD */
  joined_on: string;
  delete_from: string;
  attempt: number;
}

const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export function emptyWarningEmail(r: EmptyWarningRow, supportEmail: string, appOrigin: string): SupportEmail {
  const clinic = oneLine(r.clinic_name);
  const until = day(r.delete_from);
  const title = 'Do you still want your clinic on TheraNet?';
  const hello = `${r.contact_name ? `Hi ${oneLine(r.contact_name)},` : 'Hello,'} you set up ${clinic} on TheraNet on ${day(r.joined_on)}, and no patient or visit has been added since.`;
  const keep = `To keep it, add your first patient or reply to this email before ${until}. We are happy to help you get started.`;
  const else_ = `If we do not hear from you, we may delete the clinic after that day, with its services, staff list and settings. Your login stays, and you can set up a clinic again at any time.`;
  const url = appOrigin.replace(/\/+$/, '');
  const p = (text: string) => `<p style="margin:0 0 14px;">${escapeHtml(text)}</p>`;
  return {
    to: { email: r.contact_email, ...(r.contact_name ? { name: oneLine(r.contact_name) } : {}) },
    replyTo: { email: supportEmail, name: 'TheraNet' },
    subject: `Keep ${clinic} on TheraNet?`,
    html: emailShell({ preview: `Please answer before ${until}.`, title, body: [hello, keep, else_].map(p).join('\n    '), button: { label: 'Open TheraNet', url }, footer: `You're receiving this because you are an admin of ${escapeHtml(clinic)} on TheraNet.` }),
    text: [title, hello, keep, else_, `Open TheraNet: ${url}`].join('\n\n'),
  };
}
