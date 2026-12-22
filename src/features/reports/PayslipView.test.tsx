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
const show = (r: never) =>
  render(<Payslip clinic={{ id: 'c1', name: 'C', country: 'IN' } as unknown as Clinic} row={r} planText="Salary" year={2026} month={5} logoUrl={null} partnerLogoUrl={null} />);

describe('Payslip', () => {
  it('shows the designation beside the plan, and no empty deduction rows', () => {
    show(row({ designation: 'Senior Physiotherapist', adjustments: [{ kind: 'tds', amountPaise: 0, note: null }] }));
    expect(screen.getByText(/Senior Physiotherapist/)).toBeInTheDocument();
    expect(screen.getByText('No deductions this month')).toBeInTheDocument();
  });
  it('says nothing about payment: no status, balance or payment block', () => {
    show(row({ paidPaise: 2000000, duePaise: 0 }));
    expect(screen.queryByText(/Payment due|Paid in full|Balance to pay|Paid so far|Payment details/)).not.toBeInTheDocument();
    expect(screen.getByText('Net pay')).toBeInTheDocument();
  });
});
