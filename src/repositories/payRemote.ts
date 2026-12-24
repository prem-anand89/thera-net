import type { TherapistPayRule } from '@/domain/therapistPay';
import type { PayMethod, TherapistPayPayment } from '@/domain/types';
import type { Paise } from '@/domain/money';
import { getSupabase } from '@/lib/supabase';
import { domainToRow, rowToDomain } from './rowMapping';
import type { MyPayslipMonth, PayAdjustment, PayMonthLine, PayMonthStatus, PayslipRequest, PayslipStatus } from '@/domain/payAdjustments';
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
    return (data ?? []).map((r) => {
      const mapped = rowToDomain<TherapistPayRule>(r);
      return {
        ...mapped,
        defaultPtPaise: mapped.defaultPtPaise ?? null,
        defaultTdsPct: mapped.defaultTdsPct == null ? null : Number(mapped.defaultTdsPct),
        fixedParts: Array.isArray(mapped.fixedParts) && mapped.fixedParts.length ? mapped.fixedParts : null,
      };
    });
  },
  async put(rule) {
    const basePayload: Record<string, unknown> = {
      id: rule.id,
      clinicId: rule.clinicId,
      therapistId: rule.therapistId,
      effectiveFrom: rule.effectiveFrom,
      monthlySalaryPaise: rule.monthlySalaryPaise,
      components: rule.components,
      deleted: rule.deleted,
      updatedAt: rule.updatedAt,
    };
    if (rule.createdBy !== undefined) basePayload.createdBy = rule.createdBy;
    if (rule.updatedBy !== undefined) basePayload.updatedBy = rule.updatedBy;
    const fullPayload: Record<string, unknown> = {
      ...basePayload,
      defaultPtPaise: rule.defaultPtPaise ?? null,
      defaultTdsPct: rule.defaultTdsPct ?? null,
      fixedParts: rule.fixedParts?.length ? rule.fixedParts : null,
    };
    const { error } = await client().from('therapist_pay_rules').upsert(domainToRow(fullPayload));
    if (error) {
      const missingCol =
        error.code === '42703' ||
        error.code === 'PGRST204' ||
        Boolean(error.message?.includes('schema cache'));
      if (missingCol && rule.defaultPtPaise == null && rule.defaultTdsPct == null && !rule.fixedParts?.length) {
        const retry = await client().from('therapist_pay_rules').upsert(domainToRow(basePayload));
        if (retry.error) fail(retry.error);
        return;
      }
      fail(error);
    }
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
  async listLossOfPay(clinicId) {
    const { data, error } = await client()
      .from('pay_adjustments')
      .select('*')
      .eq('clinic_id', clinicId)
      .eq('kind', 'loss_of_pay')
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
  async myPay(clinicId) {
    const { data, error } = await client().rpc('list_my_pay', { p_clinic: clinicId });
    if (error) fail(error);
    type Raw = { year: number; month: number; therapist_id: string; therapist_name: string; plan_text: string | null; visit_counts: Record<string, unknown>; earnings: PayMonthLine['earnings']; adjustments: PayMonthLine['adjustments']; total_earnings_paise: number; total_deductions_paise: number; net_pay_paise: number; payments: { id: string; amount_paise: number; paid_date: string | null; method: PayMethod | null; reference: string | null }[] };
    return ((data ?? []) as Raw[]).map((r) => ({
      year: r.year,
      month: r.month,
      line: {
        therapistId: r.therapist_id,
        therapistName: r.therapist_name,
        planText: r.plan_text,
        visitCounts: r.visit_counts ?? {},
        earnings: r.earnings ?? [],
        adjustments: r.adjustments ?? [],
        totalEarningsPaise: r.total_earnings_paise as Paise,
        totalDeductionsPaise: r.total_deductions_paise as Paise,
        netPayPaise: r.net_pay_paise as Paise,
      },
      payments: (r.payments ?? []).map((p) => ({ id: p.id, amountPaise: p.amount_paise as Paise, paidDate: p.paid_date, method: p.method, reference: p.reference })),
    }));
  },
  async myPayslips(clinicId) {
    const { data, error } = await client().rpc('list_my_payslips', { p_clinic: clinicId });
    if (error) fail(error);
    type Raw = { year: number; month: number; status: PayslipStatus; decline_note: string | null; revised_at?: string | null };
    return ((data ?? []) as Raw[]).map((r): MyPayslipMonth => ({ year: r.year, month: r.month, status: r.status, declineNote: r.decline_note, revisedAt: r.revised_at ?? null }));
  },
  async requestPayslip(clinicId, year, month) {
    const { error } = await client().rpc('request_payslip', { p_clinic: clinicId, p_year: year, p_month: month });
    if (error) fail(error);
  },
  async listPayslipRequests(clinicId) {
    const { data, error } = await client().rpc('list_payslip_requests', { p_clinic: clinicId });
    if (error) fail(error);
    type Raw = { id: string; therapist_id: string; therapist_name: string; year: number; month: number; requested_at: string };
    return ((data ?? []) as Raw[]).map((r): PayslipRequest => ({ id: r.id, therapistId: r.therapist_id, therapistName: r.therapist_name, year: r.year, month: r.month, requestedAt: r.requested_at }));
  },
  async decidePayslipRequest(requestId, issue, note) {
    const { error } = await client().rpc('decide_payslip_request', { p_request: requestId, p_issue: issue, p_note: note ?? null });
    if (error) fail(error);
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

/** The annual CTC a person was offered (admin-only, server-only record; never calculated with). */
export async function getOfferedCtc(therapistId: string): Promise<Paise | null> {
  const { data, error } = await client().from('team_offer_records').select('annual_ctc_paise').eq('therapist_id', therapistId).maybeSingle();
  if (error) fail(error);
  return data ? (Number(data.annual_ctc_paise) as Paise) : null;
}

/** Saves the offered CTC; null or 0 removes the record. */
export async function saveOfferedCtc(clinicId: string, therapistId: string, annualPaise: Paise | null): Promise<void> {
  if (!annualPaise || annualPaise <= 0) {
    const { error } = await client().from('team_offer_records').delete().eq('therapist_id', therapistId);
    if (error) fail(error);
    return;
  }
  const { error } = await client()
    .from('team_offer_records')
    .upsert({ clinic_id: clinicId, therapist_id: therapistId, annual_ctc_paise: annualPaise }, { onConflict: 'therapist_id' });
  if (error) fail(error);
}
