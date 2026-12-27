import type { Paise } from '@/domain/money';
import type { UUID } from '@/domain/types';
import { getSupabase } from '@/lib/supabase';

export interface PlanPrice {
  period: 'year' | 'month';
  amountPaise: Paise;
  /** Opens a UPI app, or goes in a QR code, with everything filled in. */
  upiUri: string;
}
/** `ask`: TheraNet has to work out the price first (an extra clinic, unused days on a plan, no UPI ID set). */
export type PlanPayment =
  | { state: 'unknown' | 'closed' | 'ask' }
  | { state: 'pay'; clinic: string; plan: string; upiId: string; upiName: string; choices: PlanPrice[] };

/** How to pay for a plan request, from the `plan-payment` function. No login needed: the request's id is the key. */
export const planPaymentService = {
  async details(requestId: UUID): Promise<PlanPayment> {
    const supabase = getSupabase();
    if (!supabase) throw new Error('Supabase is not configured');
    const { data, error } = await supabase.functions.invoke('plan-payment', { body: { request: requestId } });
    if (error) throw new Error(error.message);
    if (data?.state !== 'pay') return { state: data?.state === 'closed' || data?.state === 'ask' ? data.state : 'unknown' };
    const choices = (data.choices as { period: 'year' | 'month'; amount: number; upiUri: string }[]).map((c) => ({ period: c.period, amountPaise: c.amount * 100, upiUri: c.upiUri }));
    return { state: 'pay', clinic: data.clinic, plan: data.plan, upiId: data.upiId, upiName: data.upiName, choices };
  },

  /** The same id when it can be paid now, else null. Never throws. */
  async payable(requestId: UUID | null): Promise<UUID | null> {
    if (!requestId) return null;
    try {
      return (await this.details(requestId)).state === 'pay' ? requestId : null;
    } catch {
      return null;
    }
  },
};
