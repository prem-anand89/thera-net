// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';

let mockPayload: AssessmentPayloadV14 = emptyPayloadV14();
let mockStatus: 'draft' | 'completed' = 'completed';
let mockReadOnly = true;
let mockReopened = false;
let mockCanReopen = true;
const mockSave = vi.fn(async () => true);
const mockReopen = vi.fn(async () => true);
const mockFinishEditing = vi.fn(async () => true);
let capturedOnSaved: ((status: 'draft' | 'completed') => void) | null = null;

// Plan locks have their own tests; here nothing is locked.
vi.mock('@/components/PlanLock', () => ({ usePlanLock: () => null, PlanLock: () => null }));
vi.mock('@/components/PlanSheet', () => ({ PlanSheet: () => null }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...rest }: { children: React.ReactNode; [key: string]: unknown }) => (
    <a {...rest}>{children}</a>
  ),
  useNavigate: () => vi.fn(),
  useParams: () => ({ patientId: 'pat-1', noteId: 'note-1' }),
  useSearch: () => ({}),
}));

vi.mock('@/features/followUp/PatientFollowUpLine', () => ({
  PatientFollowUpLine: () => <span data-testid="follow-up-line" />,
}));

vi.mock('./useAssessmentEditor', () => ({
  useAssessmentEditor: (args: { onSaved: (s: 'draft' | 'completed') => void }) => {
    capturedOnSaved = args.onSaved;
    return {
      canViewClinicalNotes: true,
      canPrintNotes: true,
      canCollectPayment: false,
      canUseExercises: false,
      unvisitedAppointment: null,
      ready: true,
      notFound: false,
      patient: { id: 'pat-1', name: 'Priya Reddy', mrno: '00214' },
      therapists: [{ id: 'th-1', name: 'Dr. Kumar' }],
      therapistId: 'th-1',
      setTherapistId: vi.fn(),
      therapistSourceLabel: '',
      noteMode: 'initial',
      visitDate: '2026-06-15',
      today: '2026-06-15',
      status: mockStatus,
      reopened: mockReopened,
      canReopen: mockCanReopen,
      reopen: mockReopen,
      finishEditing: mockFinishEditing,
      persistedNoteId: 'note-1',
      readOnly: mockReadOnly,
      readOnlyReason: mockReadOnly ? 'completed' : null,
      readOnlyBanner: null,
      canChangeTherapist: false,
      canStartOwnDraft: false,
      startOwnDraft: vi.fn(),
      previous: null,
      previousDate: null,
      earlierFmVisits: [],
      fmVisitDate: '2026-06-15',
      usual: null,
      busy: false,
      error: null,
      setError: vi.fn(),
      saveIndicator: 'saved',
      syncError: null,
      isDirty: false,
      isEmpty: false,
      bypassNextBlock: vi.fn(),
      payload: mockPayload,
      setPayload: vi.fn(),
      updatePayload: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => {
        mockPayload = updater(mockPayload);
      },
      save: mockSave,
    };
  },
}));

import { AssessmentEditorPage } from './AssessmentEditorPage';

const originalInnerWidth = window.innerWidth;

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  });
}

afterEach(() => {
  cleanup();
  mockPayload = emptyPayloadV14();
  mockStatus = 'completed';
  mockReadOnly = true;
  mockReopened = false;
  mockCanReopen = true;
  capturedOnSaved = null;
  mockSave.mockClear();
  mockReopen.mockClear();
  mockFinishEditing.mockClear();
  setViewportWidth(originalInnerWidth);
});

describe('AssessmentEditorPage reopen controls (Part 3)', () => {
  it('desktop: shows Edit when canReopen (one tap, no dialog) and hides it for a colleague', () => {
    setViewportWidth(1280);
    const { rerender } = render(<AssessmentEditorPage />);
    expect(screen.getByTestId('assessment-status-chip')).toHaveTextContent('Completed');
    const editBtn = screen.getByTestId('header-reopen-btn');
    expect(editBtn).toHaveTextContent('Edit');
    fireEvent.click(editBtn);
    expect(mockReopen).toHaveBeenCalledTimes(1);

    // Colleague sees no Edit button
    mockCanReopen = false;
    rerender(<AssessmentEditorPage />);
    expect(screen.queryByTestId('header-reopen-btn')).toBeNull();
  });

  it('iPad portrait (800px): shows Edit when locked and Finish editing when reopened', () => {
    setViewportWidth(800);
    const { rerender } = render(<AssessmentEditorPage />);
    expect(screen.getByTestId('tablet-header-row')).toBeInTheDocument();
    const editBtn = screen.getByTestId('header-reopen-btn');
    fireEvent.click(editBtn);
    expect(mockReopen).toHaveBeenCalledTimes(1);

    mockReadOnly = false;
    mockReopened = true;
    mockCanReopen = false;
    rerender(<AssessmentEditorPage />);
    expect(screen.getByTestId('assessment-status-chip')).toHaveTextContent('Completed · editing');
    expect(screen.getByTestId('assessment-reopened-bar')).toHaveTextContent(
      'Editing a completed note. Changes save as you go.'
    );
    expect(screen.getByTestId('header-complete-btn')).toHaveTextContent('Finish editing');
  });

  it('phone (390px): shows Edit in the ⋯ menu and bottom bar, and Finish editing when reopened', () => {
    setViewportWidth(390);
    const { rerender } = render(<AssessmentEditorPage />);
    expect(screen.getByTestId('phone-bottom-reopen-btn')).toHaveTextContent('Edit');
    fireEvent.click(screen.getByTestId('phone-header-menu-btn'));
    const menuEdit = screen.getByTestId('phone-menu-reopen-btn');
    expect(menuEdit).toHaveTextContent('Edit');
    fireEvent.click(menuEdit);
    expect(mockReopen).toHaveBeenCalledTimes(1);

    mockReadOnly = false;
    mockReopened = true;
    mockCanReopen = false;
    rerender(<AssessmentEditorPage />);
    expect(screen.getByTestId('assessment-status-chip')).toHaveTextContent('Completed · editing');
    expect(screen.getByTestId('phone-bottom-complete-btn')).toHaveTextContent('Finish editing');
    expect(screen.getByTestId('assessment-reopened-bar')).toBeInTheDocument();
  });

  it('hides AssessmentCompletedBanner while reopened and shows it again after Finish editing', () => {
    setViewportWidth(1280);
    mockPayload.chiefComplaint.anatomicalRegion = 'Knee';
    mockReadOnly = false;
    mockReopened = true;
    mockCanReopen = false;
    const { rerender } = render(<AssessmentEditorPage />);

    // Even if justCompleted were triggered, banner never shows while reopened
    expect(screen.queryByTestId('assessment-completed-banner')).toBeNull();

    // Click Finish editing in the reopened bar (confirming through the reminder sheet when sections are empty)
    fireEvent.click(screen.getByTestId('reopened-finish-btn'));
    const completeAnyway = screen.queryByRole('button', { name: /complete anyway/i });
    if (completeAnyway) fireEvent.click(completeAnyway);
    expect(mockFinishEditing).toHaveBeenCalledTimes(1);

    // Simulate finishEditing completing and invoking onSaved('completed')
    mockReadOnly = true;
    mockReopened = false;
    mockCanReopen = true;
    capturedOnSaved?.('completed');
    rerender(<AssessmentEditorPage />);
    expect(screen.getByTestId('assessment-completed-banner')).toBeInTheDocument();
  });
});
