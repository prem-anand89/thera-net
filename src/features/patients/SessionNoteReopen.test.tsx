// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { emptySessionPayload, type SessionNotePayload } from '@/domain/sessionNote';
import type { ClinicalPicture } from '@/domain/assessment/clinicalPicture';
import type { Patient } from '@/domain/types';
import type { SessionNoteEditor } from './useSessionNoteEditor';

const mockSave = vi.fn().mockResolvedValue(undefined);
const mockReopen = vi.fn().mockResolvedValue(true);
const mockFinishEditing = vi.fn().mockResolvedValue(true);
const mockFlushDraft = vi.fn().mockResolvedValue(true);
const mockUpdate = vi.fn();
const mockSetJustCompleted = vi.fn();

let mockStatus: 'draft' | 'completed' = 'completed';
let mockReadOnly = true;
let mockReopened = false;
let mockCanReopen = true;
let mockJustCompleted = false;
let mockPayload: SessionNotePayload = emptySessionPayload('enr-1');
let mockPicture: ClinicalPicture | null = null;
let mockAssessmentMissing: SessionNoteEditor['assessmentMissing'] = null;
let mockReturnGap: SessionNoteEditor['returnGap'] = null;
const mockStartNewEpisode = vi.fn().mockResolvedValue(undefined);

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: width });
  window.matchMedia = vi.fn((query: string) => {
    const maxPx = /\(max-width:\s*(\d+)px\)/.exec(query);
    const minRem = /\(min-width:\s*([\d.]+)rem\)/.exec(query);
    let matches = false;
    if (maxPx) matches = width <= Number(maxPx[1]);
    else if (minRem) matches = width >= Number(minRem[1]) * 16;
    return {
      matches,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    } as unknown as MediaQueryList;
  });
}

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, className }: { children: React.ReactNode; to?: string; className?: string }) => (
    <a href={to ?? '#'} className={className}>
      {children}
    </a>
  ),
  useNavigate: () => vi.fn(),
  useParams: () => ({ patientId: 'p1', noteId: 'sn-done' }),
  useSearch: () => ({ visitId: 'v1' }),
}));

vi.mock('@/app/clinicContext', () => ({
  useClinic: () => ({ id: 'c1', name: 'Test Clinic', timezone: 'Asia/Kolkata' }),
}));

vi.mock('@/features/hep/HomeProgramNoteLine', () => ({
  HomeProgramNoteLine: () => <div>HEP summary</div>,
}));

vi.mock('./useSessionNoteEditor', () => ({
  useSessionNoteEditor: (): SessionNoteEditor => ({
    ready: true,
    patient: { id: 'p1', clinicId: 'c1', name: 'Meera Iyer', mrno: '001' } as unknown as Patient,
    therapists: [{ id: 'th-1', name: 'Dr. Author' }] as SessionNoteEditor['therapists'],
    canViewClinicalNotes: true,
    canPrintNotes: true,
    canUseExercises: true,
    therapistId: 'th-1',
    setTherapistId: vi.fn(),
    payload: mockPayload,
    update: (...args: unknown[]) => mockUpdate(...args),
    setPayload: vi.fn(),
    persistedNoteId: 'sn-done',
    enrollmentId: 'enr-1',
    enrollment: undefined,
    careSetting: 'clinic',
    progressEvery: { visits: 6, days: 14 },
    updateEnrollmentSettings: vi.fn().mockResolvedValue(true),
    notes: [],
    picture: mockPicture,
    followUp: { painTrend: [], progressReviewDue: { due: false, reason: null, visitsSince: 0, daysSince: 0 } },
    assessmentMissing: mockAssessmentMissing,
    returnGap: mockReturnGap,
    startNewEpisode: mockStartNewEpisode,
    latestAssessment: null,
    fmEpisode: {
      earlier: [],
      assessment: null,
      clinicalDate: '2026-12-01',
    },
    previousSession: null,
    previousReview: null,
    earlierEpisode: [],
    visitNumber: 3,
    status: mockStatus,
    reopened: mockReopened,
    canReopen: mockCanReopen,
    reopen: mockReopen,
    finishEditing: mockFinishEditing,
    justCompleted: mockJustCompleted,
    setJustCompleted: mockSetJustCompleted,
    readOnly: mockReadOnly,
    readOnlyReason: mockReadOnly ? 'completed' : null,
    readOnlyBanner: null,
    canChangeTherapist: false,
    canStartOwnDraft: false,
    startOwnDraft: vi.fn().mockResolvedValue(undefined),
    visitDate: '2026-12-01',
    visitTreatments: [],
    completeVisitAppointment: null,
    busy: false,
    error: null,
    setError: vi.fn(),
    saveIndicator: 'saved',
    syncError: null,
    save: mockSave,
    flushDraft: mockFlushDraft,
  }),
}));

