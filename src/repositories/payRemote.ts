import type { TherapistPayRule } from '@/domain/therapistPay';
import type { TherapistPayPayment } from '@/domain/types';
import { getSupabase } from '@/lib/supabase';
import { domainToRow, rowToDomain } from './rowMapping';
import type { TherapistPayPaymentRepo, TherapistPayRuleRepo } from './types';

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
