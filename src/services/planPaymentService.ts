import type { Paise } from '@/domain/money';
import type { UUID } from '@/domain/types';
import { getSupabase } from '@/lib/supabase';

export interface PlanPrice {
  period: 'year' | 'month';
  /** What is left to pay. */
  amountPaise: Paise;
  /** An upgrade: the plan's price, and the unused part of what they paid that comes off it. */
  less: { pricePaise: Paise; creditPaise: Paise } | null;
  /** Opens a UPI app, or goes in a QR code, with everything filled in. */
  upiUri: string;
}
/** `ask`: TheraNet has to work out the price first (no payment recorded for the present plan, no UPI ID set). */
export type PlanPayment =
  | { state: 'unknown' | 'closed' }
  | { state: 'ask'; renewal: boolean }
  /** A renewal: `paid` until far enough ahead, or `covered` by credit. `checking`: they said they have paid; the plan is on. */
  | { state: 'paid' | 'covered' | 'checking'; clinic: string; plan: string; until: string }
  /** Credit pays for a whole upgrade. */
  | { state: 'coveredUpgrade'; clinic: string; plan: string }
  /** `renewal`: they have the plan already. The choice's amount is the price less the credit. `canSayPaid`: the page may offer "I have paid". */
  | { state: 'pay'; clinic: string; plan: string; upiId: string; upiName: string; choices: PlanPrice[]; renewal: { until: string; pricePaise: Paise; creditPaise: Paise } | null; canSayPaid: boolean };

/** Why "I have paid" was not taken. `used`: the number is on another payment; `price`: the amount has changed; `blocked`: a person has to look first. */
export type SayPaidRefusal = 'reference' | 'used' | 'price' | 'blocked' | 'closed';

async function ask(body: object) {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase is not configured');
  const { data, error } = await supabase.functions.invoke('plan-payment', { body });
  if (error) throw new Error(error.message);
  return data;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toPayment(data: any): PlanPayment {
  if (data?.state === 'covered' && !data.until) return { state: 'coveredUpgrade', clinic: data.clinic, plan: data.plan };
  if (data?.state === 'paid' || data?.state === 'covered' || data?.state === 'checking') return { state: data.state, clinic: data.clinic, plan: data.plan, until: data.until };
  if (data?.state !== 'pay') return data?.state === 'ask' ? { state: 'ask', renewal: data.renewal === true } : { state: data?.state === 'closed' ? 'closed' : 'unknown' };
  const choices = (data.choices as { period: 'year' | 'month'; amount: number; price?: number; credit?: number; upiUri: string }[]).map((c) => ({
    period: c.period, amountPaise: c.amount * 100, upiUri: c.upiUri, less: c.price && c.credit ? { pricePaise: c.price * 100, creditPaise: c.credit * 100 } : null,
  }));
  return { state: 'pay', clinic: data.clinic, plan: data.plan, upiId: data.upiId, upiName: data.upiName, choices, renewal: data.renewal ? { until: data.renewal.until, pricePaise: data.renewal.price * 100, creditPaise: data.renewal.credit * 100 } : null, canSayPaid: data.canSayPaid === true };
}

/** How to pay for a plan request or a renewal, from the `plan-payment` function. No login needed: the link's id is the key. */
export const planPaymentService = {
  async details(requestId: UUID): Promise<PlanPayment> {
    return toPayment(await ask({ request: requestId }));
  },

  /** They typed the UPI reference of their payment: the plan is on now, or why not. */
  async sayPaid(requestId: UUID, price: PlanPrice, reference: string): Promise<PlanPayment | { refused: SayPaidRefusal }> {
    const data = await ask({ request: requestId, paid: { period: price.period, amount: price.amountPaise / 100, reference } });
    return data?.state === 'refused' ? { refused: data.reason } : toPayment(data);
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
