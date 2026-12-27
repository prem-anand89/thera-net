/** The notice of a higher price, at least 30 days before it counts, as the Terms promise. Pure, so the app's tests can read it. */
import { sendSupportEmail, type MailerDeps } from './sendSupportEmail.ts';
import { emailShell, escapeHtml } from './staffEmails.ts';
import { oneLine, PLAN_NAMES, type SupportEmail } from './supportEmails.ts';

/** One row of `claim_price_notices`. */
export interface PriceNoticeRow {
  notice_id: string;
  clinic_name: string;
  admin_name: string | null;
  admin_email: string;
  plan_tier: string;
  period: 'year' | 'month';
  old_paise: number;
  new_paise: number;
  /** YYYY-MM-DD */
  effective_from: string;
  attempt: number;
}

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export function priceNoticeEmail(r: PriceNoticeRow, supportEmail: string): SupportEmail {
  const plan = `TheraNet ${PLAN_NAMES[r.plan_tier] ?? r.plan_tier}`;
  const clinic = oneLine(r.clinic_name);
  const [before, after, from] = [`${inr.format(r.old_paise / 100)} a ${r.period}`, `${inr.format(r.new_paise / 100)} a ${r.period}`, day(r.effective_from)];
  const hello = r.admin_name ? `Hi ${oneLine(r.admin_name)},` : 'Hello,';
  const change = `The price of ${plan} for ${clinic} is changing from ${before} to ${after}.`;
  const when = `The new price applies to your first renewal on or after ${from}. A renewal before then stays at ${before}, and what you have already paid for does not change.`;
  const leave = 'If you do not want to continue, you can stop before then and take your data with you. Reply to this email if you have a question.';
  const p = (text: string) => `<p style="margin:0 0 14px;">${escapeHtml(text)}</p>`;
  return {
    to: { email: r.admin_email, ...(r.admin_name ? { name: oneLine(r.admin_name) } : {}) },
    replyTo: { email: supportEmail, name: 'TheraNet' },
    subject: `Your TheraNet price from ${from}`,
    html: emailShell({ preview: `${after} from your first renewal on or after ${from}.`, title: 'Your price is changing', body: [hello, change, when, leave].map(p).join('\n    '), footer: `You're receiving this because you are an admin of ${escapeHtml(clinic)} on TheraNet.` }),
    text: [hello, change, when, leave].join('\n\n'),
  };
}

/** Sends every notice that is due. One that fails stays unsent and is tried again by the timer; it counts only once emailed. */
export async function sendDuePriceNotices(
  db: { claim: () => Promise<PriceNoticeRow[]>; markSent: (id: string) => Promise<void> },
  deps: MailerDeps,
  log: (message: string) => void = console.error
): Promise<{ sent: number; failed: number }> {
  const summary = { sent: 0, failed: 0 };
  for (const row of await db.claim()) {
    try {
      await sendSupportEmail(priceNoticeEmail(row, deps.supportEmail), deps);
      await db.markSent(row.notice_id);
      summary.sent++;
    } catch (error) {
      summary.failed++;
      log(`price notice ${row.notice_id}: email not sent (try ${row.attempt}): ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return summary;
}
