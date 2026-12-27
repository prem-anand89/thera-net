/** The emails around "I have paid": to support when a clinic says so, and to the clinic when the money did not come. Pure, so the app's tests can read it. */
import { emailShell, escapeHtml } from './staffEmails.ts';
import { oneLine, PLAN_NAMES, rowsHtml, rowsText, type Row, type SupportEmail } from './supportEmails.ts';

/** One row of `claim_payment_check_mails`. */
export interface CheckMailRow {
  mail_id: string;
  /** To support: `said_paid`, and `still_open` each morning until it is answered. To the clinic: `not_received`. */
  kind: 'said_paid' | 'still_open' | 'not_received';
  clinic_id: string;
  clinic_name: string;
  contact_name: string | null;
  /** Null when no address is confirmed. */
  contact_email: string | null;
  plan_tier: string;
  period: 'year' | 'month';
  amount_paise: number;
  reference: string;
  said_paid_at: string;
  /** What the clinic has now. */
  now_tier: string;
  /** YYYY-MM-DD */
  paid_until: string | null;
  attempt: number;
}

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** Read by TheraNet's owner, who is in India. */
const moment = (at: string) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
/** 4128 3390 1175, as UPI apps show it. */
const spaced = (reference: string) => reference.replace(/(\d{4})(?=\d)/g, '$1 ');

export function checkMail(r: CheckMailRow, supportEmail: string, appOrigin: string): SupportEmail {
  return r.kind === 'not_received' ? notReceived(r, supportEmail) : toSupport(r, appOrigin);
}

function toSupport(r: CheckMailRow, appOrigin: string): SupportEmail {
  const clinic = oneLine(r.clinic_name);
  const amount = inr.format(r.amount_paise / 100);
  const waiting = r.kind === 'still_open';
  const title = waiting ? `Still to check: ${amount} from ${clinic}` : `${clinic} says it has paid ${amount}`;
  const rows: Row[] = [
    ['UPI reference', spaced(r.reference)],
    ['Amount', amount],
    ['Plan', `${PLAN_NAMES[r.plan_tier] ?? r.plan_tier}, 1 ${r.period}`],
    ['Reported on', moment(r.said_paid_at)],
    ['Contact', r.contact_name && oneLine(r.contact_name)],
    ['Email', r.contact_email, r.contact_email ? `mailto:${r.contact_email}` : undefined],
  ];
  const next = 'Look for this reference in your bank or UPI app, then press Received or Not received. The plan is on while you check.';
  const url = `${appOrigin.replace(/\/+$/, '')}/platform-admin?clinic=${r.clinic_id}`;
  return {
    subject: waiting ? `Reminder: check ${amount} from ${clinic}` : `Check a payment: ${amount} from ${clinic}`,
    ...(r.contact_email ? { replyTo: { email: r.contact_email, name: r.contact_name ? oneLine(r.contact_name) : clinic } } : {}),
    html: emailShell({
      preview: `UPI reference ${spaced(r.reference)}`,
      title,
      body: `${rowsHtml(rows)}<p style="margin:16px 0 0;">${escapeHtml(next)}</p>`,
      button: { label: 'Open in the admin panel', url },
      footer: r.contact_email ? `Press Reply to answer ${escapeHtml(clinic)}.` : 'No confirmed email address, so Reply will not reach them.',
    }),
    text: `${title}\n\n${rowsText(rows)}\n\n${next}\n\n${url}`,
  };
}

function notReceived(r: CheckMailRow, supportEmail: string): SupportEmail {
  const clinic = oneLine(r.clinic_name);
  const plan = PLAN_NAMES[r.plan_tier] ?? r.plan_tier;
  const amount = inr.format(r.amount_paise / 100);
  const title = 'We could not find your payment';
  const hello = `${r.contact_name ? `Hi ${oneLine(r.contact_name)},` : 'Hello,'} we could not find a payment of ${amount} with the UPI reference ${spaced(r.reference)}.`;
  const now =
    r.now_tier === r.plan_tier && r.paid_until
      ? `So the renewal of TheraNet ${plan} for ${clinic} does not count yet. It is paid until ${day(r.paid_until)}.`
      : `So ${clinic} is on ${PLAN_NAMES[r.now_tier] ?? r.now_tier} for now. Nothing you have saved is deleted.`;
  const next = 'If you did pay, please do not pay again. Reply to this email with a screenshot of the payment from your UPI app, and we will sort it out. If the payment failed, your bank returns the money, usually within a few days.';
  const p = (text: string) => `<p style="margin:0 0 14px;">${escapeHtml(text)}</p>`;
  return {
    to: { email: r.contact_email!, ...(r.contact_name ? { name: oneLine(r.contact_name) } : {}) },
    replyTo: { email: supportEmail, name: 'TheraNet' },
    subject: `We could not find your payment for TheraNet ${plan}`,
    html: emailShell({ preview: `UPI reference ${spaced(r.reference)}`, title, body: [hello, now, next].map(p).join('\n    '), footer: `You're receiving this because you are an admin of ${escapeHtml(clinic)} on TheraNet.` }),
    text: [title, hello, now, next].join('\n\n'),
  };
}
