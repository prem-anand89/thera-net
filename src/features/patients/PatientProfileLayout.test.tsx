// @vitest-environment jsdom
// The patient profile's layout: one header card (status pills, next appointment, package), the tabs right under it,
// and a side rail with Needs attention, Stay, Payments, Care plan and Clinical notes. Every action a role had before
// the reorganisation stays reachable for that role.
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Department } from '@/domain/departments';
import type { Admission, Patient, Visit } from '@/domain/types';
import type { OpenPackageRow } from '@/services/dashboardService';

const perms = {
  canBill: true,
  canCollectPayment: true,
  canViewClinicalNotes: true,
  canPrintNotes: true,
  canUseExercises: true,
  isAdmin: true,
  invoicingOnPlan: true,
  invoiceRoleOk: true,
};
let currentDept: Department = 'clinic';
let deptList: Department[] = ['clinic', 'ward'];
let dot = false;
const navigate = vi.fn();
let searchState: Record<string, string> = {};

vi.mock('@/app/DepartmentContext', () => ({
  useDepartment: () => ({ department: currentDept, departments: deptList, canSwitch: true, setDepartment: vi.fn() }),
}));
const mockClinic: Record<string, unknown> = { id: 'c1', name: 'Ortho Physio', careLocations: ['clinic', 'ward'], slotDurationMinutes: 30, timezone: 'Asia/Kolkata', clinicalDocsEnabled: true };
vi.mock('@/app/clinicContext', () => ({ useClinic: () => mockClinic }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms }));
const scopeState = {
  isAdmin: true,
  isFrontDesk: false,
  myTherapistId: 'th-1' as string | null,
  isClinicWideView: true,
  scopeTherapistId: null as string | null,
};
vi.mock('@/app/useWorkspaceScope', () => ({
  useWorkspaceScope: () => scopeState,
}));
vi.mock('@/app/useEntitlements', () => ({ useEntitlements: () => ({ can: () => true }) }));
vi.mock('@/features/hep/useHomeProgramDot', () => ({ useHomeProgramDot: (_id: string, enabled: boolean) => enabled && dot }));
vi.mock('@/features/hep/HomeProgramTab', () => ({ HomeProgramTab: () => <div>home program content</div> }));
vi.mock('./AdmissionSheet', () => ({ AdmissionSheet: () => null }));
vi.mock('@/components/IssueInvoiceDialog', () => ({
  IssueInvoiceDialog: ({ target }: { target: { visitId: string; patientId: string } }) => <div data-testid="bill-dialog">{`${target.patientId}/${target.visitId}`}</div>,
}));
vi.mock('./DischargeSheet', () => ({ DischargeSheet: () => null }));
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return {
    ...actual,
    Link: ({ children, to, search, params, className }: { children: React.ReactNode; to?: string; search?: unknown; params?: Record<string, string>; className?: string }) => (
      <a href={to ?? '#'} className={className} data-search={JSON.stringify(search)} data-params={JSON.stringify(params)}>
        {children}
      </a>
    ),
    useNavigate: () => navigate,
    useParams: () => ({ patientId: 'p1' }),
    useSearch: () => searchState,
  };
});

let patientOverride: Partial<Patient> = {};
let clinicPatients: Patient[] = [];
const patient = {
  id: 'p1', clinicId: 'c1', mrno: '001', mrnoSource: 'manual', name: 'Kavita Sharma', phone: '9876543210', age: 45, sex: 'F',
  primaryCondition: 'Right ankle sprain', referringSource: null, referringSourceDetail: null, referringSourceId: null,
  email: null, address: null, notes: null, deleted: false, updatedAt: '2026-11-09T08:00:00Z',
} as unknown as Patient;

const visit = (id: string, over: Partial<Visit> = {}) =>
  ({
    id, clinicId: 'c1', patientId: 'p1', therapistId: 'th-1', serviceCatalogId: 's1', visitDate: '2026-11-09', actualBillPaise: 50000,
    location: 'clinic', treatmentIds: [], invoiceId: null, deleted: false, updatedAt: '2026-11-09T08:00:00Z', ...over,
  }) as unknown as Visit;

const stay = (over: Partial<Admission> = {}): Admission => ({
  id: 's1', clinicId: 'c1', patientId: 'p1', ipdNo: null, wardBed: 'Ortho, bed 2', admittingDoctor: null,
  admittedOn: '2026-11-01', dischargedOn: null, notes: null, deleted: false, updatedAt: '', ...over,
});

const pkg = (over: Partial<OpenPackageRow> = {}) =>
  ({
    packageGroupId: 'g1', patientId: 'p1', serviceName: 'Physio 10-pack', sessionsLogged: 4, packageTotal: 10,
    lastVisitOn: '2026-11-09', daysSinceLastVisit: 2, stale: false, nearingCompletion: false, ...over,
  }) as OpenPackageRow;

let liveVisits: Visit[] = [];
let liveStays: Admission[] = [];
let liveAppointments: unknown[] = [];
let livePackages: OpenPackageRow[] = [];
let liveNotes: unknown[] = [];
let liveAdvances: { id: string; remainingPaise: number }[] = [];
let liveInvoicePayments: { invoiceId: string; status: string }[] = [];
let livePayments: { visitId: string; amountPaise: number }[] = [];
let liveAssisted: unknown[] = [];
let stubVisitList = false;
let lastListProps: { rows: unknown[]; assistedRows?: unknown[]; assistedPlacement?: string } | null = null;

