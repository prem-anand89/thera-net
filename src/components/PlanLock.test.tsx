// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { PlanTier } from '@/domain/types';

let isAdmin = true;
let plan: { tier: PlanTier; planPending: boolean; enforcementEnabled: boolean };
let currencyCode = 'INR';
const open = vi.fn();
const send = vi.fn();
vi.mock('@tanstack/react-router', () => ({ Link: (p: { params: { requestId: string }; children: React.ReactNode }) => <a href={`/pay/${p.params.requestId}`}>{p.children}</a> }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Apex', timezone: 'Asia/Kolkata', currencyCode }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ isAdmin }) }));
vi.mock('@/app/useEntitlements', () => ({ useEntitlements: () => ({ ...plan, visitsThisMonth: 12, visitCapPerMonth: 50 }) }));
// CI has no Supabase settings, and error wording depends on them.
vi.mock('@/lib/env', () => ({ hasSupabaseConfig: true }));
vi.mock('@/services/planRequestService', () => ({ planRequestService: { open: (...a: unknown[]) => open(...a), send: (...a: unknown[]) => send(...a) } }));

import { PlanLock } from './PlanLock';
import { PlanPanel } from './PlanSheet';

const show = () => render(<PlanLock ask={{ feature: 'booking' }}>Solo</PlanLock>);
const lock = () => screen.queryByRole('button', { name: 'Solo' });

beforeEach(() => {
  isAdmin = true;
  currencyCode = 'INR';
  plan = { tier: 'lite', planPending: false, enforcementEnabled: true };
  open.mockReset().mockResolvedValue([]);
  send.mockReset().mockResolvedValue('r9');
});
afterEach(cleanup);

describe('who sees a lock', () => {
  it('an admin whose plan does not have it; nothing opens or loads until it is tapped', () => {
    show();
    expect(lock()).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it('never a therapist or front desk login', () => {
    isAdmin = false;
    show();
    expect(lock()).toBeNull();
  });

  it.each([
    ['the plan is still loading', { planPending: true }],
    ['limits are off', { enforcementEnabled: false }],
    ['the plan has it', { tier: 'solo' as const }],
  ])('nobody while %s', (_, change) => {
    plan = { ...plan, ...change };
    show();
    expect(lock()).toBeNull();
  });
});

describe('the sheet', () => {
  it('says what you get, the plan and both prices', async () => {
    show();
    fireEvent.click(lock()!);
    const sheet = within(screen.getByRole('dialog', { name: 'Online booking' }));
    expect(sheet.getByText('Solo')).toBeInTheDocument();
    expect(sheet.getAllByRole('listitem')).toHaveLength(3);
    expect(sheet.getByText('₹399 a month')).toBeInTheDocument();
    expect(sheet.getByText(/₹3,588/)).toBeInTheDocument();
    await waitFor(() => expect(sheet.getByRole('button', { name: 'Request upgrade' })).toBeEnabled());
  });

  it('shows no price to a clinic outside India', () => {
    currencyCode = 'AED';
    show();
    fireEvent.click(lock()!);
    expect(screen.queryByText(/a month/)).toBeNull();
  });

  it('sends one request, then says so with no button left', async () => {
    show();
    fireEvent.click(lock()!);
    const button = screen.getByRole('button', { name: 'Request upgrade' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByText('Request sent. We’ll contact you.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'How to pay' })).toHaveAttribute('href', '/pay/r9');
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][1]).toMatchObject({ tier: 'solo', source: 'locked', feature: 'booking' });
    expect(screen.queryByRole('button', { name: 'Request upgrade' })).toBeNull();
  });

  it('one sent earlier shows its date instead of the button', async () => {
    open.mockResolvedValue([{ id: 'r1', requestedTier: 'solo', createdAt: '2027-01-02T20:00:00Z' }]);
    show();
    fireEvent.click(lock()!);
    expect(await screen.findByText('Upgrade to Solo requested on 3 Jan. We’ll contact you.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Request upgrade' })).toBeNull();
    expect(screen.queryByText(/a month/)).toBeNull(); // it keeps its own day's price, which How to pay shows
  });

  it('a request that fails says why and can be tried again', async () => {
    send.mockRejectedValueOnce(new Error('This needs a connection — reconnect and try again.'));
    show();
    fireEvent.click(lock()!);
    const button = screen.getByRole('button', { name: 'Request upgrade' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent('needs a connection');
    expect(button).toBeEnabled();
  });
});

describe('PlanPanel', () => {
  it('has the same content in the page, with no dialog', () => {
    render(<PlanPanel ask={{ feature: 'teamPay' }} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Therapist pay and payslips' })).toBeInTheDocument();
    expect(screen.getByText('₹1,299 a month')).toBeInTheDocument();
  });
});
