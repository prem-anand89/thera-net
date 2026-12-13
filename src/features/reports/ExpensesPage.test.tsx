// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useEffect, useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ClinicExpense } from '@/domain/expenses';
import type { Paise } from '@/domain/money';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: <T,>(fn: () => Promise<T> | T, deps: unknown[] = []) => {
    const [value, setValue] = useState<T | undefined>(undefined);
    useEffect(() => {
      let live = true;
      void Promise.resolve(fn()).then((v) => live && setValue(v));
      return () => { live = false; };
    }, deps); // eslint-disable-line react-hooks/exhaustive-deps
    return value;
  },
}));

let mockClinic = {
  id: 'c1',
  fyStartMonth: 4,
  hasPartner: false,
  hrEnabled: true,
  careLocations: ['clinic'],
};
let mockPerms = { canManageHr: true, canViewPnl: true };
vi.mock('@/app/clinicContext', () => ({ useClinic: () => mockClinic }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => mockPerms }));

const askConfirm = vi.fn(async () => true);
vi.mock('@/lib/notify', () => ({ askConfirm: () => askConfirm() }));

const mockExpenses: ClinicExpense[] = [
  {
    id: 'e1',
    clinicId: 'c1',
    expenseDate: '2026-12-01',
    category: 'rent',
    amountPaise: 3500000 as Paise,
    vendor: 'Landlord',
    paymentMode: 'bank',
    note: 'Dec rent',
    deleted: false,
    updatedAt: '2026-12-01T10:00:00Z',
  },
  {
    id: 'e2',
    clinicId: 'c1',
    expenseDate: '2026-12-05',
    category: 'equipment',
    amountPaise: 1250000 as Paise,
    vendor: 'MedEquip',
    paymentMode: 'bank',
    note: 'HHD',
    deleted: false,
    updatedAt: '2026-12-05T10:00:00Z',
  },
];
let currentMonthExpenses: ClinicExpense[] = mockExpenses;
let prevMonthExpenses: ClinicExpense[] = [];
const saveExpense = vi.fn(async (_cid: string, input: unknown) => input);
const removeExpense = vi.fn(async (_id: string) => undefined);

vi.mock('@/services', () => ({
  expenseService: {
    listMonth: async (_cid: string, _y: number, m: number) => (m === 12 ? currentMonthExpenses : prevMonthExpenses),
    save: (cid: string, input: unknown) => saveExpense(cid, input),
    remove: (id: string) => removeExpense(id),
  },
  dashboardService: {
    monthlyCollection: async () => ({ billedPaise: 20000000, collectedPaise: 17500000 }),
  },
  reportService: {
    monthly: async () => ({
      total: { clinicSharePaise: 20000000, billPaise: 25000000, tdsPaise: 1000000 },
    }),
  },
  therapistPayService: {
    earnings: async () => [
      {
        totalPaise: 9000000,
        paidPaise: 2000000,
        adjustments: [
          { id: 'a1', kind: 'tds', amountPaise: 500000, note: null },
          { id: 'a2', kind: 'professional_tax', amountPaise: 20000, note: null },
        ],
      },
    ],
    monthStatus: async () => null, // open month
  },
}));

import { ExpensesPage } from './ExpensesPage';

afterEach(() => {
  cleanup();
  mockClinic = { id: 'c1', fyStartMonth: 4, hasPartner: false, hrEnabled: true, careLocations: ['clinic'] };
  mockPerms = { canManageHr: true, canViewPnl: true };
  currentMonthExpenses = mockExpenses;
  prevMonthExpenses = [];
  saveExpense.mockClear();
  removeExpense.mockClear();
});

