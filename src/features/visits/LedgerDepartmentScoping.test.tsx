// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, cleanup, render, screen } from '@testing-library/react';
import type { Department } from '@/domain/departments';
import type { Invoice, Patient, Payment, PaymentStatus, Therapist, Visit } from '@/domain/types';
import type { AttributionEntry } from '@/services/attributionAuditService';

let currentDept: Department = 'clinic';
let mayChangePayments = false;
let currentSearch: Record<string, unknown> = { tab: 'visits' };
vi.mock('@/app/DepartmentContext', () => ({
  useDepartment: () => ({
    department: currentDept,
    departments: ['clinic', 'home', 'ward'],
    canSwitch: true,
    setDepartment: (d: Department) => {
      currentDept = d;
    },
  }),
}));

const mockClinic = {
  id: 'c1',
  name: 'Physio Clinic',
  invoicePrefix: 'BM',
  careLocations: ['clinic', 'home', 'ward'],
  slotDurationMinutes: 30,
};
vi.mock('@/app/clinicContext', () => ({
  useClinic: () => mockClinic,
}));

vi.mock('@/app/usePermissions', () => ({
  usePermissions: () => ({
    canBill: true,
    canViewPastInvoices: true,
    canCollectPayment: true,
    canChangePayments: mayChangePayments,
    canShareRevenue: true,
    canViewPayouts: true,
    entitlementsLoading: false,
    invoicingOnPlan: true,
  }),
}));

vi.mock('@/app/useWorkspaceScope', () => ({
  useWorkspaceScope: () => ({
    isAdmin: true,
    isFrontDesk: false,
    myTherapistId: 'th-1',
    isClinicWideView: true,
    scopeTherapistId: null,
  }),
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, search, params }: { children: React.ReactNode; to?: string; search?: unknown; params?: Record<string, string> }) => (
    <a href={to ?? '#'} data-search={JSON.stringify(search)} data-params={JSON.stringify(params)}>
      {children}
    </a>
  ),
  useNavigate: () => vi.fn(),
  useSearch: () => currentSearch,
}));

const mockVisits: Visit[] = [
  {
    id: 'v-op-1',
    clinicId: 'c1',
    patientId: 'p-1',
    therapistId: 'th-1',
    serviceCatalogId: 's1',
    visitDate: '2026-11-09',
    actualBillPaise: 50000,
    adjustmentPaise: 0,
    adjustmentReason: null,
    location: 'clinic',
    treatmentIds: [],
    sessionIndex: null,
    packageTotal: null,
    packageGroupId: null,
    invoiceId: null,
    sharedPct: null,
    sharedTherapistId: null,
    deleted: false,
    updatedAt: '2026-11-09T08:00:00Z',
  },
  {
    id: 'v-home-1',
    clinicId: 'c1',
    patientId: 'p-2',
    therapistId: 'th-1',
    serviceCatalogId: 's1',
    visitDate: '2026-11-09',
    actualBillPaise: 60000,
    adjustmentPaise: 0,
    adjustmentReason: null,
    location: 'home',
    treatmentIds: [],
    sessionIndex: null,
    packageTotal: null,
    packageGroupId: null,
    invoiceId: null,
    sharedPct: null,
    sharedTherapistId: null,
    deleted: false,
    updatedAt: '2026-11-09T08:00:00Z',
  },
  {
    id: 'v-ward-1',
    clinicId: 'c1',
    patientId: 'p-3',
    therapistId: 'th-2',
    serviceCatalogId: 's1',
    visitDate: '2026-11-09',
    actualBillPaise: 80000,
    adjustmentPaise: 0,
    adjustmentReason: null,
    location: 'ward',
    treatmentIds: [],
    sessionIndex: null,
    packageTotal: null,
    packageGroupId: null,
    invoiceId: null,
    sharedPct: null,
    sharedTherapistId: null,
    deleted: false,
    updatedAt: '2026-11-09T08:00:00Z',
  },
] as unknown as Visit[];

