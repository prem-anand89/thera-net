// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AttributionEntry } from '@/services/attributionAuditService';

const monthly = vi.fn();
let mockSearch: Record<string, unknown> = {};
let mockClinic = { id: 'c1', name: 'Clinic', invoicePrefix: 'BM', enableTherapistSplit: true };
let mockCanViewPayouts = true;

vi.mock('dexie-react-hooks', async () => {
  const React = await import('react');
  return {
    useLiveQuery: <T,>(query: () => Promise<T> | T, deps: unknown[] = []) => {
      const [value, setValue] = React.useState<T | undefined>(undefined);
      React.useEffect(() => {
        let live = true;
        void Promise.resolve(query()).then((v) => live && setValue(v));
        return () => {
          live = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      return value;
    },
  };
});
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, params }: { children: React.ReactNode; to: string; params?: { patientId?: string } }) => (
    <a href={to.replace('$patientId', params?.patientId ?? '')}>{children}</a>
  ),
  useSearch: () => mockSearch,
  useNavigate: () => vi.fn(),
}));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => mockClinic }));
vi.mock('@/app/usePermissions', () => ({
  usePermissions: () => ({
    canViewPayouts: mockCanViewPayouts,
    canViewMonthlyStatement: true,
    role: 'admin',
    entitlementsLoading: false,
  }),
}));
vi.mock('@/app/useWorkspaceScope', () => ({
  useWorkspaceScope: () => ({ isClinicWideView: true }),
}));
vi.mock('@/features/reports/ReportsOverviewPage', () => ({
  ReportsOverviewPage: () => <div>Overview</div>,
}));
vi.mock('@/features/reports/MonthlyStatementPage', () => ({
  MonthlyStatementPage: () => <div>MonthlyStatement</div>,
}));
vi.mock('@/services', () => ({
  attributionAuditService: { monthly: (...a: unknown[]) => monthly(...a) },
  repos: {
    therapists: {
      list: async () => [
        { id: 'me', name: 'Meera', active: true, color: '#0f766e' },
        { id: 'bm', name: 'BM', active: true, color: '#2563eb' },
      ],
    },
    patients: { list: async () => [{ id: 'p1', name: 'Sulochana' }] },
  },
}));

import { CreditsTab } from './CreditsTab';
import { ReportsPage } from '@/features/reports/ReportsPage';

beforeEach(() => {
  mockSearch = {};
  mockClinic = { id: 'c1', name: 'Clinic', invoicePrefix: 'BM', enableTherapistSplit: true };
  mockCanViewPayouts = true;
});

afterEach(() => {
  cleanup();
  monthly.mockReset();
});

const entry: AttributionEntry = {
  mechanism: 'package_attribution',
  visitId: 'v1',
  visitDate: new Date().toISOString().slice(0, 10),
  patientId: 'p1',
  fromTherapistId: 'me',
  toTherapistId: 'bm',
  grossPaise: null,
  postTaxPaise: 180000,
  packageGroupId: 'g',
  sharedPct: null,
  visitBillPaise: null,
  packageTotalPaise: 540000,
  packageSessionCount: 3,
  sessionIndex: 3,
  billingVisitDate: null,
  repaired: false,
};

describe('CreditsTab (Brief C — merged Credits + Audit)', () => {
  it('shows a therapist their net, Credit header, Debit wording, single-therapist footer, and never shows bill amounts or switch', async () => {
    monthly.mockResolvedValue([entry]);
    render(<CreditsTab myTherapistId="me" isAdmin={false} />);
    expect(await screen.findByText('Net this month')).toBeInTheDocument();
    expect(screen.getByText('Credit')).toBeInTheDocument();
    expect(screen.getByText('Debit ₹1,800')).toBeInTheDocument();
    expect(screen.getByText('To BM')).toBeInTheDocument();
    expect(screen.getByText('Package session 3 of 3')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sulochana' })).toHaveAttribute('href', '/patients/p1');
    expect(screen.queryByLabelText('View')).not.toBeInTheDocument();
    // Single-therapist footer matches Monthly statement.
    const footer = screen.getByTestId('credits-single-footer');
    expect(footer).toHaveTextContent('Gave −₹1,800');
    expect(footer).toHaveTextContent('Received +₹0');
    expect(footer).toHaveTextContent('Net credit −₹1,800');
    expect(footer).toHaveTextContent('Matches the Shared figure in the Monthly statement');
    // Switch absent and no package/bill amounts in DOM.
    expect(screen.queryByRole('button', { name: /Show bill amounts/ })).toBeNull();
    expect(screen.queryByTestId('credit-bill-detail')).toBeNull();
    expect(document.body.textContent).not.toContain('₹5,400');
  });

  it('hides the Show bill amounts switch for an admin without revenue split', async () => {
    mockClinic = { id: 'c1', name: 'Clinic', invoicePrefix: 'BM', enableTherapistSplit: false };
    monthly.mockResolvedValue([entry]);
    render(<CreditsTab myTherapistId="me" isAdmin />);
    expect(await screen.findByText('Net this month')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Show bill amounts/ })).toBeNull();
  });

  it('admin switch defaults off (no bill data) and reveals bill/package detail when toggled on', async () => {
    monthly.mockResolvedValue([entry]);
    render(<CreditsTab myTherapistId="me" isAdmin />);
    const toggle = await screen.findByRole('button', { name: /Show bill amounts/ });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByTestId('credit-bill-detail')).toBeNull();
    expect(document.body.textContent).not.toContain('₹5,400');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const detail = screen.getByTestId('credit-bill-detail');
    expect(detail).toHaveTextContent('Package ₹5,400');
  });

  it('says what the month before had when this month is empty, and steps back on tap', async () => {
    monthly.mockImplementation(async (_c: string, m: { month: number }) => (m.month === new Date().getMonth() + 1 ? [] : [entry]));
    render(<CreditsTab myTherapistId="me" isAdmin={false} />);
    const hint = await screen.findByRole('button', { name: /had 1 entry/ }, { timeout: 4000 });
    fireEvent.click(hint);
    expect(await screen.findByText('Entries · 1', {}, { timeout: 4000 })).toBeInTheDocument();
  });

  it('whole-clinic view has no single-therapist footer and clicking a therapist opens their statement with Credit wording', async () => {
    monthly.mockResolvedValue([entry]);
    render(<CreditsTab isAdmin />);
    expect(await screen.findByText('Total moved')).toBeInTheDocument();
    expect(screen.queryByTestId('credits-single-footer')).toBeNull();
    expect(screen.getByRole('button', { name: /Full audit with bill amounts/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'BM' }));
    await waitFor(() => expect(screen.getByText(/Net this month · BM/)).toBeInTheDocument());
    expect(screen.getByText('Credit ₹1,800')).toBeInTheDocument();
    expect(screen.getByTestId('credits-single-footer')).toHaveTextContent('Received +₹1,800');
  });

  it('respects URL search params (year, month, therapist, bill=1) from redirected /insights?tab=audit links', async () => {
    mockSearch = { year: 2026, month: 9, therapist: 'bm', bill: 1 };
    monthly.mockResolvedValue([entry]);
    render(<CreditsTab isAdmin />);
    expect(await screen.findByText(/Net this month · BM/)).toBeInTheDocument();
    expect(screen.getByText('Sep 2026')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Show bill amounts/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('credit-bill-detail')).toHaveTextContent('Package ₹5,400');
  });

  it('ReportsPage no longer lists the Attribution audit tab', () => {
    render(<ReportsPage />);
    expect(screen.getByRole('button', { name: 'Trends' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Monthly statement' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Attribution audit' })).toBeNull();
  });
});
