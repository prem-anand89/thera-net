// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Clinic } from '@/domain/types';
import type { CompOffSummary } from '@/services/compOffService';

const ledger = vi.fn();
const revoke = vi.fn();
vi.mock('@/services/compOffService', () => ({ compOffService: { ledger: (...a: unknown[]) => ledger(...a), revoke: (...a: unknown[]) => revoke(...a) } }));
const confirm = vi.fn();
vi.mock('@/lib/notify', () => ({ askConfirm: (...a: unknown[]) => confirm(...a) }));
vi.mock('./PersonCards', () => ({
  Card: ({ title, action, children }: { title: string; action?: React.ReactNode; children?: React.ReactNode }) => (
    <section aria-label={title}>
      {action}
      {children}
    </section>
  ),
}));

import { CompOffCard } from './CompOffCard';

const clinic = { id: 'c1', name: 'Clinic' } as Clinic;
const summary: CompOffSummary = {
  available: 1.5,
  expiringNext: { date: '2027-03-12', amount: 0.5 },
  credits: [
    { id: 'k1', sessionId: 's1', workDate: '2026-12-20', status: 'approved', amount: 1, remaining: 0.5, expiresOn: '2027-03-12', expired: false, reviewNeeded: false, note: null, decidedByName: 'Admin', decidedAt: 'z' },
    { id: 'k2', sessionId: 's2', workDate: '2026-09-01', status: 'approved', amount: 0.5, remaining: 0.5, expiresOn: '2026-11-30', expired: true, reviewNeeded: false, note: null, decidedByName: 'Admin', decidedAt: 'z' },
    { id: 'k3', sessionId: 's3', workDate: '2026-12-06', status: 'declined', amount: null, remaining: null, expiresOn: null, expired: false, reviewNeeded: false, note: 'Not asked to come in', decidedByName: 'Admin', decidedAt: 'z' },
  ],
  uses: [{ requestId: 'r1', status: 'approved', startDate: '2027-01-04', endDate: '2027-01-04', days: 0.5, dayList: [{ date: '2027-01-04', part: 'am' }], createdAt: 'y' }],
};

beforeEach(() => {
  ledger.mockReset().mockResolvedValue(summary);
  revoke.mockReset().mockResolvedValue(undefined);
  confirm.mockReset().mockResolvedValue(true);
});
afterEach(cleanup);

describe('CompOffCard', () => {
  it('reads the person\'s ledger and shows the balance and the next expiry', async () => {
    render(<CompOffCard clinic={clinic} kind="therapist" id="t1" />);
    expect(await screen.findByText('1.5 days')).toBeInTheDocument();
    expect(screen.getByText('Expires 12 Mar: 0.5')).toBeInTheDocument();
    expect(ledger).toHaveBeenCalledWith('c1', { therapistId: 't1' });
  });

  it('reads a staff person by staff id and says 0 days with nothing to expire', async () => {
    ledger.mockResolvedValue({ available: 0, expiringNext: null, credits: [], uses: [] });
    render(<CompOffCard clinic={clinic} kind="staff" id="s1" />);
    expect(await screen.findByText('0 days')).toBeInTheDocument();
    expect(ledger).toHaveBeenCalledWith('c1', { staffId: 's1' });
    expect(screen.queryByText(/Expires/)).toBeNull();
  });

  it('Show history lists credits (expired, declined with its note) and the leave that used them', async () => {
    render(<CompOffCard clinic={clinic} kind="therapist" id="t1" />);
    await screen.findByText('1.5 days');
    fireEvent.click(screen.getByRole('button', { name: 'Show history' }));
    const credits = within(await screen.findByTestId('comp-off-credits'));
    const items = credits.getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(items[0]).toContain('Worked 20 Dec');
    expect(items[0]).toContain('1 day');
    expect(items[0]).toContain('Expires 12 Mar');
    expect(items[0]).toContain('0.5 left');
    expect(items[1]).toContain('Expired');
    expect(items[2]).toContain('Declined');
    expect(items[2]).toContain('Not asked to come in');
    const uses = within(screen.getByTestId('comp-off-uses')).getAllByRole('listitem')[0].textContent ?? '';
    expect(uses).toContain('4 Jan');
    expect(uses).toContain('0.5 days');
    expect(uses).toContain('Approved');
  });

  it('Revoke is offered only to someone who may change it, and only on a credit none of which is used', async () => {
    const unused = { ...summary, credits: [{ ...summary.credits[0], id: 'k9', remaining: 1 }, summary.credits[0]] };
    ledger.mockResolvedValue(unused);
    const { unmount } = render(<CompOffCard clinic={clinic} kind="therapist" id="t1" />);
    await screen.findByText('1.5 days');
    fireEvent.click(screen.getByRole('button', { name: 'Show history' }));
    expect(screen.queryByRole('button', { name: 'Revoke' })).toBeNull();
    unmount();
    render(<CompOffCard clinic={clinic} kind="therapist" id="t1" canChange />);
    await screen.findByText('1.5 days');
    fireEvent.click(screen.getByRole('button', { name: 'Show history' }));
    const buttons = await screen.findAllByRole('button', { name: 'Revoke' });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    await vi.waitFor(() => expect(revoke).toHaveBeenCalledWith('k9'));
  });

  it('a failed read shows the message and keeps Show history off', async () => {
    ledger.mockRejectedValue(new Error('Not authorized.'));
    render(<CompOffCard clinic={clinic} kind="therapist" id="t1" />);
    expect(await screen.findByText('Not authorized.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show history' })).toBeDisabled();
  });
});
