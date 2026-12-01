// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { makePinId } from '@/domain/assessment/pins';
import type { ConsultationNote, Patient, PatientModuleEnrollment, Therapist } from '@/domain/types';

let mockCareSetting: 'clinic' | 'home' = 'clinic';
let mockNotes: ConsultationNote[] = [];
const saveSessionNoteMock = vi.fn();
const enrollmentPutMock = vi.fn();
const navigateMock = vi.fn();
const getOrCreateEnrollmentMock = vi.fn();
let mockSearch: Record<string, string> = { visitId: 'v1' };
let mockOpenDraft: ConsultationNote | undefined;

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, className }: { children: React.ReactNode; to?: string; className?: string }) => (
    <a href={to ?? '#'} className={className}>{children}</a>
  ),
  useBlocker: () => undefined,
  useNavigate: () => navigateMock,
  useParams: () => ({ patientId: 'p1' }),
  useSearch: () => mockSearch,
}));

vi.mock('@/app/clinicContext', () => ({
  useClinic: () => ({ id: 'c1', name: 'Test Clinic', timezone: 'Asia/Kolkata' }),
}));

vi.mock('@/app/usePermissions', () => ({
  usePermissions: () => ({
    canViewClinicalNotes: true,
    canCollectPayment: true,
    canPrintNotes: true,
    canUseExercises: true,
  }),
}));

vi.mock('@/app/useWorkspaceScope', () => ({
  useWorkspaceScope: () => ({ isAdmin: true, myTherapistId: 'th-1', isUnlinkedTherapist: false }),
}));

vi.mock('@/lib/unsavedWork', () => ({ useUnsavedWorkProbe: () => undefined }));
vi.mock('@/features/hep/HomeProgramNoteLine', () => ({
  HomeProgramNoteLine: () => <div>HEP summary</div>,
}));
vi.mock('@/lib/db', () => ({
  db: {
    outbox: {
      filter: () => ({ first: async () => undefined, toArray: async () => [] }),
    },
  },
}));

