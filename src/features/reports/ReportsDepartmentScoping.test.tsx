// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

globalThis.IntersectionObserver = vi.fn(() => ({
  observe: vi.fn(),
  unobserve: vi.fn(),
  disconnect: vi.fn(),
})) as unknown as typeof IntersectionObserver;

if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}
import type { Department } from '@/domain/departments';
import { createReportService } from '@/services/reportService';
import { createDashboardService } from '@/services/dashboardService';
import type { Repos, VisitFilter } from '@/repositories/types';
import type { Therapist, Visit, VisitCredit, VisitItem } from '@/domain/types';

const CLINIC_ID = 'c1';
const TH1 = 'th-1';

let currentDept: Department = 'clinic';
vi.mock('@/app/DepartmentContext', () => ({
  useDepartment: () => ({
    department: currentDept,
    departments: ['clinic', 'home', 'ward'] as Department[],
    canSwitch: true,
    setDepartment: (d: Department) => {
      currentDept = d;
    },
  }),
}));

const mockClinic = {
  id: CLINIC_ID,
  name: 'Ortho Physio',
  invoicePrefix: 'BM',
  careLocations: ['clinic', 'home', 'ward'],
  slotDurationMinutes: 30,
  fyStartMonth: 4,
  clinicalDocsEnabled: true,
};

vi.mock('@/app/clinicContext', () => ({
  useClinic: () => mockClinic,
}));

let mockScope = {
  isAdmin: true,
  isFrontDesk: false,
  isManager: false,
  myTherapistId: TH1 as string | undefined,
  isClinicWideView: true,
  scopeTherapistId: null as string | null,
};
let mockPermissions = { canManageHr: true };

vi.mock('@/app/useWorkspaceScope', () => ({
  useWorkspaceScope: () => mockScope,
}));
vi.mock('@/app/usePermissions', () => ({
  usePermissions: () => mockPermissions,
}));

let mockTodayIso = '2026-11-15';
vi.mock('@/domain/clinicRegion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/domain/clinicRegion')>();
  return {
    ...actual,
    clinicToday: () => mockTodayIso,
  };
});

let mockSearch: { period?: string; year?: number; month?: number } = {
  period: 'ytd',
  year: 2026,
  month: 11,
};
const mockNavigate = vi.fn();

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return {
    ...actual,
    Link: ({ children, to }: { children: React.ReactNode; to?: string }) => <a href={to ?? '#'}>{children}</a>,
    useNavigate: () => mockNavigate,
    useSearch: () => mockSearch,
  };
});

function makeFakeRepos(visitList: Visit[]) {
  const ofVisits = <T extends { visitId: string; deleted: boolean }>(rows: T[] = []) => ({
    calls: 0,
    async listByVisitIds(ids: string[]) {
      return rows.filter((r) => ids.includes(r.visitId) && !r.deleted);
    },
  });
  const therapists: Therapist[] = [
    { id: TH1, clinicId: CLINIC_ID, name: 'Dr. Anita', active: true, updatedAt: '' },
  ];
  const repos = {
    therapists: { list: async () => therapists },
    visits: {
      list: async (f: VisitFilter) =>
        visitList.filter((v) => v.clinicId === f.clinicId && (!f.from || v.visitDate >= f.from) && (!f.to || v.visitDate <= f.to)),
      listByPackageGroup: async (groupId: string) =>
        visitList.filter((v) => v.packageGroupId === groupId && !v.deleted),
    },
    patients: { list: async () => [{ id: 'p1', clinicId: CLINIC_ID, name: 'Ananya', mrno: '001', deleted: false }] },
    catalog: { list: async () => [{ id: 's1', name: 'Physiotherapy' }] },
    noReturnReasonCatalog: { list: async () => [] },
    referringSourceCatalog: { list: async () => [] },
    consultationNotes: { listByClinic: async () => [] },
    invoicePayments: { list: async () => [] },
    payments: { list: async () => [] },
    clinicClosedDates: { listByClinic: async () => [] },
    visitItems: ofVisits<VisitItem>([]),
    visitCredits: ofVisits<VisitCredit>([]),
    clinics: { get: async () => ({ id: CLINIC_ID, careLocations: ['clinic', 'home', 'ward'], enableTherapistSplit: false }) },
  } as unknown as Repos;
  return repos;
}

