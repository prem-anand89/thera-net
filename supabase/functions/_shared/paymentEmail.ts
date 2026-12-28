/**
 * How to pay, to whoever asked for a plan. Pure, so the app's tests can read it. When the price needs a person it returns
 * the reason instead, and the email to support carries it: a wrong amount is worse than a late one.
 */
import { emailShell, escapeHtml } from './staffEmails.ts';
import { oneLine, PLAN_NAMES, rowsHtml, rowsText, type PlanRequestRow, type RequestPrice, type Row, type SupportEmail } from './supportEmails.ts';

/** Where the money goes. From function secrets, never from code: the repository is public. */
export interface UpiPayee {
  id: string;
  name: string;
}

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

export type PriceFacts = Pick<PlanRequestRow, 'clinic_name' | 'requested_tier' | 'price'>;

interface Price {
  /** One, or two when they did not say which. */
  choices: RequestPrice['choices'];
  words: string;
  asked: string;
}
/** Why the database gave no price (`plan_request_price`), in words for the owner. */
const HOLD: Record<string, string> = {
  currency: 'the clinic does not work in rupees',
  paying: 'they are on a paid plan, but no payment is recorded for it',
  unchecked: 'their last payment has not been checked yet',
  covered: 'their credit covers it, so there is nothing to pay. Record it as "Credit only"',
  creator: 'it is not known who made the clinic, so half price may apply',
  yearly_ended: 'the yearly launch price has ended',
  no_price: 'this plan has no price',
};
/** The database works the price out; this only puts it in words. */
function priceFor(r: PriceFacts): Price | { skip: string } {
  if (!r.price || r.price.hold || r.price.choices.length === 0) return { skip: HOLD[r.price?.hold ?? ''] ?? 'the price could not be worked out' };
  const { choices, extraClinicPercent } = r.price;
  const join = (one: (c: (typeof choices)[number]) => string, or: string) => choices.map(one).join(or);
  const note = extraClinicPercent === null ? '' : extraClinicPercent === 50 ? ' (half price for an extra clinic)' : ` (${extraClinicPercent}% of the price for an extra clinic)`;
  const less = (c: (typeof choices)[number]) => (c.credit ? ` (${rupees(c.price ?? c.amount)} less ${rupees(c.credit)} credit)` : '');
  return { choices, words: join((c) => `${rupees(c.amount)} for 1 ${c.period}${less(c)}`, ', or ') + note, asked: join((c) => `${c.credit ? `${rupees(c.amount)} for 1 ${c.period}${less(c)}` : `${rupees(c.amount)} a ${c.period}`}`, ' or ') + note };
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
  | { state: 'unknown' | 'closed' }
  /** `renewal`: nobody has been told yet, so the page asks them to write. */
  | { state: 'ask'; renewal?: true }
  | { state: 'pay'; clinic: string; plan: string; upiId: string; upiName: string; choices: (RequestPrice['choices'][number] & { upiUri: string })[]; renewal?: { until: string; price: number; credit: number }; canSayPaid?: boolean }
  /** `checking`: they said that they have paid, and the plan is on while TheraNet looks for the money. */
  | { state: 'paid' | 'covered' | 'checking'; clinic: string; plan: string; until: string }
  /** Credit pays for a whole upgrade; a person switches it on. */
  | { state: 'covered'; clinic: string; plan: string; until?: undefined };

export function paymentPage(r: (PriceFacts & { closed: boolean }) | null, payee: UpiPayee | null): PaymentPage {
  if (!r) return { state: 'unknown' };
  if (r.closed) return { state: 'closed' };
  if (r.price?.hold === 'covered') return { state: 'covered', clinic: oneLine(r.clinic_name), plan: PLAN_NAMES[r.requested_tier] };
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

/** What `plan_renewal_payment()` answers. Rupees; `amount` is the price less the credit. */
export interface RenewalRow {
  state: 'pay' | 'paid' | 'covered' | 'ask' | 'closed';
  clinic: string;
  tier: string;
  period: 'year' | 'month';
  /** YYYY-MM-DD: the end of the paid time. */
  until: string;
  price: number;
  credit: number;
  amount: number;
}
/** The same page for a clinic that renews. The database decides everything but the words and the UPI ID. */
export function renewalPage(r: RenewalRow | null, payee: UpiPayee | null): PaymentPage {
  if (!r) return { state: 'unknown' };
  if (r.state === 'closed') return { state: 'closed' };
  if (r.state === 'ask') return { state: 'ask', renewal: true };
  const [clinic, plan] = [oneLine(r.clinic), PLAN_NAMES[r.tier]];
  if (r.state !== 'pay') return { state: r.state, clinic, plan, until: r.until };
  if (!payeeOk(payee) || !(r.amount > 0)) return { state: 'ask', renewal: true };
  return {
    state: 'pay',
    clinic,
    plan,
    upiId: payee.id.trim(),
    upiName: oneLine(payee.name),
    choices: [{ period: r.period, amount: r.amount, upiUri: upiUriFor({ clinic_name: r.clinic, requested_tier: r.tier, price: null }, payee, r.amount) }],
    renewal: { until: r.until, price: r.price, credit: r.credit },
  };
}

/** What `payment_check_state()` answers. */
export type CheckState = { state: 'checking'; clinic: string; tier: string; until: string } | { state?: undefined; canSayPaid: boolean };
export const checkingPage = (c: Extract<CheckState, { state: 'checking' }>): PaymentPage => ({ state: 'checking', clinic: oneLine(c.clinic), plan: PLAN_NAMES[c.tier], until: c.until });
export const withSayPaid = (page: PaymentPage, check: CheckState | null): PaymentPage =>
  page.state === 'pay' ? { ...page, canSayPaid: check !== null && check.state === undefined && check.canSayPaid } : page;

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
  if (!payeeOk(payee) || r.price?.hold === 'currency' || r.price?.hold === 'covered') return null;
  const price = priceFor(r);
  const open = 'skip' in price;
  const plan = PLAN_NAMES[r.requested_tier] ?? r.requested_tier;
  const text = [
    `${greeting(r)} for ${oneLine(r.clinic_name)}.`,
    `*Amount:* ${open ? `${rupees(0).replace('0', '')}____` : price.words}\n*UPI ID:* ${payee.id.trim()}\n*Paid to:* ${oneLine(payee.name)}`,
    ...(open ? [] : [`Pay here: ${paymentPageUrl(appOrigin, r.request_id)}`]),
    open
      ? `Once you have paid, please send the 12-digit UPI reference number here. We will check the payment and switch ${plan} on.`
      : `Once you have paid, press "I have paid" on that page and type the 12-digit UPI reference number. ${plan} turns on straight away.`,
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
  const credit = price.choices.some((c) => c.credit);
  const intro = `${greeting(r)}.${credit ? ' Your credit is the unused part of what you have already paid. The new plan starts on the day you pay, for the full period.' : ''}`;
  const steps = [
    `On your phone, press the button below. Or pay ${amount === null ? 'the yearly or the monthly amount' : rupees(amount)} to the UPI ID above from any UPI app.${QR_LINE}`,
    `Come back to the same page, press "I have paid" and type the 12-digit UPI reference number. ${plan} turns on straight away.`,
    'We check the payment and email you a receipt. You can also reply to this email with the number.',
    ...(credit ? ['Paying more than 7 days from now? Open the page first: your credit gets a little smaller each day.'] : []),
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
