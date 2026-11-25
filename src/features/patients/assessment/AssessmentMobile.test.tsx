// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';

let mockPayload: AssessmentPayloadV14 = emptyPayloadV14();
let mockReadOnly = false;
const mockSave = vi.fn();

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
    ready: true,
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
  mockSave.mockReset();
  setViewportWidth(originalInnerWidth);
  delete document.documentElement.dataset.wideMain;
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

    // editorFocus & wideMain set on mount
    expect(document.documentElement.dataset.editorFocus).toBe('1');
    expect(document.documentElement.dataset.wideMain).toBe('1');

    // Sticky header is opaque (no translucent /95 or backdrop-blur bleed-through)
    const header = document.querySelector('header');
    expect(header?.className).toContain('bg-[var(--surface)]');
    expect(header?.className).not.toContain('bg-[var(--surface)]/95');
    expect(header?.className).not.toContain('backdrop-blur');

    // Progress count moves to the start of the section strip as "2/7"; separate line is removed
    expect(screen.getByTestId('phone-strip-progress').textContent).toBe('2/7');
    expect(screen.queryByText('2 of 7 sections recorded')).toBeNull();

    // Open ⋯ menu: contains Patient ID in header + Therapist, Body chart, Print, Save draft
    const menuBtn = screen.getByTestId('phone-header-menu-btn');
    expect(menuBtn.className).toContain('min-h-11');
    fireEvent.click(menuBtn);

    const menu = screen.getByTestId('phone-header-menu');
    expect(menu.textContent).toContain('Patient ID: 00214');
    expect(within(menu).getByLabelText('Attending therapist')).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: /Body chart/ })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'Print' })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'Save draft' })).toBeTruthy();

    // Save draft from menu invokes editor.save('draft') and closes menu
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Save draft' }));
    expect(mockSave).toHaveBeenCalledWith('draft');
    expect(screen.queryByTestId('phone-header-menu')).toBeNull();

    // Sticky bottom action bar shows save status + Complete (>= 44px)
    const bottomBar = screen.getByTestId('phone-bottom-bar');
    expect(within(bottomBar).getByRole('status').textContent).toBe('Saved');
    const completeBtn = within(bottomBar).getByRole('button', { name: 'Complete' });
    expect(completeBtn.className).toContain('min-h-11');
    fireEvent.click(completeBtn);
    // Partial note opens the non-blocking reminder sheet; "Complete anyway" saves completed
    const reminderSheet = screen.getByTestId('complete-reminder-sheet');
    fireEvent.click(within(reminderSheet).getByRole('button', { name: 'Complete anyway' }));
    expect(mockSave).toHaveBeenCalledWith('completed');

    // Existing note with data starts folded to print sentences; tap Chief complaint header to inspect open layout
    const ccSec = document.getElementById('sec-chiefComplaint')!;
    fireEvent.click(within(ccSec).getByRole('button', { name: 'Expand Chief complaint' }));

    // Side and Primary symptoms sit in a vertical column below 744px (flex-col before tab:flex-row)
    const sideSymRow = screen.getByTestId('cc-side-symptoms-row');
    expect(sideSymRow.className).toContain('flex-col');
    expect(sideSymRow.className).toContain('tab:flex-row');
    expect(within(sideSymRow).getByTestId('cc-side-col')).toBeTruthy();
    expect(within(sideSymRow).getByTestId('cc-symptoms-col')).toBeTruthy();

    // Presenting problem textarea has at least 2 rows
    const presenting = screen.getByLabelText('Presenting problem') as HTMLTextAreaElement;
    expect(presenting.rows).toBeGreaterThanOrEqual(2);

    // Unmount cleans up editorFocus & wideMain
    unmount();
    expect(document.documentElement.dataset.editorFocus).toBeUndefined();
    expect(document.documentElement.dataset.wideMain).toBeUndefined();
  });

  it('shows Completed instead of Complete in the phone bottom bar for read-only notes', () => {
    setViewportWidth(390);
    mockReadOnly = true;

    render(<AssessmentEditorPage />);

    const bottomBar = screen.getByTestId('phone-bottom-bar');
    expect(within(bottomBar).queryByRole('button', { name: 'Complete' })).toBeNull();
    expect(bottomBar.textContent).toContain('Completed');
  });
});
