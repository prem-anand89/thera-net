/**
 * The emails TheraNet's own support inbox gets: a plan request, a Help & feedback message, an app error. Same card as the
 * emails clinic staff get. Pure, so the app's tests can read it. Press Reply answers the customer (`replyTo`).
 */
import { emailShell, escapeHtml } from './staffEmails.ts';

export interface SupportEmail {
  subject: string;
  html: string;
  text: string;
  /** The customer's confirmed address. Without one, Reply would only reach the support inbox itself. */
  replyTo?: { email: string; name?: string };
  /** Sent to a customer instead of support, from support's address, so their Reply reaches it. */
  to?: { email: string; name?: string };
  attachment?: { name: string; content: string }[];
}

export type Row = [label: string, value: string | null | undefined, href?: string];

export const rowsHtml = (rows: Row[]) =>
  `<table role="presentation" style="border-collapse:collapse;width:100%;font-size:15px;">${rows
    .filter(([, value]) => value)
    .map(([label, value, href]) => {
      const shown = escapeHtml(value!);
      const cell = href ? `<a href="${escapeHtml(href)}" style="color:#2c5f63;">${shown}</a>` : shown;
      return `<tr><td style="padding:8px 16px 8px 0;border-top:1px solid #ececea;color:#666666;white-space:nowrap;vertical-align:top;">${label}</td><td style="padding:8px 0;border-top:1px solid #ececea;font-weight:600;word-break:break-word;">${cell}</td></tr>`;
    })
    .join('')}</table>`;
