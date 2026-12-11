// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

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

const askConfirm = vi.fn(async (_o: unknown) => true);
vi.mock('@/lib/notify', () => ({ askConfirm: (o: unknown) => askConfirm(o) }));

const payments = [{ id: 'p1', therapistId: 't1', amountPaise: 1000000, paidDate: '2026-06-03', method: 'bank', reference: 'UTR123' }];
const saveRule = vi.fn(async (r: unknown) => r);
const earnings = vi.fn(async () => [
  {
    therapistId: 't1', name: 'Asha', hasRule: true, adjustments: [{ id: 'a1', kind: 'advance_recovery', amountPaise: 5000, note: 'Advance' }], deductionsPaise: 5000, locked: false, visits: 18, netRevenuePaise: 4200000, totalPaise: 3004000, paidPaise: 1000000, duePaise: 2004000,
    lines: [
      { kind: 'salary', amountPaise: 3000000 },
      { kind: 'percent', place: 'home', basis: 'post_tax', pct: 40, basePaise: 20000, amountPaise: 8000 },
      { kind: 'package_adjustment', place: 'home', basis: 'post_tax', pct: 40, basePaise: -10000, amountPaise: -4000 },
    ],
  },
]);
vi.mock('@/services', () => ({
  repos: { therapists: { list: async () => [{ id: 't1', name: 'Asha', active: true }] } },
  therapistPayService: { earnings: () => earnings(), listPayments: async () => payments, editPayment: vi.fn(), removePayment: vi.fn(), monthStatus: async () => null, diffAgainstSnapshot: async () => [], listAdjustments: async () => [], addAdjustment: vi.fn(), removeAdjustment: vi.fn(), lockMonth: vi.fn(), unlockMonth: vi.fn(), listRules: async () => [], saveRule: (r: unknown) => saveRule(r), addPayment: vi.fn(), removeRule: vi.fn() },
}));

import { TherapistEarningsCard, earningsLineText } from './TherapistEarningsCard';

afterEach(cleanup);

describe('TherapistEarningsCard', () => {
  it('shows each line and the negative package adjustment as its own minus line', async () => {
    render(<TherapistEarningsCard month={{ year: 2026, month: 5 }} />);
    expect(await screen.findByTestId('month-status')).toHaveTextContent('1 person still to pay');
    expect(screen.getByText(/18 visits · ₹42,000/)).toBeInTheDocument();
    expect(screen.queryByText('Fixed pay (monthly salary)')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Asha expand' }));
    expect(await screen.findByText('Fixed pay (monthly salary)')).toBeInTheDocument();
    expect(screen.getByText(/Package sessions run by colleagues/)).toBeInTheDocument();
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
    fireEvent.click(screen.getByRole('switch', { name: 'Same for every place' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Home' }));
    fireEvent.change(screen.getByLabelText('Home pay'), { target: { value: 'percent' } });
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
  it('sets every place at once when the switch is on, and says it in the summary', async () => {
    saveRule.mockClear();
    render(<TherapistEarningsCard month={{ year: 2026, month: 5 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Asha expand' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pay plan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Every place' }));
    fireEvent.change(screen.getByLabelText('Every place pay'), { target: { value: 'percent' } });
    fireEvent.change(screen.getByLabelText('Every place percent'), { target: { value: '30' } });
    expect(screen.getByTestId('pay-plan-summary')).toHaveTextContent('Asha: 30% of net revenue from May 2026.');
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
