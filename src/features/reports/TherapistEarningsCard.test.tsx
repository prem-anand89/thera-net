// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useEffect, useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

// The app's own wording for a server refusal, whether or not this computer has the database settings (CI has none).
vi.mock('@/lib/env', () => ({ hasSupabaseConfig: true }));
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
// CI has no Supabase settings, and without them every error reads as "needs a connection".
vi.mock('@/lib/env', () => ({ hasSupabaseConfig: true }));
let mockPerms = { canEditPayPlans: true, canLockPayMonth: true, isManager: false };
let mockScope = { myTherapistId: undefined as string | undefined };
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => mockPerms }));
vi.mock('@/app/useWorkspaceScope', () => ({ useWorkspaceScope: () => mockScope }));

// Loss of pay: off unless a test turns it on (its own reads are tested in useLossOfPay.test.ts).
const reloadLoss = vi.fn(async () => undefined);
const lossOff = () => ({ status: 'off', absencesRead: true, leave: [] as unknown[], absentDates: (_id: string): string[] | null => [], taken: [] as unknown[], lastMonth: null as unknown, reload: reloadLoss });
let mockLoss = lossOff();
vi.mock('./useLossOfPay', () => ({ useLossOfPay: () => mockLoss }));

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
    nextOpenMonth: async () => ({ year: 2026, month: 6 }),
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
  mockLoss = lossOff();
  reloadLoss.mockClear();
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

