// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a> }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1' }) }));
let pending: unknown[] = [];
const decide = vi.fn(async (_id: string, _issue: boolean, _note?: string) => { pending = []; });
vi.mock('@/services', () => ({ therapistPayService: { payslipRequests: () => Promise.resolve(pending), decidePayslipRequest: (...a: [string, boolean, string?]) => decide(...a) } }));

import { PayslipRequestsCard } from './PayslipRequestsCard';

afterEach(() => { cleanup(); decide.mockClear(); });

const req = { id: 'r1', therapistId: 't1', therapistName: 'Asha', year: 2026, month: 5, requestedAt: '2026-06-02T10:00:00Z' };

describe('PayslipRequestsCard', () => {
  it('shows nothing when no request is pending', async () => {
    pending = [];
    render(<PayslipRequestsCard />);
    await waitFor(() => expect(screen.queryByTestId('payslip-requests')).not.toBeInTheDocument());
  });
  it('issues a request', async () => {
    pending = [req];
    render(<PayslipRequestsCard />);
    expect(await screen.findByText(/May 2026/)).toBeInTheDocument();
    expect(screen.getByText('Preview')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Issue' }));
    await waitFor(() => expect(decide).toHaveBeenCalledWith('r1', true, undefined));
    await waitFor(() => expect(screen.queryByTestId('payslip-requests')).not.toBeInTheDocument());
  });
  it('declines with a note', async () => {
    pending = [req];
    render(<PayslipRequestsCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Decline' }));
    fireEvent.change(screen.getByLabelText('Reason for declining (optional)'), { target: { value: ' Check visits ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm decline' }));
    await waitFor(() => expect(decide).toHaveBeenCalledWith('r1', false, 'Check visits'));
  });
});
