// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Department } from '@/domain/departments';
import type { Appointment, Patient, Visit } from '@/domain/types';
import type { TodayVisitRow } from '@/services/dashboardService';

let currentDept: Department = 'clinic';
let canViewClinicalNotes = true;
let mockNotes: unknown[] = [];
let mockMyVisits: unknown[] = [];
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

const mockClinic: Record<string, unknown> = {
  id: 'c1',
  name: 'Physio Clinic',
  careLocations: ['clinic', 'home', 'ward'],
  slotDurationMinutes: 30,
};
vi.mock('@/app/clinicContext', () => ({
  useClinic: () => mockClinic,
  useSetClinic: () => vi.fn(),
  ClinicContext: { Provider: ({ children }: { children: React.ReactNode }) => children },
}));

vi.mock('@/features/setup/ChosenPlanNote', () => ({ ChosenPlanNote: () => null }));
vi.mock('@/features/setup/FinishSettingUpCard', () => ({
  FinishSettingUpCard: () => null,
}));

vi.mock('@/features/setup/useSetupProgress', () => ({
  useSetupProgress: () => ({ signals: { visitLogged: true, hasTherapist: true, servicesPriced: true } }),
}));

vi.mock('@/features/notifications/NotificationNudge', () => ({
  NotificationNudge: () => null,
}));

vi.mock('@/components/InstallAppBanner', () => ({
  InstallAppBanner: () => null,
}));

vi.mock('@/components/BookSlotSheet', () => ({
  BookSlotSheet: () => null,
}));

vi.mock('@/components/schedule/CheckInSheet', () => ({ CheckInSheet: () => null }));
vi.mock('@/components/StartVisitSheet', () => ({
  StartVisitSheet: () => null,
}));

vi.mock('@/components/schedule/AppointmentDetailsPanel', () => ({
  AppointmentDetailsPanel: ({ appointment, seriesLabel, seriesFollowingCount, onCancelSeries }: {
    appointment: Appointment | null; seriesLabel?: string; seriesFollowingCount?: number; onCancelSeries?: (a: Appointment) => void;
  }) =>
    appointment && (
      <div data-testid="details">
        {seriesLabel} / {seriesFollowingCount}
        {onCancelSeries && <button type="button" onClick={() => onCancelSeries(appointment)}>cancel series</button>}
      </div>
    ),
}));

vi.mock('@/app/useWorkspaceScope', () => ({
  useWorkspaceScope: () => ({
    isClinicWideView: true,
    isAdmin: true,
    isFrontDesk: false,
    myTherapistId: 'th-1',
    scopeTherapistId: undefined,
    isUnlinkedTherapist: false,
  }),
}));

vi.mock('@/app/useClinicRole', () => ({
  useClinicRole: () => ({
    displayName: 'Dr. Prem',
    role: 'admin',
  }),
}));

vi.mock('@/app/usePermissions', () => ({
  usePermissions: () => ({
    canBill: true,
    canCollectPayment: true,
    get canViewClinicalNotes() {
      return canViewClinicalNotes;
    },
    canEditSettings: true,
  }),
}));

vi.mock('@/app/useSession', () => ({
  useSession: () => ({ session: null }),
}));

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
  Link: ({ children, to }: { children: React.ReactNode; to?: string }) => <a href={to}>{children}</a>,
}));

vi.mock('@/components/schedule/TodayAppointments', () => ({
  TodayAppointments: ({ appointments, onSelect }: { appointments: Appointment[]; onSelect: (a: Appointment) => void }) => (
    <div data-testid="today-appointments" data-count={appointments.length}>
      {appointments.map((a) => (
        <div key={a.id} data-testid={`apt-${a.id}`} onClick={() => onSelect(a)}>
          {a.patientName}
        </div>
      ))}
    </div>
  ),
}));

vi.mock('./HomeVisitsCard', () => ({
  HomeVisitsCard: ({ appointments }: { appointments: Appointment[] }) => (
    <div data-testid="home-visits-card" data-count={appointments.length}>
      {appointments.map((a) => (
        <div key={a.id} data-testid={`home-apt-${a.id}`}>
          {a.patientName}
        </div>
      ))}
    </div>
  ),
}));

