// @vitest-environment jsdom
// The patient profile's layout: one header card (status pills, next appointment, package), the tabs right under it,
// and a side rail with Needs attention, Stay, Payments, Care plan and Clinical notes. Every action a role had before
// the reorganisation stays reachable for that role.
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
const mockClinic = { id: 'c1', name: 'Ortho Physio', careLocations: ['clinic', 'ward'], slotDurationMinutes: 30, timezone: 'Asia/Kolkata' };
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

vi.mock('dexie-react-hooks', () => ({ useLiveQuery: (fn: () => unknown) => fn() }));
vi.mock('@/services', () => ({
  repos: {
    patients: { get: () => patient },
    visits: { list: () => liveVisits, get: () => undefined, softDelete: vi.fn() },
    visitItems: { listByVisitIds: () => [] },
    visitCredits: { listByVisitIds: () => [] },
    patientModuleEnrollments: { getActive: () => undefined },
    invoices: { list: () => [] },
    invoicePayments: { list: () => [] },
    appointments: { listByClinic: () => liveAppointments },
    payments: { list: () => [] },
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
const stayCard = () => screen.getByRole('region', { name: 'Ward stay' });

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
});
afterEach(cleanup);

describe('Patient profile header card', () => {
  it('shows the next appointment and the open package when there are some', () => {
    liveAppointments = [
      { id: 'a1', clinicId: 'c1', patientId: 'p1', therapistId: 'th-1', scheduledAt: '2099-11-18T12:00:00Z', status: 'scheduled' },
    ];
    livePackages = [pkg()];
    render(<PatientProfilePage />);
    const h = within(header());
    expect(h.getByText('Next appointment')).toBeInTheDocument();
    expect(h.getByText(/18 Nov at/)).toBeInTheDocument();
    expect(h.getByText('Package')).toBeInTheDocument();
    expect(h.getByText('6 of 10 left')).toBeInTheDocument();
  });

  it('leaves out the next appointment and package when there are none', () => {
    render(<PatientProfilePage />);
    const h = within(header());
    expect(h.queryByText('Next appointment')).toBeNull();
    expect(h.queryByText('Package')).toBeNull();
    // identity still there
    expect(h.getByText('Kavita Sharma')).toBeInTheDocument();
    expect(h.getByText('001')).toBeInTheDocument();
    expect(h.getByText('Right ankle sprain')).toBeInTheDocument();
  });

  it('renders Call, WhatsApp, Edit as icon buttons, Book, ⋯ (Record advance), note button and New visit in clinical order', () => {
    render(<PatientProfilePage />);
    const h = within(header());
    expect(h.getByRole('link', { name: 'Call Kavita Sharma' })).toHaveAttribute('href', 'tel:9876543210');
    expect(h.getByRole('button', { name: 'WhatsApp Kavita Sharma' })).toBeInTheDocument();
    expect(h.getByRole('button', { name: 'Edit patient' })).toBeInTheDocument();
    expect(h.getByRole('button', { name: 'Book' })).toBeInTheDocument();
    expect(h.getByRole('link', { name: 'New assessment' })).toHaveAttribute('href', '/patients/$patientId/notes/new');
    expect(h.getByRole('link', { name: 'New visit' })).toHaveAttribute('href', '/visits/new');
    // Balance 0 → Record advance sits inside the ⋯ menu, no Advance pill.
    expect(h.queryByText(/^Advance /)).toBeNull();
    fireEvent.click(h.getByRole('button', { name: 'More actions' }));
    expect(h.getByRole('menuitem', { name: 'Record advance' })).toBeInTheDocument();
    // Rail Clinical notes card no longer duplicates the Continue draft / New assessment button.
    const notesCard = within(screen.getByRole('region', { name: 'Clinical notes' }));
    expect(notesCard.queryByRole('link', { name: /New assessment|Continue draft/ })).toBeNull();
  });

  it('shows a tappable green Advance pill beside the identity line when advance balance > 0 and omits Record advance from ⋯', () => {
    liveAdvances = [{ id: 'adv1', remainingPaise: 150000 }];
    render(<PatientProfilePage />);
    const h = within(header());
    const pill = h.getByRole('button', { name: 'Advance ₹1,500' });
    expect(pill).toBeInTheDocument();
    expect(h.queryByRole('button', { name: 'More actions' })).toBeNull();
  });

  it('hides Record advance from someone who cannot collect payments, as before', () => {
    perms.canCollectPayment = false;
    render(<PatientProfilePage />);
    const h = within(header());
    expect(h.queryByRole('button', { name: 'More actions' })).toBeNull();
    expect(h.queryByRole('menuitem', { name: 'Record advance' })).toBeNull();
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

  it('for front desk, hides the note button and puts New visit (outlined) before Book appointment (solid)', () => {
    perms.canViewClinicalNotes = false;
    perms.isAdmin = false;
    scopeState.isAdmin = false;
    scopeState.isFrontDesk = true;
    render(<PatientProfilePage />);
    const h = within(header());
    expect(h.queryByRole('link', { name: /New assessment|Continue draft|Re-assessment|Start re-assessment/ })).toBeNull();
    const actions = h.getByTestId('patient-header-actions');
    const newVisit = within(actions).getByRole('link', { name: 'New visit' });
    const bookAppt = within(actions).getByRole('button', { name: 'Book appointment' });
    // New visit precedes Book appointment, and Book appointment is the solid primary button.
    expect(newVisit.compareDocumentPosition(bookAppt) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bookAppt.className).toContain('bg-[var(--teal)]');
    expect(newVisit.className).not.toContain('bg-[var(--teal)]');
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

  it('renders ordered who/care lines, spelled-out sex, tel phone link, referral wording, and header follow-up empty text', () => {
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

    const followUp = h.getByTestId('patient-follow-up');
    expect(followUp).toHaveTextContent('No follow-up planned ·');
    expect(within(followUp).getByRole('button', { name: 'Set' })).toBeInTheDocument();
  });

  it('shows + Advance in the Payments card only for collect-payment roles', () => {
    const { rerender } = render(<PatientProfilePage />);
    const paymentsCard = within(screen.getByRole('region', { name: 'Payments' }));
    expect(paymentsCard.getByRole('button', { name: '+ Advance' })).toBeInTheDocument();

    perms.canCollectPayment = false;
    rerender(<PatientProfilePage />);
    expect(within(screen.getByRole('region', { name: 'Payments' })).queryByRole('button', { name: '+ Advance' })).toBeNull();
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

describe('Patient profile tabs', () => {
  it('keeps the same tabs, directly under the header and before the rail', () => {
    liveStays = [stay()];
    render(<PatientProfilePage />);
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(tabs).toEqual(['Visits (1)', 'Notes', 'Invoices (0)', 'Home program']);
    const tablist = screen.getByRole('tablist');
    expect(header().compareDocumentPosition(tablist) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tablist.compareDocumentPosition(stayCard()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The old session-notes bar no longer sits between the header and the tabs.
    expect(screen.queryByRole('heading', { name: 'Session notes' })).toBeNull();
  });
});

describe('Needs attention', () => {
  it('is absent when nothing needs attention', () => {
    render(<PatientProfilePage />);
    expect(screen.queryByRole('region', { name: 'Needs attention' })).toBeNull();
  });

  it('lists visits with no note with the Add the missing notes link', () => {
    liveVisits = [visit('v1', { clinicalStatus: 'pending', visitDate: '2026-11-08' }), visit('v2', { clinicalStatus: 'pending' })];
    render(<PatientProfilePage />);
    const card = within(screen.getByRole('region', { name: 'Needs attention' }));
    expect(card.getByText('2 visits have no note')).toBeInTheDocument();
    const link = card.getByRole('link', { name: 'Add the missing notes' });
    expect(link).toHaveAttribute('href', '/patients/$patientId/notes/session-batch');
    expect(JSON.parse(link.getAttribute('data-search')!)).toMatchObject({ visitIds: ['v1', 'v2'] });
  });

  it('has no note action for someone who cannot see clinical notes', () => {
    perms.canViewClinicalNotes = false;
    liveVisits = [visit('v1', { clinicalStatus: 'pending' })];
    render(<PatientProfilePage />);
    expect(screen.queryByRole('region', { name: 'Needs attention' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Add the missing notes' })).toBeNull();
  });

  it('pain to review opens the Home program tab', () => {
    dot = true;
    render(<PatientProfilePage />);
    const card = within(screen.getByRole('region', { name: 'Needs attention' }));
    fireEvent.click(card.getByRole('button', { name: 'Review' }));
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ search: { view: 'home-program' } }));
  });
});

describe('Stay card', () => {
  it('shows Bill this stay, Edit stay and Discharge for an admitted patient to someone who can bill', () => {
    liveStays = [stay()];
    liveVisits = [visit('w1', { location: 'ward', admissionId: 's1' } as Partial<Visit>)];
    render(<PatientProfilePage />);
    const card = within(stayCard());
    expect(card.getByRole('heading', { name: 'Stay' })).toBeInTheDocument();
    expect(card.getByRole('button', { name: 'Bill this stay' })).toBeInTheDocument();
    expect(card.getByRole('button', { name: 'Edit stay' })).toBeInTheDocument();
    expect(card.getByRole('button', { name: 'Discharge' })).toBeInTheDocument();
  });

  it('has no Bill this stay without billing access, but still Edit stay and Discharge', () => {
    perms.canBill = false;
    liveStays = [stay()];
    liveVisits = [visit('w1', { location: 'ward', admissionId: 's1' } as Partial<Visit>)];
    render(<PatientProfilePage />);
    const card = within(stayCard());
    expect(card.queryByRole('button', { name: 'Bill this stay' })).toBeNull();
    expect(card.getByRole('button', { name: 'Edit stay' })).toBeInTheDocument();
    expect(card.getByRole('button', { name: 'Discharge' })).toBeInTheDocument();
  });

  it('offers Admit to ward only to someone with the ward department', () => {
    const { unmount } = render(<PatientProfilePage />);
    expect(within(stayCard()).getByRole('button', { name: 'Admit to ward' })).toBeInTheDocument();
    unmount();
    deptList = ['clinic'];
    render(<PatientProfilePage />);
    expect(within(stayCard()).queryByRole('button', { name: 'Admit to ward' })).toBeNull();
  });
});

describe('Rail keeps the session-log links', () => {
  const sessionNote = { id: 'n1', patientId: 'p1', noteMode: 'session', status: 'completed', enrollmentId: 'e1', updatedAt: '2026-11-09T10:00:00Z' };

  it('shows View session log and Insurer packet in the Clinical notes card for someone who can print notes', () => {
    liveNotes = [sessionNote];
    render(<PatientProfilePage />);
    expect(screen.getByRole('heading', { name: 'Payments' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Care plan' })).toBeInTheDocument();
    const notesCard = within(screen.getByRole('region', { name: 'Clinical notes' }));
    expect(notesCard.getByRole('link', { name: 'View session log' })).toHaveAttribute('href', '/patients/$patientId/session-log/$enrollmentId');
    expect(notesCard.getByRole('link', { name: 'Insurer packet' })).toHaveAttribute('href', '/patients/$patientId/insurer-packet/$enrollmentId');
  });

  it('hides them from someone who cannot print notes, as before', () => {
    perms.canPrintNotes = false;
    liveNotes = [sessionNote];
    render(<PatientProfilePage />);
    expect(screen.queryByRole('link', { name: 'View session log' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Insurer packet' })).toBeNull();
  });
});

describe('Notes tab, rail card and visit rows (Batch 4 step 3)', () => {
  const nt = (id: string, over: Record<string, unknown> = {}) => ({
    id, patientId: 'p1', therapistId: 'th-1', visitId: null, noteMode: 'session', status: 'completed', enrollmentId: 'e1',
    updatedAt: '2026-11-09T10:00:00Z', assessmentPayload: { subjective: { painNrs: null, oneLiner: `line ${id}` } }, ...over,
  });

  it('has no Notes tab for front desk (no clinical notes access)', () => {
    perms.canViewClinicalNotes = false;
    liveNotes = [nt('n1')];
    render(<PatientProfilePage />);
    expect(screen.queryByRole('tab', { name: 'Notes' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Clinical notes' })).toBeNull();
  });

  it('shows the Notes tab for clinical roles, with the amber dot only while a draft is open', () => {
    liveNotes = [nt('n1')];
    const { unmount } = render(<PatientProfilePage />);
    expect(screen.getByRole('tab', { name: 'Notes' })).toBeInTheDocument();
    expect(screen.queryByTitle('Draft in progress')).toBeNull();
    unmount();
    liveNotes = [nt('n1'), nt('d1', { status: 'draft' })];
    render(<PatientProfilePage />);
    expect(screen.getByTitle('Draft in progress')).toBeInTheDocument();
  });

  it('opens the Notes tab with all notes and the batch link carrying the visits that need a note', () => {
    liveVisits = [visit('v1', { clinicalStatus: 'pending', visitDate: '2026-11-08' }), visit('v2', { clinicalStatus: 'pending', visitDate: '2026-11-07' })];
    liveNotes = [nt('n1')];
    searchState = { view: 'notes' };
    render(<PatientProfilePage />);
    const tab = within(screen.getByRole('region', { name: 'Notes' }));
    expect(tab.getByText('line n1')).toBeInTheDocument();
    const batch = tab.getByRole('link', { name: 'Add 2 missing notes' });
    expect(JSON.parse(batch.getAttribute('data-search') ?? '{}').visitIds).toEqual(['v2', 'v1']);
  });

  it('rail Clinical notes card is desktop-only, has no note button, lists 3 latest with summaries and All notes (N)', () => {
    liveNotes = ['n1', 'n2', 'n3', 'n4'].map((id, i) => nt(id, { updatedAt: `2026-11-0${i + 1}T10:00:00Z` }));
    render(<PatientProfilePage />);
    const card = screen.getByRole('region', { name: 'Clinical notes' });
    expect(card.className).toContain('hidden');
    expect(card.className).toContain('desktop:block');
    const c = within(card);
    expect(c.getByText('line n4')).toBeInTheDocument();
    expect(c.getByText('line n2')).toBeInTheDocument();
    expect(c.queryByText('line n1')).toBeNull();
    expect(c.queryByRole('link', { name: /New assessment|Continue draft|^\+/ })).toBeNull();
    fireEvent.click(c.getByRole('button', { name: 'All notes (4) →' }));
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ search: { view: 'notes' } }));
  });

  it('?view=notes opens the Notes tab for a clinical role', () => {
    liveNotes = [nt('n1')];
    searchState = { view: 'notes' };
    render(<PatientProfilePage />);
    expect(screen.getByRole('tab', { name: 'Notes' })).toHaveAttribute('aria-selected', 'true');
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
    fireEvent.click(screen.getByRole('tab', { name: 'Notes' }));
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
