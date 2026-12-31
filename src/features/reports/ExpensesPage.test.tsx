// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useEffect, useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ClinicExpense, RecurringExpense } from '@/domain/expenses';
import type { ClinicStaff } from '@/domain/clinicStaff';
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
  name: 'Beyond Rehab',
  fyStartMonth: 4,
  hasPartner: false,
  hrEnabled: true,
  careLocations: ['clinic'],
};
let mockPerms = { isAdmin: true, canManageHr: true, canViewPnl: true };
vi.mock('@/app/clinicContext', () => ({ useClinic: () => mockClinic }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => mockPerms }));

const askConfirm = vi.fn(async () => true);
vi.mock('@/lib/notify', () => ({ askConfirm: () => askConfirm() }));

const downloadFile = vi.fn();
vi.mock('@/lib/pdfShare', () => ({ downloadFile: (f: File) => downloadFile(f) }));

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
let mockRecurring: RecurringExpense[] = [];
let mockStaff: ClinicStaff[] = [
  {
    id: 'st1',
    clinicId: 'c1',
    userId: null,
    name: 'Meena Rao',
    roleKind: 'front_desk',
    phone: '+919876543210',
    joinedDate: '2026-01-10',
    shiftSchedule: {},
    active: true,
    deleted: false,
    updatedAt: '2026-12-01T10:00:00Z',
  },
];
let mockTherapists = [
  { id: 't1', name: 'Dr. Kiran Balla', active: true },
];
const saveExpense = vi.fn(async (_cid: string, input: unknown) => input);
const removeExpense = vi.fn(async (_id: string) => undefined);
const saveRecurring = vi.fn(async (_cid: string, input: Record<string, unknown>) => ({
  id: 'r-new',
  ...input,
}));
const removeRecurring = vi.fn(async (_id: string) => undefined);
const postRecurring = vi.fn(async () => 2);

