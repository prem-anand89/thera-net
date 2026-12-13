import type { ClinicExpense } from '@/domain/expenses';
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

export interface ExpenseRepo {
  listByRange(clinicId: string, from: string, to: string): Promise<ClinicExpense[]>;
  put(expense: ClinicExpense): Promise<void>;
  remove(id: string): Promise<void>;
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
    return (data ?? []).map((r) => rowToDomain<ClinicExpense>(r));
  },
  async put(expense) {
    const { error } = await client().from('clinic_expenses').upsert(domainToRow({ ...expense }));
    if (error) fail(error);
  },
  async remove(id) {
    const { error } = await client().from('clinic_expenses').update({ deleted: true }).eq('id', id);
    if (error) fail(error);
  },
};
