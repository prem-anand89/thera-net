// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import type { Appointment, ConsultationNote, Patient, Therapist } from '@/domain/types';

const navigateMock = vi.fn();
let mockParams: { patientId: string; noteId?: string } = { patientId: 'p1', noteId: 'n1' };
let mockSearch: { from?: string; returnToNote?: '1'; appointmentId?: string } = {};
let capturedOnSaved: ((s: 'draft' | 'completed') => void) | undefined;

const saveMock = vi.fn<
  (
    nextStatus: 'draft' | 'completed',
    options?: { skipRedFlagConfirm?: boolean; stay?: boolean }
  ) => Promise<boolean>
>();
const bypassNextBlockMock = vi.fn();

const mockEditorState = {
  ready: true,
  patient: { id: 'p1', clinicId: 'c1', name: 'Asha Rao', mrno: '001', age: 34, sex: 'F', primaryCondition: null } as unknown as Patient,
  therapists: [{ id: 'th-1', clinicId: 'c1', name: 'Dr Maya', active: true }] as Therapist[],
  canViewClinicalNotes: true,
  canPrintNotes: true,
  therapistId: 'th-1',
  setTherapistId: vi.fn(),
  noteMode: 'initial' as const,
  payload: emptyPayloadV14(),
  previous: null as AssessmentPayloadV14 | null,
  previousDate: null as string | null,
  canCollectPayment: false,
  canUseExercises: false,
  unvisitedAppointment: null as Appointment | null,
  usual: null,
  setPayload: vi.fn(),
  updatePayload: vi.fn(),
  status: 'draft' as 'draft' | 'completed',
  readOnly: false,
  persistedNoteId: 'n1' as string | undefined,
  visitDate: '2026-11-28',
  today: '2026-11-28',
  clinicTimezone: 'Asia/Kolkata',
  lastSavedAt: '2026-11-28T10:00:00Z',
  busy: false,
  error: null as string | null,
  setError: vi.fn(),
  saveIndicator: 'saved' as 'saved' | 'saving' | 'unsaved',
  isDirty: false,
  isEmpty: false,
  bypassNextBlock: bypassNextBlockMock,
  save: saveMock,
};

let mockPrintNote: ConsultationNote | undefined;

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    params,
    search,
    className,
  }: {
    children: React.ReactNode;
    to?: string;
    params?: Record<string, string>;
    search?: Record<string, string>;
    className?: string;
  }) => (
    <a
      href={to ?? '#'}
      data-params={JSON.stringify(params)}
      data-search={JSON.stringify(search)}
      className={className}
    >
      {children}
    </a>
  ),
  useNavigate: () => navigateMock,
  useParams: () => mockParams,
  useSearch: () => mockSearch,
}));

vi.mock('@/app/clinicContext', () => ({
  useClinic: () => ({ id: 'c1', name: 'Test Clinic', timezone: 'Asia/Kolkata' }),
}));

vi.mock('@/app/usePermissions', () => ({
  usePermissions: () => ({ canPrintNotes: true, entitlementsLoading: false }),
}));

// The page reads the clinic's plan; without this it would look for it in a database the test does not have.
vi.mock('@/app/useEntitlements', () => ({
  useEntitlements: () => ({ tier: 'pro', status: 'active', enforcementEnabled: false, planPending: false, loading: false, visitCapPerMonth: null, visitsThisMonth: 0, can: () => true }),
}));
vi.mock('./useAssessmentEditor', () => ({
  useAssessmentEditor: (opts: { onSaved: (s: 'draft' | 'completed') => void }) => {
    capturedOnSaved = opts.onSaved;
    return mockEditorState;
  },
}));

vi.mock('./ChiefComplaintSection', () => ({ ChiefComplaintSection: () => null }));
vi.mock('./HistorySection', () => ({ HistorySection: () => null }));
vi.mock('./SafetySection', () => ({ SafetySection: () => null }));
vi.mock('./ObjectiveSection', () => ({ ObjectiveSection: () => null }));
vi.mock('./ImpressionSection', () => ({ ImpressionSection: () => null }));
vi.mock('./InterventionSection', () => ({ InterventionSection: () => null }));
vi.mock('./PlanSection', () => ({ PlanSection: () => null }));
vi.mock('./AssessmentRightRail', () => ({ AssessmentRightRail: () => null }));
vi.mock('@/features/followUp/PatientFollowUpLine', () => ({ PatientFollowUpLine: () => null }));
vi.mock('./print/AssessmentPrintDocument', () => ({
  AssessmentPrintDocument: () => <div data-testid="print-doc">Print Doc</div>,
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
    consultationNotes: {
      get: async () => mockPrintNote,
    },
    patients: {
      get: async () => mockEditorState.patient,
    },
    therapists: {
      list: async () => mockEditorState.therapists,
    },
    referringSourceCatalog: {
      list: async () => [],
    },
  },
}));

import { AssessmentEditorPage } from './AssessmentEditorPage';

const APPT = {
  id: 'a1',
  patientId: 'p1',
  patientName: 'Asha Rao',
  patientPhone: '9999999999',
} as unknown as Appointment;