vi.mock('./InpatientsCard', () => ({
  InpatientsCard: () => <div data-testid="inpatients-card">Inpatients Ward Rounds</div>,
}));

vi.mock('@/components/usePatientDirectory', () => ({
  usePatientDirectory: () => ({
    mrnoFor: () => 'MRN001',
    patients: [
      { id: 'p1', name: 'Sulochana', phone: '9999999999', address: '12 Beach Rd' } as unknown as Patient,
      { id: 'p2', name: 'Asha', phone: '8888888888', address: '44 Lake Rd' } as unknown as Patient,
    ],
  }),
}));

vi.mock('@/components/schedule/usePatientFlagContext', () => ({
  usePatientFlagContext: () => null,
}));

vi.mock('@/features/followUp/useFollowUpData', () => ({
  useFollowUpData: () => ({
    due: [],
    missed: [],
    noShows: [],
  }),
}));

vi.mock('@/features/visits/visitDetails', () => ({
  splitDisplay: () => ({ legacySplit: false }),
  useVisitDetails: () => new Map(),
}));

vi.mock('@/features/visits/assistedVisits', () => ({
  useAssistedVisits: () => [],
}));

vi.mock('@/features/schedule/scheduleSignals', () => ({
  useNewFeedbackResponseCount: () => 0,
  useGoogleReviewEligibleRequestIds: () => new Set(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    meta: { get: () => null, put: () => Promise.resolve() },
    outbox: { filter: () => ({ count: () => 0 }) },
  },
}));

const apt = (id: string, name: string, location: 'clinic' | 'home' | 'ward'): Appointment => ({
  id,
  clinicId: 'c1',
  patientId: `p-${id}`,
  patientName: name,
  patientPhone: '9876543210',
  scheduledAt: new Date().toISOString(),
  durationMinutes: 30,
  location,
  status: 'confirmed',
  source: 'booking',
  therapistId: 'th-1',
  requestId: null,
  visitId: null,
  rescheduleCount: 0,
  previousScheduledAt: null,
  createdAt: '2026-11-08T00:00:00Z',
  updatedAt: '2026-11-08T00:00:00Z',
});

const todayRow = (visitId: string, patientName: string, location: 'clinic' | 'home' | 'ward'): TodayVisitRow => ({
  visitId,
  patientId: `pat-${visitId}`,
  patientName,
  mrno: 'MRN001',
  age: 40,
  sex: 'M',
  condition: null,
  phone: '9876543210',
  therapistId: 'th-1',
  therapistName: 'Dr. Prem',
  sharedTherapistId: null,
  sharedPct: null,
  sharedTherapistName: null,
  serviceName: 'Consultation',
  treatmentNotes: null,
  treatmentIds: [],
  sessionIndex: null,
  packageTotal: null,
  packageGroupId: null,
  billPaise: 50000,
  collectedPaise: 50000,
  invoiceId: null,
  issuedAt: null,
  paymentState: 'paid',
  needsNote: false,
  consultationNoteId: null,
  location,
});

const wardVisit = (id: string, admissionId: string, actualBillPaise: number): Visit =>
  ({
    id,
    clinicId: 'c1',
    patientId: 'pat-1',
    therapistId: 'th-1',
    visitDate: new Date().toISOString().slice(0, 10),
    condition: null,
    treatmentNotes: null,
    serviceCatalogId: 's1',
    catalogPricePaise: actualBillPaise,
    actualBillPaise,
    adjustmentPaise: 0,
    adjustmentReason: null,
    sessionIndex: null,
    packageTotal: null,
    packageGroupId: null,
    clinicSplitPct: 75,
    taxPct: 0,
    tdsBasis: 'gross_bill',
    clinicSharePaise: actualBillPaise,
    postTaxPaise: actualBillPaise,
    tdsPaise: 0,
    partnerSharePaise: 0,
    deleted: false,
    invoiceId: null,
    location: 'ward',
    admissionId,
  } as unknown as Visit);

