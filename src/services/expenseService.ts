import type {
  ClinicExpense,
  ExpenseCategory,
  ExpenseMode,
  RecurringExpense,
  RecurringExpenseCategory,
} from '@/domain/expenses';
import type { Paise } from '@/domain/money';
import type { UUID } from '@/domain/types';
import type { ExpenseRepo, PostRecurringOptions } from '@/repositories/expenseRemote';

export interface SaveExpenseInput {
  id?: string;
  expenseDate: string;
  category: ExpenseCategory;
  amountPaise: Paise;
  vendor?: string | null;
  paymentMode?: ExpenseMode | null;
  note?: string | null;
  recurringId?: UUID | null;
  recurringMonth?: string | null;
  staffId?: UUID | null;
}

export interface SaveRecurringExpenseInput {
  id?: string;
  staffId?: UUID | null;
  category: RecurringExpenseCategory;
  amountPaise: Paise;
  vendor?: string | null;
  paymentMode?: ExpenseMode | null;
  note?: string | null;
  dayOfMonth: number;
  startsFrom: string;
  active?: boolean;
}

function monthRange(year: number, month: number): { from: string; to: string } {
  const pad = (n: number) => String(n).padStart(2, '0');
  const lastDay = new Date(year, month, 0).getDate();
  return {
    from: `${year}-${pad(month)}-01`,
    to: `${year}-${pad(month)}-${pad(lastDay)}`,
  };
}

export function createExpenseService(repo: ExpenseRepo) {
  return {
    async listMonth(clinicId: string, year: number, month: number): Promise<ClinicExpense[]> {
      const { from, to } = monthRange(year, month);
      return repo.listByRange(clinicId, from, to);
    },

    async save(clinicId: string, input: SaveExpenseInput): Promise<ClinicExpense> {
      if (!input.expenseDate) throw new Error('Enter a date for this expense.');
      if (!input.amountPaise || input.amountPaise <= 0) throw new Error('Enter an amount greater than zero.');
      const row: ClinicExpense = {
        id: input.id ?? crypto.randomUUID(),
        clinicId,
        expenseDate: input.expenseDate,
        category: input.category,
        amountPaise: input.amountPaise,
        vendor: input.vendor?.trim() || null,
        paymentMode: input.paymentMode || null,
        note: input.note?.trim() || null,
        recurringId: input.recurringId ?? null,
        recurringMonth: input.recurringMonth ?? null,
        staffId: input.staffId ?? null,
        deleted: false,
        updatedAt: new Date().toISOString(),
      };
      await repo.put(row);
      return row;
    },

    async remove(id: string): Promise<void> {
      await repo.remove(id);
    },

    async listRecurring(clinicId: string): Promise<RecurringExpense[]> {
      return repo.listRecurring(clinicId);
    },

    async saveRecurring(clinicId: string, input: SaveRecurringExpenseInput): Promise<RecurringExpense> {
      if (!input.amountPaise || input.amountPaise <= 0) {
        throw new Error('Enter an amount greater than zero.');
      }
      const day = Math.trunc(input.dayOfMonth);
      if (!Number.isFinite(day) || day < 1 || day > 31) {
        throw new Error('Day of month must be between 1 and 31.');
      }
      if (!/^\d{4}-\d{2}-01$/.test(input.startsFrom)) {
        throw new Error('Start month must be the first day of a month.');
      }
      const row: RecurringExpense = {
        id: input.id ?? crypto.randomUUID(),
        clinicId,
        staffId: input.staffId ?? null,
        category: input.category,
        amountPaise: input.amountPaise,
        vendor: input.vendor?.trim() || null,
        paymentMode: input.paymentMode || null,
        note: input.note?.trim() || null,
        dayOfMonth: day,
        startsFrom: input.startsFrom,
        active: input.active ?? true,
        deleted: false,
        updatedAt: new Date().toISOString(),
      };
      await repo.putRecurring(row);
      return row;
    },

    async removeRecurring(id: string): Promise<void> {
      await repo.removeRecurring(id);
    },

    async postRecurring(
      clinicId: string,
      year: number,
      month: number,
      opts?: PostRecurringOptions
    ): Promise<number> {
      return repo.postRecurring(clinicId, year, month, opts);
    },
  };
}
