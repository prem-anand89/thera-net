import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.47.0';
import { planList, type ListNumbers } from '../_shared/planList.ts';
import { PLAN_WORDS } from '../_shared/planWords.ts';

/**
 * TheraNet's plan list with today's prices, for the website: `/functions/v1/plans`, and `/plans.json` on the app's address.
 * Public, so any website may read it. When it cannot be made it answers 503, never a list with something missing: the
 * website then keeps the one it has.
 */
const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' };

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  try {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data, error } = await supabase.rpc('plan_numbers');
    if (error) throw new Error(error.message);
    return new Response(`${JSON.stringify(planList(PLAN_WORDS, data as ListNumbers), null, 2)}\n`, { headers: { ...headers, 'Cache-Control': 'public, max-age=300' } });
  } catch (e) {
    console.error('plans:', e instanceof Error ? e.message : String(e));
    return new Response('{"error":"The price list is not available. Please try again."}', { status: 503, headers: { ...headers, 'Cache-Control': 'no-store' } });
  }
});