const cancelSeries = vi.fn((_seriesId: string, _from: string) => Promise.resolve(3));
let mockAppointments = [
  apt('a-op-1', 'Sulochana Apt OP', 'clinic'),
  apt('a-home-1', 'Asha Apt Home', 'home'),
];

const mockTodayRows: TodayVisitRow[] = [
  todayRow('v-op-1', 'Sulochana Visit OP', 'clinic'),
  todayRow('v-home-1', 'Asha Visit Home', 'home'),
  todayRow('v-ward-1', 'Kavita Visit Ward', 'ward'),
];

const initialWardVisits: Visit[] = [
  wardVisit('v-ward-1', 'adm-1', 120000),
  wardVisit('v-ward-2', 'adm-1', 80000),
];

let mockWardVisits = initialWardVisits;

vi.mock('@/services', () => ({
  repos: {
    appointments: { listByClinic: () => mockAppointments },
    therapists: { list: () => [{ id: 'th-1', name: 'Dr. Prem', color: 'teal', active: true }, { id: 'th-2', name: 'Asha Rao', color: 'sky', active: true }] },
    visits: {
      list: (f: { therapistId?: string }) => (f.therapistId ? mockMyVisits : mockWardVisits),
      get: () => Promise.resolve(null),
      listByPackageGroup: () => Promise.resolve([]),
    },
    appointmentRequests: { listByClinic: () => [] },
    referringSourceCatalog: { list: () => [] },
    patients: { get: () => Promise.resolve(null), list: () => [] },
    treatmentCatalog: { list: () => [] },
    consultationNotes: { listByClinic: () => mockNotes },
    patientModuleEnrollments: { listByClinic: () => [] },
    feedbackRequests: { listByClinic: () => [] },
    feedbackResponses: { listByClinic: () => [] },
  },
  dashboardService: {
    todayWorklist: () => ({ visits: mockTodayRows }),
    monthlyNewCounts: () => ({ newPatients: 1, newPackages: 0 }),
    openPackages: () => [],
    receivedOnDate: (_clinicId: string, _date: string, _therapistId?: string, dept?: Department) => {
      if (dept === 'clinic') return 50000;
      if (dept === 'home') return 30000;
      if (dept === 'ward') return 10000;
      return 90000;
    },
    receivedByMethodOnDate: () => ({ cashPaise: 50000, upiPaise: 0, cardPaise: 0 }),
    duesSummary: (_clinicId: string, _therapistId?: string, dept?: Department) => {
      if (dept === 'clinic') return { totalPaise: 40000, visitCount: 1, patientCount: 1 };
      if (dept === 'home') return { totalPaise: 20000, visitCount: 1, patientCount: 1 };
      return { totalPaise: 0, visitCount: 0, patientCount: 0 };
    },
  },
  reportService: {
    monthly: () => ({ rows: [], total: { visitCount: 0, netPostTaxPaise: 0 } }),
  },
  feedbackService: {
    askForFeedback: () => Promise.resolve(),
    resend: () => Promise.resolve(),
  },
  bookingService: {
    cancelAppointmentSeries: (seriesId: string, from: string) => cancelSeries(seriesId, from),
    markAppointmentArrived: () => Promise.resolve(),
    restoreArrivedAppointment: () => Promise.resolve(),
    restoreCancelledAppointment: () => Promise.resolve(),
    restoreNoShowAppointment: () => Promise.resolve(),
    sendText: () => Promise.resolve(),
  },
}));

vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: (fn: () => unknown) => fn(),
}));

import { WorkspacePage } from './WorkspacePage';

