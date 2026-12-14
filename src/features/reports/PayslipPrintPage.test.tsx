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
let search: Record<string, unknown> = { year: 2026, month: 5 };
vi.mock('@tanstack/react-router', () => ({ useSearch: () => search, Link: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a> }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Test Clinic' }) }));
let team = true;
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ canViewTeamPay: team }) }));
vi.mock('@/lib/supabase', () => ({ publicLogoUrl: () => null }));
vi.mock('@/features/invoices/printChrome', () => ({ PrintLetterhead: () => <div>letterhead</div> }));

let status: { status: string } | null = { status: 'locked' };
const row = (id: string, name: string, total: number) => ({
  therapistId: id, name, hasRule: true, visits: total ? 5 : null, netRevenuePaise: null, totalPaise: total, paidPaise: 0, duePaise: total, deductionsPaise: 0,
  lines: total ? [{ kind: 'salary', amountPaise: total }] : [], adjustments: [], locked: true,
});
vi.mock('@/services', () => ({
  repos: { payMonths: { lines: async () => [{ therapistId: 't1', planText: 'Salary' }] } },
  therapistPayService: {
    monthStatus: async () => status,
    earnings: async () => [row('t1', 'Asha', 3000000), row('t2', 'Ravi', 0)],
    listPayments: async () => [{ id: 'p1', therapistId: 't1', amountPaise: 1000000, paidDate: '2026-06-03', method: 'bank', reference: 'UTR1' }],
  },
}));

import { PayslipPrintPage } from './PayslipPrintPage';

afterEach(() => { cleanup(); search = { year: 2026, month: 5 }; status = { status: 'locked' }; team = true; });

describe('PayslipPrintPage', () => {
  it('without a therapist it lists who to open and never prints everyone at once', async () => {
    render(<PayslipPrintPage />);
    expect(await screen.findByText('Asha')).toBeInTheDocument();
    expect(screen.queryByText('Ravi')).not.toBeInTheDocument();
    expect(screen.getByText('Open payslip ›')).toBeInTheDocument();
    expect(screen.queryByText('Payslip')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print / Save PDF' })).toBeDisabled();
  });
  it('shows one therapist\'s slip, with no payment details, even with nothing on the month', async () => {
    search = { year: 2026, month: 5, therapistId: 't2' };
    render(<PayslipPrintPage />);
    expect(await screen.findByText('Ravi')).toBeInTheDocument();
    expect(screen.queryByText('Asha')).not.toBeInTheDocument();
    expect(screen.queryByText(/Balance to pay|UTR1/)).not.toBeInTheDocument();
  });
  it('asks to lock the month first', async () => {
    status = { status: 'open' };
    render(<PayslipPrintPage />);
    expect(await screen.findByText(/not locked yet/)).toBeInTheDocument();
  });
  it('is closed to people without team-pay access', async () => {
    team = false;
    render(<PayslipPrintPage />);
    expect(await screen.findByText(/visible to admins/)).toBeInTheDocument();
  });
});