const mockVisits: Visit[] = [
  {
    id: 'v-op-1',
    clinicId: CLINIC_ID,
    patientId: 'p1',
    therapistId: TH1,
    serviceCatalogId: 's1',
    visitDate: '2026-11-05',
    actualBillPaise: 50000,
    clinicSharePaise: 50000,
    tdsPaise: 0,
    postTaxPaise: 50000,
    partnerSharePaise: 0,
    adjustmentPaise: 0,
    adjustmentReason: null,
    location: 'clinic',
    condition: null,
    treatmentNotes: null,
    catalogPricePaise: 50000,
    sessionIndex: null,
    packageTotal: null,
    packageGroupId: null,
    clinicSplitPct: 100,
    taxPct: 0,
    tdsBasis: 'clinic_share' as const,
    invoiceId: null,
    sharedPct: null,
    sharedTherapistId: null,
    deleted: false,
    updatedAt: '2026-11-05T08:00:00Z',
  },
  {
    id: 'v-home-1',
    clinicId: CLINIC_ID,
    patientId: 'p1',
    therapistId: TH1,
    serviceCatalogId: 's1',
    visitDate: '2026-11-06',
    actualBillPaise: 80000,
    clinicSharePaise: 80000,
    tdsPaise: 0,
    postTaxPaise: 80000,
    partnerSharePaise: 0,
    adjustmentPaise: 0,
    adjustmentReason: null,
    location: 'home',
    condition: null,
    treatmentNotes: null,
    catalogPricePaise: 80000,
    sessionIndex: null,
    packageTotal: null,
    packageGroupId: null,
    clinicSplitPct: 100,
    taxPct: 0,
    tdsBasis: 'clinic_share' as const,
    invoiceId: null,
    sharedPct: null,
    sharedTherapistId: null,
    deleted: false,
    updatedAt: '2026-11-06T08:00:00Z',
  },
  {
    id: 'v-ward-1',
    clinicId: CLINIC_ID,
    patientId: 'p1',
    therapistId: TH1,
    serviceCatalogId: 's1',
    visitDate: '2026-11-07',
    actualBillPaise: 120000,
    clinicSharePaise: 120000,
    tdsPaise: 0,
    postTaxPaise: 120000,
    partnerSharePaise: 0,
    adjustmentPaise: 0,
    adjustmentReason: null,
    location: 'ward',
    condition: null,
    treatmentNotes: null,
    catalogPricePaise: 120000,
    sessionIndex: null,
    packageTotal: null,
    packageGroupId: null,
    clinicSplitPct: 100,
    taxPct: 0,
    tdsBasis: 'clinic_share' as const,
    invoiceId: null,
    sharedPct: null,
    sharedTherapistId: null,
    deleted: false,
    updatedAt: '2026-11-07T08:00:00Z',
  },
];

vi.mock('@/components/ClinicUtilisationCard', () => ({
  ClinicUtilisationCard: () => <div data-testid="clinic-utilisation-card" />,
}));

vi.mock('@/components/TherapistComparisonCard', () => ({
  TherapistComparisonCard: () => <div data-testid="therapist-comparison-card" />,
}));

const mockMonthlyReport = (
  billPaise: number,
  month: { year: number; month: number } = { year: 2026, month: 11 },
  visitCount = 1
) => ({
  month,
  title: `${month.year}-${month.month}`,
  rows: [
    {
      therapistId: TH1,
      therapistName: 'Dr. Anita',
      billPaise,
      clinicSharePaise: billPaise,
      tdsPaise: 0,
      postTaxPaise: billPaise,
      partnerSharePaise: 0,
      adjustmentPaise: 0,
      sharedPaise: 0,
      netClinicSharePaise: billPaise,
      netPostTaxPaise: billPaise,
      visitCount,
      patientsTreated: visitCount,
      assistedVisitCount: 0,
      billedSessionCount: visitCount,
      uniquePatients: visitCount,
    },
  ],
  total: {
    therapistId: 'total' as const,
    therapistName: 'Total',
    billPaise,
    clinicSharePaise: billPaise,
    tdsPaise: 0,
    postTaxPaise: billPaise,
    partnerSharePaise: 0,
    adjustmentPaise: 0,
    sharedPaise: 0,
    netClinicSharePaise: billPaise,
    netPostTaxPaise: billPaise,
    visitCount,
    patientsTreated: visitCount,
    assistedVisitCount: 0,
    billedSessionCount: visitCount,
    uniquePatients: visitCount,
  },
});

vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: (fn: () => unknown) => fn(),
}));

let mockReferralStats: unknown[] = [];
let mockCustomTrend: ReturnType<typeof mockMonthlyReport>[] | null = null;

vi.mock('@/services', () => ({
  repos: {
    noReturnReasonCatalog: { list: () => [] },
    patients: { get: () => undefined },
    therapists: { list: () => [{ id: TH1, name: 'Dr. Anita', active: true }] },
  },
  dashboardService: {
    revenueTrend: (_cid: string, _months: unknown, dept?: Department) =>
      mockCustomTrend ?? [
        mockMonthlyReport(dept === 'home' ? 80000 : dept === 'ward' ? 120000 : 50000),
      ],
    singleVisitPatients: () => [],
    referralSourceStats: () => mockReferralStats,
    enquiryJourney: () => undefined,
    modalityUsage: () => [],
    repeatVisits: () => ({ repeatCount: 0, totalVisits: 1, ratePct: 0 }),
    monthlyNewCounts: () => ({ newPackages: 0, newPatients: 1 }),
  },
  reportService: {
    totalsForRange: (_cid: string, _from: string, _to: string, dept?: Department) =>
      mockMonthlyReport(dept === 'home' ? 80000 : dept === 'ward' ? 120000 : 50000),
    monthly: (_cid: string, m: { year: number; month: number }, dept?: Department) =>
      mockMonthlyReport(dept === 'home' ? 80000 : dept === 'ward' ? 120000 : 50000, m),
  },
}));

import { ReportsOverviewPage } from './ReportsOverviewPage';

