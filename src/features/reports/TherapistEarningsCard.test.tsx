// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useEffect, useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, className }: { children: ReactNode; className?: string }) => <a className={className}>{children}</a>,
}));
vi.mock('@/repositories/payRemote', () => ({
  memberNames: async () => new Map([['u1', 'Prem']]),
  getOfferedCtc: async () => null,
  saveOfferedCtc: async () => undefined,
}));
const mockSyncSnapshot = { online: true, pending: 0, lastSuccessAt: Date.now() };
vi.mock('@/sync/status', () => ({
  syncStatus: {
    subscribe: () => () => undefined,
    get: () => mockSyncSnapshot,
  },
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
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', careLocations: ['clinic', 'home'] }) }));
let mockPerms = { canEditPayPlans: true, canLockPayMonth: true, isManager: false };
let mockScope = { myTherapistId: undefined as string | undefined };
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => mockPerms }));
vi.mock('@/app/useWorkspaceScope', () => ({ useWorkspaceScope: () => mockScope }));

const askConfirm = vi.fn(async (_o: unknown) => true);
vi.mock('@/lib/notify', () => ({ askConfirm: (o: unknown) => askConfirm(o) }));

const payments = [{ id: 'p1', therapistId: 't1', amountPaise: 1000000, paidDate: '2026-06-03', method: 'bank', reference: 'UTR123' }];
const saveRule = vi.fn(async (r: unknown) => r);
const addPayment = vi.fn(async (..._a: unknown[]) => undefined);
const addAdjustment = vi.fn(async (..._a: unknown[]) => undefined);
let mockStatus: { status: 'open' | 'locked'; lockedAt?: string; lockedBy?: string } | null = null;
let mockRules: Array<Record<string, unknown>> = [];
let mockTherapists: Array<{ id: string; name: string; active: boolean; phone?: string | null }> = [
  { id: 't1', name: 'Asha', active: true, phone: '+91 98765 43210' },
];
const defaultEarnings = () => [
  {
    therapistId: 't1', name: 'Asha', hasRule: true, adjustments: [{ id: 'a1', kind: 'advance_recovery', amountPaise: 5000, note: 'Advance' }], deductionsPaise: 5000, locked: false, visits: 18, netRevenuePaise: 4200000, totalPaise: 3004000, paidPaise: 1000000, duePaise: 2004000,
    lines: [
      { kind: 'salary', amountPaise: 3000000 },
      { kind: 'percent', place: 'home', basis: 'post_tax', pct: 40, basePaise: 20000, amountPaise: 8000 },
      { kind: 'package_adjustment', place: 'home', basis: 'post_tax', pct: 40, basePaise: -10000, amountPaise: -4000 },
    ],
  },
];
const earnings = vi.fn(async () => defaultEarnings());
vi.mock('@/services', () => ({
  repos: { therapists: { list: async () => mockTherapists } },
  therapistPayService: {
    earnings: () => earnings(),
    listPayments: async () => payments,
    editPayment: vi.fn(),
    removePayment: vi.fn(),
    monthStatus: async () => mockStatus,
    diffAgainstSnapshot: async () => [],
    listAdjustments: async () => [],
    addAdjustment: (...a: unknown[]) => addAdjustment(...a),
    removeAdjustment: vi.fn(),
    lockMonth: vi.fn(),
    unlockMonth: vi.fn(),
    listRules: async () => mockRules,
    saveRule: (r: unknown) => saveRule(r),
    addPayment: (...a: unknown[]) => addPayment(...a),
    removeRule: vi.fn(),
  },
}));

import { TherapistEarningsCard, earningsLineText } from './TherapistEarningsCard';

afterEach(() => {
  cleanup();
  mockStatus = null;
  mockRules = [];
  mockTherapists = [{ id: 't1', name: 'Asha', active: true, phone: '+91 98765 43210' }];
  mockPerms = { canEditPayPlans: true, canLockPayMonth: true, isManager: false };
  mockScope = { myTherapistId: undefined };
  earnings.mockImplementation(async () => defaultEarnings());
  addPayment.mockReset();
  addPayment.mockImplementation(async () => undefined);
  addAdjustment.mockReset();
  addAdjustment.mockImplementation(async () => undefined);
  askConfirm.mockClear();
});

