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

  /** Tells TheraNet's owner that this clinic looked at the plans. Nothing waits for it, and nothing shows if it fails. */
  async noteLook(clinicId: UUID): Promise<void> {
    try {
      await supabaseOrThrow().rpc('note_plan_look', { p_clinic: clinicId });
    } catch {
      // Only a count.
    }
  },

  /**
   * Saves the request. The database tells TheraNet's support inbox (`plan_requests_email`), and keeps trying until the
   * email has gone out, so nothing here depends on this tab staying open. Returns the request's id, for its payment page.
   */
  async send(clinic: { id: UUID; name: string }, offer: Pick<PlanOffer, 'tier' | 'source' | 'feature'> & { billing?: PlanBilling | null }): Promise<UUID> {
    const { data, error } = await supabaseOrThrow().rpc('request_plan', {
      p_clinic: clinic.id,
      p_tier: offer.tier,
      p_source: offer.source,
      p_feature: offer.feature,
      ...(offer.billing ? { p_billing: offer.billing } : {}),
    });
    if (error) throw new Error(error.message);
    return data as UUID;
  },
};
