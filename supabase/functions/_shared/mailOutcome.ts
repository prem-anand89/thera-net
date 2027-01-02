/** What became of an email after Brevo took it. Pure but for `brevoEvents`, so the app's tests can read it. */
import type { MailerDeps } from './sendSupportEmail.ts';

export type MailOutcome = 'delivered' | 'opened' | 'delayed' | 'bounced' | 'blocked' | 'spam';
export interface BrevoEvent {
  messageId?: string;
  event?: string;
  reason?: string;
}

/** The first of these that happened says it best: one that was opened did arrive, and one that arrived is no longer late. */
const ORDER: [MailOutcome, string[]][] = [
  ['spam', ['spam', 'complaint', 'complaints']],
  ['opened', ['opened', 'uniqueopened', 'clicks', 'click']],
  // A mail app's own server fetched the pictures: it arrived, and nobody need have read it.
  ['delivered', ['delivered', 'loadedbyproxy']],
  ['bounced', ['hardbounces', 'hardbounce', 'bounces', 'invalid', 'invalidemail']],
  ['blocked', ['blocked', 'error', 'unsubscribed']],
  ['delayed', ['softbounces', 'softbounce', 'deferred']],
];
const plain = (name: string | undefined) => (name ?? '').toLowerCase().replace(/[^a-z]/g, '');

/** Null while Brevo only has it as sent. */
export function outcomeOf(events: BrevoEvent[]): { outcome: MailOutcome; reason: string | null } | null {
  for (const [outcome, names] of ORDER) {
    const hit = events.find((e) => names.includes(plain(e.event)));
    if (hit) return { outcome, reason: outcome === 'delivered' || outcome === 'opened' ? null : (hit.reason ?? null) };
  }
  return null;
}

/** Everything Brevo knows of the last week's emails, newest first. One question for all: Brevo takes only 5 of these a minute. */
export async function brevoEvents(deps: Pick<MailerDeps, 'apiKey' | 'fetch'>): Promise<BrevoEvent[]> {
  // `claim_message_checks` stops after 7 days; today counts as one of Brevo's days. 5000 is the most it gives.
  const response = await deps.fetch('https://api.brevo.com/v3/smtp/statistics/events?days=8&limit=5000', {
    headers: { Accept: 'application/json', 'api-key': deps.apiKey },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Brevo ${response.status}: ${(await response.text()).slice(0, 300)}`);
  const body = (await response.json()) as { events?: BrevoEvent[] };
  return body.events ?? [];
}

/** Saves what became of every email that is due. Those Brevo says nothing of yet are asked about again later. */
export async function checkOutcomes(
  db: { claim: () => Promise<{ message_id: string; brevo_id: string }[]>; save: (id: string, outcome: MailOutcome, reason: string | null) => Promise<void> },
  deps: Pick<MailerDeps, 'apiKey' | 'fetch'>,
  log: (message: string) => void = console.error
): Promise<number> {
  const due = await db.claim();
  if (!due.length) return 0;
  const events = await brevoEvents(deps);
  let known = 0;
  for (const row of due) {
    const found = outcomeOf(events.filter((e) => e.messageId === row.brevo_id));
    if (!found) continue;
    try {
      await db.save(row.message_id, found.outcome, found.reason);
      known++;
    } catch (error) {
      log(`message ${row.message_id}: outcome not saved: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return known;
}
