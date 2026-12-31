import type { UUID } from '@/domain/types';
import type { BillView } from '@/features/invoices/billView';
import { formatDateDMY } from '@/domain/fiscalYear';
import { toLocalDateStr } from '@/domain/schedule';
import { getSupabase } from '@/lib/supabase';

/** What a bill link opens: the bill, a note that it was voided or replaced, or nothing (ended, or never a link). */
export type SharedBill =
  | { state: 'open'; bill: BillView; expiresAt: string }
  | { state: 'withdrawn'; clinicName: string; clinicPhone: string | null }
  | { state: 'ended' };

export function billLinkUrl(token: string, origin: string = window.location.origin): string {
  return `${origin}/b/${encodeURIComponent(token)}`;
}

/** The WhatsApp message: the bill in one line (`billShareText`), then the link and its last day. */
export function billLinkMessage(summary: string, token: string, expiresAt: string): string {
  return `${summary}\n\nView or save your bill: ${billLinkUrl(token)}\nThis link works until ${formatDateDMY(toLocalDateStr(new Date(expiresAt)))}.`;
}

export const billLinkService = {
  /**
   * The bill's private link, showing the bill as it is now. Online only: the server makes the token. Sending the same
   * bill again keeps the link and refreshes what it shows.
   */
  async create(invoiceId: UUID, bill: BillView): Promise<{ token: string; expiresAt: string }> {
    const supabase = getSupabase();
    if (!supabase) throw new Error('Supabase is not configured');
    if (!navigator.onLine) throw new Error('Sending a bill needs a connection. Reconnect and try again.');
    const { data, error } = await supabase.rpc('create_bill_link', { p_invoice_id: invoiceId, p_bill: bill });
    if (error) throw new Error(`Could not send the bill: ${error.message}`);
    return data as { token: string; expiresAt: string };
  },

  /** For the patient's page: no login. */
  async open(token: string): Promise<SharedBill> {
    const supabase = getSupabase();
    if (!supabase) throw new Error('Supabase is not configured');
    const { data, error } = await supabase.rpc('get_shared_bill', { p_token: token });
    if (error) throw new Error(error.message);
    return data as SharedBill;
  },
};
