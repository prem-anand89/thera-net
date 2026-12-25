// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { computePermissions } from '@/app/usePermissions';
import { tierIncludes, type PlanFeature } from '@/domain/plans';
import type { PlanTier } from '@/domain/types';

let tier: PlanTier = 'solo';
let role: 'admin' | 'front_desk' = 'admin';
let search: Record<string, unknown> = {};
const navigate = vi.fn();
const plan = () => ({ tier, enforcementEnabled: true, planPending: false, loading: false, visitCapPerMonth: null, visitsThisMonth: 0, can: (f: PlanFeature) => tierIncludes(tier, f) });
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate, useSearch: () => search }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Apex', fyStartMonth: 4, careLocations: ['clinic'] }) }));
vi.mock('@/app/useWorkspaceScope', () => ({ useWorkspaceScope: () => ({ isClinicWideView: true }) }));
vi.mock('@/app/useEntitlements', () => ({ useEntitlements: () => plan() }));
vi.mock('@/app/usePermissions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/app/usePermissions')>()),
  usePermissions: () =>
    computePermissions({
      role,
      isAdmin: role === 'admin',
      isFrontDesk: role === 'front_desk',
      isManager: false,
      invoicingAccess: 'everyone',
      hrEnabledFlag: false,
      hepAvailable: false,
      canFeature: (f) => tierIncludes(tier, f),
      planActive: true,
      entitlementsLoading: false, planPending: false,
    }),
}));
vi.mock('@/services/planRequestService', () => ({ planRequestService: { open: async () => [], send: vi.fn() } }));
vi.mock('./ReportsOverviewPage', () => ({ ReportsOverviewPage: () => <p>Trends</p> }));
vi.mock('./PayoutsPage', () => ({ PayoutsPage: () => <p>Payouts page</p> }));
vi.mock('./MonthlyStatementPage', () => ({ MonthlyStatementPage: () => null }));
vi.mock('./ExpensesPage', () => ({ ExpensesPage: () => <p>Expenses page</p> }));

import { ReportsPage } from './ReportsPage';

const tab = (name: string | RegExp) => screen.queryByRole('button', { name });

beforeEach(() => {
  tier = 'solo';
  role = 'admin';
  search = {};
  navigate.mockClear();
});
afterEach(cleanup);

describe('Numbers: tabs on a bigger plan', () => {
  it('an admin keeps Payouts and Expenses, and sees what the plan gives', () => {
    search = { tab: 'payouts' };
    render(<ReportsPage />);
    expect(tab('Payouts')).toBeInTheDocument();
    expect(tab(/^Expenses/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Therapist pay and payslips' })).toBeInTheDocument();
    expect(screen.queryByText('Payouts page')).toBeNull();
    expect(screen.queryByTestId('numbers-shared-period-bar')).toBeNull();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('the front desk sees neither tab, and a typed link goes back to Trends', () => {
    role = 'front_desk';
    search = { tab: 'expenses' };
    render(<ReportsPage />);
    expect(tab('Payouts')).toBeNull();
    expect(tab(/^Expenses/)).toBeNull();
    expect(navigate).toHaveBeenCalled();
  });

  it('a plan with therapist pay opens the real page; HR switched off on Practice Pro offers nothing', () => {
    tier = 'clinic_plus';
    search = { tab: 'payouts' };
    render(<ReportsPage />);
    expect(screen.getByText('Payouts page')).toBeInTheDocument();
    expect(tab(/^Expenses/)).toBeNull();
  });
});