describe('Reports department scoping (G8)', () => {
  beforeEach(() => {
    currentDept = 'clinic';
    mockTodayIso = '2026-11-15';
    mockSearch = { period: 'ytd', year: 2026, month: 11 };
    mockCustomTrend = null;
    mockNavigate.mockReset();
    mockScope = {
      isAdmin: true,
      isFrontDesk: false,
      isManager: false,
      myTherapistId: TH1,
      isClinicWideView: true,
      scopeTherapistId: null,
    };
    mockPermissions = { canManageHr: true };
  });

  afterEach(cleanup);

  it('reportService.monthly totals equal exactly the department visits', async () => {
    const repos = makeFakeRepos(mockVisits);
    const reportService = createReportService(repos);

    const month = { year: 2026, month: 11 };

    // OP report
    const opReport = await reportService.monthly(CLINIC_ID, month, 'clinic');
    expect(opReport.total.visitCount).toBe(1);
    expect(opReport.total.billPaise).toBe(50000);

    // Home care report
    const homeReport = await reportService.monthly(CLINIC_ID, month, 'home');
    expect(homeReport.total.visitCount).toBe(1);
    expect(homeReport.total.billPaise).toBe(80000);

    // IP report
    const wardReport = await reportService.monthly(CLINIC_ID, month, 'ward');
    expect(wardReport.total.visitCount).toBe(1);
    expect(wardReport.total.billPaise).toBe(120000);
  });

  it('dashboardService.revenueTrend and monthlyCollection scope strictly to the department', async () => {
    const repos = makeFakeRepos(mockVisits);
    const dashboardService = createDashboardService(repos);

    const month = { year: 2026, month: 11 };

    // Revenue trend in OP
    const opTrend = await dashboardService.revenueTrend(CLINIC_ID, [month], 'clinic');
    expect(opTrend[0].total.visitCount).toBe(1);
    expect(opTrend[0].total.billPaise).toBe(50000);

    // Revenue trend in Home care
    const homeTrend = await dashboardService.revenueTrend(CLINIC_ID, [month], 'home');
    expect(homeTrend[0].total.visitCount).toBe(1);
    expect(homeTrend[0].total.billPaise).toBe(80000);

    // Monthly collection in IP
    const wardCollection = await dashboardService.monthlyCollection(CLINIC_ID, month, undefined, 'ward');
    expect(wardCollection.billedPaise).toBe(120000);
  });

  it('ReportsOverviewPage scopes to active department and CareLocationSplitCard is deleted', () => {
    currentDept = 'clinic';
    render(<ReportsOverviewPage />);

    // CareLocationSplitCard is removed entirely from the DOM
    expect(screen.queryByText(/Care location split/i)).toBeNull();
    expect(screen.queryByText(/By place/i)).toBeNull();

    // In OP, Revenue card reflects the OP visit (₹500)
    expect(screen.getAllByText('₹500').length).toBeGreaterThanOrEqual(1);
    // Ward (₹1,200) and Home (₹800) are not shown
    expect(screen.queryByText('₹1,200')).toBeNull();
    expect(screen.queryByText('₹2,500')).toBeNull();
  });

  it('hides Clinic Revenue KPI, Avg. charge, Revenue trend, and Treatment modalities from Front desk on Trends', () => {
    mockScope = {
      isAdmin: false,
      isFrontDesk: true,
      isManager: false,
      myTherapistId: undefined,
      isClinicWideView: true,
      scopeTherapistId: null,
    };
    render(<ReportsOverviewPage />);

    expect(screen.queryByText('Avg. charge / session')).toBeNull();
    expect(screen.queryByText(/Revenue trend/i)).toBeNull();
    expect(screen.queryByText('Treatment modalities')).toBeNull();
    expect(screen.queryByTestId('clinic-utilisation-card')).toBeNull();

    // Operational KPIs & referrals remain visible for front desk
    expect(screen.getByText('Visits')).toBeInTheDocument();
    expect(screen.getByText('New patients')).toBeInTheDocument();
    expect(screen.getByText('Packages this month')).toBeInTheDocument();
    expect(screen.getAllByText('Referral sources').length).toBeGreaterThanOrEqual(1);
  });

  it('treats Operations Manager like Front desk on Trends when HR is off, and restores revenue & utilisation when HR is on', () => {
    mockScope = {
      isAdmin: false,
      isFrontDesk: false,
      isManager: true,
      myTherapistId: undefined,
      isClinicWideView: true,
      scopeTherapistId: null,
    };
    mockPermissions = { canManageHr: false };
    const { unmount } = render(<ReportsOverviewPage />);
    expect(screen.queryByText('Avg. charge / session')).toBeNull();
    expect(screen.queryByText(/Revenue trend/i)).toBeNull();
    expect(screen.queryByTestId('clinic-utilisation-card')).toBeNull();
    expect(screen.getByText('Visits')).toBeInTheDocument();
    unmount();

    mockPermissions = { canManageHr: true };
    render(<ReportsOverviewPage />);
    expect(screen.getByText('Avg. charge / session')).toBeInTheDocument();
    expect(screen.getAllByText(/Revenue trend/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByTestId('clinic-utilisation-card')).toBeInTheDocument();
  });

  it('hides referral conversion under a department filter (RF1) and keeps 0-visit sources out of the pie with "3 registered" (RF2)', () => {
    mockReferralStats = [
      {
        source: 'Doctor referral',
        count: 2,
        registered: 4,
        visited: 2,
        returned: 1,
        revenuePaise: 100000,
        avgRevenuePaise: 50000,
        detailLabel: 'Referring doctor',
        groups: [{ name: 'Dr. Mehta', patients: 2, visits: 2, revenuePaise: 100000 }],
        patients: [
          { patientId: 'p1', patientName: 'Ananya', mrno: '001', detail: 'Dr. Mehta', visitCount: 2, revenuePaise: 100000 },
        ],
      },
      {
        source: 'Instagram',
        count: 0,
        registered: 3,
        visited: 0,
        returned: 0,
        revenuePaise: 0,
        avgRevenuePaise: 0,
        detailLabel: null,
        groups: [],
        patients: [],
      },
    ];

    // Multi-department clinic: conversion line is hidden (RF1)
    mockClinic.careLocations = ['clinic', 'home', 'ward'];
    const { unmount } = render(<ReportsOverviewPage />);
    expect(screen.queryByTestId('referral-conversion')).toBeNull();
    unmount();

    // Single-department clinic: conversion line shows, Instagram is outside pie and reads "3 registered" (RF1, RF2)
    mockClinic.careLocations = ['clinic'];
    try {
      render(<ReportsOverviewPage />);
      expect(screen.getByTestId('referral-conversion').textContent).toContain('4 registered · 2 visited (50%) · 1 returned');
      const unvisited = screen.getByTestId('referral-unvisited-sources');
      const igBtn = within(unvisited).getByRole('button', { name: 'Instagram · 3 registered' });
      fireEvent.click(igBtn);
      expect(screen.getByTestId('referral-active-count').textContent).toBe('3 registered');
      expect(screen.getByText('No visits recorded yet.')).toBeTruthy();
    } finally {
      mockClinic.careLocations = ['clinic', 'home', 'ward'];
      mockReferralStats = [];
    }
  });

  it('KPI strip follows focusMonth with a ‹ Month Year › stepper, hides pacing/projection on past months, and steps cleanly across Jan 1 YTD rollover', () => {
    // 1. Current month (Nov 2026): Compare chips visible, Next disabled, Previous steps to Oct 2026
    mockTodayIso = '2026-11-15';
    mockSearch = { period: 'ytd', year: 2026, month: 11 };
    const { unmount } = render(<ReportsOverviewPage />);

    expect(screen.getByTestId('kpi-month-label')).toHaveTextContent('November 2026');
    expect(screen.getByRole('button', { name: 'Next KPI month' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Same day last month' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Month-end projection' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Previous KPI month' }));
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    const prevSearchFn = mockNavigate.mock.calls[0][0].search as (p: Record<string, unknown>) => Record<string, unknown>;
    expect(prevSearchFn({})).toEqual({ period: 'ytd', year: 2026, month: 10 });
    unmount();

    // 2. Month rollover (Dec 1, 2026) while inspecting Nov 2026: shows Nov figures (not Dec ₹0), hides pacing/projection
    mockNavigate.mockReset();
    mockTodayIso = '2026-12-01';
    mockSearch = { period: 'ytd', year: 2026, month: 11 };
    mockCustomTrend = [
      mockMonthlyReport(40000, { year: 2026, month: 10 }, 4),
      mockMonthlyReport(95000, { year: 2026, month: 11 }, 9),
      mockMonthlyReport(0, { year: 2026, month: 12 }, 0),
    ];
    const { unmount: unmountPast } = render(<ReportsOverviewPage />);

    expect(screen.getByTestId('kpi-month-label')).toHaveTextContent('November 2026');
    const kpiStrip = screen.getByTestId('kpi-strip');
    expect(within(kpiStrip).getByText('₹950')).toBeInTheDocument();
    expect(within(kpiStrip).getByText('vs Oct: ₹400')).toBeInTheDocument();
    expect(within(kpiStrip).getByText('clinic-wide in Nov')).toBeInTheDocument();
    expect(screen.getByTestId('kpi-past-month-compare')).toHaveTextContent('Comparing November vs October');
    expect(screen.queryByRole('button', { name: 'Same day last month' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Month-end projection' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Next KPI month' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'This month' })).toBeInTheDocument();
    unmountPast();

    // 3. Jan 1st in YTD mode: stepping back from Jan 2027 switches window to 6m so Dec 2026 is reachable
    mockNavigate.mockReset();
    mockTodayIso = '2027-01-01';
    mockSearch = { period: 'ytd', year: 2027, month: 1 };
    mockCustomTrend = [mockMonthlyReport(0, { year: 2027, month: 1 }, 0)];
    render(<ReportsOverviewPage />);

    expect(screen.getByTestId('kpi-month-label')).toHaveTextContent('January 2027');
    fireEvent.click(screen.getByRole('button', { name: 'Previous KPI month' }));
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    const janBackSearchFn = mockNavigate.mock.calls[0][0].search as (p: Record<string, unknown>) => Record<string, unknown>;
    expect(janBackSearchFn({})).toEqual({ period: '6m', year: 2026, month: 12 });
  });
});
