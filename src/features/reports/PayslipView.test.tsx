// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('@/features/invoices/printChrome', () => ({ PrintLetterhead: () => <div>letterhead</div> }));

import { Payslip } from './PayslipView';
import type { Clinic } from '@/domain/types';

afterEach(cleanup);

const row = (over: Record<string, unknown> = {}) =>
  ({ therapistId: 't1', name: 'Asha', hasRule: true, visits: 4, netRevenuePaise: null, totalPaise: 2000000, paidPaise: 0, duePaise: 2000000, deductionsPaise: 0, lines: [{ kind: 'salary', amountPaise: 2000000 }], adjustments: [], locked: true, ...over }) as never;
const show = (r: never, payments: never[] = []) =>
  render(<Payslip clinic={{ id: 'c1', name: 'C', country: 'IN' } as unknown as Clinic} row={r} planText="Salary" payments={payments} year={2026} month={5} logoUrl={null} partnerLogoUrl={null} />);

describe('Payslip', () => {
  it('shows the designation beside the plan, a Payment due status and no empty deduction rows', () => {
    show(row({ designation: 'Senior Physiotherapist', adjustments: [{ kind: 'tds', amountPaise: 0, note: null }] }));
    expect(screen.getByText(/Senior Physiotherapist/)).toBeInTheDocument();
    expect(screen.getByText('Payment due')).toBeInTheDocument();
    expect(screen.getByText('No deductions this month')).toBeInTheDocument();
    expect(screen.getByText('Balance to pay')).toBeInTheDocument();
  });
  it('says Paid once the net pay is covered', () => {
    show(row(), [{ id: 'p1', amountPaise: 2000000, paidDate: '2026-06-01', method: 'bank', reference: 'UTR1' }] as never[]);
    expect(screen.getByText('Paid')).toBeInTheDocument();
    expect(screen.getByText('Paid in full')).toBeInTheDocument();
  });
});
