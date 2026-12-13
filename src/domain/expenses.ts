import type { Paise } from './money';
import type { UUID } from './types';

export const EXPENSE_CATEGORIES = [
  'rent',
  'utilities',
  'supplies',
  'equipment',
  'marketing',
  'software',
  'maintenance',
  'housekeeping',
  'other',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  rent: 'Rent',
  utilities: 'Utilities',
  supplies: 'Supplies & consumables',
  equipment: 'Equipment',
  marketing: 'Marketing',
  software: 'Software & telecom',
  maintenance: 'Maintenance',
  housekeeping: 'Housekeeping',
  other: 'Other',
};

export const EXPENSE_MODES = ['bank', 'upi', 'cash', 'card', 'cheque', 'other'] as const;
export type ExpenseMode = (typeof EXPENSE_MODES)[number];

export const EXPENSE_MODE_LABELS: Record<ExpenseMode, string> = {
  bank: 'Bank transfer',
  upi: 'UPI',
  cash: 'Cash',
  card: 'Card',
  cheque: 'Cheque',
  other: 'Other',
};

/** Payment modes shown in the expense form; UPI is India-only (`isGstIndia`). */
export function expenseModesFor(isIndia: boolean): ExpenseMode[] {
  return isIndia ? [...EXPENSE_MODES] : EXPENSE_MODES.filter((m) => m !== 'upi');
}

export interface ClinicExpense {
  id: UUID;
  clinicId: UUID;
  expenseDate: string;
  category: ExpenseCategory;
  amountPaise: Paise;
  vendor: string | null;
  paymentMode: ExpenseMode | null;
  note: string | null;
  deleted: boolean;
  updatedAt: string;
}

/** Equipment purchases are derived from category (never double-modelled with a separate class field). */
export function isEquipmentExpense(e: Pick<ClinicExpense, 'category'>): boolean {
  return e.category === 'equipment';
}

export interface ExpenseTotals {
  operatingPaise: Paise;
  equipmentPaise: Paise;
  totalPaise: Paise;
  operatingCount: number;
  equipmentCount: number;
}

export function expenseTotals(expenses: readonly Pick<ClinicExpense, 'category' | 'amountPaise' | 'deleted'>[]): ExpenseTotals {
  let operatingPaise = 0;
  let equipmentPaise = 0;
  let operatingCount = 0;
  let equipmentCount = 0;
  for (const e of expenses) {
    if (e.deleted) continue;
    if (isEquipmentExpense(e)) {
      equipmentPaise += e.amountPaise;
      equipmentCount += 1;
    } else {
      operatingPaise += e.amountPaise;
      operatingCount += 1;
    }
  }
  return {
    operatingPaise: operatingPaise as Paise,
    equipmentPaise: equipmentPaise as Paise,
    totalPaise: (operatingPaise + equipmentPaise) as Paise,
    operatingCount,
    equipmentCount,
  };
}

export type OpenPnlPayMode = 'provisional' | 'paid';

/**
 * Sums payroll tax withholdings (`tds` and `professional_tax`) across therapist pay rows.
 * Clinics that remit TDS/PT to the government can opt in to include this in P&L staff cost
 * (whereas `loss_of_pay` and `advance_recovery` genuinely reduce clinic outlay).
 */
export function withheldTaxPaise(
  rows: readonly { adjustments?: readonly { kind: string; amountPaise: number }[] }[]
): Paise {
  let sum = 0;
  for (const r of rows) {
    for (const a of r.adjustments ?? []) {
      if (a.kind === 'tds' || a.kind === 'professional_tax') sum += a.amountPaise;
    }
  }
  return sum as Paise;
}

export interface MonthlyPnlInput {
  /** Clinic share after partner cut (= total billed after discounts for an independent clinic). */
  revenuePaise: Paise;
  grossBilledPaise: Paise;
  tdsPaise: Paise;
  hasPartner: boolean;
  locked: boolean;
  /** On a locked month: sum of locked pay_month_lines net pay. On an open month: live provisional net pay. */
  therapistPayAccruedPaise: Paise;
  /** Actual therapist payments recorded against this month so far. */
  therapistPayPaidPaise: Paise;
  /** Sum of `tds` + `professional_tax` adjustments withheld from therapist net pay this month. */
  therapistWithheldTaxPaise?: Paise;
  /** Clinic option: add withheld TDS & professional tax into therapist cost on Locked / Provisional P&L. */
  includeWithheldTax?: boolean;
  openPayMode: OpenPnlPayMode;
  expenses: readonly Pick<ClinicExpense, 'category' | 'amountPaise' | 'deleted'>[];
}

