import type { PaidTier, PlanBilling, PlanOffer } from '@/domain/planOffer';
import type { UUID } from '@/domain/types';
import { getSupabase } from '@/lib/supabase';
import { rowToDomain } from '@/repositories/rowMapping';

/** An upgrade this clinic has asked for and not got an answer to yet (`plan_requests`, server-only, admins read). */
export interface PlanRequest {
  id: UUID;
  requestedTier: PaidTier;
  createdAt: string;
}

function supabaseOrThrow() {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase is not configured');
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('This needs a connection — reconnect and try again.');
  }
  return supabase;
}

export const planRequestService = {
  async open(clinicId: UUID): Promise<PlanRequest[]> {
    const { data, error } = await supabaseOrThrow()
      .from('plan_requests')
      .select('id, requested_tier, created_at')
      .eq('clinic_id', clinicId)
      .is('handled_at', null)
      .order('created_at');
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => rowToDomain<PlanRequest>(r));
  },

  /**
   * Saves the request, then emails TheraNet's support inbox through the same function as Help & feedback. The saved
   * request is what counts: an email that does not go out is not an error for the person asking.
   */
  async send(clinic: { id: UUID; name: string }, offer: Pick<PlanOffer, 'tier' | 'source' | 'feature'> & { billing?: PlanBilling | null }, emailText: string): Promise<void> {
    const supabase = supabaseOrThrow();
    const { error } = await supabase.rpc('request_plan', {
      p_clinic: clinic.id,
      p_tier: offer.tier,
      p_source: offer.source,
      p_feature: offer.feature,
      ...(offer.billing ? { p_billing: offer.billing } : {}),
    });
    if (error) throw new Error(error.message);
    void supabase.functions
      .invoke('brevo-mailer', { body: { type: 'feedback', category: 'support', message: emailText, clinicId: clinic.id } })
      .catch(() => undefined);
  },
};