const mockPatients: Patient[] = [
  { id: 'p-1', clinicId: 'c1', name: 'Ravi OP', phone: '9876543210', mrno: 'MRN1', age: 30, sex: 'M', deletedAt: null, updatedAt: '2026-01-01' },
  { id: 'p-2', clinicId: 'c1', name: 'Asha Home', phone: '9876543211', mrno: 'MRN2', age: 40, sex: 'F', deletedAt: null, updatedAt: '2026-01-01' },
  { id: 'p-3', clinicId: 'c1', name: 'Kavita Ward', phone: '9876543212', mrno: 'MRN3', age: 50, sex: 'F', deletedAt: null, updatedAt: '2026-01-01' },
] as unknown as Patient[];

const mockInvoices: Invoice[] = [
  {
    id: 'inv-op',
    clinicId: 'c1',
    invoiceNo: 'BM/26-27/0001',
    fyLabel: '2026-2027',
    seq: 1,
    issuedAt: '2026-11-09T10:00:00Z',
    patientSnapshot: { mrno: 'MRN1', name: 'Ravi OP', age: 30, sex: 'M' },
    lineItems: [],
    totalPaise: 50000,
    paymentMode: 'Cash',
    therapistId: 'th-1',
    supersedesInvoiceId: null,
    clinicalSnapshot: {
      diagnosis: null,
      referringPhysician: null,
      physicianRegistrationNo: null,
      placeOfService: 'clinic',
      treatmentPerformed: null,
    },
    updatedAt: '2026-11-09T10:00:00Z',
  },
  {
    id: 'inv-home',
    clinicId: 'c1',
    invoiceNo: 'BM/26-27/0002',
    fyLabel: '2026-2027',
    seq: 2,
    issuedAt: '2026-11-09T11:00:00Z',
    patientSnapshot: { mrno: 'MRN2', name: 'Asha Home', age: 40, sex: 'F' },
    lineItems: [],
    totalPaise: 60000,
    paymentMode: 'Cash',
    therapistId: 'th-1',
    supersedesInvoiceId: null,
    clinicalSnapshot: {
      diagnosis: null,
      referringPhysician: null,
      physicianRegistrationNo: null,
      placeOfService: 'home',
      treatmentPerformed: null,
    },
    updatedAt: '2026-11-09T11:00:00Z',
  },
  {
    id: 'inv-ward',
    clinicId: 'c1',
    invoiceNo: 'BM/26-27/0003',
    fyLabel: '2026-2027',
    seq: 3,
    issuedAt: '2026-11-09T12:00:00Z',
    patientSnapshot: { mrno: 'MRN3', name: 'Kavita Ward', age: 50, sex: 'F' },
    lineItems: [],
    totalPaise: 80000,
    paymentMode: 'Cash',
    therapistId: 'th-2',
    supersedesInvoiceId: null,
    clinicalSnapshot: {
      diagnosis: null,
      referringPhysician: null,
      physicianRegistrationNo: null,
      placeOfService: 'ward',
      treatmentPerformed: null,
    },
    updatedAt: '2026-11-09T12:00:00Z',
  },
];

const mockPayments: Payment[] = [
  {
    id: 'pay-op',
    clinicId: 'c1',
    visitId: 'v-op-1',
    amountPaise: 50000,
    receivedDate: '2026-11-09',
    method: 'cash',
    advanceId: null,
    notes: null,
    updatedAt: '2026-11-09T10:00:00Z',
  },
  {
    id: 'pay-home',
    clinicId: 'c1',
    visitId: 'v-home-1',
    amountPaise: 60000,
    receivedDate: '2026-11-09',
    method: 'cash',
    advanceId: null,
    notes: null,
    updatedAt: '2026-11-09T11:00:00Z',
  },
  {
    id: 'pay-ward-partner',
    clinicId: 'c1',
    visitId: 'v-ward-1',
    amountPaise: 80000,
    receivedDate: '2026-11-09',
    method: 'partner',
    advanceId: null,
    notes: null,
    updatedAt: '2026-11-09T12:00:00Z',
  },
];

let currentPayments = [...mockPayments];

const mockTherapists: Therapist[] = [
  { id: 'th-1', clinicId: 'c1', name: 'Dr. Prem', active: true, phone: null, careLocations: ['clinic', 'home'], updatedAt: '2026-01-01' },
  { id: 'th-2', clinicId: 'c1', name: 'Dr. Asha', active: true, phone: null, careLocations: ['ward'], updatedAt: '2026-01-01' },
] as unknown as Therapist[];

