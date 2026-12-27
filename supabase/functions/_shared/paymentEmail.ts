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

const payeeOk = (payee: UpiPayee | null): payee is UpiPayee =>
  payee !== null && payee.name.trim() !== '' && /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z0-9.-]{2,64}$/.test(payee.id.trim());

/** What the price depends on. */
export type PriceFacts = Pick<PlanRequestRow, 'clinic_name' | 'requested_tier' | 'billing' | 'current_tier' | 'currency_code' | 'clinic_today' | 'has_other_clinic'>;

/** Rupees. */
interface Choice {
  period: 'year' | 'month';
  amount: number;
}
interface Price {
  /** One, or two when they did not say which. */
  choices: Choice[];
  words: string;
  asked: string;
}
function priceFor(r: PriceFacts): Price | { skip: string } {
  if ((r.currency_code ?? 'INR') !== 'INR') return { skip: `the clinic works in ${r.currency_code}` };
  if (r.current_tier !== 'lite') return { skip: `already on ${PLAN_NAMES[r.current_tier] ?? r.current_tier}, so unused days may come off the price` };
  if (r.has_other_clinic) return { skip: 'they have another clinic, so half price may apply' };
  const price = PRICES[r.requested_tier];
  if (!price) return { skip: `no price for ${r.requested_tier}` };
  const yearlyOn = r.clinic_today <= YEARLY_PRICE_UNTIL;
  if (r.billing === 'yearly' && !yearlyOn) return { skip: 'the yearly launch price has ended' };
  const [year, month] = [rupees(price.yearly), rupees(price.monthly)];
  const byYear: Choice = { period: 'year', amount: price.yearly };
  const byMonth: Choice = { period: 'month', amount: price.monthly };
  if (r.billing === null && yearlyOn) return { choices: [byYear, byMonth], words: `${year} for 1 year, or ${month} for 1 month`, asked: `${year} a year or ${month} a month` };
  return r.billing === 'yearly'
    ? { choices: [byYear], words: `${year} for 1 year`, asked: `${year} a year` }
    : { choices: [byMonth], words: `${month} for 1 month`, asked: `${month} a month` };
}

/** `amount` is left out of the code when they can still choose. */
function upiUriFor(r: PriceFacts, payee: UpiPayee, amount: number | null): string {
  const note = `TheraNet ${PLAN_NAMES[r.requested_tier]} ${oneLine(r.clinic_name)}`.slice(0, 50).trim();
  return `upi://pay?${[`pa=${encodeURIComponent(payee.id.trim())}`, `pn=${encodeURIComponent(oneLine(payee.name))}`, ...(amount ? [`am=${amount}.00`] : []), 'cu=INR', `tn=${encodeURIComponent(note)}`].join('&')}`;
}

/** The payment page's address. A mail app will not open a upi:// link, so the messages link to this page instead. */
export const paymentPageUrl = (appOrigin: string, requestId: string) => `${appOrigin.replace(/\/+$/, '')}/pay/${requestId}`;

/** What the payment page (`/pay/…`) shows. `ask`: the price needs a person. */
export type PaymentPage =
  | { state: 'unknown' | 'closed' | 'ask' }
  | { state: 'pay'; clinic: string; plan: string; upiId: string; upiName: string; choices: (Choice & { upiUri: string })[] };

export function paymentPage(r: (PriceFacts & { closed: boolean }) | null, payee: UpiPayee | null): PaymentPage {
  if (!r) return { state: 'unknown' };
  if (r.closed) return { state: 'closed' };
  const price = priceFor(r);
  if (!payeeOk(payee) || 'skip' in price) return { state: 'ask' };
  return {
    state: 'pay',
    clinic: oneLine(r.clinic_name),
    plan: PLAN_NAMES[r.requested_tier],
    upiId: payee.id.trim(),
    upiName: oneLine(payee.name),
    choices: price.choices.map((c) => ({ ...c, upiUri: upiUriFor(r, payee, c.amount) })),
  };
}

const greeting = (r: PlanRequestRow) => `${r.admin_name ? `Hi ${oneLine(r.admin_name)}, thanks` : 'Thanks'} for choosing TheraNet ${PLAN_NAMES[r.requested_tier] ?? r.requested_tier}`;