describe('TherapistEarningsCard', () => {
  it('shows each line and the negative package adjustment as its own minus line', async () => {
    render(<TherapistEarningsCard month={{ year: 2026, month: 5 }} />);
    expect(await screen.findByTestId('month-status')).toHaveTextContent('1 person still to pay');
    expect(screen.getByTestId('month-payroll-totals')).toHaveTextContent('Total net pay ₹30,040 · Paid ₹10,000 · Balance due ₹20,040');
    expect(screen.getByText(/18 visits · ₹42,000/)).toBeInTheDocument();
    expect(screen.queryByText('Fixed pay (monthly salary)')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Asha expand' }));
    expect(await screen.findByText('Fixed pay (monthly salary)')).toBeInTheDocument();
    expect(screen.getByText(/Package visits seen by colleagues/)).toBeInTheDocument();
    expect(screen.getAllByText(/^−/, { selector: 'span.font-num' })).toHaveLength(2); // the package line and the deduction
    expect(screen.getByText(/Still to pay/)).toBeInTheDocument();
    expect(screen.getByText(/Advance recovery — Advance/)).toBeInTheDocument();
    expect(screen.getByText(/Bank transfer · UTR123/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lock month' })).toBeInTheDocument();
  });

  it('saves a rule from the 1st of the chosen month with a % for home', async () => {
    render(<TherapistEarningsCard month={{ year: 2026, month: 5 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Asha expand' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pay plan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Different rates per place' }));
    fireEvent.click(screen.getByRole('button', { name: 'Home commission' }));
    fireEvent.change(screen.getByLabelText('Home percent'), { target: { value: '35' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save pay plan' }));
    await waitFor(() => expect(saveRule).toHaveBeenCalledTimes(1));
    // May 2026 is before this month: the admin is asked first, since paid months may change.
    expect(askConfirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Change pay from May 2026?' }));
    expect(saveRule.mock.calls[0][0]).toMatchObject({
      therapistId: 't1',
      effectiveFrom: '2026-05-01',
      components: { home: { kind: 'percent', basis: 'clinic_share', pct: 35 }, clinic: { kind: 'covered' } },
    });
  });

  it('saves nothing when the admin cancels the change to a past month', async () => {
    askConfirm.mockResolvedValueOnce(false);
    saveRule.mockClear();
    render(<TherapistEarningsCard month={{ year: 2026, month: 5 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Asha expand' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pay plan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save pay plan' }));
    await waitFor(() => expect(askConfirm).toHaveBeenCalled());
    expect(saveRule).not.toHaveBeenCalled();
  });
});

describe('PayPlanSheet', () => {
  it('shows the plan in force at the top, says "No changes yet" until something is edited, and lists it in the plan history', async () => {
    mockRules = [
      { id: 'r1', clinicId: 'c', therapistId: 't1', effectiveFrom: '2026-01-01', monthlySalaryPaise: 3000000, components: { clinic: { kind: 'covered' }, home: { kind: 'percent', basis: 'post_tax', pct: 40 }, ward: { kind: 'covered' } }, deleted: false, updatedAt: '' },
    ];
    render(<TherapistEarningsCard month={{ year: 2026, month: 5 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Asha expand' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pay plan' }));
    expect(screen.getByTestId('pay-plan-current')).toHaveTextContent('Current plan · since January 2026');
    expect(screen.getByTestId('pay-plan-summary')).toHaveTextContent('No changes yet');
    fireEvent.change(screen.getByLabelText('Home percent'), { target: { value: '45' } });
    expect(screen.getByTestId('pay-plan-summary')).toHaveTextContent('New plan: ');
    expect(screen.getByText('Plan history (1)')).toBeInTheDocument();
  });

  it('opens as a dialog right away when Pay plan is tapped, with fixed and variable pay in view', async () => {
    render(<TherapistEarningsCard month={{ year: 2026, month: 5 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Asha expand' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pay plan' }));
    expect(screen.getByRole('dialog', { name: 'Pay plan — Asha' })).toBeInTheDocument();
    expect(screen.getByText('Monthly salary')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Every place variable pay' })).toBeInTheDocument();
  });

  it('sets every place at once when the switch is on, and says it in the summary', async () => {
    saveRule.mockClear();
    render(<TherapistEarningsCard month={{ year: 2026, month: 5 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Asha expand' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pay plan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Every place commission' }));
    fireEvent.change(screen.getByLabelText('Every place percent'), { target: { value: '30' } });
    expect(screen.getByTestId('pay-plan-summary')).toHaveTextContent('New plan: 30% of net revenue from May 2026.');
    expect(screen.getByTestId('pay-plan-example')).toHaveTextContent('on ₹1,00,000 net revenue this pays ₹30,000');
    fireEvent.click(screen.getByRole('button', { name: 'Save pay plan' }));
    await waitFor(() => expect(saveRule).toHaveBeenCalledTimes(1));
    expect(saveRule.mock.calls[0][0]).toMatchObject({ components: { clinic: { kind: 'percent', pct: 30 }, home: { kind: 'percent', pct: 30 } } });
  });
});

describe('earningsLineText', () => {
  it('names package sessions and complimentary visits on a flat line', () => {
    const t = earningsLineText({ kind: 'per_visit', place: 'clinic', count: 6, packageSessions: 4, complimentary: 1, unitPaise: 30000, amountPaise: 180000 });
    expect(t).toContain('6 visits');
    expect(t).toContain('4 package sessions');
    expect(t).toContain('1 complimentary');
  });
});

describe('Mark all paid', () => {
  const threeRows = () => [
    { ...defaultEarnings()[0], therapistId: 't1', name: 'Asha', locked: true, duePaise: 2004000 },
    { ...defaultEarnings()[0], therapistId: 't2', name: 'Rohan', locked: true, totalPaise: 1500000, paidPaise: 0, duePaise: 1500000 },
    { ...defaultEarnings()[0], therapistId: 't3', name: 'Meera', locked: true, totalPaise: 1000000, paidPaise: 1000000, duePaise: 0 },
  ];

  it('hides Mark all paid on an open month or when fewer than 2 therapists are unpaid', async () => {
    earnings.mockImplementation(async () => threeRows());
    mockStatus = null; // open month
    render(<TherapistEarningsCard month={{ year: 2026, month: 5 }} />);
    await screen.findByTestId('month-status');
    expect(screen.queryByRole('button', { name: 'Mark all paid' })).not.toBeInTheDocument();

    cleanup();
    mockStatus = { status: 'locked', lockedAt: '2026-06-01T10:00:00Z', lockedBy: 'u1' };
    earnings.mockImplementation(async () => [threeRows()[0], threeRows()[2]]); // only 1 unpaid
    render(<TherapistEarningsCard month={{ year: 2026, month: 5 }} />);
    await screen.findByTestId('month-status');
    expect(screen.queryByRole('button', { name: 'Mark all paid' })).not.toBeInTheDocument();
  });

  it('records one payment per unpaid therapist on a locked month and guards against double submit', async () => {
    mockStatus = { status: 'locked', lockedAt: '2026-06-01T10:00:00Z', lockedBy: 'u1' };
    earnings.mockImplementation(async () => threeRows());
    let releaseFirst!: () => void;
    addPayment.mockImplementationOnce(() => new Promise<undefined>((r) => { releaseFirst = () => r(undefined); }));

    render(<TherapistEarningsCard month={{ year: 2026, month: 5 }} />);
    const trigger = await screen.findByRole('button', { name: 'Mark all paid' });
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/2 therapists/)).toBeInTheDocument();
    expect(within(dialog).getByText('₹35,040')).toBeInTheDocument();
    expect(within(dialog).queryByText('Meera')).not.toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText('Paid on'), { target: { value: '2026-06-05' } });
    fireEvent.change(within(dialog).getByLabelText('Method (optional)'), { target: { value: 'bank' } });
    fireEvent.change(within(dialog).getByLabelText('Reference (optional)'), { target: { value: 'BATCH-05' } });

    const confirmBtn = within(dialog).getByRole('button', { name: 'Mark all paid' });
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn); // second tap while in flight is ignored
    releaseFirst();

    await waitFor(() => expect(addPayment).toHaveBeenCalledTimes(2));
    expect(addPayment).toHaveBeenNthCalledWith(1, 'c1', 't1', 2026, 5, {
      amountPaise: 2004000, paidDate: '2026-06-05', notes: null, method: 'bank', reference: 'BATCH-05',
    });
    expect(addPayment).toHaveBeenNthCalledWith(2, 'c1', 't2', 2026, 5, {
      amountPaise: 1500000, paidDate: '2026-06-05', notes: null, method: 'bank', reference: 'BATCH-05',
    });
  });

  it('shows an error inside the dialog if recording a payment fails partway through', async () => {
    mockStatus = { status: 'locked', lockedAt: '2026-06-01T10:00:00Z', lockedBy: 'u1' };
    earnings.mockImplementation(async () => threeRows());
    addPayment.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('boom'));

    render(<TherapistEarningsCard month={{ year: 2026, month: 5 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark all paid' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark all paid' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/Recorded 1 of 2 payments before an error/);
  });

  it('hides Lock, Pay plan, and self-approval actions for a Clinical Manager while keeping colleague drafting', async () => {
    mockPerms = { canEditPayPlans: false, canLockPayMonth: false, isManager: true };
    mockScope = { myTherapistId: 't1' }; // Asha is the Clinical Manager
    earnings.mockImplementation(async () => [
      { ...defaultEarnings()[0], therapistId: 't1', name: 'Asha', duePaise: 2004000 },
      { ...defaultEarnings()[0], therapistId: 't2', name: 'Rohan', duePaise: 1500000, adjustments: [] },
    ]);

    render(<TherapistEarningsCard month={{ year: 2026, month: 5 }} />);
    await screen.findByTestId('month-status');
    expect(screen.queryByRole('button', { name: 'Lock month' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Set up a pay plan for')).not.toBeInTheDocument();

    // Own row (Asha): cannot self-pay, self-adjust, or edit pay plan
    fireEvent.click(screen.getByRole('button', { name: 'Asha expand' }));
    const ownRow = screen.getByTestId('earnings-t1');
    expect(within(ownRow).queryByRole('button', { name: '+ Record a payment' })).not.toBeInTheDocument();
    expect(within(ownRow).queryByRole('button', { name: '+ Bonus or deduction' })).not.toBeInTheDocument();
    expect(within(ownRow).queryByRole('button', { name: 'Pay plan' })).not.toBeInTheDocument();

    // Colleague row (Rohan): CAN draft adjustments & record payments, still cannot edit pay plan
    fireEvent.click(screen.getByRole('button', { name: 'Rohan expand' }));
    const colRow = screen.getByTestId('earnings-t2');
    expect(within(colRow).getByRole('button', { name: '+ Record a payment' })).toBeInTheDocument();
    expect(within(colRow).getByRole('button', { name: '+ Bonus or deduction' })).toBeInTheDocument();
    expect(within(colRow).queryByRole('button', { name: 'Pay plan' })).not.toBeInTheDocument();
  });

  it('warns before locking when a therapist has visits with no pay plan', async () => {
    earnings.mockImplementation(async () => [
      ...defaultEarnings(),
      {
        therapistId: 't2',
        name: 'Prem Anand',
        hasRule: false,
        adjustments: [],
        deductionsPaise: 0,
        locked: false,
        visits: 5,
        netRevenuePaise: 950000,
        totalPaise: 0,
        paidPaise: 0,
        duePaise: 0,
        lines: [],
      },
    ]);
    render(<TherapistEarningsCard month={{ year: 2026, month: 5 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Lock month' }));
    await waitFor(() =>
      expect(askConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('Prem Anand has 5 visits with no pay plan (₹0 pay)'),
        })
      )
    );
  });

  it('shows anti-double-deduction hint when selecting Advance recovery in AdjustmentForm', async () => {
    render(<TherapistEarningsCard month={{ year: 2026, month: 5 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Asha expand' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Bonus or deduction' }));
    expect(screen.queryByText(/subtracted twice/i)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'advance_recovery' } });
    expect(screen.getByText(/subtracted twice/i)).toBeInTheDocument();
  });

  it('offers + Apply plan PT & TDS on open months when plan has pending statutory defaults', async () => {
    mockRules = [
      {
        id: 'r1',
        clinicId: 'c1',
        therapistId: 't1',
        effectiveFrom: '2026-01-01',
        monthlySalaryPaise: 3000000,
        components: { clinic: { kind: 'covered' }, home: { kind: 'covered' }, ward: { kind: 'covered' } },
        defaultPtPaise: 20000,
        defaultTdsPct: 10,
        deleted: false,
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ];
    render(<TherapistEarningsCard month={{ year: 2026, month: 5 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Asha expand' }));
    const applyBtn = await screen.findByRole('button', { name: /\+ Apply plan PT & TDS/i });
    fireEvent.click(applyBtn);
    await waitFor(() => expect(addAdjustment).toHaveBeenCalledTimes(2));
    expect(addAdjustment).toHaveBeenNthCalledWith(
      1,
      'c1',
      't1',
      2026,
      5,
      expect.objectContaining({ kind: 'professional_tax', amountPaise: 20000 })
    );
    expect(addAdjustment).toHaveBeenNthCalledWith(
      2,
      'c1',
      't1',
      2026,
      5,
      expect.objectContaining({ kind: 'tds', amountPaise: 300900 })
    );
  });

  it('shows phone-validated WhatsApp payslip link on locked rows only when therapist has a valid phone', async () => {
    mockStatus = { status: 'locked', lockedAt: '2026-06-01T10:00:00Z', lockedBy: 'u1' };
    mockTherapists = [
      { id: 't1', name: 'Asha', active: true, phone: '+91 98765 43210' },
      { id: 't2', name: 'Rohan', active: true, phone: null },
    ];
    earnings.mockImplementation(async () => [
      { ...defaultEarnings()[0], therapistId: 't1', name: 'Asha', locked: true },
      { ...defaultEarnings()[0], therapistId: 't2', name: 'Rohan', locked: true },
    ]);
    render(<TherapistEarningsCard month={{ year: 2026, month: 5 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Asha expand' }));
    const ashaRow = screen.getByTestId('earnings-t1');
    const waLink = within(ashaRow).getByRole('link', { name: /WhatsApp/i });
    expect(waLink).toHaveAttribute('href', expect.stringMatching(/^https:\/\/wa\.me\/919876543210\?text=/));

    fireEvent.click(screen.getByRole('button', { name: 'Rohan expand' }));
    const rohanRow = screen.getByTestId('earnings-t2');
    expect(within(rohanRow).queryByRole('link', { name: /WhatsApp/i })).not.toBeInTheDocument();
  });
});