const mockAttributions: AttributionEntry[] = [
  {
    mechanism: 'line_share',
    visitId: 'v-op-1',
    visitDate: '2026-11-09',
    patientId: 'p-1',
    fromTherapistId: 'th-1',
    toTherapistId: 'th-2',
    grossPaise: 20000,
    postTaxPaise: 20000,
    packageGroupId: null,
    sharedPct: null,
    visitBillPaise: 50000,
    packageTotalPaise: null,
    packageSessionCount: null,
    sessionIndex: null,
    billingVisitDate: null,
    repaired: false,
    location: 'clinic',
  },
  {
    mechanism: 'line_share',
    visitId: 'v-home-1',
    visitDate: '2026-11-09',
    patientId: 'p-2',
    fromTherapistId: 'th-1',
    toTherapistId: 'th-2',
    grossPaise: 30000,
    postTaxPaise: 30000,
    packageGroupId: null,
    sharedPct: null,
    visitBillPaise: 60000,
    packageTotalPaise: null,
    packageSessionCount: null,
    sessionIndex: null,
    billingVisitDate: null,
    repaired: false,
    location: 'home',
  },
];

vi.mock('@/services', () => ({
  repos: {
    visits: {
      list: async (f: { clinicId: string; therapistId?: string }) => {
        if (f.therapistId) return mockVisits.filter((v) => v.therapistId === f.therapistId);
        return mockVisits;
      },
      listByPackageGroup: async () => [],
    },
    invoices: {
      list: async () => mockInvoices,
    },
    invoicePayments: {
      list: async () => [
        { id: 'ip-op', invoiceId: 'inv-op', status: 'paid' as PaymentStatus, paidAt: '2026-11-09' },
        { id: 'ip-home', invoiceId: 'inv-home', status: 'outstanding' as PaymentStatus, paidAt: null },
        { id: 'ip-ward', invoiceId: 'inv-ward', status: 'paid' as PaymentStatus, paidAt: '2026-11-09' },
      ],
    },
    payments: {
      list: async () => currentPayments,
    },
    patients: {
      list: async () => mockPatients,
      search: async () => [],
      get: async (id: string) => mockPatients.find((p) => p.id === id),
    },
    therapists: {
      list: async () => mockTherapists,
    },
    catalog: {
      list: async () => [{ id: 's1', name: 'Consultation', active: true }],
    },
    treatmentCatalog: {
      list: async () => [],
    },
    patientModuleEnrollments: { listByClinic: async () => [] },
    consultationNotes: {
      listByVisitIds: async () => [],
      listByClinic: async () => [],
    },
    visitItems: {
      listByVisitIds: async () => [],
    },
    visitCredits: {
      listByVisitIds: async () => [],
    },
    feedbackRequests: {
      listByClinic: async () => [],
    },
    feedbackResponses: {
      listByClinic: async () => [],
    },
  },
  paymentService: {
    invoiceBalance: (input: { totalPaise: number; recordedPaise: number; status: string }) => ({
      paidPaise: input.status === 'paid' ? input.totalPaise : input.recordedPaise,
      remainingPaise: input.status === 'paid' ? 0 : Math.max(0, input.totalPaise - input.recordedPaise),
    }),
  },
  dashboardService: {
    needsReceipt: async (_clinicId: string, dept?: Department) => {
      return dept === 'home'
        ? [{ visitId: 'v-home-1', patientName: 'Asha Home', mrno: 'MRN2', visitDate: '2026-11-09', collectedPaise: 60000, therapistName: 'Dr. Prem', serviceName: 'Consultation' }]
        : [];
    },
    outstandingInvoices: vi.fn(async (_clinicId: string, dept?: Department) => {
      if (dept === 'clinic') {
        return {
          rows: [
            {
              invoiceId: 'inv-op',
              invoiceNo: 'BM/26-27/0001',
              patientName: 'Ravi OP',
              mrno: 'MRN1',
              issuedAt: '2026-11-09T10:00:00Z',
              totalPaise: 50000,
              paidPaise: 0,
              remainingPaise: 50000,
              daysOutstanding: 1,
              visitId: 'v-op-1',
              hasOtherVisitsInGroup: false,
              advanceAvailablePaise: 0,
            },
          ],
          totalPaise: 50000,
          count: 1,
        };
      }
      if (dept === 'home') {
        return {
          rows: [
            {
              invoiceId: 'inv-home',
              invoiceNo: 'BM/26-27/0002',
              patientName: 'Asha Home',
              mrno: 'MRN2',
              issuedAt: '2026-11-09T11:00:00Z',
              totalPaise: 60000,
              paidPaise: 0,
              remainingPaise: 60000,
              daysOutstanding: 1,
              visitId: 'v-home-1',
              hasOtherVisitsInGroup: false,
              advanceAvailablePaise: 0,
            },
          ],
          totalPaise: 60000,
          count: 1,
        };
      }
      return { rows: [], totalPaise: 0, count: 0 };
    }),
    openPackages: async () => [],
  },
  feedbackService: {
    askForFeedback: () => Promise.resolve(),
    resend: () => Promise.resolve(),
  },
  attributionAuditService: {
    monthly: async () => mockAttributions,
  },
}));

