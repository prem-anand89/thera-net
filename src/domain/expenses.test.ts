import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { db, ALL_SYNCED_TABLES, CLIENT_WRITABLE_TABLES } from '@/lib/db';
import type { Paise } from './money';
import {
  ADMIN_ONLY_EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  expenseCategoriesFor,
  expenseCategoryLabel,
  expenseModesFor,
  expensesLedgerCsv,
  expenseTotals,
  isEquipmentExpense,
  monthlyPnl,
  pnlCsv,
  unpostedRecurringForMonth,
  withheldTaxPaise,
  type ClinicExpense,
  type RecurringExpense,
} from './expenses';

const exp = (over: Partial<ClinicExpense>): ClinicExpense => ({
  id: 'e1',
  clinicId: 'c1',
  expenseDate: '2026-11-10',
  category: 'rent',
  amountPaise: 3500000 as Paise,
  vendor: 'Landlord',
  paymentMode: 'bank',
  note: null,
  deleted: false,
  updatedAt: '2026-11-10T10:00:00Z',
  ...over,
});

describe('expenses & monthlyPnl', () => {
  it('separates operating expenses from equipment derived from category', () => {
    const items = [
      exp({ id: 'e1', category: 'rent', amountPaise: 3500000 as Paise }),
      exp({ id: 'e2', category: 'equipment', amountPaise: 1250000 as Paise }),
      exp({ id: 'e3', category: 'supplies', amountPaise: 500000 as Paise, deleted: true }),
    ];
    expect(isEquipmentExpense(items[0])).toBe(false);
    expect(isEquipmentExpense(items[1])).toBe(true);
    expect(expenseTotals(items)).toEqual({
      operatingPaise: 3500000,
      equipmentPaise: 1250000,
      totalPaise: 4750000,
      operatingCount: 1,
      equipmentCount: 1,
    });
  });

  it('uses "Revenue" for an independent clinic and "Clinic share" for a partner clinic', () => {
    const expenses = [
      exp({ id: 'e1', category: 'rent', amountPaise: 3500000 as Paise }),
      exp({ id: 'e2', category: 'equipment', amountPaise: 1250000 as Paise }),
    ];
    const independent = monthlyPnl({
      revenuePaise: 28500000 as Paise,
      grossBilledPaise: 28500000 as Paise,
      tdsPaise: 0 as Paise,
      hasPartner: false,
      locked: true,
      therapistPayAccruedPaise: 11250000 as Paise,
      therapistPayPaidPaise: 11250000 as Paise,
      openPayMode: 'provisional',
      expenses,
    });
    expect(independent.revenueLabel).toBe('Revenue');
    expect(independent.operatingNetPaise).toBe(13750000);
    expect(independent.netAfterEquipmentPaise).toBe(12500000);
    expect(independent.statusLabel).toBe('Locked');

    const partner = monthlyPnl({
      revenuePaise: 24800000 as Paise,
      grossBilledPaise: 31000000 as Paise,
      tdsPaise: 1860000 as Paise,
      hasPartner: true,
      locked: true,
      therapistPayAccruedPaise: 11250000 as Paise,
      therapistPayPaidPaise: 11250000 as Paise,
      openPayMode: 'provisional',
      expenses,
    });
    expect(partner.revenueLabel).toBe('Clinic share');
    expect(partner.operatingNetPaise).toBe(10050000);
  });

  it('switches an open month between provisional pay and paid so far', () => {
    const common = {
      revenuePaise: 15000000 as Paise,
      grossBilledPaise: 15000000 as Paise,
      tdsPaise: 0 as Paise,
      hasPartner: false,
      locked: false,
      therapistPayAccruedPaise: 9000000 as Paise,
      therapistPayPaidPaise: 2000000 as Paise,
      expenses: [exp({ category: 'rent', amountPaise: 3500000 as Paise })],
    };
    const prov = monthlyPnl({ ...common, openPayMode: 'provisional' });
    expect(prov.therapistPayPaise).toBe(9000000);
    expect(prov.operatingNetPaise).toBe(2500000);
    expect(prov.statusLabel).toBe('Open — provisional pay');

    const paid = monthlyPnl({ ...common, openPayMode: 'paid' });
    expect(paid.therapistPayPaise).toBe(2000000);
    expect(paid.operatingNetPaise).toBe(9500000);
    expect(paid.statusLabel).toBe('Open — paid so far');
  });

  it('exports month P&L CSV with currency, status, equipment separation, and formula escaping', () => {
    const expenses = [
      exp({ id: 'e1', category: 'rent', amountPaise: 3500000 as Paise, vendor: '=EVIL()' }),
      exp({ id: 'e2', category: 'equipment', amountPaise: 1250000 as Paise, vendor: 'MedEquip' }),
    ];
    const pnl = monthlyPnl({
      revenuePaise: 20000000 as Paise,
      grossBilledPaise: 20000000 as Paise,
      tdsPaise: 0 as Paise,
      hasPartner: false,
      locked: false,
      therapistPayAccruedPaise: 8000000 as Paise,
      therapistPayPaidPaise: 0 as Paise,
      openPayMode: 'provisional',
      expenses,
    });
    const csv = pnlCsv({ year: 2026, month: 12, currency: 'INR', pnl, expenses });
    expect(csv).toContain('Open — provisional pay');
    expect(csv).toContain('INR');
    expect(csv).toContain("'=EVIL()");
    expect(csv).toContain('Operating net');
    expect(csv).toContain('Equipment purchases');
  });

  it('keeps UPI India-only in expenseModesFor', () => {
    expect(expenseModesFor(true)).toContain('upi');
    expect(expenseModesFor(false)).not.toContain('upi');
  });

  it('sums withheld TDS and professional tax and applies them to P&L only when opted in on locked/provisional views', () => {
    const withheld = withheldTaxPaise([
      {
        adjustments: [
          { kind: 'tds', amountPaise: 500000 },
          { kind: 'professional_tax', amountPaise: 20000 },
          { kind: 'loss_of_pay', amountPaise: 100000 },
          { kind: 'advance_recovery', amountPaise: 200000 },
          { kind: 'bonus', amountPaise: 300000 },
        ],
      },
      { adjustments: undefined },
    ]);
    expect(withheld).toBe(520000);

    const common = {
      revenuePaise: 20000000 as Paise,
      grossBilledPaise: 20000000 as Paise,
      tdsPaise: 0 as Paise,
      hasPartner: false,
      locked: false,
      therapistPayAccruedPaise: 9000000 as Paise,
      therapistPayPaidPaise: 2000000 as Paise,
      therapistWithheldTaxPaise: withheld,
      expenses: [exp({ category: 'rent', amountPaise: 3500000 as Paise })],
    };

    const excluded = monthlyPnl({ ...common, openPayMode: 'provisional', includeWithheldTax: false });
    expect(excluded.therapistPayPaise).toBe(9000000);
    expect(excluded.withheldTaxIncluded).toBe(false);

    const included = monthlyPnl({ ...common, openPayMode: 'provisional', includeWithheldTax: true });
    expect(included.therapistPayPaise).toBe(9520000);
    expect(included.operatingNetPaise).toBe(6980000);
    expect(included.withheldTaxIncluded).toBe(true);
    expect(pnlCsv({ year: 2026, month: 12, currency: 'INR', pnl: included, expenses: [] })).toContain(
      'incl. withheld TDS & PT'
    );

    // Cash paid-so-far mode never adds accrued withheld taxes on top of payments
    const paidMode = monthlyPnl({ ...common, openPayMode: 'paid', includeWithheldTax: true });
    expect(paidMode.therapistPayPaise).toBe(2000000);
    expect(paidMode.withheldTaxIncluded).toBe(false);
  });

  it('Privacy Invariant P1: clinic_expenses, clinic_recurring_expenses, and clinic_staff are never in Dexie, synced tables, or client-writable tables', () => {
    const dexieNames = db.tables.map((t) => t.name.toLowerCase());
    const forbidden = ['expense', 'recurring', 'clinic_staff', 'clinicstaff'];
    for (const token of forbidden) {
      expect(dexieNames.some((n) => n.includes(token))).toBe(false);
      expect((ALL_SYNCED_TABLES as readonly string[]).some((t) => t.toLowerCase().includes(token))).toBe(false);
      expect((CLIENT_WRITABLE_TABLES as readonly string[]).some((t) => t.toLowerCase().includes(token))).toBe(false);
    }
  });

  it('gates staff_salaries to admins and provides defensive category labels', () => {
    expect(ADMIN_ONLY_EXPENSE_CATEGORIES).toContain('staff_salaries');
    expect(expenseCategoriesFor(true)).toContain('staff_salaries');
    expect(expenseCategoriesFor(false)).not.toContain('staff_salaries');
    expect(EXPENSE_CATEGORY_LABELS.housekeeping).toBe('Cleaning & housekeeping supplies');
    expect(EXPENSE_CATEGORY_LABELS.staff_salaries).toBe('Staff salaries');
    expect(expenseCategoryLabel('staff_salaries')).toBe('Staff salaries');
    expect(expenseCategoryLabel('unknown_future_cat')).toBe('Unknown future cat');
  });

  it('groups therapist pay and staff salaries into Team & salaries and separates Clinic overheads', () => {
    const expenses = [
      exp({ id: 'e1', category: 'staff_salaries', amountPaise: 3000000 as Paise, vendor: 'Meena (Reception)' }),
      exp({ id: 'e2', category: 'rent', amountPaise: 4500000 as Paise, vendor: 'Landlord' }),
      exp({ id: 'e3', category: 'supplies', amountPaise: 500000 as Paise, vendor: 'PhysioMart' }),
      exp({ id: 'e4', category: 'equipment', amountPaise: 1250000 as Paise, vendor: 'MedEquip' }),
    ];
    const pnl = monthlyPnl({
      revenuePaise: 25000000 as Paise,
      grossBilledPaise: 25000000 as Paise,
      tdsPaise: 0 as Paise,
      hasPartner: false,
      locked: true,
      therapistPayAccruedPaise: 9000000 as Paise,
      therapistPayPaidPaise: 9000000 as Paise,
      openPayMode: 'provisional',
      expenses,
    });
    expect(pnl.staffSalariesPaise).toBe(3000000);
    expect(pnl.staffSalaryCount).toBe(1);
    expect(pnl.teamAndSalariesPaise).toBe(12000000);
    expect(pnl.clinicOverheadsPaise).toBe(5000000);
    expect(pnl.clinicOverheadCount).toBe(2);
    expect(pnl.equipmentExpensesPaise).toBe(1250000);
    expect(pnl.operatingExpensesPaise).toBe(8000000);
    expect(pnl.operatingNetPaise).toBe(8000000);
    expect(pnl.netAfterEquipmentPaise).toBe(6750000);
  });

  it('returns only active, started, unposted recurring templates for a month even when one-offs exist', () => {
    const tpl = (over: Partial<RecurringExpense>): RecurringExpense => ({
      id: 'r1',
      clinicId: 'c1',
      staffId: null,
      category: 'rent',
      amountPaise: 4500000 as Paise,
      vendor: 'Landlord',
      paymentMode: 'bank',
      note: null,
      dayOfMonth: 1,
      startsFrom: '2026-10-01',
      active: true,
      deleted: false,
      updatedAt: '2026-10-01T10:00:00Z',
      ...over,
    });
    const templates = [
      tpl({ id: 'r-due' }),
      tpl({ id: 'r-posted', category: 'utilities', vendor: 'BESCOM' }),
      tpl({ id: 'r-deleted-post', category: 'software', vendor: 'Internet' }),
      tpl({ id: 'r-paused', active: false }),
      tpl({ id: 'r-deleted', deleted: true }),
      tpl({ id: 'r-future', startsFrom: '2026-12-01' }),
    ];
    const monthExpenses = [
      exp({ id: 'e-oneoff', category: 'supplies', recurringId: null }),
      exp({ id: 'e-posted', category: 'utilities', recurringId: 'r-posted', recurringMonth: '2026-11' }),
      exp({
        id: 'e-del-post',
        category: 'software',
        recurringId: 'r-deleted-post',
        recurringMonth: '2026-11',
        deleted: true,
      }),
    ];
    const due = unpostedRecurringForMonth(templates, monthExpenses, '2026-11-01');
    expect(due.map((t) => t.id)).toEqual(['r-due', 'r-deleted-post']);
  });

  it('exports itemised expenses ledger CSV with escaping, recurring flag, and decimal amounts', () => {
    const expenses = [
      exp({
        id: 'e1',
        expenseDate: '2026-11-01',
        category: 'rent',
        amountPaise: 4500050 as Paise,
        vendor: 'Landlord, "A"',
        paymentMode: 'bank',
        note: '=HYPERLINK("bad")',
        recurringId: 'r1',
        recurringMonth: '2026-11',
      }),
      exp({
        id: 'e2',
        expenseDate: '2026-11-05',
        category: 'staff_salaries',
        amountPaise: 1500000 as Paise,
        vendor: 'Meena',
        paymentMode: 'upi',
        note: null,
        recurringId: null,
      }),
      exp({
        id: 'e3',
        expenseDate: '2026-11-08',
        category: 'supplies',
        amountPaise: 20000 as Paise,
        deleted: true,
      }),
    ];
    const csv = expensesLedgerCsv({
      clinicName: 'Beyond Rehab',
      periodLabel: '2026-11',
      currencyCode: 'INR',
      expenses,
    });
    const lines = csv.trim().split('\n');
    expect(lines).toHaveLength(3); // header + 2 non-deleted rows
    expect(lines[0]).toContain('Category');
    expect(lines[0]).toContain('Recurring');
    expect(lines[1]).toContain('2026-11-01');
    expect(lines[1]).toContain('Rent');
    expect(lines[1]).toContain('"Landlord, ""A"""');
    expect(lines[1]).toContain('Yes');
    expect(lines[1]).toContain("'=HYPERLINK");
    expect(lines[1]).toContain('45000.50');
    expect(lines[2]).toContain('Staff salaries');
    expect(lines[2]).toContain('UPI');
    expect(lines[2]).toContain('No');
    expect(lines[2]).toContain('15000.00');
  });
});