export interface MonthlyPnl {
  revenueLabel: string;
  revenuePaise: Paise;
  grossBilledPaise: Paise;
  tdsPaise: Paise;
  therapistPayPaise: Paise;
  withheldTaxPaise: Paise;
  withheldTaxAppliedPaise: Paise;
  withheldTaxIncluded: boolean;
  operatingExpensesPaise: Paise;
  equipmentExpensesPaise: Paise;
  totalExpensesPaise: Paise;
  operatingCount: number;
  equipmentCount: number;
  /** Revenue − Therapist pay − Operating expenses (excludes equipment purchases). */
  operatingNetPaise: Paise;
  /** Operating net − Equipment purchases. */
  netAfterEquipmentPaise: Paise;
  statusLabel: 'Locked' | 'Open — provisional pay' | 'Open — paid so far';
}

export function monthlyPnl(input: MonthlyPnlInput): MonthlyPnl {
  const totals = expenseTotals(input.expenses);
  const withheld = (input.therapistWithheldTaxPaise ?? 0) as Paise;
  const taxApplicable = input.locked || input.openPayMode === 'provisional';
  const withheldTaxAppliedPaise = (taxApplicable && input.includeWithheldTax ? withheld : 0) as Paise;
  const baseTherapistPay = input.locked
    ? input.therapistPayAccruedPaise
    : input.openPayMode === 'provisional'
      ? input.therapistPayAccruedPaise
      : input.therapistPayPaidPaise;
  const therapistPayPaise = (baseTherapistPay + withheldTaxAppliedPaise) as Paise;
  const operatingNetPaise = (input.revenuePaise - therapistPayPaise - totals.operatingPaise) as Paise;
  const netAfterEquipmentPaise = (operatingNetPaise - totals.equipmentPaise) as Paise;
  const statusLabel: MonthlyPnl['statusLabel'] = input.locked
    ? 'Locked'
    : input.openPayMode === 'provisional'
      ? 'Open — provisional pay'
      : 'Open — paid so far';

  return {
    revenueLabel: input.hasPartner ? 'Clinic share' : 'Revenue',
    revenuePaise: input.revenuePaise,
    grossBilledPaise: input.grossBilledPaise,
    tdsPaise: input.tdsPaise,
    therapistPayPaise,
    withheldTaxPaise: withheld,
    withheldTaxAppliedPaise,
    withheldTaxIncluded: withheldTaxAppliedPaise > 0,
    operatingExpensesPaise: totals.operatingPaise,
    equipmentExpensesPaise: totals.equipmentPaise,
    totalExpensesPaise: totals.totalPaise,
    operatingCount: totals.operatingCount,
    equipmentCount: totals.equipmentCount,
    operatingNetPaise,
    netAfterEquipmentPaise,
    statusLabel,
  };
}

function csvCell(v: string | number | null | undefined): string {
  const s = v == null ? '' : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function moneyDecimal(paise: number): string {
  return (paise / 100).toFixed(2);
}

/** Month P&L CSV export: Revenue, Therapist pay, every expense item, Operating net, Equipment, Indicative net. */
export function pnlCsv(input: {
  year: number;
  month: number;
  currency: string;
  pnl: MonthlyPnl;
  expenses: readonly ClinicExpense[];
}): string {
  const period = `${input.year}-${String(input.month).padStart(2, '0')}`;
  const header = ['Period', 'Section', 'Date', 'Item', 'Vendor', 'Mode', 'Note', 'Amount', 'Currency', 'Status'];
  const row = (section: string, date: string, item: string, vendor: string, mode: string, note: string, paise: number) =>
    [period, section, date, item, vendor, mode, note, moneyDecimal(paise), input.currency, input.pnl.statusLabel]
      .map(csvCell)
      .join(',');

  const lines: string[] = [header.join(',')];
  lines.push(row('Income', '', input.pnl.revenueLabel, '', '', '', input.pnl.revenuePaise));
  const payNote = input.pnl.withheldTaxIncluded
    ? `${input.pnl.statusLabel} · incl. withheld TDS & PT`
    : input.pnl.statusLabel;
  lines.push(row('Therapist pay', '', 'Therapist pay', '', '', payNote, -input.pnl.therapistPayPaise));

  for (const e of input.expenses) {
    if (e.deleted) continue;
    lines.push(
      row(
        isEquipmentExpense(e) ? 'Equipment' : 'Operating expense',
        e.expenseDate,
        EXPENSE_CATEGORY_LABELS[e.category],
        e.vendor ?? '',
        e.paymentMode ? EXPENSE_MODE_LABELS[e.paymentMode] : '',
        e.note ?? '',
        -e.amountPaise
      )
    );
  }

  lines.push(row('Summary', '', 'Operating net', '', '', 'Excludes equipment purchases', input.pnl.operatingNetPaise));
  if (input.pnl.equipmentExpensesPaise > 0) {
    lines.push(row('Summary', '', 'Equipment purchases', '', '', '', -input.pnl.equipmentExpensesPaise));
    lines.push(row('Summary', '', 'Indicative net after equipment', '', '', '', input.pnl.netAfterEquipmentPaise));
  }
  return `${lines.join('\n')}\n`;
}