import { SessionNoteEditorPage } from './SessionNoteEditorPage';

describe('SessionNoteEditorPage reopen controls (Part 4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStatus = 'completed';
    mockReadOnly = true;
    mockReopened = false;
    mockCanReopen = true;
    mockJustCompleted = false;
    mockPicture = null;
    mockAssessmentMissing = null;
    mockReturnGap = null;
    mockPayload = {
      ...emptySessionPayload('enr-1'),
      sinceLast: 'improved',
      intervention: { treatments: ['IFT'] },
      safety: { ok: true, flags: [] },
    };
  });

  afterEach(() => {
    cleanup();
  });

  it('the completed banner offers the missing assessment, or continues a started one', () => {
    mockJustCompleted = true;
    mockAssessmentMissing = { started: false };
    const { rerender } = render(<SessionNoteEditorPage />);
    const banner = () => within(screen.getByTestId('session-completed-banner'));
    expect(banner().getByRole('link', { name: 'Start assessment' })).toHaveAttribute('href', '/patients/$patientId/notes/new');
    mockAssessmentMissing = { started: true };
    rerender(<SessionNoteEditorPage />);
    expect(banner().getByRole('link', { name: 'Continue assessment' })).toBeInTheDocument();
    mockAssessmentMissing = null;
    rerender(<SessionNoteEditorPage />);
    expect(banner().queryByRole('link', { name: /assessment/i })).toBeNull();
  });

  it('asks a returning patient "same problem or a new one?"', () => {
    mockStatus = 'draft';
    mockReadOnly = false;
    mockReturnGap = { lastSeenOn: '2026-08-01', days: 122 };
    render(<SessionNoteEditorPage />);
    const bar = within(screen.getByTestId('returning-patient-bar'));
    fireEvent.click(bar.getByRole('button', { name: 'Same problem' }));
    expect(mockUpdate).toHaveBeenCalledWith('returnCheck', 'same');
    fireEvent.click(bar.getByRole('button', { name: 'New problem' }));
    expect(mockStartNewEpisode).toHaveBeenCalledTimes(1);
  });

  it('desktop (1280px): shows Edit when canReopen (one tap, no dialog) and hides it for a colleague', () => {
    setViewportWidth(1280);
    const { rerender } = render(<SessionNoteEditorPage />);
    expect(screen.getByTestId('session-status-chip')).toHaveTextContent('Completed');
    expect(screen.getByTestId('session-completed-lock-notice')).toHaveTextContent(
      'This note is completed and locked.'
    );
    const editBtn = screen.getByTestId('session-header-reopen-btn');
    expect(editBtn).toHaveTextContent('Edit');
    fireEvent.click(editBtn);
    expect(mockReopen).toHaveBeenCalledTimes(1);

    // Colleague: canReopen = false
    mockCanReopen = false;
    rerender(<SessionNoteEditorPage />);
    expect(screen.queryByTestId('session-header-reopen-btn')).toBeNull();
    expect(screen.queryByTestId('session-body-reopen-btn')).toBeNull();
  });

  it('iPad portrait (800px): shows Edit when locked and Completed · editing + Finish editing when reopened', () => {
    setViewportWidth(800);
    const { rerender } = render(<SessionNoteEditorPage />);
    expect(screen.getByTestId('session-header-reopen-btn')).toHaveTextContent('Edit');

    mockReadOnly = false;
    mockReopened = true;
    mockCanReopen = false;
    rerender(<SessionNoteEditorPage />);
    expect(screen.getByTestId('session-status-chip')).toHaveTextContent('Completed · editing');
    expect(screen.getByTestId('session-reopened-bar')).toHaveTextContent(
      'Editing a completed note. Changes save as you go.'
    );
    expect(screen.getByTestId('session-reopened-finish-btn')).toHaveTextContent('Finish editing');
    expect(screen.getByTestId('session-complete-btn')).toHaveTextContent('Finish editing');
    expect(screen.getByRole('button', { name: 'Save now' })).toBeInTheDocument();
  });

  it('phone (390px): shows Edit in header and ⋯ menu when locked, and Finish editing when reopened', () => {
    setViewportWidth(390);
    const { rerender } = render(<SessionNoteEditorPage />);
    expect(screen.getByTestId('session-header-reopen-btn')).toHaveTextContent('Edit');
    fireEvent.click(screen.getByRole('button', { name: 'More session actions' }));
    const menuEdit = screen.getByTestId('session-menu-reopen-btn');
    expect(menuEdit).toHaveTextContent('Edit');
    fireEvent.click(menuEdit);
    expect(mockReopen).toHaveBeenCalledTimes(1);

    mockReadOnly = false;
    mockReopened = true;
    mockCanReopen = false;
    rerender(<SessionNoteEditorPage />);
    expect(screen.getByTestId('session-status-chip')).toHaveTextContent('Completed · editing');
    expect(screen.getByTestId('session-reopened-bar')).toBeInTheDocument();
    expect(screen.getByTestId('session-complete-btn')).toHaveTextContent('Finish editing');
  });

  it('keeps "Since last session" and tracked-symptom values working while reopened', () => {
    setViewportWidth(1280);
    mockReadOnly = false;
    mockReopened = true;
    mockCanReopen = false;
    mockPicture = {
      asOf: '2026-11-28',
      impression: 'Patellofemoral pain',
      region: 'Knee',
      phase: 'Subacute',
      painTrend: [],
      goals: [],
      safety: [],
      outcomes: [],
      reassessDue: false,
      trackedSymptoms: [
        {
          id: 'sym-1',
          label: 'Morning stiffness',
          measure: '0-10',
          lastValue: 6,
          lastDate: '2026-11-28',
        },
      ],
    } as unknown as ClinicalPicture;
    mockPayload = {
      ...mockPayload,
      sinceLast: 'improved',
      trackedSymptoms: [
        {
          id: 'sym-1',
          label: 'Morning stiffness',
          measure: '0-10',
          value: 4,
          previousValue: 6,
        },
      ],
    };

    render(<SessionNoteEditorPage />);

    // Change "Since last session" chip
    const unchangedBtn = screen.getByRole('button', { name: 'Unchanged' });
    expect(unchangedBtn).not.toBeDisabled();
    fireEvent.click(unchangedBtn);
    expect(mockUpdate).toHaveBeenCalledWith('sinceLast', 'unchanged');

    // Edit tracked-symptom value and confirm previousValue snapshot is preserved
    const symptomInput = screen.getByLabelText('Morning stiffness today');
    expect(symptomInput).not.toBeDisabled();
    expect(screen.getByTestId('session-tracked-last')).toHaveTextContent('Last: 6 (0–10)');
    fireEvent.change(symptomInput, { target: { value: '2' } });
    expect(mockUpdate).toHaveBeenCalledWith('trackedSymptoms', [
      {
        id: 'sym-1',
        label: 'Morning stiffness',
        measure: '0-10',
        value: 2,
        previousValue: 6,
      },
    ]);
  });

  it('hides SessionCompletedBanner while reopened and shows it again after Finish editing', () => {
    setViewportWidth(1280);
    mockReadOnly = false;
    mockReopened = true;
    mockCanReopen = false;
    mockJustCompleted = true;
    const { rerender } = render(<SessionNoteEditorPage />);

    // Never shows while reopened
    expect(screen.queryByTestId('session-completed-banner')).toBeNull();

    // Clicking Finish editing in the reopened bar invokes finishEditing()
    fireEvent.click(screen.getByTestId('session-reopened-finish-btn'));
    expect(mockFinishEditing).toHaveBeenCalledTimes(1);

    // Once locked again with justCompleted = true, banner appears
    mockReadOnly = true;
    mockReopened = false;
    mockCanReopen = true;
    mockJustCompleted = true;
    rerender(<SessionNoteEditorPage />);
    expect(screen.getByTestId('session-completed-banner')).toBeInTheDocument();
  });
});
