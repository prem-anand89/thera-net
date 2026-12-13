import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { db, ALL_SYNCED_TABLES, CLIENT_WRITABLE_TABLES } from '@/lib/db';
import type { Paise } from './money';
import {
  expenseModesFor,
  expenseTotals,
  isEquipmentExpense,
  monthlyPnl,
  pnlCsv,
  withheldTaxPaise,
  type ClinicExpense,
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

  it('Privacy Invariant P1: clinic_expenses is never in Dexie, synced tables, or client-writable tables', () => {
    const dexieNames = db.tables.map((t) => t.name.toLowerCase());
    expect(dexieNames.some((n) => n.includes('expense'))).toBe(false);
    expect((ALL_SYNCED_TABLES as readonly string[]).some((t) => t.includes('expense'))).toBe(false);
    expect((CLIENT_WRITABLE_TABLES as readonly string[]).some((t) => t.includes('expense'))).toBe(false);
  });
});
