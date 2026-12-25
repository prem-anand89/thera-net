// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TIER_LIMITS, tierIncludes, type PlanFeature } from '@/domain/plans';
import type { PlanTier } from '@/domain/types';

let tier: PlanTier = 'solo';
let limits = true;
let requests: unknown[] = [];
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Apex', timezone: 'Asia/Kolkata', earlyAccess: false }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ isAdmin: true }) }));
vi.mock('@/app/useEntitlements', () => ({
  useEntitlements: () => ({
    tier,
    status: 'active',
    maxMembers: 1,
    maxTherapists: TIER_LIMITS[tier].therapists,
    maxFrontDesk: TIER_LIMITS[tier].frontDesk,
    visitCapPerMonth: TIER_LIMITS[tier].visitsPerMonth,
    visitsThisMonth: 3,
    members: [{ role: 'admin' }],
    loading: false,
    planPending: false,
    enforcementEnabled: limits,
    can: (f: PlanFeature) => !limits || tierIncludes(tier, f),
  }),
}));
vi.mock('@/services', () => ({ repos: { therapists: { list: async () => [{ active: true }] } } }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => [{ active: true }] }));
vi.mock('@/services/planRequestService', () => ({ planRequestService: { open: async () => requests, send: vi.fn() } }));

import { PlanSection } from './PlanSection';

const show = () => render(<PlanSection onOpenModules={vi.fn()} />);

beforeEach(() => {
  tier = 'solo';
  limits = true;
  requests = [];
});
afterEach(cleanup);

describe('Account: your plan and the next one', () => {
  it('lists what is included now and what the next plan adds, leaving out what is still being tested', () => {
    show();
    expect(screen.getByText('Online booking')).toBeInTheDocument();
    expect(screen.queryByText('Sports')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Practice adds' })).toBeInTheDocument();
    expect(screen.getByText('5 therapists')).toBeInTheDocument();
    expect(screen.getByText('Therapist pay and payslips')).toBeInTheDocument();
  });

  it('opens the price and request for each bigger plan', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'See Practice Pro' }));
    expect(screen.getByRole('dialog', { name: 'Practice Pro' })).toHaveTextContent('₹2,099 a month');
  });

  it('shows a request already sent, and drops one for a plan already reached', async () => {
    requests = [
      { id: 'a', requestedTier: 'solo', createdAt: '2027-01-01T06:00:00Z' },
      { id: 'b', requestedTier: 'clinic', createdAt: '2027-01-03T06:00:00Z' },
    ];
    show();
    expect(await screen.findByText(/Upgrade to Practice requested on 3 Jan/)).toBeInTheDocument();
    expect(screen.queryByText(/Upgrade to Solo requested/)).toBeNull();
  });

  it('offers nothing on the biggest plan, or while limits are off', () => {
    tier = 'clinic_plus';
    show();
    expect(screen.queryByRole('heading', { name: /adds$/ })).toBeNull();
    cleanup();
    tier = 'lite';
    limits = false;
    show();
    expect(screen.queryByRole('heading', { name: /adds$/ })).toBeNull();
  });
});
