import type { Paise } from './money';

export interface PayRegisterRow {
  name: string;
  planText: string | null;
  visits: number | null;
  netRevenuePaise: number | null;
  earningsPaise: number;
  deductionsPaise: number;
  netPayPaise: number;
  paidPaise: number;
  duePaise: number;
}

/** Amounts as plain numbers with two decimals (no currency sign, no digit grouping), so a spreadsheet can add them up. */
export const csvAmount = (paise: Paise | number): string => (paise / 100).toFixed(2);

const cell = (v: string | number | null | undefined): string => {
  let s = v === null || v === undefined ? '' : String(v);
  // A typed name starting with = + - @ would run as a formula in a spreadsheet; a leading ' keeps it text.
  if (typeof v === 'string' && /^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * The pay register for one month as CSV: one row per therapist, raw numeric amounts with a Currency column, and a Status
 * column so an open month's export (worked out live) is never mistaken for finalized payroll. Starts with a UTF-8 byte
 * order mark so a spreadsheet reads names and currency signs correctly.
 */
export function payRegisterCsv(input: { year: number; month: number; currency: string; locked: boolean; rows: PayRegisterRow[] }): string {
  const status = input.locked ? 'Locked' : 'Open (provisional)';
  const period = `${input.year}-${String(input.month).padStart(2, '0')}`;
  const header = ['Month', 'Status', 'Therapist', 'Pay plan', 'Visits', 'Net revenue', 'Earnings', 'Deductions', 'Net pay', 'Paid', 'Balance', 'Currency'];
  const lines = input.rows.map((r) =>
    [
      period, status, r.name, r.planText ?? '', r.visits === null ? '' : Math.round(r.visits * 100) / 100, r.netRevenuePaise === null ? '' : csvAmount(r.netRevenuePaise),
      csvAmount(r.earningsPaise), csvAmount(r.deductionsPaise), csvAmount(r.netPayPaise), csvAmount(r.paidPaise), csvAmount(r.duePaise), input.currency,
    ].map(cell).join(',')
  );
  const total = (f: (r: PayRegisterRow) => number) => csvAmount(input.rows.reduce((n, r) => n + f(r), 0));
  const totals = [period, status, 'Total', '', '', '', total((r) => r.earningsPaise), total((r) => r.deductionsPaise), total((r) => r.netPayPaise), total((r) => r.paidPaise), total((r) => r.duePaise), input.currency].map(cell).join(',');
  return `﻿${[header.map(cell).join(','), ...lines, totals].join('\r\n')}\r\n`;
}

/** A therapist with nothing on the month (no pay, no visits, no adjustments) gets no payslip in the all-payslips print. */
export function hasPayslipContent(r: { netPayPaise: number; visits: number | null; adjustmentCount: number; earningsLineCount: number }): boolean {
  return r.netPayPaise !== 0 || (r.visits ?? 0) > 0 || r.adjustmentCount > 0 || r.earningsLineCount > 0;
}