describe('P3.1 Assessment completed banner (no redirect)', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    navigateMock.mockReset();
    saveMock.mockReset();
    mockParams = { patientId: 'p1', noteId: 'n1' };
    mockSearch = { appointmentId: 'a1' };
    mockEditorState.status = 'draft';
    mockEditorState.readOnly = false;
    mockEditorState.canCollectPayment = false;
    mockEditorState.canUseExercises = false;
    mockEditorState.unvisitedAppointment = null;
    mockEditorState.isDirty = false;
    saveMock.mockImplementation(async (next) => {
      mockEditorState.status = next;
      mockEditorState.readOnly = next === 'completed';
      capturedOnSaved?.(next);
      return true;
    });
  });
  afterEach(cleanup);

  async function complete() {
    render(<AssessmentEditorPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    return screen.findByTestId('assessment-completed-banner');
  }

  it('stays on the note and shows the banner with Print, Back to Today, View patient for everyone', async () => {
    const banner = await complete();
    expect(navigateMock).not.toHaveBeenCalled();
    expect(banner).toHaveTextContent('Assessment completed');
    expect(within(banner).getByText('Print / Save PDF')).toHaveAttribute('href', '/patients/$patientId/notes/$noteId/print');
    expect(within(banner).getByText('Back to Today')).toHaveAttribute('href', '/workspace');
    expect(within(banner).getByText('View patient')).toHaveAttribute('href', '/patients/$patientId');
    expect(within(banner).queryByText(/Complete visit/)).toBeNull();
    expect(within(banner).queryByText('Home program')).toBeNull();
  });

  it('offers Complete visit & payment through the existing /visits/new flow when the user can collect and no visit is logged', async () => {
    mockEditorState.canCollectPayment = true;
    mockEditorState.unvisitedAppointment = APPT;
    const banner = await complete();
    const link = within(banner).getByText('Complete visit & payment');
    expect(link).toHaveAttribute('href', '/visits/new');
    expect(JSON.parse(link.getAttribute('data-search') ?? '{}')).toMatchObject({ appointmentId: 'a1', patientId: 'p1', from: '/workspace' });
  });

  it('hides Complete visit & payment for a user who cannot collect, or with no unvisited appointment', async () => {
    mockEditorState.canCollectPayment = false;
    mockEditorState.unvisitedAppointment = APPT;
    const first = await complete();
    expect(within(first).queryByText(/Complete visit/)).toBeNull();
    cleanup();
    mockEditorState.status = 'draft';
    mockEditorState.readOnly = false;
    mockEditorState.canCollectPayment = true;
    mockEditorState.unvisitedAppointment = null;
    const second = await complete();
    expect(within(second).queryByText(/Complete visit/)).toBeNull();
  });

  it('shows Home program only when the user can use exercises', async () => {
    mockEditorState.canUseExercises = true;
    const banner = await complete();
    expect(within(banner).getByText('Home program')).toBeInTheDocument();
  });

  it('is dismissible', async () => {
    const banner = await complete();
    fireEvent.click(within(banner).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByTestId('assessment-completed-banner')).toBeNull();
  });

  it('does not show when merely opening an already-completed note', () => {
    mockEditorState.status = 'completed';
    mockEditorState.readOnly = true;
    render(<AssessmentEditorPage />);
    expect(screen.queryByTestId('assessment-completed-banner')).toBeNull();
  });

  it('saving a draft still leaves for the profile', async () => {
    render(<AssessmentEditorPage />);
    capturedOnSaved?.('draft');
    await waitFor(() => expect(navigateMock).toHaveBeenCalled());
    expect(screen.queryByTestId('assessment-completed-banner')).toBeNull();
  });
});

describe('P3.4 baseline bar', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    mockEditorState.status = 'draft';
    mockEditorState.readOnly = false;
    mockEditorState.previous = null;
    mockEditorState.previousDate = null;
  });
  afterEach(cleanup);

  function prev(): AssessmentPayloadV14 {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = 'Knee';
    p.chiefComplaint.side = 'Right';
    p.chiefComplaint.painProfile = { nrs: { current: 7 }, aggravating: [], easing: [] };
    return p;
  }

  it('is absent on a first assessment', () => {
    render(<AssessmentEditorPage />);
    expect(screen.queryByTestId('assessment-baseline-bar')).toBeNull();
  });

  it('shows the last assessment line on a re-assessment and can be dismissed', () => {
    mockEditorState.previous = prev();
    mockEditorState.previousDate = '2026-11-12';
    render(<AssessmentEditorPage />);
    const bar = screen.getByTestId('assessment-baseline-bar');
    expect(bar).toHaveTextContent('Last assessment (12/11):');
    expect(bar).toHaveTextContent('Right');
    expect(bar).toHaveTextContent('Pain 7/10');
    fireEvent.click(within(bar).getByRole('button', { name: /Dismiss/ }));
    expect(screen.queryByTestId('assessment-baseline-bar')).toBeNull();
  });
});
