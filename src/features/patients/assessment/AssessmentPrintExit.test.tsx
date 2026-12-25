// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { PAYLOAD_VERSION_V14 } from '@/domain/assessment/payload';
import type { ConsultationNote, Patient, Therapist } from '@/domain/types';

const navigateMock = vi.fn();
let mockParams: { patientId: string; noteId?: string } = { patientId: 'p1', noteId: 'n1' };
let mockSearch: { from?: string; returnToNote?: '1' } = {};

const saveMock = vi.fn<
  (
    nextStatus: 'draft' | 'completed',
    options?: { skipRedFlagConfirm?: boolean; stay?: boolean }
  ) => Promise<boolean>
>();
const bypassNextBlockMock = vi.fn();

const mockEditorState = {
  ready: true,
  patient: { id: 'p1', clinicId: 'c1', name: 'Asha Rao', mrno: '001', age: 34, sex: 'F' } as unknown as Patient,
  therapists: [{ id: 'th-1', clinicId: 'c1', name: 'Dr Maya', active: true }] as Therapist[],
  canViewClinicalNotes: true,
  canPrintNotes: true,
  therapistId: 'th-1',
  setTherapistId: vi.fn(),
  noteMode: 'initial' as const,
  payload: emptyPayloadV14(),
  previous: null,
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

let mockAdmin = true;
vi.mock('@/app/usePermissions', () => ({
  usePermissions: () => ({ canPrintNotes: true, entitlementsLoading: false, isAdmin: mockAdmin }),
}));
let mockTier = 'solo';
vi.mock('@/app/useEntitlements', () => ({
  useEntitlements: () => ({ tier: mockTier, enforcementEnabled: true, planPending: false, visitCapPerMonth: null, visitsThisMonth: 0 }),
}));
vi.mock('@/services/planRequestService', () => ({ planRequestService: { open: async () => [], send: vi.fn() } }));

vi.mock('./useAssessmentEditor', () => ({
  useAssessmentEditor: () => mockEditorState,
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
import { NotePrintPage } from '../NotePrintPage';

describe('Assessment Print flush & Back link (P3.2) and quiet ← exit (P3.3)', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    navigateMock.mockReset();
    saveMock.mockReset();
    bypassNextBlockMock.mockReset();
    mockParams = { patientId: 'p1', noteId: 'n1' };
    mockSearch = {};
    mockEditorState.status = 'draft';
    mockEditorState.readOnly = false;
    mockEditorState.persistedNoteId = 'n1';
    mockEditorState.isDirty = false;
    mockEditorState.isEmpty = false;
    mockEditorState.saveIndicator = 'saved';
    mockEditorState.error = null;
    mockPrintNote = {
      id: 'n1',
      clinicId: 'c1',
      patientId: 'p1',
      therapistId: 'th-1',
      visitId: null,
      enrollmentId: 'e1',
      authorizedSessionCount: null,
      notesText: null,
      assessmentPayload: { ...emptyPayloadV14(), version: PAYLOAD_VERSION_V14 } as unknown as Record<string, unknown>,
      noteMode: 'initial',
      nrsScore: null,
      psfsMean: null,
      redFlagCount: 0,
      status: 'completed',
      updatedAt: '2026-11-28T10:00:00Z',
    };
  });

  afterEach(cleanup);

  it('P3.2: printing a dirty draft flushes save before navigating with returnToNote=1', async () => {
    mockEditorState.isDirty = true;
    saveMock.mockResolvedValue(true);

    render(<AssessmentEditorPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Print' }));

    await waitFor(() => {
      expect(saveMock).toHaveBeenCalledWith('draft', { stay: true });
      expect(navigateMock).toHaveBeenCalledWith({
        to: '/patients/$patientId/notes/$noteId/print',
        params: { patientId: 'p1', noteId: 'n1' },
        search: { returnToNote: '1' },
      });
    });
  });

  it('P3.2: failed draft save on Print does not navigate away', async () => {
    mockEditorState.isDirty = true;
    saveMock.mockResolvedValue(false);

    render(<AssessmentEditorPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Print' }));

    await waitFor(() => {
      expect(saveMock).toHaveBeenCalledWith('draft', { stay: true });
    });
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('P3.2: NotePrintPage shows "← Back to assessment" with returnToNote=1 and "← Back" without it', async () => {
    mockSearch = { returnToNote: '1' };
    const { unmount } = render(<NotePrintPage />);
    const backToNote = await screen.findByText('← Back to assessment');
    expect(backToNote).toHaveAttribute('href', '/patients/$patientId/notes/$noteId');
    expect(screen.getByText('Patient profile')).toHaveAttribute('href', '/patients/$patientId');
    unmount();

    mockSearch = {};
    render(<NotePrintPage />);
    const plainBack = await screen.findByText('← Back');
    expect(plainBack).toHaveAttribute('href', '/patients/$patientId');
    expect(screen.queryByText('← Back to assessment')).toBeNull();
  });

  it('P3.3: dirty draft on ← saves quietly and leaves with no confirm call', async () => {
    mockEditorState.isDirty = true;
    mockEditorState.isEmpty = false;
    saveMock.mockResolvedValue(true);
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);

    try {
      render(<AssessmentEditorPage />);
      fireEvent.click(screen.getByRole('button', { name: 'Back to Asha Rao' }));

      await waitFor(() => {
        expect(saveMock).toHaveBeenCalledWith('draft', { stay: true });
        expect(navigateMock).toHaveBeenCalledWith({
          to: '/patients/$patientId',
          params: { patientId: 'p1' },
          search: undefined,
        });
      });
      expect(confirmSpy).not.toHaveBeenCalled();
    } finally {
      confirmSpy.mockRestore();
    }
  });

  it('P3.3: empty note on ← leaves immediately with no save', async () => {
    mockEditorState.isDirty = true;
    mockEditorState.isEmpty = true;

    render(<AssessmentEditorPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Back to Asha Rao' }));

    await waitFor(() => {
      expect(navigateMock).toHaveBeenCalledWith({
        to: '/patients/$patientId',
        params: { patientId: 'p1' },
        search: undefined,
      });
    });
    expect(saveMock).not.toHaveBeenCalled();
  });

  it('P3.3: save failure on ← shows confirm dialog and stays if cancelled', async () => {
    mockEditorState.isDirty = true;
    mockEditorState.isEmpty = false;
    saveMock.mockResolvedValue(false);
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);

    try {
      render(<AssessmentEditorPage />);
      fireEvent.click(screen.getByRole('button', { name: 'Back to Asha Rao' }));

      await waitFor(() => {
        expect(saveMock).toHaveBeenCalledWith('draft', { stay: true });
        expect(confirmSpy).toHaveBeenCalledTimes(1);
      });
      expect(navigateMock).not.toHaveBeenCalled();
    } finally {
      confirmSpy.mockRestore();
    }
  });

  describe('printing on a bigger plan', () => {
    beforeEach(() => {
      mockTier = 'lite';
      mockAdmin = true;
      mockEditorState.canPrintNotes = false;
      mockEditorState.status = 'completed';
      mockEditorState.readOnly = true;
    });
    afterEach(() => {
      mockTier = 'solo';
      mockEditorState.canPrintNotes = true;
    });
    const lock = () => screen.queryByRole('button', { name: 'Print · Solo' });

    it('an admin sees it on a finished note, and tapping says what Solo gives', () => {
      render(<AssessmentEditorPage />);
      fireEvent.click(lock()!);
      expect(screen.getByRole('dialog', { name: 'Printing notes' })).toBeInTheDocument();
    });

    it('nobody sees it while the note is being written or edited again', () => {
      mockEditorState.readOnly = false;
      render(<AssessmentEditorPage />);
      expect(lock()).toBeNull();
    });

    it('a therapist who is not an admin never sees it', () => {
      mockAdmin = false;
      render(<AssessmentEditorPage />);
      expect(lock()).toBeNull();
    });
  });
});