vi.mock('dexie-react-hooks', async () => {
  const React = await import('react');
  return {
    useLiveQuery: <T,>(querier: () => Promise<T> | T, deps: unknown[]) => {
      const [val, setVal] = React.useState<T | undefined>(undefined);
      React.useEffect(() => {
        let active = true;
        void Promise.resolve(querier()).then((res) => {
          if (active) setVal(res);
        });
        return () => {
          active = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      return val;
    },
  };
});

vi.mock('@/services', () => ({
  repos: {
    patients: {
      get: async () => ({ id: 'p1', clinicId: 'c1', name: 'Meera Iyer', mrno: '001' }) as unknown as Patient,
    },
    therapists: {
      list: async () => [{ id: 'th-1', name: 'Dr. Dheeraj' }] as Therapist[],
    },
    visits: {
      get: async () => ({ id: 'v1', visitDate: '2026-11-30', therapistId: 'th-1' }),
    },
    appointments: { get: async () => undefined },
    consultationNotes: {
      get: async () => undefined,
      getOpenDraft: async () => mockOpenDraft,
    },
    patientModuleEnrollments: {
      get: async () =>
        ({
          id: 'enr-1',
          clinicId: 'c1',
          patientId: 'p1',
          moduleType: 'consultation_notes',
          status: 'active',
          careSetting: mockCareSetting,
          progressEvery: { visits: 6, days: 14 },
          enrolledAt: '2026-10-01T00:00:00Z',
          updatedAt: '2026-10-01T00:00:00Z',
        }) as PatientModuleEnrollment,
      put: (...args: unknown[]) => enrollmentPutMock(...args),
    },
  },
  patientService: { update: vi.fn() },
  consultationNoteService: {
    getOrCreateActiveEnrollment: async () => {
      getOrCreateEnrollmentMock();
      return { id: 'enr-1' };
    },
    listByPatient: async () => mockNotes,
    saveSessionNote: (...args: unknown[]) => saveSessionNoteMock(...args),
  },
}));

import { SessionNoteEditorPage } from './SessionNoteEditorPage';
import { SessionNoteEditorBody } from './SessionNoteEditorBody';

beforeEach(() => {
  mockCareSetting = 'clinic';
  const assessPayload = emptyPayloadV14();
  assessPayload.chiefComplaint.anatomicalRegion = 'Knee';
  assessPayload.impression = { ...assessPayload.impression, workingDiagnosis: 'Post-TKR stiffness' };
  assessPayload.objective = { rom: [{ movement: 'Knee flexion', side: 'R', active: 100, unit: 'deg' }] };
  assessPayload.pinnedFindingIds = [makePinId('rom', 'Knee', 'Knee flexion')];
  assessPayload.plan.goals = [
    { description: 'Walk 1 km', targetDate: '2026-12-15', term: 'Short-term', status: 'Active' },
  ];

  mockNotes = [
    {
      id: 'a1',
      clinicId: 'c1',
      patientId: 'p1',
      therapistId: 'th-1',
      visitId: null,
      enrollmentId: 'enr-1',
      authorizedSessionCount: null,
      notesText: null,
      assessmentPayload: assessPayload as unknown as Record<string, unknown>,
      noteMode: 'initial',
      nrsScore: 6,
      psfsMean: null,
      redFlagCount: 0,
      status: 'completed',
      updatedAt: '2026-11-01T09:00:00Z',
    },
    {
      id: 's1',
      clinicId: 'c1',
      patientId: 'p1',
      therapistId: 'th-1',
      visitId: null,
      enrollmentId: 'enr-1',
      authorizedSessionCount: null,
      notesText: null,
      assessmentPayload: {
        version: '1.1',
        kind: 'session',
        noteDepth: 'visit',
        subjective: { painNrs: 4, oneLiner: '' },
        intervention: { treatments: ['ROM'] },
        nextVisitMemo: 'Re-check flexion',
      },
      noteMode: 'session',
      nrsScore: 4,
      psfsMean: null,
      redFlagCount: 0,
      status: 'completed',
      updatedAt: '2026-11-28T09:00:00Z',
    },
  ];
  saveSessionNoteMock.mockReset().mockResolvedValue({ id: 'note-new' });
  enrollmentPutMock.mockReset();
  navigateMock.mockReset();
  getOrCreateEnrollmentMock.mockReset();
  mockSearch = { visitId: 'v1' };
  mockOpenDraft = undefined;
});

afterEach(cleanup);

describe('SessionNoteEditor (Step 2)', () => {
  it('renders sticky header, planned focus, S·O·I·P cards, soft checklist, and completed banner', async () => {
    render(<SessionNoteEditorPage />);
    expect(await screen.findByText('Meera Iyer')).toBeInTheDocument();
    expect(screen.getByTestId('planned-focus-banner')).toHaveTextContent('Re-check flexion');
    expect(screen.getAllByTestId('session-context-card')[0]).toHaveTextContent('Post-TKR stiffness');

    // Clicking Complete before filling Intervention/Safety shows non-blocking checklist
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    expect(screen.getByText(/Not answered yet: Intervention · Safety screen/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Complete anyway' }));
    await waitFor(() => expect(saveSessionNoteMock).toHaveBeenCalled());
    expect(await screen.findByTestId('session-completed-banner')).toHaveTextContent('Session note completed');
  });

  it('toggles Progress review without losing entered measures and shows evidence table', async () => {
    render(<SessionNoteEditorPage />);
    expect(await screen.findByText('Meera Iyer')).toBeInTheDocument();

    // Expand Objective & step Knee flexion (+5° from 100° -> 105°)
    fireEvent.click(screen.getByRole('button', { name: /\+ Measure key signs/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Knee flexion' }));
    expect(screen.getByLabelText('Knee flexion')).toHaveValue('105°');

    // Add Progress review via ⋯ menu -> Objective value stays 105° and A card appears
    fireEvent.click(screen.getByRole('button', { name: 'More session actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add progress review' }));
    expect(screen.getByLabelText('Knee flexion')).toHaveValue('105°');
    const reviewCard = screen.getByTestId('progress-review-card');
    expect(within(reviewCard).getByText('Walk 1 km')).toBeInTheDocument();
    expect(within(reviewCard).getByText('105°')).toBeInTheDocument();
  });

  it('shows Home visit blocks when episode careSetting is home', async () => {
    mockCareSetting = 'home';
    render(<SessionNoteEditorPage />);
    expect(await screen.findByText('Home')).toBeInTheDocument();
    expect(screen.getByText('Present at visit')).toBeInTheDocument();
    expect(screen.getByText('Mobility aid')).toBeInTheDocument();
    expect(screen.getByText('Stair negotiation')).toBeInTheDocument();
  });

  it('hides Context card and Planned focus in batchMode', async () => {
    render(<SessionNoteEditorBody patientId="p1" visitId="v1" batchMode={true} onSaved={vi.fn()} />);
    expect(await screen.findByLabelText('S — Subjective')).toBeInTheDocument();
    expect(screen.queryByTestId('session-context-card')).toBeNull();
    expect(screen.queryByTestId('planned-focus-banner')).toBeNull();
  });

  it('mounts exactly one editor on the page: the episode is looked up once, not once per instance', async () => {
    render(<SessionNoteEditorPage />);
    expect(await screen.findByText('Meera Iyer')).toBeInTheDocument();
    await screen.findByLabelText('S — Subjective');
    expect(getOrCreateEnrollmentMock).toHaveBeenCalledTimes(1);
  });

  it('saves the appointment the note was started from, so completing the visit later links it', async () => {
    mockSearch = { visitId: 'v1', appointmentId: 'a1' };
    render(<SessionNoteEditorPage />);
    await screen.findByLabelText('S — Subjective');
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete anyway' }));
    await waitFor(() => expect(saveSessionNoteMock).toHaveBeenCalled());
    expect(saveSessionNoteMock.mock.calls[0][0]).toMatchObject({ appointmentId: 'a1' });
  });

  it('shows a saved patient report on reopen instead of hiding it behind the + Patient report chip', async () => {
    mockOpenDraft = {
      id: 'd1',
      clinicId: 'c1',
      patientId: 'p1',
      therapistId: 'th-1',
      visitId: 'v1',
      enrollmentId: 'enr-1',
      authorizedSessionCount: null,
      notesText: 'Less stiff',
      assessmentPayload: {
        version: '1.1',
        kind: 'session',
        enrollmentId: 'enr-1',
        noteDepth: 'visit',
        subjective: { painNrs: 3, oneLiner: 'Less stiff' },
        objective: '',
        intervention: { treatments: [] },
        assessment: '',
        plan: '',
      },
      noteMode: 'session',
      nrsScore: 3,
      psfsMean: null,
      redFlagCount: 0,
      status: 'draft',
      updatedAt: '2026-11-30T09:00:00Z',
    } as ConsultationNote;
    render(<SessionNoteEditorPage />);
    expect(await screen.findByDisplayValue('Less stiff')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ Patient report' })).toBeNull();
  });
});
