import type { PlanRequestRow, SupportEmail } from './supportEmails.ts';
import { planRequestEmail } from './supportEmails.ts';
import { paymentEmail, paymentWhatsApp, QR_LINE, type UpiPayee } from './paymentEmail.ts';

export interface MailerDeps {
  apiKey: string;
  supportEmail: string;
  fetch: typeof fetch;
  /** Waits between tries; replaced in tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Null until its secrets are set: customers then get no payment email. */
  payee?: UpiPayee | null;
  /** Where the app is, for the payment page's link. */
  appOrigin?: string;
  /** A QR code of the text, as a base64 PNG. */
  qrPng?: (text: string) => Promise<string>;
}

export const APP_ORIGIN = 'https://thera-net-three.vercel.app';

/** One try, then again after 1 and 4 seconds. */
const RETRY_AFTER_MS = [1_000, 4_000];
const TIMEOUT_MS = 10_000;

/**
 * Sends one email to the support inbox, or to the customer it names (`to`). A dropped connection, a busy or a broken Brevo is tried again; a refusal (a wrong
 * key, a bad address) is not, because it would only be refused again. Throws with the reason when it did not go out.
 * Gives Brevo's id for it, to ask later what became of it; null when it gave none.
 */
export async function sendSupportEmail(mail: SupportEmail, deps: MailerDeps): Promise<string | null> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const body = JSON.stringify({
    sender: { name: 'TheraNet', email: deps.supportEmail },
    to: [mail.to ?? { email: deps.supportEmail }],
    ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
    subject: mail.subject,
    htmlContent: mail.html,
    textContent: mail.text,
    ...(mail.attachment ? { attachment: mail.attachment } : {}),
  });
  for (let attempt = 0; ; attempt++) {
    let reason: string;
    let again = true;
    try {
      const response = await deps.fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'api-key': deps.apiKey },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.ok) {
        const taken = (await response.json().catch(() => null)) as { messageId?: unknown } | null;
        return typeof taken?.messageId === 'string' ? taken.messageId : null;
      }
      reason = `Brevo ${response.status}: ${(await response.text()).slice(0, 300)}`;
      again = response.status === 429 || response.status >= 500;
    } catch (error) {
      reason = `Brevo not reached: ${error instanceof Error ? error.message : String(error)}`;
    }
    if (!again || attempt >= RETRY_AFTER_MS.length) throw new Error(reason);
    await sleep(RETRY_AFTER_MS[attempt]);
  }
}

/** Sends every email of one kind that is due. One that fails stays unsent, so the next run of the timer tries it again, and it never holds up the others. */
export async function sendDue<T extends { attempt: number }>(
  kind: { name: string; id: (row: T) => string; mail: (row: T) => SupportEmail },
  db: { claim: () => Promise<T[]>; markSent: (id: string, brevoId: string | null) => Promise<void> },
  deps: MailerDeps,
  log: (message: string) => void = console.error
): Promise<{ sent: number; failed: number }> {
  const summary = { sent: 0, failed: 0 };
  for (const row of await db.claim()) {
    try {
      const brevoId = await sendSupportEmail(kind.mail(row), deps);
      await db.markSent(kind.id(row), brevoId);
      summary.sent++;
    } catch (error) {
      summary.failed++;
      log(`${kind.name} ${kind.id(row)}: email not sent (try ${row.attempt}): ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return summary;
}

interface PlanRequestStore {
  claim: () => Promise<PlanRequestRow[]>;
  markSent: (requestId: string) => Promise<void>;
  markPaymentSent: (requestId: string) => Promise<void>;
}
const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Sends the customer the payment details once, and returns what to tell support about it. Never throws. */
async function sendPaymentDetails(row: PlanRequestRow, db: PlanRequestStore, deps: MailerDeps, log: (message: string) => void): Promise<string> {
  if (row.payment_emailed_at) return 'Sent';
  const mail = paymentEmail(row, deps.payee ?? null, deps.appOrigin ?? APP_ORIGIN);
  if ('skip' in mail) return `Not sent: ${mail.skip}.${row.price?.hold === 'covered' ? '' : ' Please send the price yourself.'}`;
  const { asked, upiUri, ...email } = mail;
  try {
    // The email says everything the code does, so it goes without one rather than not at all.
    const qr = await deps.qrPng?.(upiUri).catch((error) => log(`plan request ${row.request_id}: no QR code: ${reasonOf(error)}`));
    await sendSupportEmail(
      qr
        ? { ...email, attachment: [{ name: 'theranet-upi-qr.png', content: qr }] }
        : { ...email, html: email.html.replace(QR_LINE, ''), text: email.text.replace(QR_LINE, '') },
      deps
    );
  } catch (error) {
    log(`plan request ${row.request_id}: payment email not sent: ${reasonOf(error)}`);
    return 'Could not be sent. Please send the price yourself.';
  }
  await db.markPaymentSent(row.request_id).catch((error) => log(`plan request ${row.request_id}: payment email sent but not recorded: ${reasonOf(error)}`));
  return `Sent, asking for ${asked}`;
}

/**
 * Emails every plan request that is due. One that fails is logged and stays unsent, so the next run of the timer tries it
 * again (`claim_plan_request_emails` spaces the tries out). One failure never holds up the others. The customer's payment
 * details go first, so that the email to support can say whether they did.
 */
export async function sendDuePlanRequests(
  db: PlanRequestStore,
  deps: MailerDeps,
  log: (message: string) => void = console.error
): Promise<{ sent: number; failed: number }> {
  const summary = { sent: 0, failed: 0 };
  for (const row of await db.claim()) {
    try {
      await sendSupportEmail(planRequestEmail(row, await sendPaymentDetails(row, db, deps, log), paymentWhatsApp(row, deps.payee ?? null, deps.appOrigin ?? APP_ORIGIN)), deps);
      await db.markSent(row.request_id);
      summary.sent++;
    } catch (error) {
      summary.failed++;
      log(`plan request ${row.request_id}: email not sent (try ${row.attempt}): ${reasonOf(error)}`);
    }
  }
  return summary;
}