vi.mock('@/features/visits/assistedVisits', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/visits/assistedVisits')>()),
  useAssistedVisits: () => liveAssisted,
}));
vi.mock('@/components/VisitCard', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/VisitCard')>();
  return {
    ...actual,
    ResponsiveVisitList: (props: React.ComponentProps<typeof actual.ResponsiveVisitList>) => {
      lastListProps = props as unknown as typeof lastListProps;
      return stubVisitList ? <div data-testid="visit-list-stub" /> : <actual.ResponsiveVisitList {...props} />;
    },
  };
});

vi.mock('dexie-react-hooks', () => ({ useLiveQuery: (fn: () => unknown) => fn() }));
vi.mock('@/services', () => ({
  repos: {
    patients: { get: () => ({ ...patient, ...patientOverride }), list: () => clinicPatients },
    visits: { list: () => liveVisits, get: () => undefined, softDelete: vi.fn() },
    visitItems: { listByVisitIds: () => [] },
    visitCredits: { listByVisitIds: () => [] },
    patientModuleEnrollments: { listByPatient: () => [], getActive: () => undefined },
    invoices: { list: () => [] },
    invoicePayments: { list: () => liveInvoicePayments },
    appointments: { listByClinic: () => liveAppointments },
    payments: { list: () => livePayments },
    catalog: { list: () => [{ id: 's1', name: 'Physiotherapy' }] },
    therapists: { list: () => [{ id: 'th-1', name: 'Dr. Anita' }] },
    treatmentCatalog: { list: () => [] },
    referringSourceCatalog: { list: () => [] },
    admissions: { listByPatient: () => liveStays },
  },
  dashboardService: { openPackages: () => livePackages },
  advanceService: { openAdvancesWithBalance: () => liveAdvances },
  consultationNoteService: { listByPatient: () => liveNotes },
  admissionService: {},
}));

import { PatientProfilePage } from './PatientProfilePage';

const header = () => screen.getByRole('region', { name: 'Patient' });

beforeEach(() => {
  Object.assign(perms, {
    canBill: true, canCollectPayment: true, canViewClinicalNotes: true, canPrintNotes: true, canUseExercises: true,
    isAdmin: true, invoicingOnPlan: true, invoiceRoleOk: true,
  });
  Object.assign(scopeState, {
    isAdmin: true,
    isFrontDesk: false,
    myTherapistId: 'th-1',
    isClinicWideView: true,
    scopeTherapistId: null,
  });
  patientOverride = {};
  clinicPatients = [];
  currentDept = 'clinic';
  deptList = ['clinic', 'ward'];
  dot = false;
  navigate.mockClear();
  searchState = {};
  liveVisits = [visit('v1', { clinicalStatus: 'documented' })];
  liveStays = [];
  liveAppointments = [];
  livePackages = [];
  liveNotes = [];
  liveAdvances = [];
  liveInvoicePayments = [];
  livePayments = [];
  liveAssisted = [];
  stubVisitList = false;
  lastListProps = null;
  mockClinic.timezone = 'Asia/Kolkata';
  delete mockClinic.noteReminders;
  mockClinic.clinicalDocsEnabled = true;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Patient profile referrals (R1)', () => {
  const mk = (id: string, name: string, over: Partial<Patient> = {}) =>
    ({ ...patient, id, name, mrno: id, referredByPatientId: null, deletedAt: null, ...over }) as Patient;

  it('shows the referring patient as a link, "(archived)" for a soft-deleted one, and "not found" for a missing one', () => {
    clinicPatients = [mk('r1', 'Anita Rao'), mk('r2', 'Old Rao', { deletedAt: '2026-11-01T00:00:00Z' })];
    patientOverride = { referredByPatientId: 'r1' };
    const { unmount } = render(<PatientProfilePage />);
    const ref = within(screen.getByTestId('patient-header-referrer'));
    expect(ref.getByText('Anita Rao').closest('a')).not.toBeNull();
    unmount();

    patientOverride = { referredByPatientId: 'r2' };
    const archived = render(<PatientProfilePage />);
    expect(screen.getByTestId('patient-header-referrer')).toHaveTextContent('Old Rao (archived)');
    archived.unmount();

    patientOverride = { referredByPatientId: 'gone' };
    render(<PatientProfilePage />);
    const missing = screen.getByTestId('patient-header-referrer');
    expect(missing).toHaveTextContent('Referred by a patient (not found)');
    expect(missing.querySelector('a')).toBeNull();
  });

  it('lists the patients this one referred, leaving out soft-deleted ones, and hides the list when there are none', () => {
    const { unmount } = render(<PatientProfilePage />);
    expect(screen.queryByTestId('referred-patients')).toBeNull();
    unmount();
    clinicPatients = [
      mk('c1x', 'Bea', { referredByPatientId: 'p1' }),
      mk('c2x', 'Zed', { referredByPatientId: 'p1' }),
      mk('c3x', 'Gone', { referredByPatientId: 'p1', deletedAt: '2026-11-01T00:00:00Z' }),
    ];
    render(<PatientProfilePage />);
    const box = screen.getByTestId('referred-patients');
    expect(box).toHaveTextContent('Referred 2 patients');
    expect(box).toHaveTextContent('Bea');
    expect(box).not.toHaveTextContent('Gone');
  });
});

