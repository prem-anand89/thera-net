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
  | { state: 'unknown' | 'closed' }
  | { state: 'ask'; renewal: boolean }
  /** A renewal: `paid` until far enough ahead, or `covered` by credit. */
  | { state: 'paid' | 'covered'; clinic: string; plan: string; until: string }
  /** `renewal`: they have the plan already. The choice's amount is the price less the credit. */
  | { state: 'pay'; clinic: string; plan: string; upiId: string; upiName: string; choices: PlanPrice[]; renewal: { until: string; pricePaise: Paise; creditPaise: Paise } | null };

/** How to pay for a plan request or a renewal, from the `plan-payment` function. No login needed: the link's id is the key. */
export const planPaymentService = {
  async details(requestId: UUID): Promise<PlanPayment> {
    const supabase = getSupabase();
    if (!supabase) throw new Error('Supabase is not configured');
    const { data, error } = await supabase.functions.invoke('plan-payment', { body: { request: requestId } });
    if (error) throw new Error(error.message);
    if (data?.state === 'paid' || data?.state === 'covered') return { state: data.state, clinic: data.clinic, plan: data.plan, until: data.until };
    if (data?.state !== 'pay') return data?.state === 'ask' ? { state: 'ask', renewal: data.renewal === true } : { state: data?.state === 'closed' ? 'closed' : 'unknown' };
    const choices = (data.choices as { period: 'year' | 'month'; amount: number; upiUri: string }[]).map((c) => ({ period: c.period, amountPaise: c.amount * 100, upiUri: c.upiUri }));
    return { state: 'pay', clinic: data.clinic, plan: data.plan, upiId: data.upiId, upiName: data.upiName, choices, renewal: data.renewal ? { until: data.renewal.until, pricePaise: data.renewal.price * 100, creditPaise: data.renewal.credit * 100 } : null };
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
