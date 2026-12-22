import type { ClinicExpense, RecurringExpense } from '@/domain/expenses';
import type { Paise } from '@/domain/money';
import type { UUID } from '@/domain/types';
import { getSupabase } from '@/lib/supabase';
import { domainToRow, rowToDomain } from './rowMapping';

/**
 * Clinic expenses are server-only (Invariant P1): never cached in Dexie, queued in the outbox,
 * or written to backup files. RLS enforces `hr_can_manage(clinic_id)`.
 */
export const EXPENSE_OFFLINE_MESSAGE = 'Expenses need an internet connection.';

function client() {
  const supabase = getSupabase();
  if (!supabase) throw new Error(EXPENSE_OFFLINE_MESSAGE);
  return supabase;
}

function fail(error: { message: string } | null): never {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  throw new Error(offline ? EXPENSE_OFFLINE_MESSAGE : (error?.message ?? 'Could not reach the server.'));
}

export interface PostRecurringOptions {
  templateIds?: UUID[];
  overrides?: Record<UUID, Paise>;
}

export interface ExpenseRepo {
  listByRange(clinicId: string, from: string, to: string): Promise<ClinicExpense[]>;
  put(expense: ClinicExpense): Promise<void>;
  remove(id: string): Promise<void>;
  listRecurring(clinicId: string): Promise<RecurringExpense[]>;
  putRecurring(template: RecurringExpense): Promise<void>;
  removeRecurring(id: string): Promise<void>;
  postRecurring(clinicId: string, year: number, month: number, opts?: PostRecurringOptions): Promise<number>;
}

function isMissingTableOrColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    error.code === '42703' ||
    error.code === 'PGRST204' ||
    Boolean(error.message?.includes('schema cache'))
  );
}

export const remoteExpenses: ExpenseRepo = {
  async listByRange(clinicId, from, to) {
    const { data, error } = await client()
      .from('clinic_expenses')
      .select('*')
      .eq('clinic_id', clinicId)
      .eq('deleted', false)
      .gte('expense_date', from)
      .lte('expense_date', to)
      .order('expense_date', { ascending: false })
      .order('created_at', { ascending: false });
    if (error) fail(error);
    return (data ?? []).map((r) => {
      const mapped = rowToDomain<ClinicExpense>(r);
      return {
        ...mapped,
        recurringId: mapped.recurringId ?? null,
        recurringMonth: mapped.recurringMonth ?? null,
        staffId: mapped.staffId ?? null,
      };
    });
  },
  async put(expense) {
    const basePayload: Record<string, unknown> = {
      id: expense.id,
      clinicId: expense.clinicId,
      expenseDate: expense.expenseDate,
      category: expense.category,
      amountPaise: expense.amountPaise,
      vendor: expense.vendor,
      paymentMode: expense.paymentMode,
      note: expense.note,
      deleted: expense.deleted,
      updatedAt: expense.updatedAt,
    };
    const fullPayload: Record<string, unknown> = {
      ...basePayload,
      recurringId: expense.recurringId ?? null,
      recurringMonth: expense.recurringMonth ?? null,
      staffId: expense.staffId ?? null,
    };
    const { error } = await client().from('clinic_expenses').upsert(domainToRow(fullPayload));
    if (error) {
      if (
        isMissingTableOrColumnError(error) &&
        expense.recurringId == null &&
        expense.recurringMonth == null &&
        expense.staffId == null
      ) {
        const retry = await client().from('clinic_expenses').upsert(domainToRow(basePayload));
        if (retry.error) fail(retry.error);
        return;
      }
      fail(error);
    }
  },
  async remove(id) {
    const { error } = await client().from('clinic_expenses').update({ deleted: true }).eq('id', id);
    if (error) fail(error);
  },
  async listRecurring(clinicId) {
    const { data, error } = await client()
      .from('clinic_recurring_expenses')
      .select('*')
      .eq('clinic_id', clinicId)
      .eq('deleted', false)
      .order('day_of_month', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) {
      if (isMissingTableOrColumnError(error)) return [];
      fail(error);
    }
    return (data ?? []).map((r) => rowToDomain<RecurringExpense>(r));
  },
  async putRecurring(template) {
    const { error } = await client()
      .from('clinic_recurring_expenses')
      .upsert(domainToRow({ ...template }));
    if (error) fail(error);
  },
  async removeRecurring(id) {
    const { error } = await client()
      .from('clinic_recurring_expenses')
      .update({ deleted: true })
      .eq('id', id);
    if (error) fail(error);
  },
  async postRecurring(clinicId, year, month, opts) {
    const { data, error } = await client().rpc('post_recurring_expenses', {
      p_clinic: clinicId,
      p_year: year,
      p_month: month,
      p_template_ids: opts?.templateIds && opts.templateIds.length > 0 ? opts.templateIds : null,
      p_overrides: opts?.overrides ?? {},
    });
    if (error) fail(error);
    return Number(data ?? 0);
  },
};
