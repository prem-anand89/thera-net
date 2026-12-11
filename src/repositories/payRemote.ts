import type { TherapistPayRule } from '@/domain/therapistPay';
import type { TherapistPayPayment } from '@/domain/types';
import { getSupabase } from '@/lib/supabase';
import { domainToRow, rowToDomain } from './rowMapping';
import type { PayAdjustment, PayMonthLine, PayMonthStatus } from '@/domain/payAdjustments';
import type { PayMonthRepo, TherapistPayPaymentRepo, TherapistPayRuleRepo } from './types';

/**
 * Therapist pay is server-only (2026-12-11): it is never cached in Dexie, queued in the outbox or written to a
 * backup, so it cannot be read off a shared or lost device. These repos call Supabase directly; RLS lets only a
 * clinic admin read or write. Every call needs a connection and throws `PAY_OFFLINE_MESSAGE` without one.
 */
export const PAY_OFFLINE_MESSAGE = 'Therapist pay needs an internet connection.';

function client() {
  const supabase = getSupabase();
  if (!supabase) throw new Error(PAY_OFFLINE_MESSAGE);
  return supabase;
}

function fail(error: { message: string } | null): never {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  throw new Error(offline ? PAY_OFFLINE_MESSAGE : (error?.message ?? 'Could not reach the server.'));
}

export const remoteTherapistPayRules: TherapistPayRuleRepo = {
  async list(clinicId) {
    const { data, error } = await client()
      .from('therapist_pay_rules')
      .select('*')
      .eq('clinic_id', clinicId)
      .eq('deleted', false);
    if (error) fail(error);
    return (data ?? []).map((r) => rowToDomain<TherapistPayRule>(r));
  },
  async put(rule) {
    const { error } = await client().from('therapist_pay_rules').upsert(domainToRow({ ...rule }));
    if (error) fail(error);
  },
};

export const remoteTherapistPayPayments: TherapistPayPaymentRepo = {
  async listByPeriod(clinicId, year, month) {
    const { data, error } = await client()
      .from('therapist_pay_payments')
      .select('*')
      .eq('clinic_id', clinicId)
      .eq('year', year)
      .eq('month', month)
      .eq('deleted', false);
    if (error) fail(error);
    return (data ?? []).map((r) => rowToDomain<TherapistPayPayment>(r));
  },
  async list(clinicId) {
    const { data, error } = await client()
      .from('therapist_pay_payments')
      .select('*')
      .eq('clinic_id', clinicId)
      .eq('deleted', false);
    if (error) fail(error);
    return (data ?? []).map((r) => rowToDomain<TherapistPayPayment>(r));
  },
  async put(payment) {
    const { error } = await client().from('therapist_pay_payments').upsert(domainToRow({ ...payment }));
    if (error) fail(error);
  },
};

export const remotePayMonths: PayMonthRepo = {
  async listAdjustments(clinicId, year, month) {
    const { data, error } = await client()
      .from('pay_adjustments')
      .select('*')
      .eq('clinic_id', clinicId)
      .eq('year', year)
      .eq('month', month)
      .eq('deleted', false);
    if (error) fail(error);
    return (data ?? []).map((r) => rowToDomain<PayAdjustment>(r));
  },
  async putAdjustment(adjustment) {
    const { error } = await client().from('pay_adjustments').upsert(domainToRow({ ...adjustment }));
    if (error) fail(error);
  },
  async getMonth(clinicId, year, month) {
    const { data, error } = await client().from('pay_months').select('*').eq('clinic_id', clinicId).eq('year', year).eq('month', month).maybeSingle();
    if (error) fail(error);
    return data ? rowToDomain<PayMonthStatus>(data) : null;
  },
  async lines(clinicId, year, month) {
    const { data, error } = await client().from('pay_month_lines').select('*').eq('clinic_id', clinicId).eq('year', year).eq('month', month);
    if (error) fail(error);
    return (data ?? []).map((r) => rowToDomain<PayMonthLine>(r));
  },
  async lock(clinicId, year, month, lines) {
    const { error } = await client().rpc('lock_pay_month', { p_clinic: clinicId, p_year: year, p_month: month, p_lines: lines });
    if (error) fail(error);
  },
  async unlock(clinicId, year, month, reason) {
    const { error } = await client().rpc('unlock_pay_month', { p_clinic: clinicId, p_year: year, p_month: month, p_reason: reason });
    if (error) fail(error);
  },
};

/** Names for "locked by": the clinic's logins by user id (display name, else email). Best effort: empty when it fails. */
export async function memberNames(clinicId: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  try {
    const { data } = await client().rpc('list_clinic_members_with_email', { p_clinic_id: clinicId });
    for (const m of (data ?? []) as { user_id: string; email: string; display_name: string | null }[]) out.set(m.user_id, m.display_name || m.email);
  } catch {
    /* the banner then says "an admin" */
  }
  return out;
}