describe('WorkspacePage department scoping (G3)', () => {
  afterEach(cleanup);

  it('OP department: shows Appointments card and OP visits, hides Home and IP cards', () => {
    currentDept = 'clinic';
    render(<WorkspacePage />);

    // Appointments card is present and has only OP appointment
    const aptCard = screen.getByTestId('today-appointments');
    expect(aptCard).toBeInTheDocument();
    expect(aptCard).toHaveAttribute('data-count', '1');
    expect(screen.getByTestId('apt-a-op-1')).toBeInTheDocument();
    expect(screen.queryByTestId('home-visits-card')).toBeNull();
    expect(screen.queryByTestId('inpatients-card')).toBeNull();

    // Today's visits shows OP visit only (rendered in responsive table and cards)
    expect(screen.getAllByText('Sulochana Visit OP').length).toBeGreaterThan(0);
    expect(screen.queryAllByText('Asha Visit Home')).toHaveLength(0);
    expect(screen.queryAllByText('Kavita Visit Ward')).toHaveLength(0);

    // Stat tiles: Collected and Dues
    expect(screen.getByText('Collected')).toBeInTheDocument();
    expect(screen.getByText('Dues · 1')).toBeInTheDocument();
    expect(screen.queryByText(/Running charges/)).toBeNull();
  });

  it('shows a "Showing: <therapist>" chip while a therapist is picked, and clears it', () => {
    currentDept = 'clinic';
    render(<WorkspacePage />);
    expect(screen.queryByText(/^Showing:/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Filter by therapist'), { target: { value: 'th-2' } });
    const chip = screen.getByRole('button', { name: /Showing only Asha Rao/ });
    expect(chip).toHaveTextContent('Showing: Asha Rao');
    fireEvent.click(chip);
    expect(screen.queryByText(/^Showing:/)).toBeNull();
  });

  it('Home care department: shows Home visits today card and Home visits, hides Appointments and IP cards', () => {
    currentDept = 'home';
    render(<WorkspacePage />);

    // Home visits card is present and has only Home appointment
    const homeCard = screen.getByTestId('home-visits-card');
    expect(homeCard).toBeInTheDocument();
    expect(homeCard).toHaveAttribute('data-count', '1');
    expect(screen.getByTestId('home-apt-a-home-1')).toBeInTheDocument();
    expect(screen.queryByTestId('today-appointments')).toBeNull();
    expect(screen.queryByTestId('inpatients-card')).toBeNull();

    // Today's visits shows Home visit only
    expect(screen.getAllByText('Asha Visit Home').length).toBeGreaterThan(0);
    expect(screen.queryAllByText('Sulochana Visit OP')).toHaveLength(0);
    expect(screen.queryAllByText('Kavita Visit Ward')).toHaveLength(0);

    // Stat tiles: Collected and Dues
    expect(screen.getByText('Collected')).toBeInTheDocument();
    expect(screen.getByText('Dues · 1')).toBeInTheDocument();
    expect(screen.queryByText(/Running charges/)).toBeNull();
  });

  it('IP department: shows Inpatients card and Ward visits, replaces Dues with Running charges', () => {
    currentDept = 'ward';
    render(<WorkspacePage />);

    // Inpatients card is present; appointments and home visits cards are absent
    expect(screen.getByTestId('inpatients-card')).toBeInTheDocument();
    expect(screen.queryByTestId('today-appointments')).toBeNull();
    expect(screen.queryByTestId('home-visits-card')).toBeNull();

    // Today's visits shows Ward visit only
    expect(screen.getAllByText('Kavita Visit Ward').length).toBeGreaterThan(0);
    expect(screen.queryAllByText('Sulochana Visit OP')).toHaveLength(0);
    expect(screen.queryAllByText('Asha Visit Home')).toHaveLength(0);

    // Stat tiles: Collected and Running charges (Dues is NOT shown)
    expect(screen.getByText('Collected')).toBeInTheDocument();
    expect(screen.getByText(/Running charges · 1 stay/)).toBeInTheDocument();
    expect(screen.queryByText(/^Dues/)).toBeNull();
  });
});

describe('WorkspacePage repeat bookings', () => {
  const single = mockAppointments;
  afterEach(() => {
    cleanup();
    mockAppointments = single;
    cancelSeries.mockClear();
  });

  it("offers to cancel the session and the later ones of its series, as Schedule does", () => {
    currentDept = 'clinic';
    const first = { ...apt('a-s-1', 'Repeat One', 'clinic'), seriesId: 's1' } as Appointment;
    const later = (id: string, days: number) => ({ ...first, id, scheduledAt: new Date(Date.now() + days * 86_400_000).toISOString() });
    mockAppointments = [first, later('a-s-2', 7), later('a-s-3', 14)];
    render(<WorkspacePage />);
    fireEvent.click(screen.getByTestId('apt-a-s-1'));
    expect(screen.getByTestId('details')).toHaveTextContent('Session 1 of 3 / 3');
    fireEvent.click(screen.getByText('cancel series'));
    expect(cancelSeries).toHaveBeenCalledWith('s1', first.scheduledAt);
  });

  it('offers nothing extra for a single booking', () => {
    currentDept = 'clinic';
    render(<WorkspacePage />);
    fireEvent.click(screen.getByTestId('apt-a-op-1'));
    expect(screen.getByTestId('details')).toBeInTheDocument();
    expect(screen.queryByText('cancel series')).toBeNull();
  });
});

describe('WorkspacePage "notes pending" (Needs you)', () => {
  afterEach(() => {
    cleanup();
    canViewClinicalNotes = true;
    mockNotes = [];
    mockMyVisits = [];
    mockWardVisits = initialWardVisits;
    delete mockClinic.clinicalDocsEnabled;
  });
  const today = new Date().toLocaleDateString('en-CA');
  const pendingVisit = (id: string, patientId: string) => ({ id, clinicId: 'c1', patientId, therapistId: 'th-1', visitDate: today, clinicalStatus: 'pending', deleted: false });
  const draft = (id: string, patientId: string) => ({ id, clinicId: 'c1', patientId, therapistId: 'th-1', status: 'draft', noteMode: 'session', updatedAt: '2026-11-29T08:00:00Z' });
  const needsYou = () => screen.queryByRole('list', { name: 'Needs you' });

  it('counts my drafts plus my visits in the window, and opens the sheet', () => {
    currentDept = 'clinic';
    mockClinic.clinicalDocsEnabled = true;
    mockNotes = [draft('n1', 'p1'), { id: 'n9', visitId: 'v0', clinicId: 'c1', patientId: 'p2', therapistId: 'th-1', status: 'completed', noteMode: 'initial', updatedAt: '2026-11-01T08:00:00Z' }];
    mockMyVisits = [pendingVisit('v1', 'p2'), pendingVisit('v2', 'p2')];
    mockWardVisits = [...mockMyVisits] as typeof mockWardVisits;
    render(<WorkspacePage />);
    const item = within(needsYou()!).getByText('3 notes pending');
    fireEvent.click(item);
    const dialog = screen.getByRole('dialog', { name: 'Notes pending' });
    expect(within(dialog).getByText('Sulochana')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Add the missing notes (2)' })).toBeInTheDocument();
  });

  it("offers a session note on a follow-up, even when the first visit was with another therapist", () => {
    currentDept = 'clinic';
    mockClinic.clinicalDocsEnabled = true;
    mockMyVisits = [pendingVisit('v1', 'p1'), pendingVisit('v2', 'p2')];
    mockWardVisits = [
      { ...pendingVisit('v0', 'p1'), therapistId: 'th-2', visitDate: '2020-01-01' },
      ...mockMyVisits,
    ] as typeof mockWardVisits;
    render(<WorkspacePage />);
    fireEvent.click(within(needsYou()!).getByText('2 notes pending'));
    const dialog = screen.getByRole('dialog', { name: 'Notes pending' });
    expect(within(dialog).getAllByRole('link', { name: /Session note/ })).toHaveLength(1);
    // The patient without an assessment gets the one + Note button (Assessment or Quick note).
    expect(within(dialog).getAllByRole('button', { name: /^\+ Note/ })).toHaveLength(1);
  });

  it('is hidden when nothing is pending', () => {
    currentDept = 'clinic';
    mockClinic.clinicalDocsEnabled = true;
    render(<WorkspacePage />);
    expect(screen.queryByText(/notes? pending/)).toBeNull();
  });

  it('front desk (no clinical notes) sees none', () => {
    currentDept = 'clinic';
    mockClinic.clinicalDocsEnabled = true;
    canViewClinicalNotes = false;
    mockNotes = [draft('n1', 'p1')];
    mockMyVisits = [pendingVisit('v1', 'p2')];
    render(<WorkspacePage />);
    expect(screen.queryByText(/notes? pending/)).toBeNull();
  });
});