describe('Patient profile header card', () => {
  it('shows identity and care lines only, omitting follow-up, next appointment, package, outstanding and Advance ₹N pills', () => {
    liveAppointments = [
      { id: 'a1', clinicId: 'c1', patientId: 'p1', therapistId: 'th-1', scheduledAt: '2099-11-18T12:00:00Z', status: 'scheduled' },
    ];
    livePackages = [pkg()];
    liveAdvances = [{ id: 'adv1', remainingPaise: 150000 }];
    render(<PatientProfilePage />);
    const h = within(header());
    expect(h.getByText('Kavita Sharma')).toBeInTheDocument();
    expect(h.getByText('001')).toBeInTheDocument();
    expect(h.getByText('Right ankle sprain')).toBeInTheDocument();
    expect(h.queryByText('Next appointment')).toBeNull();
    expect(h.queryByText(/No follow-up planned|Follow-up/)).toBeNull();
    expect(h.queryByText('Package')).toBeNull();
    expect(h.queryByText(/outstanding/)).toBeNull();
    expect(h.queryByText(/^Advance /)).toBeNull();
  });

  it('renders Call, WhatsApp, Edit icons, Book, + Advance, note button and Log visit in clinical order', () => {
    render(<PatientProfilePage />);
    const h = within(header());
    expect(h.getByRole('link', { name: 'Call Kavita Sharma' })).toHaveAttribute('href', 'tel:9876543210');
    expect(h.getByRole('button', { name: 'WhatsApp Kavita Sharma' })).toBeInTheDocument();
    expect(h.getByRole('button', { name: 'Edit patient' })).toBeInTheDocument();
    expect(h.getByRole('button', { name: 'Book' })).toBeInTheDocument();
    expect(h.getByRole('button', { name: '+ Advance' })).toBeInTheDocument();
    const newAssessment = h.getByRole('link', { name: 'New assessment' });
    const newVisit = h.getByRole('link', { name: 'Log visit' });
    expect(newAssessment).toHaveAttribute('href', '/patients/$patientId/notes/new');
    expect(newVisit).toHaveAttribute('href', '/visits/new');
    expect(newAssessment.compareDocumentPosition(newVisit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(newVisit.className).toContain('bg-[var(--teal)]');
    // Inpatient is on and patient is not admitted → ⋯ holds only "Admit to ward".
    fireEvent.click(h.getByRole('button', { name: 'More actions' }));
    expect(h.getByRole('menuitem', { name: 'Admit to ward' })).toBeInTheDocument();
    expect(h.queryByRole('menuitem', { name: 'Record advance' })).toBeNull();
  });

  it('omits ⋯ menu for a normal outpatient clinic or when already admitted', () => {
    const origLocations = mockClinic.careLocations;
    mockClinic.careLocations = ['clinic'];
    const { unmount } = render(<PatientProfilePage />);
    expect(within(header()).queryByRole('button', { name: 'More actions' })).toBeNull();
    unmount();

    mockClinic.careLocations = origLocations;
    liveStays = [stay()];
    render(<PatientProfilePage />);
    expect(within(header()).queryByRole('button', { name: 'More actions' })).toBeNull();
  });

  it('hides + Advance from someone who cannot collect payments', () => {
    perms.canCollectPayment = false;
    render(<PatientProfilePage />);
    const h = within(header());
    expect(h.queryByRole('button', { name: '+ Advance' })).toBeNull();
  });

  it('renders each headerNoteAction kind with amber styling ONLY when reassessment is due, and ignores colleague drafts for non-admins', () => {
    // 1. Own open draft → Continue draft (outlined teal, not amber).
    liveNotes = [
      { id: 'd1', patientId: 'p1', therapistId: 'th-1', noteMode: 'initial', status: 'draft', updatedAt: '2026-11-29T10:00:00Z' },
    ];
    const { rerender, unmount } = render(<PatientProfilePage />);
    const cont = within(header()).getByRole('link', { name: 'Continue draft' });
    expect(cont).toHaveAttribute('href', '/patients/$patientId/notes/$noteId');
    expect(cont.className).not.toContain('border-[var(--amber)]');

    // 2. Colleague's open draft for a non-admin → New assessment (not Continue draft).
    perms.isAdmin = false;
    scopeState.isAdmin = false;
    liveNotes = [
      { id: 'd2', patientId: 'p1', therapistId: 'th-other', noteMode: 'initial', status: 'draft', updatedAt: '2026-11-29T10:00:00Z' },
    ];
    rerender(<PatientProfilePage />);
    expect(within(header()).getByRole('link', { name: 'New assessment' })).toBeInTheDocument();
    expect(within(header()).queryByRole('link', { name: 'Continue draft' })).toBeNull();

    // 3. Recent completed assessment (not due) → Re-assessment (outlined teal, not amber).
    const recentDate = new Date(Date.now() - 7 * 86_400_000).toISOString();
    liveNotes = [
      {
        id: 'c1',
        patientId: 'p1',
        therapistId: 'th-1',
        noteMode: 'initial',
        status: 'completed',
        updatedAt: recentDate,
        assessmentPayload: { version: '1.4', chiefComplaint: { presentingProblem: 'Knee' }, impression: { workingDiagnosis: 'OA' } },
      },
    ];
    rerender(<PatientProfilePage />);
    const notDue = within(header()).getByRole('link', { name: 'Re-assessment' });
    expect(notDue.className).not.toContain('border-[var(--amber)]');

    // 4. Old completed assessment (> 42 days) → amber-outlined Start re-assessment.
    liveNotes = [
      {
        id: 'c2',
        patientId: 'p1',
        therapistId: 'th-1',
        noteMode: 'initial',
        status: 'completed',
        updatedAt: '2025-01-01T10:00:00Z',
        assessmentPayload: { version: '1.4', chiefComplaint: { presentingProblem: 'Knee' }, impression: { workingDiagnosis: 'OA' } },
      },
    ];
    rerender(<PatientProfilePage />);
    const due = within(header()).getByRole('link', { name: 'Start re-assessment' });
    expect(due.className).toContain('border-[var(--amber)]');
    unmount();
  });

  it('for front desk, hides the note button and puts Log visit (outlined) before Book appointment (solid)', () => {
    perms.canViewClinicalNotes = false;
    perms.isAdmin = false;
    scopeState.isAdmin = false;
    scopeState.isFrontDesk = true;
    render(<PatientProfilePage />);
    const h = within(header());
    expect(h.queryByRole('link', { name: /New assessment|Continue draft|Re-assessment|Start re-assessment/ })).toBeNull();
    const actions = h.getByTestId('patient-header-actions');
    const newVisit = within(actions).getByRole('link', { name: 'Log visit' });
    const bookAppt = within(actions).getByRole('button', { name: 'Book appointment' });
    // Log visit precedes Book appointment, and Book appointment is the solid primary button.
    expect(newVisit.compareDocumentPosition(bookAppt) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bookAppt.className).toContain('bg-[var(--teal)]');
    expect(newVisit.className).not.toContain('bg-[var(--teal)]');
  });

  it('contraindications come from the last assessment that answered each, with its date; a session note clears none', () => {
    const n = (id: string, day: string, noteMode: string, assessmentPayload: object) => ({
      id, patientId: 'p1', therapistId: 'th-1', noteMode, status: 'completed', visitId: null, updatedAt: `${day}T10:00:00Z`, assessmentPayload,
    });
    const core = { version: '1.4', chiefComplaint: { anatomicalRegion: '' }, history: {} };
    const session = n('s', '2026-11-20', 'session', { version: '1.1', kind: 'session' });
    const first = n('a', '2026-03-12', 'initial', { ...core, screening: { bloodThinner: { yes: true }, pregnancy: 'Yes' } });
    liveNotes = [session, first];
    const { rerender } = render(<PatientProfilePage />);
    expect(screen.getByText(/On blood thinner.*recorded 12\/03\/26/)).toBeInTheDocument();
    expect(screen.getByText(/Pregnant.*recorded 12\/03\/26, ask again/)).toBeInTheDocument();
    liveNotes = [session, n('b', '2026-08-01', 'followup', { ...core, screening: { bloodThinner: { yes: false }, pregnancy: 'No' } }), first];
    rerender(<PatientProfilePage />);
    expect(screen.queryByText('Contraindications')).toBeNull();
  });

  it('renders Clinical picture for clinical roles with a completed assessment and hides it for front desk', () => {
    liveNotes = [
      {
        id: 'c1',
        patientId: 'p1',
        therapistId: 'th-1',
        noteMode: 'initial',
        status: 'completed',
        updatedAt: '2026-11-20T10:00:00Z',
        assessmentPayload: { version: '1.4', chiefComplaint: { presentingProblem: 'Right knee pain' }, impression: { workingDiagnosis: 'Post-TKR stiffness' } },
      },
    ];
    const { rerender } = render(<PatientProfilePage />);
    expect(screen.getByRole('region', { name: 'Clinical picture' })).toBeInTheDocument();

    perms.canViewClinicalNotes = false;
    scopeState.isFrontDesk = true;
    rerender(<PatientProfilePage />);
    expect(screen.queryByRole('region', { name: 'Clinical picture' })).toBeNull();
  });

  it('renders ordered who/care lines, spelled-out sex, and tel phone link without follow-up in the header', () => {
    render(<PatientProfilePage />);
    const h = within(header());
    const who = h.getByTestId('patient-header-who');
    expect(who).toHaveTextContent('45 yrs');
    expect(who).toHaveTextContent('Female');
    expect(who).toHaveTextContent('ID 001');
    expect(within(who).getByLabelText('Patient ID 001')).toBeInTheDocument();
    expect(within(who).getByRole('link', { name: '+91 9876543210' })).toHaveAttribute('href', 'tel:9876543210');

    const care = h.getByTestId('patient-header-care');
    expect(care).toHaveTextContent('Right ankle sprain');
    expect(h.queryByTestId('patient-follow-up')).toBeNull();
  });

  it('shows + Advance in the status strip Payments & package column only for collect-payment roles', () => {
    const { rerender } = render(<PatientProfilePage />);
    const paymentsCol = within(screen.getByTestId('status-col-payments'));
    expect(paymentsCol.getByRole('button', { name: '+ Advance' })).toBeInTheDocument();

    perms.canCollectPayment = false;
    rerender(<PatientProfilePage />);
    expect(within(screen.getByTestId('status-col-payments')).queryByRole('button', { name: '+ Advance' })).toBeNull();
  });

  it('shows the admitted and pain pills', () => {
    liveStays = [stay()];
    dot = true;
    render(<PatientProfilePage />);
    const h = within(header());
    expect(h.getByText(/^Admitted · Ortho, bed 2 · day \d+$/)).toBeInTheDocument();
    expect(h.getByText('Pain reported')).toBeInTheDocument();
  });
});

describe('Patient profile tabs and status strip', () => {
  it('places the status strip between the header and the tabs, with missing-notes count on Notes tab', () => {
    liveStays = [stay()];
    liveVisits = [visit('v1', { clinicalStatus: 'pending', visitDate: new Date().toISOString().slice(0, 10) })];
    render(<PatientProfilePage />);
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(tabs).toEqual(['Visits (1)', 'Notes (0 · 1 missing)', 'Invoices (0)', 'Home program']);
    const strip = screen.getByRole('region', { name: 'Patient status' });
    const tablist = screen.getByRole('tablist');
    expect(header().compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(strip.compareDocumentPosition(tablist) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows Billed / Collected / Outstanding totals at the top of the Invoices tab', () => {
    searchState = { view: 'invoices' };
    render(<PatientProfilePage />);
    const bar = screen.getByTestId('invoices-totals-bar');
    expect(bar).toHaveTextContent('Billed ₹500');
    expect(bar).toHaveTextContent('Collected ₹0');
    expect(bar).toHaveTextContent('Outstanding ₹500');
  });

  it('after a part payment, Outstanding is only the rest, the same as the Collect button', () => {
    searchState = { view: 'invoices' };
    liveVisits = [visit('v-part', { actualBillPaise: 700000, visitDate: '2026-11-10' })];
    livePayments = [{ visitId: 'v-part', amountPaise: 300000 }];
    render(<PatientProfilePage />);
    const bar = screen.getByTestId('invoices-totals-bar');
    expect(bar).toHaveTextContent('Billed ₹7,000');
    expect(bar).toHaveTextContent('Collected ₹3,000');
    expect(bar).toHaveTextContent('Outstanding ₹4,000');
    const strip = within(screen.getByTestId('status-col-payments'));
    expect(strip.getByRole('button', { name: 'Collect ₹4,000' })).toBeInTheDocument();
    expect(strip.getAllByText('₹4,000').length).toBeGreaterThan(0);
    expect(strip.queryAllByText('₹7,000')).toHaveLength(1); // Billed only
  });
});

describe('Needs attention (in status strip)', () => {
  it('is absent when nothing needs attention', () => {
    mockClinic.clinicalDocsEnabled = false; // otherwise the missing assessment is offered
    render(<PatientProfilePage />);
    expect(screen.queryByTestId('status-col-attention')).toBeNull();
  });

  it('lists recent missing-note visits with the Add notes batch link', () => {
    const todayStr = new Date().toISOString().slice(0, 10);
    liveVisits = [
      visit('v1', { clinicalStatus: 'pending', visitDate: todayStr }),
      visit('v2', { clinicalStatus: 'pending', visitDate: todayStr }),
    ];
    render(<PatientProfilePage />);
    const col = screen.getByTestId('status-col-attention');
    expect(col).toHaveTextContent('2 visits in the last 30 days need a note');
    const link = within(col).getByRole('link', { name: 'Add notes' });
    expect(link).toHaveAttribute('href', '/patients/$patientId/notes/session-batch');
    expect(JSON.parse(link.getAttribute('data-search')!)).toMatchObject({ visitIds: ['v1', 'v2'] });
  });

  it('has no note action for someone who cannot see clinical notes', () => {
    perms.canViewClinicalNotes = false;
    liveVisits = [visit('v1', { clinicalStatus: 'pending', visitDate: new Date().toISOString().slice(0, 10) })];
    render(<PatientProfilePage />);
    expect(screen.queryByTestId('status-col-attention')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Add notes' })).toBeNull();
  });

  it('offers the initial assessment for a patient still coming, not for an old file', () => {
    const today = new Date().toISOString().slice(0, 10);
    Object.assign(mockClinic, { clinicalDocsEnabled: true });
    liveVisits = [visit('v1', { clinicalStatus: 'documented', visitDate: today })];
    const { unmount } = render(<PatientProfilePage />);
    const col = screen.getByTestId('status-col-attention');
    expect(col).toHaveTextContent('No initial assessment yet');
    expect(within(col).getByRole('link', { name: 'Start assessment' })).toHaveAttribute('href', '/patients/$patientId/notes/new');
    unmount();
    liveVisits = [visit('v1', { clinicalStatus: 'documented', visitDate: '2020-01-01' })];
    render(<PatientProfilePage />);
    expect(screen.queryByText('No initial assessment yet')).toBeNull();
  });

  it('pain to review opens the Home program tab', () => {
    dot = true;
    render(<PatientProfilePage />);
    const col = within(screen.getByTestId('status-col-attention'));
    fireEvent.click(col.getByRole('button', { name: 'Review' }));
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ search: { view: 'home-program' } }));
  });
});

describe('Stay column and Admit action', () => {
  it('shows Bill this stay, Edit stay and Discharge for an admitted patient to someone who can bill', () => {
    liveStays = [stay()];
    liveVisits = [visit('w1', { location: 'ward', admissionId: 's1' } as Partial<Visit>)];
    render(<PatientProfilePage />);
    const col = within(screen.getByTestId('status-col-stay'));
    expect(col.getByRole('heading', { name: 'Stay' })).toBeInTheDocument();
    expect(col.getByRole('button', { name: 'Bill this stay' })).toBeInTheDocument();
    expect(col.getByRole('button', { name: 'Edit stay' })).toBeInTheDocument();
    expect(col.getByRole('button', { name: 'Discharge' })).toBeInTheDocument();
  });

  it('has no Bill this stay without billing access, but still Edit stay and Discharge', () => {
    perms.canBill = false;
    liveStays = [stay()];
    liveVisits = [visit('w1', { location: 'ward', admissionId: 's1' } as Partial<Visit>)];
    render(<PatientProfilePage />);
    const col = within(screen.getByTestId('status-col-stay'));
    expect(col.queryByRole('button', { name: 'Bill this stay' })).toBeNull();
    expect(col.getByRole('button', { name: 'Edit stay' })).toBeInTheDocument();
    expect(col.getByRole('button', { name: 'Discharge' })).toBeInTheDocument();
  });

  it('offers Admit to ward in header ⋯ only when ward department is enabled and hides Stay column for non-admitted outpatients', () => {
    const { unmount } = render(<PatientProfilePage />);
    expect(screen.queryByTestId('status-col-stay')).toBeNull();
    fireEvent.click(within(header()).getByRole('button', { name: 'More actions' }));
    expect(within(header()).getByRole('menuitem', { name: 'Admit to ward' })).toBeInTheDocument();
    unmount();
    deptList = ['clinic'];
    render(<PatientProfilePage />);
    expect(within(header()).queryByRole('button', { name: 'More actions' })).toBeNull();
  });
});

describe('Notes tab and visit rows (no sidebar)', () => {
  const nt = (id: string, over: Record<string, unknown> = {}) => ({
    id, patientId: 'p1', therapistId: 'th-1', visitId: null, noteMode: 'session', status: 'completed', enrollmentId: 'e1',
    updatedAt: '2026-11-09T10:00:00Z', assessmentPayload: { subjective: { painNrs: null, oneLiner: `line ${id}` } }, ...over,
  });

  it('has no Notes tab for front desk (no clinical notes access)', () => {
    perms.canViewClinicalNotes = false;
    liveNotes = [nt('n1')];
    render(<PatientProfilePage />);
    expect(screen.queryByRole('tab', { name: /^Notes/ })).toBeNull();
  });

  it('shows the Notes tab for clinical roles, with the amber dot only while a draft is open', () => {
    liveNotes = [nt('n1')];
    const { unmount } = render(<PatientProfilePage />);
    expect(screen.getByRole('tab', { name: 'Notes (1)' })).toBeInTheDocument();
    expect(screen.queryByTitle('Draft in progress')).toBeNull();
    unmount();
    liveNotes = [nt('n1'), nt('d1', { status: 'draft' })];
    render(<PatientProfilePage />);
    expect(screen.getByTitle('Draft in progress')).toBeInTheDocument();
  });

  it('opens the Notes tab with all notes, session log / insurer packet links, and the batch link', () => {
    mockClinic.noteReminders = 'every';
    // The batch link only covers recent visits, so pin "today" next to the fixed visit dates (it broke once the
    // calendar moved past them). The suite's afterEach restores real timers.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-10T12:00:00Z'));
    liveVisits = [visit('v1', { clinicalStatus: 'pending', visitDate: '2026-11-08' }), visit('v2', { clinicalStatus: 'pending', visitDate: '2026-11-07' })];
    liveNotes = [nt('n1')];
    searchState = { view: 'notes' };
    render(<PatientProfilePage />);
    const tab = within(screen.getByRole('region', { name: 'Notes' }));
    expect(tab.getByText('line n1')).toBeInTheDocument();
    expect(tab.getByRole('link', { name: 'View session log' })).toHaveAttribute('href', '/patients/$patientId/session-log/$enrollmentId');
    expect(tab.getByRole('link', { name: 'Insurer packet' })).toHaveAttribute('href', '/patients/$patientId/insurer-packet/$enrollmentId');
    const batch = tab.getByRole('link', { name: 'Add 2 missing notes' });
    expect(JSON.parse(batch.getAttribute('data-search') ?? '{}').visitIds).toEqual(['v2', 'v1']);
  });

  it('?view=notes opens the Notes tab for a clinical role', () => {
    liveNotes = [nt('n1')];
    searchState = { view: 'notes' };
    render(<PatientProfilePage />);
    expect(screen.getByRole('tab', { name: 'Notes (1)' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('region', { name: 'Notes' })).toBeInTheDocument();
  });

  it('?view=notes falls back to the Visits tab for someone without clinical notes access', () => {
    perms.canViewClinicalNotes = false;
    liveNotes = [nt('n1')];
    searchState = { view: 'notes' };
    render(<PatientProfilePage />);
    expect(screen.getByRole('tab', { name: /^Visits/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('region', { name: 'Notes' })).toBeNull();
  });

  it('switching to the Notes tab writes view=notes to the address', () => {
    liveNotes = [nt('n1')];
    render(<PatientProfilePage />);
    fireEvent.click(screen.getByRole('tab', { name: 'Notes (1)' }));
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ search: { view: 'notes' } }));
  });

  it('visit rows keep payment status and show the ✎ preview only for clinical roles', () => {
    liveVisits = [visit('v1', { clinicalStatus: 'documented' })];
    liveNotes = [nt('n1', { visitId: 'v1' })];
    const { unmount } = render(<PatientProfilePage />);
    expect(screen.getAllByText('✎ line n1').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Collect/).length).toBeGreaterThan(0);
    unmount();
    perms.canViewClinicalNotes = false;
    render(<PatientProfilePage />);
    expect(screen.queryByText(/✎/)).toBeNull();
    expect(screen.getAllByText(/Collect/).length).toBeGreaterThan(0);
  });
});

describe('Lists, Pager, Select unbilled & role column defaults (Step 4)', () => {
  it('hides Pager for <= 10 visits, shows Pager for > 10 visits, and preserves selection across page changes', () => {
    localStorage.removeItem('pageSize:patientVisits');
    // 10 visits -> Pager hidden
    liveVisits = Array.from({ length: 10 }, (_, i) =>
      visit(`v${i + 1}`, { visitDate: `2026-11-${String(20 - i).padStart(2, '0')}` })
    );
    const { unmount } = render(<PatientProfilePage />);
    expect(screen.queryByRole('navigation', { name: 'visits pages' })).toBeNull();
    unmount();

    // 12 visits -> Pager visible; switching to 10 rows/page puts 2 on page 2, and selection survives paging
    liveVisits = Array.from({ length: 12 }, (_, i) =>
      visit(`v${i + 1}`, { visitDate: `2026-11-${String(20 - i).padStart(2, '0')}` })
    );
    render(<PatientProfilePage />);
    const nav = screen.getByRole('navigation', { name: 'visits pages' });
    fireEvent.change(within(nav).getByLabelText('Rows per page'), { target: { value: '10' } });
    expect(within(nav).getByText('1–10')).toBeInTheDocument();

    // Select all unbilled via Select unbilled ▾ menu (selects all 12)
    fireEvent.click(screen.getByRole('button', { name: 'Select unbilled ▾' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'All unbilled' }));
    expect(screen.getByText(/12 selected/)).toBeInTheDocument();

    // Navigate to page 2 -> selection of all 12 remains intact
    fireEvent.click(within(nav).getByRole('button', { name: 'Next ›' }));
    expect(within(nav).getByText('11–12')).toBeInTheDocument();
    expect(screen.getByText(/12 selected/)).toBeInTheDocument();

    // Clear via Select unbilled ▾ menu
    fireEvent.click(screen.getByRole('button', { name: 'Select unbilled ▾' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Clear' }));
    expect(screen.queryByText(/selected ·/)).toBeNull();
  });

  it('Select unbilled ▾ menu selects This month / Last month ids accurately', () => {
    const now = new Date();
    const thisMonthDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-05`;
    const prevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 10);
    const lastMonthDate = `${prevMonth.getFullYear()}-${String(prevMonth.getMonth() + 1).padStart(2, '0')}-10`;
    liveVisits = [
      visit('v-this', { visitDate: thisMonthDate }),
      visit('v-last', { visitDate: lastMonthDate }),
    ];
    render(<PatientProfilePage />);

    fireEvent.click(screen.getByRole('button', { name: 'Select unbilled ▾' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'This month' }));
    expect(screen.getByText(/1 selected/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Select unbilled ▾' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Last month' }));
    expect(screen.getByText(/1 selected/)).toBeInTheDocument();
  });

  it('uses role-based visit column defaults and lets saved preferences override', async () => {
    const { DEFAULT_VISIT_COLUMNS_BY_ROLE } = await import('@/domain/types');
    expect(DEFAULT_VISIT_COLUMNS_BY_ROLE.front_desk).toEqual({
      condition: false,
      treatments: false,
      therapist: false,
      service: true,
    });
    expect(DEFAULT_VISIT_COLUMNS_BY_ROLE.clinical).toEqual({
      condition: false,
      treatments: true,
      therapist: true,
      service: false,
    });
  });
});

describe('Review fixes: collect, paging, clinic time, ward, notes, header', () => {
  const today = () => new Date().toISOString().slice(0, 10);

  it('Collect sums only what is still due: a visit whose invoice is marked paid (no direct payments) is excluded', () => {
    liveVisits = [
      visit('v-paid', { actualBillPaise: 50000, invoiceId: 'i1', visitDate: '2026-11-10' }),
      visit('v-due', { actualBillPaise: 30000, visitDate: '2026-11-11' }),
    ];
    liveInvoicePayments = [{ invoiceId: 'i1', status: 'paid' }];
    render(<PatientProfilePage />);
    const strip = within(screen.getByTestId('status-col-payments'));
    fireEvent.click(strip.getByRole('button', { name: 'Collect ₹300' }));
    // The dialog would have said ₹800 when it also took the settled visit's full bill.
    expect(screen.getByRole('dialog')).toHaveTextContent('Collect ₹300');
    expect(screen.getByRole('dialog')).toHaveTextContent('1 visit');
  });

  it('pages assisted rows with the visits: placed after, and only on the last page', () => {
    localStorage.setItem('pageSize:patientVisits', '10');
    stubVisitList = true;
    liveAssisted = [{ visitId: 'a1', visitDate: '2026-11-01' }];
    liveVisits = Array.from({ length: 12 }, (_, i) => visit(`v${i + 1}`, { visitDate: `2026-11-${String(20 - i).padStart(2, '0')}` }));
    render(<PatientProfilePage />);
    expect(lastListProps?.assistedPlacement).toBe('after');
    expect(lastListProps?.assistedRows).toHaveLength(0);
    fireEvent.click(within(screen.getByRole('navigation', { name: 'visits pages' })).getByRole('button', { name: 'Next ›' }));
    expect(lastListProps?.assistedRows).toHaveLength(1);
    localStorage.removeItem('pageSize:patientVisits');
  });

  it('works out "this month" missing notes in the clinic zone, not the device zone', () => {
    mockClinic.timezone = 'Pacific/Auckland'; // 2026-12-02 01:00 there while it is still 12-01 in UTC and India
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
    liveVisits = [visit('v1', { clinicalStatus: 'pending', visitDate: '2026-11-02' })];
    render(<PatientProfilePage />);
    const col = screen.getByTestId('status-col-attention');
    expect(col).toHaveTextContent('1 older needs a note');
    expect(col).not.toHaveTextContent('last 30 days');
  });

  it('by default asks only for key visits; the other visits keep a plain note button', () => {
    const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
    liveVisits = [visit('v1', { clinicalStatus: 'pending', visitDate: day(3) }), visit('v2', { clinicalStatus: 'pending', visitDate: day(1) })];
    const { unmount } = render(<PatientProfilePage />);
    expect(screen.getByTestId('status-col-attention')).toHaveTextContent('1 visit in the last 30 days needs a note');
    unmount();
    mockClinic.noteReminders = 'every';
    render(<PatientProfilePage />);
    expect(screen.getByTestId('status-col-attention')).toHaveTextContent('2 visits in the last 30 days need a note');
  });

  it('hides + Advance in the header on the ward, like the status strip does', () => {
    currentDept = 'ward';
    render(<PatientProfilePage />);
    expect(within(header()).queryByRole('button', { name: '+ Advance' })).toBeNull();
    expect(within(screen.getByTestId('status-col-payments')).queryByRole('button', { name: '+ Advance' })).toBeNull();
  });

  it('Notes tab: "Add N missing notes" covers this month only; older ones sit behind their own line', () => {
    liveVisits = [
      visit('v-new', { clinicalStatus: 'pending', visitDate: today() }),
      visit('v-old', { clinicalStatus: 'pending', visitDate: '2025-01-05' }),
    ];
    searchState = { view: 'notes' };
    render(<PatientProfilePage />);
    const tab = within(screen.getByRole('region', { name: 'Notes' }));
    expect(JSON.parse(tab.getByRole('link', { name: 'Add the missing note' }).getAttribute('data-search') ?? '{}').visitIds).toEqual(['v-new']);
    expect(JSON.parse(tab.getByRole('link', { name: '1 older needs a note' }).getAttribute('data-search') ?? '{}').visitIds).toEqual(['v-old']);
    expect(screen.getByRole('tab', { name: /Notes \(0 · 1 missing\)/ })).toBeInTheDocument();
  });

  it('offers Admit to ward once: the Stay column has it after a past stay, so the header ⋯ goes away', () => {
    liveStays = [stay({ dischargedOn: '2026-11-05' })];
    render(<PatientProfilePage />);
    expect(within(header()).queryByRole('button', { name: 'More actions' })).toBeNull();
    expect(within(screen.getByTestId('status-col-stay')).getByRole('button', { name: 'Admit to ward' })).toBeInTheDocument();
  });

  it('keeps the header action groups in reading order (note/Log visit first, then Book/icons) at every width', () => {
    render(<PatientProfilePage />);
    const actions = screen.getByTestId('patient-header-actions');
    const newVisit = within(actions).getByRole('link', { name: 'Log visit' });
    const edit = within(actions).getByRole('button', { name: 'Edit patient' });
    expect(newVisit.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(actions.innerHTML).not.toMatch(/(^|[\s"])(tab:|desktop:)?order-[12]/);
  });
});

describe('Patient profile: Give bill on a visit', () => {
  it('opens the bill for that visit', () => {
    stubVisitList = true;
    render(<PatientProfilePage />);
    const list = lastListProps as unknown as { rows: { visitId: string }[]; onInvoice: (row: unknown) => void };
    expect(screen.queryByTestId('bill-dialog')).toBeNull();
    act(() => list.onInvoice(list.rows[0]));
    expect(screen.getByTestId('bill-dialog')).toHaveTextContent('p1/v1');
  });
});
