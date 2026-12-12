// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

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
vi.mock('@/services', () => ({ therapistPayService: { myPay: () => result() } }));

import { MyPayPage } from './MyPayPage';

afterEach(cleanup);

describe('MyPayPage', () => {
  it('shows each locked month as a payslip, newest first, with the payment made', async () => {
    result = async () => [
      { year: 2026, month: 6, planText: 'Salary', row: row(3000000), payments: [{ id: 'p1', amountPaise: 3000000, paidDate: '2026-07-02', method: 'bank', reference: 'UTR9' }] },
      { year: 2026, month: 5, planText: 'Salary', row: row(2000000), payments: [] },
    ];
    render(<MyPayPage />);
    expect(await screen.findByText(/UTR9/)).toBeInTheDocument();
    expect(screen.getAllByText('Payslip')).toHaveLength(2);
    expect(screen.getByText('Paid in full')).toBeInTheDocument();
    expect(screen.getByText('Balance to pay')).toBeInTheDocument();
  });
  it('says nothing is there yet when no month is locked', async () => {
    result = async () => [];
    render(<MyPayPage />);
    expect(await screen.findByText(/Nothing to show yet/)).toBeInTheDocument();
  });
  it('shows the problem when pay cannot be loaded', async () => {
    result = async () => { throw new Error('offline'); };
    render(<MyPayPage />);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
