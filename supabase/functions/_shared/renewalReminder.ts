/** The reminder before a paid plan ends. The amount is the payment page's own (`plan_renewal_payment`). Pure, so the app's tests can read it. */
import { paymentPageUrl, type RenewalRow } from './paymentEmail.ts';
import { emailShell, escapeHtml } from './staffEmails.ts';
import { oneLine, PLAN_NAMES, rowsHtml, rowsText, type Row, type SupportEmail } from './supportEmails.ts';

/** One row of `claim_renewal_reminders`. */
export interface ReminderRow {
  reminder_id: string;
  admin_name: string | null;
  admin_email: string;
  /** 0: it ends today. */
  days_left: number;
  /** On the yearly launch price. */
  launch: boolean;
  /** The clinic's own renewal link. */
  link: string;
  page: RenewalRow;
  attempt: number;
}

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export function reminderEmail(r: ReminderRow, supportEmail: string, appOrigin: string): SupportEmail {
  const { page } = r;
  const plan = `TheraNet ${PLAN_NAMES[page.tier] ?? page.tier}`;
  const clinic = oneLine(page.clinic);
  const until = day(page.until);
  const when = r.days_left <= 0 ? 'today' : r.days_left === 1 ? 'tomorrow' : `in ${r.days_left} days`;
  const pays = page.state === 'pay';
  const url = paymentPageUrl(appOrigin, r.link);
  const title = `Your plan ends ${when}`;
  const hello = `${r.admin_name ? `Hi ${oneLine(r.admin_name)},` : 'Hello,'} ${plan} for ${clinic} is paid until ${until}.`;
  const rows: Row[] = pays
    ? [
        ['To renew', `${inr.format(page.amount)} for 1 ${page.period}`],
        ['Price', page.credit > 0 ? `${inr.format(page.price)}, less your credit of ${inr.format(page.credit)}` : null],
      ]
    : [];
  const next =
    page.state === 'covered'
      ? 'Your credit covers the renewal, so there is nothing to pay. Reply to this email and we will renew it for you.'
      : pays
        ? `${r.launch ? 'You keep your launch price while you renew on time. ' : ''}Pay by UPI, then give us the 12-digit reference number on the same page.`
        : 'Reply to this email and we will send you the amount and how to pay it.';
  const end = 'Already paid? Thank you, there is no need to pay again. If you do not want to renew, you do not have to do anything. Your records stay.';
  const p = (text: string, top = 0) => `<p style="margin:${top}px 0 0;">${escapeHtml(text)}</p>`;
  return {
    to: { email: r.admin_email, ...(r.admin_name ? { name: oneLine(r.admin_name) } : {}) },
    replyTo: { email: supportEmail, name: 'TheraNet' },
    subject: `${plan} ends ${when}`,
    html: emailShell({
      preview: `${clinic} is paid until ${until}.`,
      title,
      body: `<div style="margin:0 0 16px;">${p(hello)}</div>${rows.length ? rowsHtml(rows) : ''}${p(next, rows.length ? 16 : 0)}`,
      button: pays ? { label: `Renew for ${inr.format(page.amount)}`, url } : undefined,
      footer: escapeHtml(end),
    }),
    text: [title, hello, rowsText(rows), next, pays ? `Renew here: ${url}` : '', end].filter(Boolean).join('\n\n'),
  };
}
