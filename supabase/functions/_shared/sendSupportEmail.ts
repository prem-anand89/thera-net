import type { PlanRequestRow, SupportEmail } from './supportEmails.ts';
import { planRequestEmail } from './supportEmails.ts';

export interface MailerDeps {
  apiKey: string;
  supportEmail: string;
  fetch: typeof fetch;
  /** Waits between tries; replaced in tests. */
  sleep?: (ms: number) => Promise<void>;
}

/** One try, then again after 1 and 4 seconds. */
const RETRY_AFTER_MS = [1_000, 4_000];
const TIMEOUT_MS = 10_000;

/**
 * Sends one email to the support inbox. A dropped connection, a busy or a broken Brevo is tried again; a refusal (a wrong
 * key, a bad address) is not, because it would only be refused again. Throws with the reason when it did not go out.
 */
export async function sendSupportEmail(mail: SupportEmail, deps: MailerDeps): Promise<void> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const body = JSON.stringify({
    sender: { name: 'TheraNet', email: deps.supportEmail },
    to: [{ email: deps.supportEmail }],
    ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
    subject: mail.subject,
    htmlContent: mail.html,
    textContent: mail.text,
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
      if (response.ok) return;
      reason = `Brevo ${response.status}: ${(await response.text()).slice(0, 300)}`;
      again = response.status === 429 || response.status >= 500;
    } catch (error) {
      reason = `Brevo not reached: ${error instanceof Error ? error.message : String(error)}`;
    }
    if (!again || attempt >= RETRY_AFTER_MS.length) throw new Error(reason);
    await sleep(RETRY_AFTER_MS[attempt]);
  }
}

/**
 * Emails every plan request that is due. One that fails is logged and stays unsent, so the next run of the timer tries it
 * again (`claim_plan_request_emails` spaces the tries out). One failure never holds up the others.
 */
export async function sendDuePlanRequests(
  db: { claim: () => Promise<PlanRequestRow[]>; markSent: (requestId: string) => Promise<void> },
  deps: MailerDeps,
  log: (message: string) => void = console.error
): Promise<{ sent: number; failed: number }> {
  const summary = { sent: 0, failed: 0 };
  for (const row of await db.claim()) {
    try {
      await sendSupportEmail(planRequestEmail(row), deps);
      await db.markSent(row.request_id);
      summary.sent++;
    } catch (error) {
      summary.failed++;
      log(`plan request ${row.request_id}: email not sent (try ${row.attempt}): ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return summary;
}
