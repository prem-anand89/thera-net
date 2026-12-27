import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.47.0';
import { hookAllowed } from '../_shared/hookAuth.ts';

/**
 * Asks the website's host to build it again, so it shows the new prices. Called only by the database (`x-hook-secret`), on the
 * day a price starts or when the owner presses "Rebuild website". The address is the function secret WEBSITE_DEPLOY_HOOK: whoever
 * has it can start builds, so it is never in the code and never in an answer. The result goes back to the owner's screen.
 */
async function rebuild(): Promise<{ ok: boolean; message: string }> {
  const hook = Deno.env.get('WEBSITE_DEPLOY_HOOK');
  if (!hook) return { ok: false, message: 'not_set' };
  if (!hook.startsWith('https://')) return { ok: false, message: 'The saved address does not start with https://' };
  try {
    const response = await fetch(hook, { method: 'POST', signal: AbortSignal.timeout(15_000) });
    return response.ok ? { ok: true, message: 'The website is being rebuilt.' } : { ok: false, message: `The website's host answered with error ${response.status}.` };
  } catch {
    // Never the error itself: it can hold the address.
    return { ok: false, message: 'The website’s host could not be reached.' };
  }
}

serve(async (req) => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  if (!hookAllowed(req)) return json({ error: 'Forbidden' }, 403);
  const { id } = ((await req.json().catch(() => null)) ?? {}) as { id?: unknown };
  if (typeof id !== 'number') return json({ error: 'Missing id' }, 400);
  const result = await rebuild();
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { autoRefreshToken: false, persistSession: false } });
  const { error } = await admin.rpc('mark_website_rebuild', { p_id: id, p_ok: result.ok, p_message: result.message });
  if (error) console.error('website-rebuild:', error.message);
  return json(result);
});
