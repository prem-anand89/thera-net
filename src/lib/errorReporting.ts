/**
 * Minimal, dependency-free error capture. Always logs to the console;
 * additionally POSTs a small JSON payload to VITE_ERROR_WEBHOOK_URL if one
 * is configured (a Slack/Discord incoming webhook, or any endpoint that
 * accepts a JSON body) — otherwise this is a no-op. Deliberately not a
 * full APM SDK: those add real bundle weight for breadcrumbs/replay/source
 * maps this app doesn't need yet, and require an account+DSN this app
 * doesn't have. Swap in Sentry or similar later without touching call sites
 * — everything funnels through reportError().
 */

const WEBHOOK_URL = import.meta.env.VITE_ERROR_WEBHOOK_URL as string | undefined;
const LAST_ERROR_TIME_KEY = 'thera_last_error_time';

/**
 * The page path with anything identifying removed: no query string or hash, patient and other ids replaced, and the
 * single-use tokens in /f/ (feedback), /p/ (patient page), /b/ (bill) and /book/ links hidden.
 */
export function sanitizeUrl(path: string): string {
  const noQuery = path.split(/[?#]/)[0];
  return noQuery
    .replace(/^\/(f|p|b)\/[^/]+/, '/$1/[token]')
    .replace(/^\/book\/[^/]+/, '/book/[clinic]')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '[id]');
}

/**
 * An error's message or stack with what could identify a patient taken out before it is emailed: phone numbers, email
 * addresses, ids, sign-in and page tokens, web address queries, dumped records and the values a database error quotes.
 * A best effort by shape: it cannot recognise a bare name, so never put patient details in an error message.
 */
export function scrubText(text: string): string {
  // A record is dumped in the message, never in the "    at …" lines, so those are kept whatever the message holds.
  const frames = text.search(/\n\s+at /);
  const message = frames < 0 ? text : text.slice(0, frames);
  const clean = message
    .replace(/(?:\[\s*)?\{\s*"[\s\S]*\}(?:\s*\])?/g, '[data]')
    .replace(/(?:\[\s*)?\{\s*"[\s\S]*$/, '[data]')
    .replace(/\)=\([^)]*\)/g, ')=([value])')
    .replace(/(invalid input [^:\n]*: )"[^"]*"/g, '$1"[value]"');
  return (clean + (frames < 0 ? '' : text.slice(frames)))
    .replace(/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g, '[token]')
    .replace(/(https?:\/\/[^\s?#)"']+)[?#][^\s)"']*/g, '$1')
    .replace(/\/(f|p|b)\/[^/?#\s)"']+/g, '/$1/[token]')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '[id]')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]')
    .replace(/[+(]?\d[\d ()-]{7,}\d/g, (m) => (m.replace(/\D/g, '').length >= 10 && !/^\d{4}-\d{2}-\d{2}\b/.test(m) ? '[number]' : m));
}

/** Browser notices about layout timing, not faults: the browser simply measures again on the next frame. */
const HARMLESS = /^ResizeObserver loop (completed with undelivered notifications|limit exceeded)/;

let heldUntil = 0;
/** For this long errors go to the console only: the page is reloading into a new version (see app/appUpdate). */
export function holdReports(ms: number): void {
  heldUntil = Date.now() + ms;
}

export function reportError(error: unknown, context: string): void {
  // Before the rate limit below, so a notice never uses up the report a real error needs.
  if (HARMLESS.test(error instanceof Error ? error.message : String(error))) return;
  console.error(`[${context}]`, error);

  const now = Date.now();
  if (now < heldUntil) return;
  if (typeof sessionStorage !== 'undefined') {
    const lastStr = sessionStorage.getItem(LAST_ERROR_TIME_KEY);
    if (lastStr) {
      const lastTime = parseInt(lastStr, 10);
      if (now - lastTime < 5 * 60 * 1000) {
        return; // Rate limit: max 1 report every 5 minutes per session
      }
    }
    sessionStorage.setItem(LAST_ERROR_TIME_KEY, now.toString());
  }

  const payload = {
    context,
    message: scrubText(error instanceof Error ? error.message : String(error)),
    stack: error instanceof Error && error.stack ? scrubText(error.stack) : undefined,
    url: typeof location !== 'undefined' ? sanitizeUrl(location.pathname) : undefined,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
    time: new Date().toISOString(),
  };

  // Use Supabase Edge Function if available
  import('@/lib/supabase').then(({ getSupabase }) => {
    const supabase = getSupabase();
    if (supabase) {
      // The mailer only accepts signed-in senders; with nobody signed in (a patient page, the booking page) the error
      // stays in the console.
      supabase.auth.getSession().then(({ data }) => {
        if (!data.session) return;
        return supabase.functions.invoke('brevo-mailer', { body: { type: 'error', ...payload } });
      }).catch(() => {});
      return;
    }

    // Fallback to webhook if Supabase isn't ready or configured
    if (!WEBHOOK_URL) return;
    fetch(WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => {});
  }).catch(() => {});
}

export function installGlobalErrorReporting(): void {
  window.addEventListener('error', (e) => reportError(e.error ?? e.message, 'window.onerror'));
  window.addEventListener('unhandledrejection', (e) =>
    reportError(e.reason, 'unhandledrejection')
  );
}
