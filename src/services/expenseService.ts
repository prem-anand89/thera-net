import type { ClinicExpense, ExpenseCategory, ExpenseMode } from '@/domain/expenses';
import type { Paise } from '@/domain/money';
import type { ExpenseRepo } from '@/repositories/expenseRemote';

export interface SaveExpenseInput {
  id?: string;
  expenseDate: string;
  category: ExpenseCategory;
  amountPaise: Paise;
  vendor?: string | null;
  paymentMode?: ExpenseMode | null;
  note?: string | null;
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
        deleted: false,
        updatedAt: new Date().toISOString(),
      };
      await repo.put(row);
      return row;
    },

    async remove(id: string): Promise<void> {
      await repo.remove(id);
    },
  };
}