describe('Loss of pay', () => {
  const MAY = { year: 2026, month: 5 };
  // Fixed pay ₹30,000 in a 31-day month: a day is ₹967.74, so ₹968.
  const unpaid = (dates: string[], over: Record<string, unknown> = {}) => ({ id: `l-${dates[0]}`, clinicId: 'c1', therapistId: 't1', staffId: null, leaveType: 'unpaid', status: 'approved', dayList: dates.map((date) => ({ date, part: 'full' })), decidedAt: '2026-05-01T00:00:00Z', updatedAt: '2026-05-01T00:00:00Z', ...over });
  const deducted = (dates: string[], over: Record<string, unknown> = {}) => ({ id: 'a9', clinicId: 'c1', therapistId: 't1', year: 2026, month: 5, kind: 'loss_of_pay', amountPaise: 96800, note: null, days: dates.map((date) => ({ date, part: 'full', why: 'unpaid' })), deleted: false, ...over });
  const on = (over: Partial<ReturnType<typeof lossOff>> = {}) => { mockLoss = { ...lossOff(), status: 'ready', ...over }; };
  const openRow = async (month = MAY) => {
    render(<TherapistEarningsCard month={month} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Asha expand' }));
    return screen.getByTestId('earnings-t1');
  };

  it('saves one deduction with its days and reason, even on a double tap', async () => {
    on({ leave: [unpaid(['2026-05-12', '2026-05-13'])], absentDates: () => ['2026-05-21'] });
    await openRow();
    expect(screen.getByText('Unpaid leave to check')).toBeInTheDocument();
    const b = screen.getByRole('button', { name: 'Deduct ₹1,935' });
    fireEvent.click(b);
    fireEvent.click(b);
    await waitFor(() => expect(reloadLoss).toHaveBeenCalled());
    expect(addAdjustment).toHaveBeenCalledTimes(1);
    expect(addAdjustment).toHaveBeenCalledWith('c1', 't1', 2026, 5, {
      kind: 'loss_of_pay', amountPaise: 193500, note: '2 days unpaid leave, 12–13 May',
      days: [{ date: '2026-05-12', part: 'full', why: 'unpaid' }, { date: '2026-05-13', part: 'full', why: 'unpaid' }],
    });
  });

  it('shows the server’s answer when someone else deducted the day first, and reads again', async () => {
    on({ leave: [unpaid(['2026-05-12'])] });
    addAdjustment.mockRejectedValueOnce(new Error('12 May is already deducted.'));
    const row = await openRow();
    fireEvent.click(screen.getByRole('button', { name: 'Deduct ₹968' }));
    expect(await within(row).findByText(/12 May is already deducted/)).toBeInTheDocument();
    expect(reloadLoss).toHaveBeenCalled();
  });

  it('Skip hides it and Show loss of pay brings it back', async () => {
    on({ leave: [unpaid(['2026-05-12'])] });
    await openRow();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.queryByText('Loss of pay to consider')).not.toBeInTheDocument();
    expect(screen.queryByText('Unpaid leave to check')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show loss of pay' }));
    expect(screen.getByText('Loss of pay to consider')).toBeInTheDocument();
  });

  it('stays away when nothing is open, there is no fixed pay, or it is the manager’s own row', async () => {
    on();
    await openRow();
    expect(screen.queryByText('Loss of pay to consider')).not.toBeInTheDocument();
    cleanup();
    on({ leave: [unpaid(['2026-05-12'])] });
    earnings.mockImplementation(async () => [{ ...defaultEarnings()[0], lines: [] }]);
    await openRow();
    expect(screen.queryByText('Loss of pay to consider')).not.toBeInTheDocument();
    cleanup();
    earnings.mockImplementation(async () => defaultEarnings());
    mockPerms = { canEditPayPlans: false, canLockPayMonth: false, isManager: true };
    mockScope = { myTherapistId: 't1' };
    await openRow();
    expect(screen.queryByText('Loss of pay to consider')).not.toBeInTheDocument();
    expect(screen.queryByText('Unpaid leave to check')).not.toBeInTheDocument();
  });

  it('says when unpaid leave could not be read, and when locking', async () => {
    on({ status: 'error' });
    await openRow();
    expect(screen.getByText('Unpaid leave couldn’t be read.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lock month' }));
    await waitFor(() => expect(askConfirm).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Unpaid leave could not be checked.') })));
  });

  it('says when absences could not be read, even with no unpaid leave', async () => {
    on({ absencesRead: false, absentDates: () => null });
    await openRow();
    expect(screen.getByText('Absences couldn’t be read.')).toBeInTheDocument();
  });

  it('locking names the unpaid leave not deducted', async () => {
    on({ leave: [unpaid(['2026-05-12', '2026-05-13'])], absentDates: () => ['2026-05-21'] });
    render(<TherapistEarningsCard month={MAY} />);
    await screen.findByText('Unpaid leave to check');
    fireEvent.click(screen.getByRole('button', { name: 'Lock month' }));
    await waitFor(() => expect(askConfirm).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Not deducted: Asha, 2 days unpaid leave.') })));
  });

  it('points out a deducted day that is no longer unpaid leave', async () => {
    on({ taken: [deducted(['2026-05-12'])] });
    earnings.mockImplementation(async () => [{ ...defaultEarnings()[0], adjustments: [{ id: 'a9', kind: 'loss_of_pay', amountPaise: 96800, note: '1 day unpaid leave, 12 May' }] }]);
    await openRow();
    expect(screen.getByText('12 May is no longer unpaid leave or an absence. Remove this and deduct again.')).toBeInTheDocument();
  });

  it('a locked month offers leave added since the lock to the next month, and not leave skipped before it', async () => {
    mockStatus = { status: 'locked', lockedAt: '2026-06-01T00:00:00Z' };
    on({ leave: [unpaid(['2026-05-12']), unpaid(['2026-05-27'], { updatedAt: '2026-06-02T00:00:00Z' })], absentDates: () => ['2026-05-21'] });
    await openRow();
    expect(screen.getByText('Changed after this month was locked')).toBeInTheDocument();
    expect(screen.queryByText('Loss of pay to consider')).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Add ₹968 to June' }));
    await waitFor(() => expect(addAdjustment).toHaveBeenCalledWith('c1', 't1', 2026, 6, {
      kind: 'loss_of_pay', amountPaise: 96800, note: '1 day unpaid leave, 27 May', days: [{ date: '2026-05-27', part: 'full', why: 'unpaid' }],
    }));
  });

  it('a locked deduction whose day is no longer lost says how to pay it back', async () => {
    mockStatus = { status: 'locked', lockedAt: '2026-06-01T00:00:00Z' };
    on({ taken: [deducted(['2026-05-12'])] });
    earnings.mockImplementation(async () => [{ ...defaultEarnings()[0], locked: true, adjustments: [{ id: 'a9', kind: 'loss_of_pay', amountPaise: 96800, note: 'x' }] }]);
    await openRow();
    expect(screen.getByText('12 May was deducted but is no longer unpaid leave or an absence. To pay it back, add a bonus next month.')).toBeInTheDocument();
  });

  it('the next month offers late leave of a locked month at that month’s rate', async () => {
    mockRules = [{ id: 'r1', clinicId: 'c1', therapistId: 't1', effectiveFrom: '2026-01-01', monthlySalaryPaise: 3000000, components: { clinic: { kind: 'covered' }, home: { kind: 'covered' }, ward: { kind: 'covered' } }, deleted: false, updatedAt: '' }];
    on({ leave: [unpaid(['2026-05-27'], { updatedAt: '2026-06-02T00:00:00Z' })], lastMonth: { month: MAY, lockedAt: '2026-06-01T00:00:00Z' } });
    await openRow({ year: 2026, month: 6 });
    expect(screen.getByRole('checkbox', { name: /27 May, added after May was locked/ })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Deduct ₹968' }));
    await waitFor(() => expect(addAdjustment).toHaveBeenCalledWith('c1', 't1', 2026, 6, expect.objectContaining({ days: [{ date: '2026-05-27', part: 'full', why: 'unpaid' }] })));
  });

  it('suggested tax is worked out after loss of pay', async () => {
    mockRules = [{ id: 'r1', clinicId: 'c1', therapistId: 't1', effectiveFrom: '2026-01-01', monthlySalaryPaise: 4200000, components: { clinic: { kind: 'covered' }, home: { kind: 'covered' }, ward: { kind: 'covered' } }, defaultPtPaise: null, defaultTdsPct: 10, deleted: false, updatedAt: '' }];
    earnings.mockImplementation(async () => [{ ...defaultEarnings()[0], totalPaise: 5740000, deductionsPaise: 280000, adjustments: [{ id: 'a9', kind: 'loss_of_pay', amountPaise: 280000, note: 'x' }] }]);
    await openRow();
    fireEvent.click(await screen.findByRole('button', { name: /Apply plan PT & TDS/ }));
    await waitFor(() => expect(addAdjustment).toHaveBeenCalledWith('c1', 't1', 2026, 5, expect.objectContaining({ kind: 'tds', amountPaise: 574000 })));
  });
});
