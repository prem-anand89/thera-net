/** What became of an email after Brevo took it. Pure but for `askBrevo`, so the app's tests can read it. */
import type { MailerDeps } from './sendSupportEmail.ts';

export type MailOutcome = 'delivered' | 'opened' | 'delayed' | 'bounced' | 'blocked' | 'spam';
export interface BrevoEvent {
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

export async function askBrevo(brevoId: string, deps: Pick<MailerDeps, 'apiKey' | 'fetch'>): Promise<BrevoEvent[]> {
  const response = await deps.fetch(`https://api.brevo.com/v3/smtp/statistics/events?limit=50&messageId=${encodeURIComponent(brevoId)}`, {
    headers: { Accept: 'application/json', 'api-key': deps.apiKey },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Brevo ${response.status}: ${(await response.text()).slice(0, 300)}`);
  const body = (await response.json()) as { events?: BrevoEvent[] };
  return body.events ?? [];
}

/** Asks about every email that is due. One that cannot be asked about now is asked again later, and never holds up the others. */
export async function checkOutcomes(
  db: { claim: () => Promise<{ message_id: string; brevo_id: string }[]>; save: (id: string, outcome: MailOutcome, reason: string | null) => Promise<void> },
  deps: Pick<MailerDeps, 'apiKey' | 'fetch'>,
  log: (message: string) => void = console.error
): Promise<number> {
  let known = 0;
  for (const row of await db.claim()) {
    try {
      const found = outcomeOf(await askBrevo(row.brevo_id, deps));
      if (!found) continue;
      await db.save(row.message_id, found.outcome, found.reason);
      known++;
    } catch (error) {
      log(`message ${row.message_id}: outcome not known: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return known;
}
