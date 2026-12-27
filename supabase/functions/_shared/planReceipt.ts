/** The email that says a payment arrived. Not a tax invoice, and it never calls itself one. Pure, so the app's tests can read it. */
import { emailShell, escapeHtml } from './staffEmails.ts';
import { oneLine, PLAN_NAMES, rowsHtml, rowsText, type Row, type SupportEmail } from './supportEmails.ts';

/** One row of `claim_payment_receipts`. */
export interface ReceiptRow {
  payment_id: string;
  clinic_name: string;
  admin_name: string | null;
  admin_email: string;
  plan_tier: string;
  period: 'year' | 'month';
  amount_paise: number;
  credit_paise: number;
  credit_left_paise: number;
  method: string;
  reference: string | null;
  /** YYYY-MM-DD */
  paid_on: string;
  starts_on: string;
  valid_until: string;
  /** What they pay each time from now on. */
  price_paise: number;
  attempt: number;
}

const METHODS: Record<string, string> = { upi: 'UPI', bank_transfer: 'Bank transfer', card: 'Card', cash: 'Cash' };
const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const money = (paise: number) => inr.format(paise / 100);
const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export function receiptEmail(r: ReceiptRow, supportEmail: string): SupportEmail {
  const plan = PLAN_NAMES[r.plan_tier] ?? r.plan_tier;
  const clinic = oneLine(r.clinic_name);
  const until = day(r.valid_until);
  const paid = r.amount_paise > 0;
  const title = paid ? 'We have received your payment' : `Your ${plan} plan is on`;
  const rows: Row[] = [
    ['Clinic', clinic],
    ['Plan', `${plan}, 1 ${r.period}`],
    ['Amount received', paid ? money(r.amount_paise) : null],
    ['Credit used', r.credit_paise > 0 ? money(r.credit_paise) : null],
    ['Paid by', paid ? (METHODS[r.method] ?? null) : null],
    ['Reference', r.reference && oneLine(r.reference)],
    ['Paid on', paid ? day(r.paid_on) : null],
    ['Plan is on until', until],
    ['Credit left', r.credit_left_paise > 0 ? money(r.credit_left_paise) : null],
  ];
  const hello = `${r.admin_name ? `Hi ${oneLine(r.admin_name)}, thank you` : 'Thank you'}. TheraNet ${plan} is on for ${clinic} until ${until}.`;
  const next = `Your price at the next renewal is ${money(r.price_paise)} a ${r.period}${r.credit_left_paise > 0 ? ', less your credit' : ''}. If it is ever going to rise, we tell you at least 30 days before.`;
  return {
    to: { email: r.admin_email, ...(r.admin_name ? { name: oneLine(r.admin_name) } : {}) },
    replyTo: { email: supportEmail, name: 'TheraNet' },
    subject: `${paid ? 'Payment received' : 'Your plan is on'}: TheraNet ${plan}`,
    html: emailShell({
      preview: `${plan} is on until ${until}.`,
      title,
      body: `<p style="margin:0 0 16px;">${escapeHtml(hello)}</p>${rowsHtml(rows)}<p style="margin:20px 0 0;">${escapeHtml(next)}</p>`,
      footer: `You're receiving this because you are an admin of ${escapeHtml(clinic)} on TheraNet. Questions? Press Reply.`,
    }),
    text: `${title}\n\n${hello}\n\n${rowsText(rows)}\n\n${next}\n\nQuestions? Reply to this email.`,
  };
}