describe('ExpensesPage', () => {
  it('shows Monthly P&L to Admin, separates Equipment, and toggles Provisional vs Paid so far on an open month', async () => {
    render(<ExpensesPage selectedMonth={{ year: 2026, month: 12 }} />);
    expect(await screen.findByTestId('monthly-pnl-card')).toBeInTheDocument();
    expect(screen.getByText('Revenue')).toBeInTheDocument();
    expect(screen.getByText('Statement ›')).toBeInTheDocument();
    expect(screen.getByText('Lock in Payouts ›')).toBeInTheDocument();
    expect(screen.getByTestId('pnl-collection-cue')).toHaveTextContent('Collected ₹1,75,000 · ₹25,000 uncollected');
    // Provisional: 2,00,000 - 90,000 - 35,000 = 75,000
    expect(screen.getByTestId('pnl-operating-net')).toHaveTextContent('₹75,000');
    expect(screen.getByTestId('pnl-equipment-row')).toHaveTextContent('₹12,500');

    // Switch to Paid so far: 2,00,000 - 20,000 - 35,000 = 1,45,000
    fireEvent.click(screen.getByRole('button', { name: 'Paid so far' }));
    expect(screen.getByTestId('pnl-operating-net')).toHaveTextContent('₹1,45,000');
  });

  it('lets a clinic opt in to include withheld TDS & PT in P&L therapist cost', async () => {
    render(<ExpensesPage selectedMonth={{ year: 2026, month: 12 }} />);
    await screen.findByTestId('monthly-pnl-card');
    expect(screen.getByTestId('pnl-operating-net')).toHaveTextContent('₹75,000');

    const taxToggle = screen.getByRole('checkbox', { name: /Include withheld TDS & PT/i });
    fireEvent.click(taxToggle);
    // 2,00,000 - (90,000 + 5,200) - 35,000 = 69,800
    expect(screen.getByTestId('pnl-operating-net')).toHaveTextContent('₹69,800');
    expect(screen.getByText(/incl\. ₹5,200 TDS\/PT/)).toBeInTheDocument();

    // Paid-so-far mode hides the withheld tax option and shows cash paid only
    fireEvent.click(screen.getByRole('button', { name: 'Paid so far' }));
    expect(screen.queryByRole('checkbox', { name: /Include withheld TDS & PT/i })).not.toBeInTheDocument();
    expect(screen.getByTestId('pnl-operating-net')).toHaveTextContent('₹1,45,000');
  });

  it('uses "Clinic share" wording on Monthly P&L when the clinic has a hospital partner', async () => {
    mockClinic = { ...mockClinic, hasPartner: true };
    render(<ExpensesPage selectedMonth={{ year: 2026, month: 12 }} />);
    await screen.findByTestId('monthly-pnl-card');
    expect(screen.getByText('Clinic share')).toBeInTheDocument();
    expect(screen.getByText(/Gross ₹2,50,000/)).toBeInTheDocument();
  });

  it('hides Monthly P&L from Operations Manager while letting them record and list expenses', async () => {
    mockPerms = { canManageHr: true, canViewPnl: false };
    render(<ExpensesPage selectedMonth={{ year: 2026, month: 12 }} />);
    expect(await screen.findByTestId('expenses-list')).toBeInTheDocument();
    expect(screen.queryByTestId('monthly-pnl-card')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Export P&L/i })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '4500' } });
    fireEvent.change(screen.getByLabelText('Vendor (optional)'), { target: { value: 'PhysioMart' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));
    await waitFor(() => expect(saveExpense).toHaveBeenCalledTimes(1));
    expect(saveExpense.mock.calls[0][1]).toMatchObject({
      amountPaise: 450000,
      vendor: 'PhysioMart',
      category: 'supplies',
    });
  });

  it('copies non-equipment operating expenses from the previous month into an empty month', async () => {
    currentMonthExpenses = [];
    prevMonthExpenses = mockExpenses; // 1 rent + 1 equipment
    render(<ExpensesPage selectedMonth={{ year: 2026, month: 12 }} />);
    const copyBtn = await screen.findByRole('button', { name: /Copy 1 operating expense from November/i });
    fireEvent.click(copyBtn);
    await waitFor(() => expect(saveExpense).toHaveBeenCalledTimes(1));
    expect(saveExpense.mock.calls[0][1]).toMatchObject({
      expenseDate: '2026-12-01',
      category: 'rent',
      amountPaise: 3500000,
      vendor: 'Landlord',
    });
  });

  it('shows Clinic+ gate message when HR is not enabled', () => {
    mockPerms = { canManageHr: false, canViewPnl: false };
    render(<ExpensesPage selectedMonth={{ year: 2026, month: 12 }} />);
    expect(screen.getByText(/available on Clinic\+/i)).toBeInTheDocument();
  });
});