/** Digits for a wa.me link; empty when there is no usable number, and WhatsApp then asks who to send it to. */
export function whatsappDigits(phone: string | null, countryCode: string | null): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  const code = (countryCode ?? '+91').replace(/\D/g, '');
  const full = phone.trim().startsWith('+') || (digits.startsWith(code) && digits.length >= code.length + 10) ? digits : `${code}${digits.replace(/^0/, '')}`;
  return full.startsWith('91') ? (full.length === 12 ? full : '') : full.length >= 8 && full.length <= 15 ? full : '';
}

/**
 * A link, for the owner, that opens the payment details as a WhatsApp message to the customer. Nothing is sent until they
 * press Send, so it is offered when the price needs a person too, with the amount left open.
 */
export function paymentWhatsApp(r: PlanRequestRow, payee: UpiPayee | null, appOrigin: string): { url: string; note: string } | null {
  if (!payeeOk(payee) || (r.currency_code ?? 'INR') !== 'INR') return null;
  const price = priceFor(r);
  const open = 'skip' in price;
  const plan = PLAN_NAMES[r.requested_tier] ?? r.requested_tier;
  const text = [
    `${greeting(r)} for ${oneLine(r.clinic_name)}.`,
    `*Amount:* ${open ? `${rupees(0).replace('0', '')}____` : price.words}\n*UPI ID:* ${payee.id.trim()}\n*Paid to:* ${oneLine(payee.name)}`,
    ...(open ? [] : [`Pay here: ${paymentPageUrl(appOrigin, r.request_id)}`]),
    `Once you have paid, please send the 12-digit UPI reference number here. We will check the payment and switch ${plan} on.`,
  ].join('\n\n');
  const digits = whatsappDigits(r.clinic_phone, r.default_country_code);
  return {
    url: `https://wa.me/${digits}?text=${encodeURIComponent(text)}`,
    note: `${open ? 'WhatsApp: fill in the amount before you send it.' : 'WhatsApp: to agree another amount, change it before you send, and take out the link, which shows this price.'}${digits ? '' : ' There is no phone number yet, so it will ask who to send it to.'}`,
  };
}

export function paymentEmail(r: PlanRequestRow, payee: UpiPayee | null, appOrigin: string): PaymentEmail | { skip: string } {
  if (!payeeOk(payee)) return { skip: 'your UPI ID is not set up' };
  const price = priceFor(r);
  if ('skip' in price) return price;
  if (!r.admin_email) return { skip: 'no confirmed email address' };
  const plan = PLAN_NAMES[r.requested_tier];
  const clinic = oneLine(r.clinic_name);
  const amount = price.choices.length === 1 ? price.choices[0].amount : null;
  const upiId = payee.id.trim();
  const upiName = oneLine(payee.name);
  const rows: Row[] = [
    ['Clinic', clinic],
    ['Plan', plan],
    ['Amount', price.words],
    ['UPI ID', upiId],
    ['Paid to', upiName],
  ];
  const title = `Your ${plan} plan: how to pay`;
  const intro = `${greeting(r)}.`;
  const steps = [
    `On your phone, press the button below. Or pay ${amount === null ? 'the yearly or the monthly amount' : rupees(amount)} to the UPI ID above from any UPI app.${QR_LINE}`,
    'Reply to this email with the 12-digit UPI reference number.',
    `We check the payment and switch ${plan} on. Until then you stay on Starter, free.`,
  ];
  const url = paymentPageUrl(appOrigin, r.request_id);
  return {
    to: { email: r.admin_email, name: r.admin_name ? oneLine(r.admin_name) : clinic },
    subject: `Your TheraNet ${plan} plan: payment details`,
    html: emailShell({
      preview: `${price.words}, by UPI`,
      title,
      body: `<p style="margin:0 0 16px;">${escapeHtml(intro)}</p>${rowsHtml(rows)}<ol style="margin:20px 0 0;padding-left:20px;">${steps.map((s) => `<li style="margin:0 0 8px;">${escapeHtml(s)}</li>`).join('')}</ol>`,
      button: { label: amount === null ? 'Choose and pay' : `Pay ${rupees(amount)}`, url },
      footer: `You are receiving this because ${escapeHtml(clinic)} asked for the ${plan} plan. Changed your mind? Do nothing, and nothing changes. Questions? Press Reply.`,
    }),
    text: `${title}\n\n${intro}\n\n${rowsText(rows)}\n\n${steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n\nPay from your phone: ${url}\n\nQuestions? Reply to this email.`,
    asked: price.asked,
    upiUri: upiUriFor(r, payee, amount),
  };
}
