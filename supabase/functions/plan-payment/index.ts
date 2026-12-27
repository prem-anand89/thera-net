import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.47.0';
import { applyCors, corsHeaders } from '../_shared/cors.ts';
import { paymentPage, renewalPage, type PriceFacts, type RenewalRow } from '../_shared/paymentEmail.ts';

/**
 * What the payment page (`/pay/<id>`) shows, for a plan request or for a clinic's renewal link. No login: the link is the
 * key, and the id cannot be guessed. It answers with the clinic's name, the plan, the price and where to pay, and nothing about a person. The UPI
 * ID comes from here and never from the link, so nobody can make a TheraNet page that pays someone else.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

serve(async (req) => applyCors(req, await handle(req)));

async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const { request } = ((await req.json().catch(() => null)) ?? {}) as { request?: unknown };
    if (typeof request !== 'string' || !UUID.test(request)) return json(paymentPage(null, null));
    const url = Deno.env.get('SUPABASE_URL');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !serviceKey) throw new Error('Server is not configured.');
    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data, error } = await admin.rpc('plan_request_payment', { p_request: request });
    if (error) throw new Error(`plan_request_payment: ${error.message}`);
    const row = ((data ?? []) as (PriceFacts & { closed: boolean })[])[0] ?? null;
    const id = Deno.env.get('PAYMENT_UPI_ID');
    const name = Deno.env.get('PAYMENT_UPI_NAME');
    const payee = id && name ? { id, name } : null;
    if (row) return json(paymentPage(row, payee));
    const renewal = await admin.rpc('plan_renewal_payment', { p_link: request });
    if (renewal.error) throw new Error(`plan_renewal_payment: ${renewal.error.message}`);
    return json(renewalPage((renewal.data ?? null) as RenewalRow | null, payee));
  } catch (error) {
    console.error('plan-payment:', error instanceof Error ? error.message : String(error));
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
}
