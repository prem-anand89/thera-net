/**
 * How to pay, to whoever asked for a plan. Pure, so the app's tests can read it. When the price needs a person it returns
 * the reason instead, and the email to support carries it: a wrong amount is worse than a late one.
 */
import { emailShell, escapeHtml } from './staffEmails.ts';
import { oneLine, PLAN_NAMES, rowsHtml, rowsText, type PlanRequestRow, type Row, type SupportEmail } from './supportEmails.ts';

/** Where the money goes. From function secrets, never from code: the repository is public. */
export interface UpiPayee {
  id: string;
  name: string;
}

/** Rupees. Same figures as `PLAN_PRICES` and `LAUNCH_PRICE_UNTIL` in the app (a test compares them). */
export const PRICES: Record<string, { monthly: number; yearly: number }> = {
  solo: { monthly: 399, yearly: 3588 },
  clinic: { monthly: 1299, yearly: 11988 },
  clinic_plus: { monthly: 2099, yearly: 19188 },
};
export const YEARLY_PRICE_UNTIL = '2027-06-30';

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const rupees = (n: number) => inr.format(n);

/** Taken out again when the code could not be made. */
export const QR_LINE = ' Reading this on a computer? Scan the attached QR code.';

export interface PaymentEmail extends SupportEmail {
  /** For the email to support. */
  asked: string;
  /** What the QR code opens. Without an amount when the customer has two prices to choose from. */
  upiUri: string;
}

export function paymentEmail(r: PlanRequestRow, payee: UpiPayee | null): PaymentEmail | { skip: string } {
  if (!payee || !payee.name.trim() || !/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z0-9.-]{2,64}$/.test(payee.id.trim())) return { skip: 'your UPI ID is not set up' };
  if (!r.admin_email) return { skip: 'no confirmed email address' };
  if ((r.currency_code ?? 'INR') !== 'INR') return { skip: `the clinic works in ${r.currency_code}` };
  if (r.current_tier !== 'lite') return { skip: `already on ${PLAN_NAMES[r.current_tier] ?? r.current_tier}, so unused days may come off the price` };
  if (r.has_other_clinic) return { skip: 'they have another clinic, so half price may apply' };
  const price = PRICES[r.requested_tier];
  if (!price) return { skip: `no price for ${r.requested_tier}` };
  const yearlyOn = r.clinic_today <= YEARLY_PRICE_UNTIL;
  if (r.billing === 'yearly' && !yearlyOn) return { skip: 'the yearly launch price has ended' };

  const plan = PLAN_NAMES[r.requested_tier];
  const clinic = oneLine(r.clinic_name);
  const yearly = `${rupees(price.yearly)} for 1 year`;
  const monthly = `${rupees(price.monthly)} for 1 month`;
  const choice = r.billing === null && yearlyOn;
  const amount = choice ? null : r.billing === 'yearly' ? price.yearly : price.monthly;
  const upiId = payee.id.trim();
  const upiName = oneLine(payee.name);
  const rows: Row[] = [
    ['Clinic', clinic],
    ['Plan', plan],
    ['Amount', choice ? `${yearly}, or ${monthly}` : r.billing === 'yearly' ? yearly : monthly],
    ['UPI ID', upiId],
    ['Paid to', upiName],
  ];
  const title = `Your ${plan} plan: how to pay`;
  const intro = `${r.admin_name ? `Hi ${oneLine(r.admin_name)}, thanks` : 'Thanks'} for choosing TheraNet ${plan}.`;
  const steps = [
    `Pay ${choice ? 'the yearly or the monthly amount' : rupees(amount!)} to the UPI ID above from any UPI app.${QR_LINE}`,
    'Reply to this email with the 12-digit UPI reference number.',
    `We check the payment and switch ${plan} on. Until then you stay on Starter, free.`,
  ];
  const uri = [`pa=${encodeURIComponent(upiId)}`, `pn=${encodeURIComponent(upiName)}`, ...(amount ? [`am=${amount}.00`] : []), 'cu=INR', `tn=${encodeURIComponent(`TheraNet ${plan} ${clinic}`.slice(0, 50).trim())}`];
  return {
    to: { email: r.admin_email, name: r.admin_name ? oneLine(r.admin_name) : clinic },
    subject: `Your TheraNet ${plan} plan: payment details`,
    html: emailShell({
      preview: choice ? `${yearly}, or ${monthly}` : `${rows[2][1]}, by UPI`,
      title,
      body: `<p style="margin:0 0 16px;">${escapeHtml(intro)}</p>${rowsHtml(rows)}<ol style="margin:20px 0 0;padding-left:20px;">${steps.map((s) => `<li style="margin:0 0 8px;">${escapeHtml(s)}</li>`).join('')}</ol>`,
      footer: `You are receiving this because ${escapeHtml(clinic)} asked for the ${plan} plan. Changed your mind? Do nothing, and nothing changes. Questions? Press Reply.`,
    }),
    text: `${title}\n\n${intro}\n\n${rowsText(rows)}\n\n${steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n\nQuestions? Reply to this email.`,
    asked: choice ? `${rupees(price.yearly)} a year or ${rupees(price.monthly)} a month` : `${rupees(amount!)} ${r.billing === 'yearly' ? 'a year' : 'a month'}`,
    upiUri: `upi://pay?${uri.join('&')}`,
  };
}