vi.mock('@/services', () => ({
  expenseService: {
    listMonth: async (_cid: string, _y: number, m: number) => (m === 12 ? currentMonthExpenses : prevMonthExpenses),
    save: (cid: string, input: unknown) => saveExpense(cid, input),
    remove: (id: string) => removeExpense(id),
    listRecurring: async () => mockRecurring,
    saveRecurring: (cid: string, input: Record<string, unknown>) => saveRecurring(cid, input),
    removeRecurring: (id: string) => removeRecurring(id),
    postRecurring: (...args: unknown[]) => (postRecurring as (...a: unknown[]) => Promise<number>)(...args),
  },
  clinicStaffService: {
    list: async () => mockStaff,
  },
  repos: {
    therapists: {
      list: async () => mockTherapists,
    },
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
  mockClinic = { id: 'c1', name: 'Beyond Rehab', fyStartMonth: 4, hasPartner: false, hrEnabled: true, careLocations: ['clinic'] };
  mockPerms = { isAdmin: true, canManageHr: true, canViewPnl: true };
  currentMonthExpenses = mockExpenses;
  prevMonthExpenses = [];
  mockRecurring = [];
  mockStaff = [
    {
      id: 'st1',
      clinicId: 'c1',
      userId: null,
      name: 'Meena Rao',
      roleKind: 'front_desk',
      phone: '+919876543210',
      joinedDate: '2026-01-10',
      shiftSchedule: {},
      active: true,
      deleted: false,
      updatedAt: '2026-12-01T10:00:00Z',
    },
  ];
  mockTherapists = [{ id: 't1', name: 'Dr. Kiran Balla', active: true }];
  saveExpense.mockClear();
  removeExpense.mockClear();
  saveRecurring.mockClear();
  removeRecurring.mockClear();
  postRecurring.mockClear();
  downloadFile.mockClear();
});

describe('ExpensesPage', () => {
  it('shows Monthly P&L to Admin, separates Equipment, and toggles Provisional vs Paid so far on an open month', async () => {
    render(<ExpensesPage selectedMonth={{ year: 2026, month: 12 }} />);
    expect(await screen.findByTestId('monthly-pnl-card')).toBeInTheDocument();
    expect(screen.getByText('Revenue')).toBeInTheDocument();
    expect(screen.getByText('Statement')).toBeInTheDocument();
    expect(screen.getByText('Lock pay')).toBeInTheDocument();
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

  it('hides Monthly P&L and Staff salaries from Operations Manager while showing month total, category pills, and CSV export', async () => {
    mockPerms = { isAdmin: false, canManageHr: true, canViewPnl: false };
    render(<ExpensesPage selectedMonth={{ year: 2026, month: 12 }} />);
    expect(await screen.findByTestId('expenses-list')).toBeInTheDocument();
    expect(screen.queryByTestId('monthly-pnl-card')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Export P&L/i })).not.toBeInTheDocument();

    // Staff salaries must not appear in Category select or filter
    expect(screen.queryByRole('option', { name: /Staff salaries/i })).not.toBeInTheDocument();

    // Month total strip & Export expenses (CSV) are visible to Operations Manager
    expect(screen.getByTestId('expenses-month-summary')).toHaveTextContent('₹47,500');
    fireEvent.click(screen.getByRole('button', { name: /Export expenses \(CSV\)/i }));
    expect(downloadFile).toHaveBeenCalledTimes(1);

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

  it('groups Therapist pay + Staff salaries into Team & salaries and separates Clinic overheads on Admin P&L', async () => {
    currentMonthExpenses = [
      ...mockExpenses,
      {
        id: 'e3',
        clinicId: 'c1',
        expenseDate: '2026-12-02',
        category: 'staff_salaries',
        amountPaise: 3000000 as Paise,
        vendor: 'Meena Rao',
        paymentMode: 'bank',
        note: null,
        staffId: 'st1',
        deleted: false,
        updatedAt: '2026-12-02T10:00:00Z',
      },
    ];
    render(<ExpensesPage selectedMonth={{ year: 2026, month: 12 }} />);
    const pnlCard = await screen.findByTestId('monthly-pnl-card');
    expect(pnlCard).toHaveTextContent('− Team & salaries');
    expect(pnlCard).toHaveTextContent('₹1,20,000');
    expect(pnlCard).toHaveTextContent('Therapists ₹90,000 · Support staff ₹30,000');
    expect(pnlCard).toHaveTextContent('− Clinic overheads');
    expect(pnlCard).toHaveTextContent('₹35,000');
    // 2,00,000 - 1,20,000 - 35,000 = 45,000
    expect(screen.getByTestId('pnl-operating-net')).toHaveTextContent('₹45,000');
  });

  it('shows ready-to-post recurring banner even when one-off expenses exist and supports Post all + Pick & edit', async () => {
    currentMonthExpenses = [
      {
        id: 'e-oneoff',
        clinicId: 'c1',
        expenseDate: '2026-12-02',
        category: 'supplies',
        amountPaise: 200000 as Paise,
        vendor: 'PhysioMart',
        paymentMode: 'upi',
        note: null,
        deleted: false,
        updatedAt: '2026-12-02T10:00:00Z',
      },
    ];
    mockRecurring = [
      {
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
      },
      {
        id: 'r2',
        clinicId: 'c1',
        staffId: null,
        category: 'utilities',
        amountPaise: 600000 as Paise,
        vendor: 'BESCOM',
        paymentMode: 'upi',
        note: null,
        dayOfMonth: 5,
        startsFrom: '2026-10-01',
        active: true,
        deleted: false,
        updatedAt: '2026-10-01T10:00:00Z',
      },
    ];
    render(<ExpensesPage selectedMonth={{ year: 2026, month: 12 }} />);
    const banner = await screen.findByTestId('recurring-due-banner');
    expect(banner).toHaveTextContent('2 recurring expenses ready');

    // 1-tap Post all
    fireEvent.click(screen.getByRole('button', { name: 'Post all' }));
    await waitFor(() => expect(postRecurring).toHaveBeenCalledWith('c1', 2026, 12));

    // Pick & edit: uncheck r1, adjust r2 amount to 7200, post selected
    postRecurring.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Pick & edit' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Include Rent/i })); // uncheck Rent (r1)
    fireEvent.change(screen.getByLabelText(/Amount for Utilities/i), { target: { value: '7200' } });
    fireEvent.click(screen.getByRole('button', { name: /Post selected/i }));
    await waitFor(() =>
      expect(postRecurring).toHaveBeenCalledWith('c1', 2026, 12, {
        templateIds: ['r2'],
        overrides: { r2: 720000 },
      })
    );
  });

  it('offers clinic_staff picker for Staff salaries and warns if custom payee matches an active therapist', async () => {
    render(<ExpensesPage selectedMonth={{ year: 2026, month: 12 }} />);
    await screen.findByTestId('expenses-list');

    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'staff_salaries' } });
    const staffPicker = screen.getByLabelText('Support staff member (optional)');
    fireEvent.change(staffPicker, { target: { value: 'st1' } });
    expect((screen.getByLabelText('Vendor / Payee (optional)') as HTMLInputElement).value).toBe('Meena Rao');

    // Typing an active therapist name triggers double-count warning
    fireEvent.change(staffPicker, { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Vendor / Payee (optional)'), { target: { value: 'Dr. Kiran Balla' } });
    expect(screen.getByText(/already tracked in Payouts/i)).toBeInTheDocument();
  });

  it('uses mobile list-first toggle and stamps recurringId when saving with Repeat every month checked', async () => {
    render(<ExpensesPage selectedMonth={{ year: 2026, month: 12 }} />);
    await screen.findByTestId('expenses-list');

    const formPanel = screen.getByTestId('expense-form-panel');
    expect(formPanel.className).toContain('hidden desktop:block');
    fireEvent.click(screen.getByRole('button', { name: /\+ Record expense/i }));
    expect(formPanel.className).not.toContain('hidden desktop:block');

    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-05' } });
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '45000' } });
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'rent' } });
    fireEvent.change(screen.getByLabelText('Vendor (optional)'), { target: { value: 'Landlord' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Repeat every month/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));

    await waitFor(() => expect(saveRecurring).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(saveExpense).toHaveBeenCalledTimes(1));
    expect(saveRecurring.mock.calls[0][1]).toMatchObject({
      category: 'rent',
      amountPaise: 4500000,
      dayOfMonth: 5,
      startsFrom: '2026-12-01',
    });
    expect(saveExpense.mock.calls[0][1]).toMatchObject({
      recurringId: (saveRecurring.mock.calls[0][1] as { id: string }).id,
      recurringMonth: '2026-12',
    });
  });

  it('tried again after the expense itself was not saved, sends the same two ids, so nothing is set up twice', async () => {
    saveExpense.mockRejectedValueOnce(new Error('Failed to fetch'));
    render(<ExpensesPage selectedMonth={{ year: 2026, month: 12 }} />);
    await screen.findByTestId('expenses-list');
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '45000' } });
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'rent' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Repeat every month/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));
    await waitFor(() => expect(saveExpense).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add expense' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));
    await waitFor(() => expect(saveExpense).toHaveBeenCalledTimes(2));
    const ids = (calls: unknown[][]) => new Set(calls.map((c) => (c[1] as { id: string }).id));
    expect(ids(saveRecurring.mock.calls).size).toBe(1);
    expect(ids(saveExpense.mock.calls).size).toBe(1);
    expect([...ids(saveExpense.mock.calls)][0]).toBeTruthy();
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

  it('names the plan it comes with when HR is not enabled', () => {
    mockPerms = { isAdmin: false, canManageHr: false, canViewPnl: false };
    render(<ExpensesPage selectedMonth={{ year: 2026, month: 12 }} />);
    expect(screen.getByText(/available on Practice Pro/i)).toBeInTheDocument();
  });

  it('preserves recurringId and recurringMonth when editing a posted recurring expense', async () => {
    currentMonthExpenses = [
      {
        ...mockExpenses[0],
        recurringId: 'r1',
        recurringMonth: '2026-12',
      },
    ];
    render(<ExpensesPage selectedMonth={{ year: 2026, month: 12 }} />);
    await screen.findByTestId('expenses-list');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '36000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
    await waitFor(() => expect(saveExpense).toHaveBeenCalledTimes(1));
    expect(saveExpense.mock.calls[0][1]).toMatchObject({
      id: 'e1',
      amountPaise: 3600000,
      recurringId: 'r1',
      recurringMonth: '2026-12',
    });
  });

  it('keeps cleared Pick & edit amount blank and shows banner errors outside the collapsed mobile form', async () => {
    currentMonthExpenses = [];
    mockRecurring = [
      {
        id: 'r1',
        clinicId: 'c1',
        staffId: null,
        category: 'utilities',
        amountPaise: 600000 as Paise,
        vendor: 'BESCOM',
        paymentMode: 'upi',
        note: null,
        dayOfMonth: 5,
        startsFrom: '2026-10-01',
        active: true,
        deleted: false,
        updatedAt: '2026-10-01T10:00:00Z',
      },
    ];
    render(<ExpensesPage selectedMonth={{ year: 2026, month: 12 }} />);
    await screen.findByTestId('recurring-due-banner');
    fireEvent.click(screen.getByRole('button', { name: 'Pick & edit' }));
    const amtInput = screen.getByLabelText(/Amount for Utilities/i) as HTMLInputElement;
    fireEvent.change(amtInput, { target: { value: '' } });
    expect(amtInput.value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: /Post selected/i }));
    const banner = screen.getByTestId('recurring-due-banner');
    expect(banner).toHaveTextContent(/Enter a valid amount/i);
  });
});
