// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';

let mockPayload: AssessmentPayloadV14 = emptyPayloadV14();
let mockReadOnly = false;
let mockNotFound = false;
const mockSave = vi.fn();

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
  useAssessmentEditor: () => ({
    canViewClinicalNotes: true,
    canPrintNotes: true,
    ready: !mockNotFound,
    notFound: mockNotFound,
    patient: { id: 'pat-1', name: 'Priya Reddy', mrno: '00214' },
    therapists: [
      { id: 'th-1', name: 'Dr. Kumar' },
      { id: 'th-2', name: 'Dr. Nair' },
    ],
    therapistId: 'th-1',
    setTherapistId: vi.fn(),
    visitDate: '2026-11-24',
    status: mockReadOnly ? 'completed' : 'draft',
    persistedNoteId: 'note-1',
    readOnly: mockReadOnly,
    busy: false,
    error: '',
    saveIndicator: 'saved',
    payload: mockPayload,
    updatePayload: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => {
      mockPayload = updater(mockPayload);
    },
    save: mockSave,
  }),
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
  mockReadOnly = false;
  mockNotFound = false;
  mockSave.mockReset();
  setViewportWidth(originalInnerWidth);
  delete document.documentElement.dataset.editorFocus;
});

describe('AssessmentEditorPage phone layout at 390px (P3 slice 3b)', () => {
  it('renders compact header with ⋯ menu (4 items + Patient ID), sticky bottom bar with Complete, sets/removes editorFocus, and stacks Side & Primary symptoms', () => {
    setViewportWidth(390);
    mockPayload = emptyPayloadV14();
    mockPayload.chiefComplaint.anatomicalRegion = 'Knee';
    mockPayload.chiefComplaint.side = 'Right';
    mockPayload.history.medicalConditions = ['Hypertension'];

    const { unmount } = render(<AssessmentEditorPage />);

    // editorFocus set on mount (page width is controlled by Shell's route map, no wideMain flag)
    expect(document.documentElement.dataset.editorFocus).toBe('1');
    expect(document.documentElement.dataset.wideMain).toBeUndefined();

    // Sticky header is opaque (no translucent /95 or backdrop-blur bleed-through)
    const header = document.querySelector('header');
    expect(header?.className).toContain('bg-[var(--surface)]');
    expect(header?.className).not.toContain('bg-[var(--surface)]/95');
    expect(header?.className).not.toContain('backdrop-blur');

    // Progress count moves to the start of the section strip as plain text "2/7" (not a pill); separate line is removed
    const phoneProgress = screen.getByTestId('phone-strip-progress');
    expect(phoneProgress.textContent).toBe('2/7');
    expect(phoneProgress.className).not.toContain('rounded-full');
    expect(screen.queryByText('2 of 7 sections recorded')).toBeNull();

    // Open ⋯ menu: contains Patient ID in header + Therapist, Body chart, Print, Save now
    const menuBtn = screen.getByTestId('phone-header-menu-btn');
    expect(menuBtn.className).toContain('min-h-11');
    fireEvent.click(menuBtn);

    const menu = screen.getByTestId('phone-header-menu');
    expect(menu.textContent).toContain('Patient ID: 00214');
    expect(within(menu).getByLabelText('Attending therapist')).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: /Body chart/ })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'Print' })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'Save now' })).toBeTruthy();

    // Save now from menu invokes editor.save('draft') and closes menu
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Save now' }));
    expect(mockSave).toHaveBeenCalledWith('draft');
    expect(screen.queryByTestId('phone-header-menu')).toBeNull();

    // Sticky bottom action bar shows save status + Complete (>= 44px, outlined below 5/7)
    const bottomBar = screen.getByTestId('phone-bottom-bar');
    expect(within(bottomBar).getByRole('status').textContent).toBe('✓ Saved');
    const completeBtn = within(bottomBar).getByRole('button', { name: 'Complete' });
    expect(completeBtn.className).toContain('min-h-11');
    expect(completeBtn.getAttribute('data-variant')).toBe('outlined');
    fireEvent.click(completeBtn);
    // Partial note opens the non-blocking reminder sheet; "Complete anyway" saves completed
    const reminderSheet = screen.getByTestId('complete-reminder-sheet');
    fireEvent.click(within(reminderSheet).getByRole('button', { name: 'Complete anyway' }));
    expect(mockSave).toHaveBeenCalledWith('completed');

    // Existing note with data starts folded to print sentences; tap Chief complaint header to inspect open layout
    const ccSec = document.getElementById('sec-chiefComplaint')!;
    fireEvent.click(within(ccSec).getByRole('button', { name: 'Expand Chief complaint' }));

    // Slice 13: Side sits in Problem & region, Primary symptoms in Symptoms & onset
    expect(within(screen.getByTestId('cc-block-problem')).getByTestId('complaint-side')).toBeTruthy();
    expect(within(screen.getByTestId('cc-block-symptoms')).getByTestId('cc-symptoms-col')).toBeTruthy();

    // Space rules (owner, 2026-11-27): Presenting problem starts at one line and grows with its text
    const presenting = screen.getByLabelText('Presenting problem') as HTMLTextAreaElement;
    expect(presenting.rows).toBe(1);
    expect(presenting.className).toContain('resize-none');

    // Unmount cleans up editorFocus
    unmount();
    expect(document.documentElement.dataset.editorFocus).toBeUndefined();
  });

  it('shows Completed instead of Complete in the phone bottom bar for read-only notes', () => {
    setViewportWidth(390);
    mockReadOnly = true;

    render(<AssessmentEditorPage />);

    const bottomBar = screen.getByTestId('phone-bottom-bar');
    expect(within(bottomBar).queryByRole('button', { name: 'Complete' })).toBeNull();
    expect(bottomBar.textContent).toContain('Completed');
  });

  it('hides native scrollbar on section strip with 36px phone pills and left-edge fade on scroll (Slice 2 R2), and provides 1-tap Chart button in bottom bar (Slice 2 R6)', () => {
    window.localStorage.removeItem('theranet.assessment.railOpen');
    setViewportWidth(390);

    render(<AssessmentEditorPage />);

    // R2: Section strip hides scrollbar and uses 36px (min-h-9) pills on phone
    const strip = screen.getByTestId('section-strip');
    expect(strip.className).toContain('[scrollbar-width:none]');
    expect(strip.className).toContain('[&::-webkit-scrollbar]:hidden');

    const chiefPill = within(strip).getByRole('button', { name: 'Chief complaint' });
    expect(chiefPill.className).toContain('min-h-9');
    expect(chiefPill.className).not.toContain('min-h-11');

    // Left-edge fade hidden at scrollLeft = 0, appears when scrollLeft > 2
    expect(screen.queryByTestId('strip-left-fade')).toBeNull();
    Object.defineProperty(strip, 'scrollLeft', { configurable: true, writable: true, value: 48 });
    fireEvent.scroll(strip);
    expect(screen.getByTestId('strip-left-fade')).toBeTruthy();

    Object.defineProperty(strip, 'scrollLeft', { configurable: true, writable: true, value: 0 });
    fireEvent.scroll(strip);
    expect(screen.queryByTestId('strip-left-fade')).toBeNull();

    // R6 + H2b: 1-tap Chart button sits in phone sticky bottom bar with optional mark badge and toggles rail/sheet
    const bottomBar = screen.getByTestId('phone-bottom-bar');
    const chartBtn = within(bottomBar).getByTestId('phone-bottom-chart-btn');
    expect(chartBtn.textContent).toContain('Chart');
    expect(within(chartBtn).queryByTestId('chart-mark-count')).toBeNull();
    expect(chartBtn.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(chartBtn);
    expect(chartBtn.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(chartBtn);
    expect(chartBtn.getAttribute('aria-pressed')).toBe('false');
  });
});

describe('AssessmentEditorPage for a note that is not on this device', () => {
  it('says so plainly with a way back, instead of loading forever', () => {
    mockNotFound = true;
    render(<AssessmentEditorPage />);
    expect(screen.getByTestId('assessment-not-found').textContent).toContain(
      'This note was not found or has not synced to this device yet'
    );
    expect(screen.getByRole('button', { name: 'Back to the patient' })).toBeTruthy();
    expect(screen.queryByText('Loading assessment…')).toBeNull();
  });
});
