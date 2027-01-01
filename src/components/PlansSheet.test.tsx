// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { startingPlanNumbers } from '@/test/planNumbers';
import { setPlanNumbers } from '@/domain/planNumbers';

let isAdmin = true;
let plan = { tier: 'lite', enforcementEnabled: true, planPending: false };
const send = vi.fn(async (..._: unknown[]) => 'req1');
const noteLook = vi.fn();
const navigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'City Clinic', timezone: 'Asia/Kolkata', currencyCode: 'INR' }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ isAdmin }) }));
vi.mock('@/app/useEntitlements', () => ({ useEntitlements: () => plan }));
vi.mock('@/services', () => ({ repos: { therapists: { list: async () => [{ id: 't1', active: true }] } } }));
vi.mock('@/services/planRequestService', () => ({ planRequestService: { send: (...a: unknown[]) => send(...a), noteLook: (...a: unknown[]) => noteLook(...a), open: async () => [] } }));

import { SeePlans } from './PlansSheet';

beforeEach(() => {
  isAdmin = true;
  plan = { tier: 'lite', enforcementEnabled: true, planPending: false };
  setPlanNumbers({ ...startingPlanNumbers(), launchUntil: null });
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  setPlanNumbers(null);
});
const button = (name: string | RegExp) => screen.queryByRole('button', { name });

describe('See plans', () => {
  it.each([
    ['staff who are not admins', () => (isAdmin = false)],
    ['the largest plan', () => (plan.tier = 'clinic_plus')],
    ['a plan not known yet', () => (plan.planPending = true)],
    ['limits switched off', () => (plan.enforcementEnabled = false)],
  ])('is not offered to %s', (_, set) => {
    set();
    expect(render(<SeePlans />).container).toBeEmptyDOMElement();
  });

  it('shows every bigger plan, marks the one that fits, and notes the look once', async () => {
    render(<SeePlans />);
    expect(noteLook).not.toHaveBeenCalled();
    fireEvent.click(button('See plans')!);
    expect(screen.getAllByRole('button', { name: /^Choose / })).toHaveLength(3);
    expect(screen.getAllByText('Fits your clinic')).toHaveLength(1);
    await waitFor(() => expect(noteLook).toHaveBeenCalledExactlyOnceWith('c1'));
  });

  it('choosing one saves the request with its billing and opens its payment page', async () => {
    render(<SeePlans />);
    fireEvent.click(button('See plans')!);
    fireEvent.click(button('Monthly')!);
    fireEvent.click(screen.getAllByRole('button', { name: /^Choose / })[0]);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/pay/$requestId', params: { requestId: 'req1' } }));
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1' }), { tier: 'solo', source: 'account', feature: null, billing: 'monthly' });
  });

  it('says so when the request could not be saved, and stays open', async () => {
    send.mockRejectedValueOnce(new Error('down'));
    render(<SeePlans />);
    fireEvent.click(button('See plans')!);
    fireEvent.click(screen.getAllByRole('button', { name: /^Choose / })[0]);
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Choose / })[0]).toBeEnabled());
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
});