vi.mock('@/lib/db', () => ({
  db: {
    meta: { get: () => null, put: () => Promise.resolve() },
    outbox: { filter: () => ({ count: () => 0, toArray: () => [] }) },
    payments: {
      where: () => ({
        equals: () => ({
          filter: () => ({
            toArray: async () => currentPayments,
          }),
        }),
      }),
    },
    patient_advances: {
      where: () => ({
        equals: () => ({
          filter: () => ({
            toArray: async () => [],
          }),
        }),
      }),
    },
    visits: {
      where: () => ({
        anyOf: () => ({
          toArray: async () => mockVisits,
        }),
      }),
    },
    patients: {
      where: () => ({
        anyOf: () => ({
          toArray: async () => mockPatients,
        }),
      }),
    },
  },
}));

vi.mock('dexie-react-hooks', async () => {
  const React = await import('react');
  return {
    useLiveQuery: <T,>(query: () => Promise<T> | T, deps: unknown[] = [], initial?: T) => {
      const [value, setValue] = React.useState<T | undefined>(() => {
        try {
          const res = query();
          if (res instanceof Promise) return initial;
          return res;
        } catch {
          return initial;
        }
      });
      React.useEffect(() => {
        let live = true;
        void Promise.resolve(query()).then((v) => {
          if (live) setValue(v);
        });
        return () => {
          live = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      return value !== undefined ? value : initial;
    },
  };
});

import { InvoicesPage } from '@/features/invoices/InvoicesPage';
import { DaybookPage } from './DaybookPage';
import { CreditsTab } from './CreditsTab';
import { LedgerPage } from './LedgerPage';
import { loadLedgerPrefs } from './ledgerPrefs';

describe('Ledger department scoping (G4)', () => {
  // The fixtures are dated 9 Nov 2026 and the Invoices page opens on the current month: pin "today" so the test does
  // not break when the calendar month changes (it failed on 1 Dec 2026).
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-15T12:00:00+05:30'));
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    currentPayments = [...mockPayments];
  });

  it('InvoicesPage scopes invoices and totals to active department', async () => {
    currentDept = 'clinic';
    const { unmount } = render(<InvoicesPage />);
    const opInv = await screen.findAllByText('BM/26-27/0001');
    expect(opInv.length).toBeGreaterThan(0);
    expect(screen.queryByText('BM/26-27/0002')).toBeNull();
    expect(screen.queryByText('BM/26-27/0003')).toBeNull();
    unmount();

    currentDept = 'home';
    const { unmount: unmountHome } = render(<InvoicesPage />);
    const homeInv = await screen.findAllByText('BM/26-27/0002');
    expect(homeInv.length).toBeGreaterThan(0);
    expect(screen.queryByText('BM/26-27/0001')).toBeNull();
    expect(screen.queryByText('BM/26-27/0003')).toBeNull();
    unmountHome();

    currentDept = 'ward';
    render(<InvoicesPage />);
    const wardInv = await screen.findAllByText('BM/26-27/0003');
    expect(wardInv.length).toBeGreaterThan(0);
    expect(screen.queryByText('BM/26-27/0001')).toBeNull();
    expect(screen.queryByText('BM/26-27/0002')).toBeNull();
  });

  it('DaybookPage scopes collections per department, hides place split, and shows partner money as clearance', async () => {
    // 1. OP: Cash drawer only (₹500), no partner money, no "Of this, by place"
    currentDept = 'clinic';
    const { unmount } = render(<DaybookPage />);
    expect(await screen.findByText('Total Collected')).toBeInTheDocument();
    expect(screen.getAllByText('₹500').length).toBeGreaterThan(0);
    expect(screen.queryByText('Of this, by place')).toBeNull();
    expect(screen.queryByText('Hospital partner clearance')).toBeNull();
    unmount();

    // 2. Home care: Field collections grouped by therapist under "To hand over"
    currentDept = 'home';
    const { unmount: unmountHome } = render(<DaybookPage />);
    expect(await screen.findByText('To hand over')).toBeInTheDocument();
    expect(screen.getByText('Total to hand over')).toBeInTheDocument();
    expect(screen.getAllByText('₹600').length).toBeGreaterThan(0);
    expect(screen.queryByText('Of this, by place')).toBeNull();
    unmountHome();

    // 3. IP: Hospital partner clearance shown on its own line, not in drawer total
    currentDept = 'ward';
    render(<DaybookPage />);
    expect(await screen.findByText(/Hospital partner clearance/)).toBeInTheDocument();
    expect(screen.getByText('Not in your drawer — settled with them later')).toBeInTheDocument();
    expect(screen.getAllByText('₹800').length).toBeGreaterThan(0);
    // Drawer total is ₹0 because partner money is clearance, never cash in drawer
    expect(screen.getAllByText('₹0').length).toBeGreaterThan(0);
    expect(screen.queryByText('Of this, by place')).toBeNull();
  });

  it('CreditsTab scopes entries to active department', async () => {
    currentDept = 'clinic';
    const { unmount } = render(<CreditsTab myTherapistId="th-1" isAdmin={false} />);
    expect(await screen.findByText('Net this month')).toBeInTheDocument();
    // In OP, Dr Prem gave a 200 share on OP visit
    expect(screen.getAllByText('−₹200').length).toBeGreaterThan(0);
    unmount();

    currentDept = 'home';
    render(<CreditsTab myTherapistId="th-1" isAdmin={false} />);
    expect(await screen.findByText('Net this month')).toBeInTheDocument();
    // In Home, Dr Prem gave a 300 share on Home visit
    expect(screen.getAllByText('−₹300').length).toBeGreaterThan(0);
  });

  it('DaybookPage shows a refund as its own line, takes it off the total, and offers Change to admin and front desk only', async () => {
    currentDept = 'clinic';
    const before = currentPayments;
    const paid = { ...before.find((p) => p.id === 'pay-op')! };
    currentPayments = [paid, { ...paid, id: 'back', amountPaise: -20000, refundOf: 'pay-op' }];
    const { unmount } = render(<DaybookPage />);
    expect((await screen.findAllByText('-₹200')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('₹300').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Change this payment/ })).toBeNull();
    unmount();
    mayChangePayments = true;
    render(<DaybookPage />);
    // The table and the phone cards each carry one per line.
    expect(await screen.findAllByRole('button', { name: /Change this payment/ })).toHaveLength(4);
    fireEvent.change(screen.getByLabelText('Search transactions'), { target: { value: 'refund' } });
    expect(screen.getAllByRole('button', { name: /Change this payment/ })).toHaveLength(2);
    mayChangePayments = false;
    currentPayments = before;
  });

  it('DaybookPage Home care excludes partner payments from handovers, separates card, and matches row sum in footer', async () => {
    currentDept = 'home';
    currentPayments = [
      {
        id: 'pay-home-cash',
        clinicId: 'c1',
        visitId: 'v-home-1',
        amountPaise: 50000,
        receivedDate: '2026-11-09',
        method: 'cash',
        advanceId: null,
        notes: null,
        updatedAt: '2026-11-09T11:00:00Z',
      },
      {
        id: 'pay-home-card',
        clinicId: 'c1',
        visitId: 'v-home-1',
        amountPaise: 30000,
        receivedDate: '2026-11-09',
        method: 'card',
        advanceId: null,
        notes: null,
        updatedAt: '2026-11-09T11:15:00Z',
      },
      {
        id: 'pay-home-partner',
        clinicId: 'c1',
        visitId: 'v-home-1',
        amountPaise: 40000,
        receivedDate: '2026-11-09',
        method: 'partner',
        advanceId: null,
        notes: null,
        updatedAt: '2026-11-09T11:30:00Z',
      },
    ];

    render(<DaybookPage />);
    expect(await screen.findByText('To hand over')).toBeInTheDocument();

    // Check therapist breakdown row: cash ₹500, card ₹300, partner excluded
    expect(screen.getByText(/Cash ₹500/)).toBeInTheDocument();
    expect(screen.getByText(/Card ₹300/)).toBeInTheDocument();

    // The therapist row total should be ₹800 (cash 500 + card 300, partner excluded)
    // The footer "Total to hand over" should also be ₹800
    const totalHandoverElements = screen.getAllByText('₹800');
    expect(totalHandoverElements.length).toBeGreaterThanOrEqual(2);
  });

  it('LedgerPage passes active department to outstandingInvoices and scopes Unpaid invoices card', async () => {
    currentDept = 'clinic';
    const { unmount } = render(<LedgerPage />);
    expect(await screen.findByText('Unpaid invoices')).toBeInTheDocument();
    expect(screen.getAllByText('BM/26-27/0001').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Ravi OP').length).toBeGreaterThan(0);
    expect(screen.queryByText('BM/26-27/0002')).toBeNull();
    expect(screen.queryByText('Asha Home')).toBeNull();
    unmount();

    currentDept = 'home';
    render(<LedgerPage />);
    expect(await screen.findByText('Unpaid invoices')).toBeInTheDocument();
    expect(screen.getAllByText('BM/26-27/0002').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Asha Home').length).toBeGreaterThan(0);
    expect(screen.queryByText('BM/26-27/0001')).toBeNull();
    expect(screen.queryByText('Ravi OP')).toBeNull();
  });

  it('LedgerPage folds the unpaid bills into one line on phone and iPad, and opens them on a tap', async () => {
    currentDept = 'clinic';
    render(<LedgerPage />);
    const line = await screen.findByRole('button', { name: /^1 unpaid bill · all dates/ });
    const list = document.getElementById(line.getAttribute('aria-controls')!)!;
    expect(line).toHaveAttribute('aria-expanded', 'false');
    expect(list).toHaveClass('hidden', 'desktop:block');
    fireEvent.click(line);
    expect(line).toHaveAttribute('aria-expanded', 'true');
    expect(list).not.toHaveClass('hidden');
  });

  it('LedgerPage lands on Needs a note when filter=not_documented', async () => {
    currentDept = 'clinic';
    (mockClinic as Record<string, unknown>).clinicalDocsEnabled = true;
    try {
      currentSearch = { tab: 'visits', filter: 'not_documented' };
      render(<LedgerPage />);
      expect(await screen.findByText('Unpaid invoices')).toBeInTheDocument();
      expect(screen.getByRole('checkbox', { name: 'Needs a note' })).toBeChecked();
      expect(screen.getByRole('checkbox', { name: 'Not collected' })).not.toBeChecked();
    } finally {
      currentSearch = { tab: 'visits' };
      delete (mockClinic as Record<string, unknown>).clinicalDocsEnabled;
    }
  });
});

describe('Ledger opened from a "due" link', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-15T12:00:00+05:30'));
    localStorage.clear();
    currentDept = 'clinic';
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    currentSearch = { tab: 'visits' };
  });

  it("opens the statement month's dates, and remembers nothing", async () => {
    currentSearch = { filter: 'not_collected', year: 2026, month: 11 };
    const { rerender } = render(<LedgerPage />);
    expect(await screen.findByLabelText('From date')).toHaveValue('2026-11-01');
    expect(screen.getByLabelText('To date')).toHaveValue('2026-11-30');
    expect(screen.getByLabelText(/Not collected/)).toBeChecked();

    // Coming back to Visits drops the filter from the address; the month still isn't saved as this device's choice.
    currentSearch = {};
    rerender(<LedgerPage />);
    expect(loadLedgerPrefs('c1')).toEqual({});
  });

  it("still opens every date from Workspace's Dues tile", async () => {
    currentSearch = { filter: 'not_collected' };
    render(<LedgerPage />);
    expect(await screen.findByLabelText(/Not collected/)).toBeChecked();
    expect(screen.queryByLabelText('From date')).toBeNull();
  });
});
