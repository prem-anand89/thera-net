// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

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
vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a> }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Test Clinic' }) }));
vi.mock('@/lib/supabase', () => ({ publicLogoUrl: () => null }));
vi.mock('@/features/invoices/printChrome', () => ({ PrintLetterhead: () => <div>letterhead</div> }));

const row = (total: number) => ({ therapistId: 't1', name: 'Asha', hasRule: true, visits: 4, netRevenuePaise: null, totalPaise: total, paidPaise: 0, duePaise: total, deductionsPaise: 0, lines: [{ kind: 'salary', amountPaise: total }], adjustments: [], locked: true });
let result: () => Promise<unknown[]> = async () => [];
let months: unknown[] = [];
const requestPayslip = vi.fn(async () => undefined);
vi.mock('@/services', () => ({ therapistPayService: { myPay: () => result(), myPayslips: () => Promise.resolve(months), requestPayslip: (...a: unknown[]) => requestPayslip(...(a as [])) } }));

import { MyPayPage } from './MyPayPage';

afterEach(cleanup);

describe('MyPayPage', () => {
  it('shows each locked month as a payslip, newest first, with the payment made', async () => {
    months = [{ year: 2026, month: 6, status: 'issued', declineNote: null, revisedAt: '2026-07-04T10:00:00Z' }, { year: 2026, month: 5, status: 'issued', declineNote: null, revisedAt: null }];
    result = async () => [
      { year: 2026, month: 6, planText: 'Salary', row: row(3000000), payments: [{ id: 'p1', amountPaise: 3000000, paidDate: '2026-07-02', method: 'bank', reference: 'UTR9' }] },
      { year: 2026, month: 5, planText: 'Salary', row: row(2000000), payments: [] },
    ];
    render(<MyPayPage />);
    expect(await screen.findByText(/UTR9/)).toBeInTheDocument();
    expect(screen.getAllByText('Payslip')).toHaveLength(2);
    expect(screen.getByText(/revised 04\/07\/26/)).toBeInTheDocument();
    expect(screen.getByText('Paid in full')).toBeInTheDocument();
    expect(screen.getByText('Balance to pay')).toBeInTheDocument();
  });
  it('says nothing is there yet when no month is locked', async () => {
    months = [];
    result = async () => [];
    render(<MyPayPage />);
    expect(await screen.findByText(/Nothing to show yet/)).toBeInTheDocument();
  });
  it('lets the therapist request a month and shows a decline note; only issued months show a payslip', async () => {
    months = [
      { year: 2026, month: 6, status: 'none', declineNote: null },
      { year: 2026, month: 5, status: 'declined', declineNote: 'Visits still being checked' },
      { year: 2026, month: 4, status: 'pending', declineNote: null },
    ];
    result = async () => [];
    render(<MyPayPage />);
    expect(await screen.findByText(/Visits still being checked/)).toBeInTheDocument();
    expect(screen.queryByText('Payslip')).not.toBeInTheDocument();
    expect(screen.getByText(/Requested, waiting/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Request payslip' }));
    expect(requestPayslip).toHaveBeenCalledWith('c1', 2026, 6);
  });
  it('shows the problem when pay cannot be loaded', async () => {
    result = async () => { throw new Error('offline'); };
    render(<MyPayPage />);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