export const rowsText = (rows: Row[]) => rows.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`).join('\n');
/** One line, so a name typed with a line break cannot reach the email's headers. */
export const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
const small = (html: string) => `<p style="margin:20px 0 0;font-size:12px;line-height:1.5;color:#888888;word-break:break-all;">${html}</p>`;
const answer = (replyTo: SupportEmail['replyTo'], who: string) =>
  replyTo ? `Press Reply to answer ${escapeHtml(who)} at ${escapeHtml(replyTo.email)}.` : 'No confirmed email address, so Reply will not reach them.';
const tel = (phone: string | null | undefined) => (phone ? `tel:${phone.replace(/[^\d+]/g, '')}` : undefined);

// ---------- a plan request ----------

/** Same names as `PLAN_TIER_LABELS` in the app (a test compares them). */
export const PLAN_NAMES: Record<string, string> = { lite: 'Starter', solo: 'Solo', clinic: 'Practice', clinic_plus: 'Practice Pro' };

/** What someone tapped in the app, in words. A key that is not here is shown as it is. */
const TAPPED: Record<string, string> = {
  invoicing: 'Bills and receipts',
  notePrinting: 'Printing notes',
  fascial: 'Fascial Manipulation',
  booking: 'Online booking',
  sports: 'Sports',
  revenueSplit: 'Partner revenue share',
  teamPay: 'Therapist pay and payslips',
  inpatient: 'Inpatient',
  hr: 'Leave, attendance, expenses and profit',
  therapists: 'Number of therapists',
  frontDesk: 'Front desk logins',
  otherLogins: 'Admin and therapist logins',
  visitsPerMonth: 'Visits a month',
  exercises: 'Number of exercises',
  activePrograms: 'Active exercise programs',
};

/** What a request costs (`plan_request_price()` in the database, the one place it is worked out). Rupees. */
export interface RequestPrice {
  /** Why the price needs a person; null when it is certain. */
  hold: string | null;
  /** What an extra clinic pays of the price; null for a first clinic. */
  extraClinicPercent: number | null;
  /** `price` and `credit` only when credit comes off: `amount` is what is left to pay. */
  choices: { period: 'year' | 'month'; amount: number; price?: number; credit?: number }[];
}

/** A row of `claim_plan_request_emails()`. */
export interface PlanRequestRow {
  request_id: string;
  clinic_name: string;
  clinic_phone: string | null;
  admin_name: string | null;
  admin_email: string | null;
  current_tier: string;
  requested_tier: string;
  billing: 'yearly' | 'monthly' | null;
  source: string;
  feature: string | null;
  visits_this_month: number;
  visit_cap: number | null;
  attempt: number;
  price: RequestPrice | null;
  /** For a phone number saved without one: "+91". */
  default_country_code: string | null;
  payment_emailed_at: string | null;
}

/** `payment` says what became of the customer's payment email; `whatsapp` opens the same details as a message to them. */
export function planRequestEmail(r: PlanRequestRow, payment?: string, whatsapp?: { url: string; note: string } | null): SupportEmail {
  const clinic = oneLine(r.clinic_name);
  const wants = PLAN_NAMES[r.requested_tier] ?? r.requested_tier;
  const signup = r.source === 'signup';
  const who = r.admin_name ? oneLine(r.admin_name) : clinic;
  const replyTo = r.admin_email ? { email: r.admin_email, name: who } : undefined;
  const rows: Row[] = [
    ['Clinic', clinic],
    ['Wants', wants],
    ['Pays', r.billing === 'yearly' ? 'Yearly' : r.billing === 'monthly' ? 'Monthly' : 'Not said'],
    ['Has now', PLAN_NAMES[r.current_tier] ?? r.current_tier],
    ['Phone', r.clinic_phone, tel(r.clinic_phone)],
    ['Admin', r.admin_name && oneLine(r.admin_name)],
    ['Email', r.admin_email, r.admin_email ? `mailto:${r.admin_email}` : undefined],
    ['Asked from', signup ? 'Website, at sign-up' : r.feature ? (TAPPED[r.feature] ?? r.feature) : 'Settings, Account'],
    // A clinic made a minute ago has none.
    ['Visits this month', signup ? null : `${r.visits_this_month}${r.visit_cap === null ? '' : ` of ${r.visit_cap}`}`],
    ['Payment email', payment],
  ];
  const title = `${clinic} wants ${wants}`;
  return {
    subject: `New ${wants} request${r.billing ? ` (${r.billing})` : ''}: ${clinic}`,
    html: emailShell({
      preview: `${signup ? 'New clinic' : `On ${PLAN_NAMES[r.current_tier] ?? r.current_tier}`}${r.clinic_phone ? ` · ${r.clinic_phone}` : ''}`,
      title,
      body: `${rowsHtml(rows)}${small(`Request ${escapeHtml(r.request_id)}`)}`,
      button: whatsapp ? { label: 'Send price on WhatsApp', url: whatsapp.url } : undefined,
      footer: `${whatsapp ? `${escapeHtml(whatsapp.note)}<br />` : ''}${answer(replyTo, who)}`,
    }),
    text: `${title}\n\n${rowsText(rows)}${whatsapp ? `\n\nSend price on WhatsApp: ${whatsapp.url}\n${whatsapp.note}` : ''}\n\nRequest ${r.request_id}`,
    replyTo,
  };
}

// ---------- Help & feedback ----------

const FEEDBACK_TITLES = { bug: 'Bug report', feature: 'Feature idea', support: 'Support request' } as const;
export type FeedbackCategory = keyof typeof FEEDBACK_TITLES;

export function feedbackEmail(f: {
  category?: FeedbackCategory;
  message: string;
  userId: string;
  userName: string | null;
  /** Null when the address is not confirmed. */
  userEmail: string | null;
  clinicId?: string;
  clinicName?: string | null;
  clinicPhone?: string | null;
}): SupportEmail {
  const title = f.category ? FEEDBACK_TITLES[f.category] : 'Feedback';
  const who = oneLine(f.userName || f.userEmail || 'A TheraNet user');
  const clinic = f.clinicName ? oneLine(f.clinicName) : null;
  const replyTo = f.userEmail ? { email: f.userEmail, name: who } : undefined;
  const rows: Row[] = [
    ['From', who],
    ['Email', f.userEmail && f.userEmail !== who ? f.userEmail : null, f.userEmail ? `mailto:${f.userEmail}` : undefined],
    ['Clinic', clinic],
    ['Phone', f.clinicPhone, tel(f.clinicPhone)],
  ];
  const ids = `User ${f.userId}${f.clinicId ? ` · Clinic ${f.clinicId}` : ''}`;
  return {
    subject: `${title}: ${who}${clinic ? `, ${clinic}` : ''}`,
    html: emailShell({
      preview: oneLine(f.message).slice(0, 120),
      title,
      body: `<div style="margin:0 0 20px;padding:14px 16px;background-color:#f5f5f4;border-radius:8px;font-size:15px;word-break:break-word;">${escapeHtml(f.message).replace(/\n/g, '<br />')}</div>${rowsHtml(rows)}${small(escapeHtml(ids))}`,
      footer: answer(replyTo, who),
    }),
    text: `${title}\n\n${f.message}\n\n${rowsText(rows)}\n\n${ids}`,
    replyTo,
  };
}

/**
 * Installed copies of the app from before 20270116100000 also send a plan request as a support message. The database sends
 * the real one now, so that copy is dropped. Remove once nobody runs those versions.
 */
export const isOldPlanRequestMessage = (message: string): boolean => /^(Upgrade request: .|New clinic, chose .+ on the website)/.test(message);

// ---------- an app error ----------

export function errorEmail(e: { context?: string; message: string; stack?: string; url?: string; userAgent?: string; time?: string }): SupportEmail {
  const rows: Row[] = [
    ['Page', e.url],
    ['Caught by', e.context],
    ['Time', e.time],
    ['Browser', e.userAgent],
  ];
  const message = oneLine(e.message) || 'Unknown error';
  return {
    subject: `App error: ${message.slice(0, 100)}`,
    html: emailShell({
      preview: e.url ?? '',
      title: 'App error',
      body: `<p style="margin:0 0 16px;font-weight:600;word-break:break-word;">${escapeHtml(message)}</p>${rowsHtml(rows)}<pre style="margin:20px 0 0;padding:12px;background-color:#f5f5f4;border-radius:8px;font-size:12px;line-height:1.5;white-space:pre-wrap;word-break:break-word;">${escapeHtml(e.stack || 'No stack trace')}</pre>`,
      footer: 'Sent by the app. Nobody is waiting for an answer.',
    }),
    text: `App error: ${message}\n\n${rowsText(rows)}\n\n${e.stack ?? ''}`,
  };
}
