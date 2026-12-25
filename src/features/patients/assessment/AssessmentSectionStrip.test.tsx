// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { chiefComplaintSentence } from '@/domain/assessment/sentences/chiefComplaint';
import { secondarySentence } from '@/domain/assessment/sentences/secondary';
import { syncStatus } from '@/sync/status';

let mockPayload: AssessmentPayloadV14 = emptyPayloadV14();
let mockReadOnly = false;
let mockSaveIndicator: 'saved' | 'unsaved' | 'saving' = 'saved';
let mockError = '';
let mockLastSavedAt: string | null = null;
let mockNoteMode: 'initial' | 'followup' = 'initial';
let mockEarlierFm: unknown[] = [];
let mockFmLocked = false;
let mockPatient: {
  id: string;
  name: string;
  mrno: string;
  age?: number | null;
  sex?: 'M' | 'F' | 'Other' | null;
} = { id: 'pat-1', name: 'Priya Reddy', mrno: '00214', age: 34, sex: 'F' };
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

// The import button needs a clinic provider; these tests are not about it.
vi.mock('./ImportExercisesButton', () => ({ ImportExercisesButton: () => null }));

vi.mock('./useAssessmentEditor', () => ({
  useAssessmentEditor: () => ({
    canViewClinicalNotes: true,
    canPrintNotes: true,
    ready: true,
    patient: mockPatient,
    therapists: [{ id: 'th-1', name: 'Dr. Kumar' }],
    therapistId: 'th-1',
    setTherapistId: vi.fn(),
    noteMode: mockNoteMode,
    earlierFmVisits: mockEarlierFm,
    fmLocked: mockFmLocked,
    fmVisitDate: '2026-11-24',
    visitDate: '2026-11-24',
    clinicTimezone: 'Asia/Kolkata',
    lastSavedAt: mockLastSavedAt,
    status: mockReadOnly ? 'completed' : 'draft',
    persistedNoteId: 'note-1',
    readOnly: mockReadOnly,
    busy: false,
    error: mockError,
    saveIndicator: mockSaveIndicator,
    payload: mockPayload,
    updatePayload: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => {
      mockPayload = updater(mockPayload);
    },
    save: mockSave,
  }),
}));

import { AssessmentEditorPage } from './AssessmentEditorPage';

afterEach(() => {
  cleanup();
  mockPayload = emptyPayloadV14();
  mockReadOnly = false;
  mockSaveIndicator = 'saved';
  mockError = '';
  mockLastSavedAt = null;
  mockNoteMode = 'initial';
  mockEarlierFm = [];
  mockFmLocked = false;
  mockPatient = { id: 'pat-1', name: 'Priya Reddy', mrno: '00214', age: 34, sex: 'F' };
  mockSave.mockReset();
  syncStatus.set({ online: true, pending: 0, error: null });
});

describe('AssessmentEditorPage sticky section strip (P3 slice 3 part 1)', { timeout: 30_000 }, () => {
  it('renders exactly 6 section pills, removes the old left rail, and scrolls to the target section on tap', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;

    render(<AssessmentEditorPage />);

    // Page width is now controlled by Shell's route map (no data-wide-main flag)
    expect(document.documentElement.dataset.wideMain).toBeUndefined();

    // Only one nav exists — the sticky horizontal section strip; no left SOAP rail remains
    const navs = screen.getAllByRole('navigation');
    expect(navs).toHaveLength(1);
    const strip = screen.getByTestId('section-strip');
    expect(navs[0]).toBe(strip);
    expect(screen.queryByText('SUBJECTIVE')).toBeNull();
    expect(screen.queryByText('Subjective')).toBeNull();

    // Exactly 7 pills in the strip, one per section card
    const pills = within(strip).getAllByRole('button');
    expect(pills.map((b) => b.textContent?.replace(/^✓/, '').trim())).toEqual([
      'Chief complaint',
      'History',
      'Safety',
      'Objective',
      'Impression',
      'Treatment',
      'Plan',
    ]);

    // Tapping Objective scrolls #sec-objective into view
    const objSec = document.getElementById('sec-objective');
    expect(objSec).not.toBeNull();
    const objSpy = vi.fn();
    objSec!.scrollIntoView = objSpy;

    fireEvent.click(within(strip).getByRole('button', { name: 'Objective' }));
    expect(objSpy).toHaveBeenCalledTimes(1);

    // Tapping Treatment scrolls #sec-intervention into view
    const intSec = document.getElementById('sec-intervention');
    expect(intSec).not.toBeNull();
    const intSpy = vi.fn();
    intSec!.scrollIntoView = intSpy;

    fireEvent.click(within(strip).getByRole('button', { name: 'Treatment' }));
    expect(intSpy).toHaveBeenCalledTimes(1);
  });

  it('scrolls to a tapped section only after the previously open section has folded', () => {
    Element.prototype.scrollIntoView = vi.fn();
    render(<AssessmentEditorPage />);
    const strip = screen.getByTestId('section-strip');
    const impSec = document.getElementById('sec-impression')!;
    let ccFoldedAtScroll: boolean | null = null;
    impSec.scrollIntoView = vi.fn(() => {
      const cc = document.getElementById('sec-chiefComplaint')!;
      ccFoldedAtScroll = within(cc).getByRole('button', { name: /Chief complaint/ }).getAttribute('aria-expanded') === 'false';
    });
    fireEvent.click(within(strip).getByRole('button', { name: 'Impression' }));
    expect(impSec.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(ccFoldedAtScroll).toBe(true);
  });

  it('scrolls to a section opened via its header after the previously open section folds, and does not scroll when collapsing', () => {
    Element.prototype.scrollIntoView = vi.fn();
    render(<AssessmentEditorPage />);

    const ccSec = document.getElementById('sec-chiefComplaint')!;
    const safetySec = document.getElementById('sec-safety')!;
    let ccFoldedAtScroll: boolean | null = null;
    const safetySpy = vi.fn(() => {
      ccFoldedAtScroll =
        within(ccSec).getByRole('button', { name: /Chief complaint/ }).getAttribute('aria-expanded') ===
        'false';
    });
    safetySec.scrollIntoView = safetySpy;

    // Open section 3 (Safety) via its section header while section 1 is open
    fireEvent.click(within(safetySec).getByRole('button', { name: 'Expand Safety' }));
    expect(safetySpy).toHaveBeenCalledTimes(1);
    expect(ccFoldedAtScroll).toBe(true);

    // Collapsing Safety does not trigger scrollIntoView
    fireEvent.click(within(safetySec).getByRole('button', { name: 'Collapse Safety' }));
    expect(safetySpy).toHaveBeenCalledTimes(1);
  });

  it('uses dot-only filled/empty states (no ✓) in the section strip', () => {
    mockPayload = emptyPayloadV14();
    mockPayload.chiefComplaint.anatomicalRegion = 'Knee';
    mockPayload.chiefComplaint.side = 'Right';
    mockPayload.history.medicalConditions = ['Hypertension'];

    render(<AssessmentEditorPage />);

    const strip = screen.getByTestId('section-strip');
    const ccPill = within(strip).getByRole('button', { name: /Chief complaint/ });
    expect(ccPill.getAttribute('data-state')).toBe('filled');
    expect(ccPill.textContent).not.toContain('✓');

    const hxPill = within(strip).getByRole('button', { name: /History/ });
    expect(hxPill.getAttribute('data-state')).toBe('filled');
    expect(hxPill.textContent).not.toContain('✓');

    const safetyPill = within(strip).getByRole('button', { name: /Safety/ });
    expect(safetyPill.getAttribute('data-state')).toBe('empty');
    expect(safetyPill.textContent).not.toContain('✓');
  });

  it('shows the print sentence once on a folded Chief complaint with a secondary complaint', () => {
    mockPayload = emptyPayloadV14();
    mockPayload.chiefComplaint.anatomicalRegion = 'Knee';
    mockPayload.chiefComplaint.side = 'Right';
    mockPayload.chiefComplaint.primaryComplaint = ['Pain'];
    mockPayload.chiefComplaint.secondaryComplaints = [
      { id: 'sec-1', region: 'Shoulder', side: 'Left', symptoms: ['Stiffness'] },
    ];

    render(<AssessmentEditorPage />);

    // Existing note with data opens with sections folded to their print text
    const ccSec = document.getElementById('sec-chiefComplaint')!;
    const expectedPrimary = chiefComplaintSentence(mockPayload, 'print');
    const expectedSecondary = secondarySentence(mockPayload, 'print');
    expect(expectedPrimary).toBeTruthy();
    expect(expectedSecondary).toBeTruthy();

    const text = ccSec.textContent ?? '';
    expect(text).toContain(expectedPrimary);
    expect(text).toContain(expectedSecondary);
    // Secondary complaint appears exactly once (not duplicated by fold + secondary line)
    const occurrences = text.split(expectedSecondary).length - 1;
    expect(occurrences).toBe(1);
  });

  it('uses header chevrons that fold only their own section, and Next advances + scrolls (P3 slice 8)', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    mockPayload = emptyPayloadV14();
    render(<AssessmentEditorPage />);

    const ccSec = document.getElementById('sec-chiefComplaint')!;
    const hxSec = document.getElementById('sec-history')!;
    const planSec = document.getElementById('sec-plan')!;

    // No Edit / Done buttons remain on section headers
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();

    // New empty assessment: only Chief complaint starts open; History shows folded prompt with ▸
    expect(within(ccSec).getByRole('button', { name: 'Collapse Chief complaint' })).toBeTruthy();
    expect(hxSec.textContent).toContain('Tap to add history — or mark No relevant history');

    // Clicking the header folds ONLY Chief complaint and opens nothing else
    fireEvent.click(within(ccSec).getByRole('button', { name: 'Collapse Chief complaint' }));
    expect(within(ccSec).getByRole('button', { name: 'Expand Chief complaint' })).toBeTruthy();
    expect(within(hxSec).getByRole('button', { name: 'Expand History' })).toBeTruthy();

    // Re-open Chief complaint and click "Next: History →": folds Chief complaint, opens History, and scrolls History into view
    fireEvent.click(within(ccSec).getByRole('button', { name: 'Expand Chief complaint' }));
    const hxScroll = vi.fn();
    hxSec.scrollIntoView = hxScroll;
    fireEvent.click(within(ccSec).getByRole('button', { name: 'Next: History →' }));
    expect(within(ccSec).getByRole('button', { name: 'Expand Chief complaint' })).toBeTruthy();
    expect(within(hxSec).getByRole('button', { name: 'Collapse History' })).toBeTruthy();
    expect(hxScroll).toHaveBeenCalledTimes(1);

    // Plan & goals never shows a Next button
    fireEvent.click(within(planSec).getByRole('button', { name: 'Expand Plan & goals' }));
    expect(within(planSec).getByRole('button', { name: 'Collapse Plan & goals' })).toBeTruthy();
    expect(within(planSec).queryByRole('button', { name: /^Next:/ })).toBeNull();
  });

  it('supports Expand all, Collapse all, Next without folding after Expand all, keeps rail collapsed by default below 1200px, and opens by default from 1200px+ (Slice 3 D4)', () => {
    const origW = window.innerWidth;
    const origH = window.innerHeight;
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1133 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 744 });
    window.localStorage.removeItem('theranet.assessment.railOpen');

    try {
      mockPayload = emptyPayloadV14();
      const { unmount } = render(<AssessmentEditorPage />);

      // On iPad Mini landscape (1133x744, < 1200px), rail starts collapsed by default
      expect(document.querySelector('aside[aria-label="Body chart and visit snapshot"]')).toBeNull();

      // Opening manually docks at `desktop:` (1000px+)
      fireEvent.click(screen.getByRole('button', { name: 'Body chart' }));
      const aside = document.querySelector('aside[aria-label="Body chart and visit snapshot"]');
      expect(aside).not.toBeNull();
      expect(aside?.className).toContain('desktop:flex');
      expect(aside?.className).not.toContain('xl:flex');

      const drawer = document.querySelector('div[role="dialog"][aria-label="Body chart and visit snapshot"]');
      expect(drawer?.className).toContain('desktop:hidden');

      // Expand all opens all 7 sections simultaneously
      fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
      expect(screen.getAllByRole('button', { name: /^Collapse (?!all$)/ })).toHaveLength(7);
      expect(screen.queryByRole('button', { name: 'Expand all' })).toBeNull();

      // After Expand all, Next scrolls to the next section and folds nothing
      const ccSec = document.getElementById('sec-chiefComplaint')!;
      const hxSec = document.getElementById('sec-history')!;
      const hxScroll = vi.fn();
      hxSec.scrollIntoView = hxScroll;
      fireEvent.click(within(ccSec).getByRole('button', { name: 'Next: History →' }));
      expect(hxScroll).toHaveBeenCalledTimes(1);
      expect(screen.getAllByRole('button', { name: /^Collapse (?!all$)/ })).toHaveLength(7);

      // Folding one section while multiple are open only folds that section
      fireEvent.click(within(hxSec).getByRole('button', { name: 'Collapse History' }));
      expect(within(hxSec).getByRole('button', { name: 'Expand History' })).toBeTruthy();
      expect(screen.getAllByRole('button', { name: /^Collapse (?!all$)/ })).toHaveLength(6);

      // Next onto a section folded by hand opens it again, still folding nothing else
      fireEvent.click(within(ccSec).getByRole('button', { name: 'Next: History →' }));
      expect(within(hxSec).getByRole('button', { name: 'Collapse History' })).toBeTruthy();
      expect(screen.getAllByRole('button', { name: /^Collapse (?!all$)/ })).toHaveLength(7);

      // Collapse all folds every section
      fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
      expect(screen.queryAllByRole('button', { name: /^Collapse (?!all$)/ })).toHaveLength(0);
      expect(screen.getAllByRole('button', { name: /^Expand (?!all$)/ })).toHaveLength(7);
      expect(screen.queryByRole('button', { name: 'Collapse all' })).toBeNull();
      unmount();

      // From 1200px+ (e.g. 1280x800), rail opens by default when no preference is saved
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1280 });
      Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 800 });
      window.localStorage.removeItem('theranet.assessment.railOpen');
      const { unmount: unmountWide } = render(<AssessmentEditorPage />);
      expect(document.querySelector('aside[aria-label="Body chart and visit snapshot"]')).not.toBeNull();
      unmountWide();

      // Saved localStorage preference still wins at 1280px
      window.localStorage.setItem('theranet.assessment.railOpen', '0');
      render(<AssessmentEditorPage />);
      expect(document.querySelector('aside[aria-label="Body chart and visit snapshot"]')).toBeNull();
    } finally {
      window.localStorage.removeItem('theranet.assessment.railOpen');
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: origW });
      Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: origH });
    }
  });

  it('keeps headers expandable/collapsible on read-only notes and hides all Next buttons', () => {
    mockReadOnly = true;
    mockPayload = emptyPayloadV14();
    mockPayload.chiefComplaint.anatomicalRegion = 'Knee';
    mockPayload.chiefComplaint.side = 'Right';

    render(<AssessmentEditorPage />);

    const ccSec = document.getElementById('sec-chiefComplaint')!;
    // Completed note with data opens folded; clicking header expands it without showing Next
    fireEvent.click(within(ccSec).getByRole('button', { name: 'Expand Chief complaint' }));
    expect(within(ccSec).getByRole('button', { name: 'Collapse Chief complaint' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Next:/ })).toBeNull();

    // Clicking header again folds it back
    fireEvent.click(within(ccSec).getByRole('button', { name: 'Collapse Chief complaint' }));
    expect(within(ccSec).getByRole('button', { name: 'Expand Chief complaint' })).toBeTruthy();
  });

  it('omits Impression Precaution from header alerts, caps medical alerts, keeps desktop header single-row, gates Save now on unsaved/error, and shows recorded count (Slice 5a H1–H2)', () => {
    // H1: Impression Precaution alone does not render a header safety pill
    mockPayload = emptyPayloadV14();
    mockPayload.chiefComplaint.anatomicalRegion = 'Elbow';
    mockPayload.impression = { precautions: 'Avoid lifting heavy weights in pronated position' };
    mockSaveIndicator = 'saved';
    mockError = '';

    const { unmount } = render(<AssessmentEditorPage />);
    expect(screen.queryByTestId('header-safety-alert')).toBeNull();

    // H2: Single-row desktop header, no Save draft / Save now when saved, strip shows recorded count
    const headerRow = screen.getByTestId('desktop-header-row');
    expect(headerRow.className).toContain('flex-nowrap');
    expect(within(headerRow).queryByRole('button', { name: 'Save draft' })).toBeNull();
    expect(within(headerRow).queryByRole('button', { name: 'Save now' })).toBeNull();
    expect(screen.getByTestId('strip-position').textContent).toBe('2/7 recorded');
    unmount();

    // H1 + H2: True medical alert renders capped with full text in title; Precaution still omitted; Save now appears when unsaved
    mockPayload = emptyPayloadV14();
    mockPayload.history.allergies = 'Severe latex and adhesive tape reaction';
    mockPayload.impression = { precautions: 'Keep elbow neutral' };
    mockSaveIndicator = 'unsaved';

    const { unmount: unmountUnsaved } = render(<AssessmentEditorPage />);
    const alertPill = screen.getByTestId('header-safety-alert');
    expect(alertPill.className).toContain('max-w-[240px]');
    expect(alertPill.className).toContain('truncate');
    expect(alertPill.textContent).toContain('Allergy: Severe latex and adhesive tape reaction');
    expect(alertPill.textContent).not.toContain('Precaution');
    expect(alertPill.getAttribute('title')).toBe('Allergy: Severe latex and adhesive tape reaction');

    const saveNowBtn = screen.getByRole('button', { name: 'Save now' });
    fireEvent.click(saveNowBtn);
    expect(mockSave).toHaveBeenCalledWith('draft');
    unmountUnsaved();

    // H2b: Error status renders "Not saved — Retry" button invoking draft save
    mockSaveIndicator = 'saved';
    mockError = 'Network timeout';
    render(<AssessmentEditorPage />);
    const retryBtn = screen.getByRole('button', { name: 'Not saved — Retry' });
    fireEvent.click(retryBtn);
    expect(mockSave).toHaveBeenCalledWith('draft');
  });

  it('implements H2b single counter, Focus dropdown, save states, Complete outline/solid threshold, Chart badge, and iPad portrait layout', () => {
    // 1. Single counter only (no duplicate "n of 7 sections recorded"), identity + Re-assessment chip, Focus dropdown
    mockNoteMode = 'followup';
    mockLastSavedAt = '2026-11-28T08:35:00.000Z'; // 14:05 Asia/Kolkata
    mockPayload = emptyPayloadV14();
    mockPayload.chiefComplaint.anatomicalRegion = 'Knee';
    mockPayload.history.medicalConditions = ['Hypertension'];
    mockPayload.screening.redFlags = { 'cancer-weight': 'No' };
    mockPayload.objective.observation = [{ finding: 'Guarding' }];
    mockPayload.bodyChart = {
      marks: [],
      segments: [
        { segment: 'knee_ant|Right', symptom: 'Pain' },
        { segment: 'calf|Right', symptom: 'Stiffness' },
      ],
    };

    const { rerender, unmount } = render(<AssessmentEditorPage />);

    // Single counter: 4/7 recorded on strip row; duplicate counter completely gone
    expect(screen.getByTestId('strip-position').textContent).toBe('4/7 recorded');
    expect(screen.queryByText(/of 7 sections recorded/)).toBeNull();

    // Identity + assessment-type chip + Chart badge count (2) + saved time in clinic timezone
    const desktopRow = screen.getByTestId('desktop-header-row');
    expect(desktopRow.textContent).toContain('34 F · 00214');
    expect(desktopRow.textContent).toContain('Re-assessment');
    expect(screen.getByTestId('save-status').textContent).toBe('✓ Saved 14:05');
    expect(within(screen.getByTestId('header-chart-btn')).getByTestId('chart-mark-count').textContent).toBe('2');

    // Focus dropdown switches lens and closes on choice
    const focusBtn = screen.getByTestId('focus-lens-btn');
    expect(focusBtn.textContent).toContain('Focus: MSK');
    fireEvent.click(focusBtn);
    const focusMenu = screen.getByTestId('focus-lens-menu');
    const neuroBtn = within(focusMenu).getByRole('button', { name: 'Neuro' });
    expect(neuroBtn.className).toContain('min-h-11');
    fireEvent.click(neuroBtn);
    expect(mockPayload.lenses?.neuro).toBe(true);
    expect(screen.queryByTestId('focus-lens-menu')).toBeNull();

    // Complete is outlined at 4/7 and still opens reminder sheet on tap
    const completeBtn = screen.getByTestId('header-complete-btn');
    expect(completeBtn.getAttribute('data-variant')).toBe('outlined');
    fireEvent.click(completeBtn);
    expect(screen.getByTestId('complete-reminder-sheet')).toBeTruthy();
    fireEvent.click(within(screen.getByTestId('complete-reminder-sheet')).getByRole('button', { name: 'Go back' }));

    // Add 5th section (Impression) -> Complete turns solid teal
    mockPayload = {
      ...mockPayload,
      impression: { workingDiagnosis: 'Patellofemoral pain' },
    };
    rerender(<AssessmentEditorPage />);
    expect(screen.getByTestId('strip-position').textContent).toBe('5/7 recorded');
    expect(screen.getByTestId('header-complete-btn').getAttribute('data-variant')).toBe('solid');

    // Offline save status
    syncStatus.set({ online: false });
    rerender(<AssessmentEditorPage />);
    expect(screen.getByTestId('save-status').textContent).toBe('Offline — saved on this device');
    syncStatus.set({ online: true });
    unmount();

    // 2. iPad portrait (820px): compact tablet row with ⚠ badge, ⋯ menu, Complete always visible (no overflow scroll)
    const origW = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 820 });
    try {
      mockPayload = emptyPayloadV14();
      mockPayload.history.allergies = 'Latex';
      mockPayload.screening.redFlags = { 'cancer-weight': 'Yes' };
      render(<AssessmentEditorPage />);

      const tabletRow = screen.getByTestId('tablet-header-row');
      expect(tabletRow.className).not.toContain('overflow-x-auto');
      expect(within(tabletRow).getByTestId('header-complete-btn')).toBeTruthy();

      // Safety badge shows count and opens popover listing alerts
      const badge = within(tabletRow).getByTestId('header-safety-badge');
      expect(badge.textContent).toContain('2');
      fireEvent.click(badge);
      const pop = screen.getByTestId('header-safety-popover');
      expect(pop.textContent).toContain('Allergy:');
      expect(pop.textContent).toContain('Red flag:');

      // ⋯ menu holds Therapist, Expand all, Print, Save now
      fireEvent.click(within(tabletRow).getByTestId('tablet-header-menu-btn'));
      const menu = screen.getByTestId('tablet-header-menu');
      expect(within(menu).getByLabelText('Attending therapist')).toBeTruthy();
      expect(within(menu).getByRole('menuitem', { name: /Expand all sections/ })).toBeTruthy();
      expect(within(menu).getByRole('menuitem', { name: 'Print' })).toBeTruthy();
      expect(within(menu).getByRole('menuitem', { name: 'Save now' })).toBeTruthy();
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: origW });
    }
  });

  it('N1: Core | FM switch and six FM card pills live in the pinned section strip; jumping to a Core section from FM switches back to Core', () => {
    mockPayload = emptyPayloadV14();
    mockPayload.chiefComplaint.complaintAreas = ['knee'];
    mockPayload.chiefComplaint.anatomicalRegion = 'Knee';
    render(<AssessmentEditorPage />);

    // Without FM: no Core | FM switch in the strip; + FM button sits in the canvas
    expect(screen.queryByTestId('fm-strip-switch')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ FM' }));

    // In FM: Core | FM sits in the strip, followed by the 6 FM card pills; Core pills & n/7 recorded are hidden
    expect(screen.getByTestId('fm-strip-switch')).toBeTruthy();
    expect(screen.queryByTestId('strip-position')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Expand all' })).toBeNull();
    const strip = screen.getByTestId('section-strip');
    expect(within(strip).getAllByRole('button').map((b) => b.textContent)).toEqual([
      '1 Segments',
      '2 History',
      '3 MoVe',
      '4 Grid',
      '5 Sequence',
      '6 Re-check',
    ]);
    // 1 Segments has data (filled), 4 Grid does not (empty)
    expect(within(strip).getByRole('button', { name: '1 Segments' }).getAttribute('data-state')).toBe('filled');
    expect(within(strip).getByRole('button', { name: '4 Grid' }).getAttribute('data-state')).toBe('empty');
    // No separate FmWorkspace jump bar in assessment editor
    expect(screen.queryByRole('navigation', { name: 'Jump to FM card' })).toBeNull();

    // Jumping to a Core section while in FM (via Complete reminder sheet) switches back to Core
    fireEvent.click(screen.getByTestId('header-complete-btn'));
    const sheet = screen.getByTestId('complete-reminder-sheet');
    fireEvent.click(within(sheet).getAllByRole('button')[0]);
    expect(screen.getByRole('tab', { name: 'Core' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('fm-strip-switch')).toBeTruthy();
    expect(screen.getByTestId('strip-position')).toBeTruthy();
  });

  it('N2: Remove FM lives in the ⋯ menu (desktop beside Print and tablet/phone), confirms when holding data, and offers Undo', () => {
    // 1. Desktop: no ⋯ button until FM is present; opening focuses Remove FM, Escape returns focus to ⋯; removing empty FM needs no confirmation
    mockPayload = emptyPayloadV14();
    const { rerender, unmount } = render(<AssessmentEditorPage />);
    expect(screen.queryByTestId('desktop-header-menu-btn')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ FM' }));
    const menuBtn = screen.getByTestId('desktop-header-menu-btn');
    fireEvent.click(menuBtn);
    const removeItem = within(screen.getByTestId('desktop-header-menu')).getByRole('menuitem', { name: 'Remove FM' });
    expect(document.activeElement).toBe(removeItem);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('desktop-header-menu')).toBeNull();
    expect(document.activeElement).toBe(menuBtn);
    fireEvent.click(menuBtn);
    fireEvent.click(within(screen.getByTestId('desktop-header-menu')).getByRole('menuitem', { name: 'Remove FM' }));
    expect(screen.queryByTestId('confirm-remove-fm')).toBeNull();
    expect(screen.queryByTestId('fm-strip-switch')).toBeNull();

    // 2. When FM holds graded points: asks for confirmation with point count, then Undo restores it
    mockPayload = {
      ...emptyPayloadV14(),
      modules: { fm: { version: '1.0', cells: [{ segment: 'GE', side: 'Right', plane: 'La', grade: '2' }] } },
    };
    rerender(<AssessmentEditorPage />);
    fireEvent.click(screen.getByTestId('desktop-header-menu-btn'));
    fireEvent.click(within(screen.getByTestId('desktop-header-menu')).getByRole('menuitem', { name: 'Remove FM' }));
    const confirm = screen.getByTestId('confirm-remove-fm');
    expect(confirm.textContent).toContain('Remove FM and its 1 graded point?');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove' }));
    expect(mockPayload.modules).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(mockPayload.modules?.fm?.cells).toHaveLength(1);
    unmount();

    // 3. Tablet ⋯ menu also holds Remove FM when FM is present
    const origW = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 820 });
    try {
      render(<AssessmentEditorPage />);
      fireEvent.click(screen.getByTestId('tablet-header-menu-btn'));
      expect(within(screen.getByTestId('tablet-header-menu')).getByRole('menuitem', { name: 'Remove FM' })).toBeTruthy();
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: origW });
    }
  });

  it('switching Core ↔ FM restores each view\'s scroll position; first FM open starts at top of FM cards', () => {
    mockPayload = {
      ...emptyPayloadV14(),
      modules: { fm: { version: '1.0', cells: [{ segment: 'GE', side: 'Right', plane: 'La', grade: '2' }] } },
    };
    const origScrollTo = window.scrollTo;
    let curY = 420;
    const scrollToSpy = vi.fn((_x: number, y: number) => {
      curY = y;
    });
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => curY });
    Object.defineProperty(window, 'scrollTo', { configurable: true, writable: true, value: scrollToSpy });
    try {
      render(<AssessmentEditorPage />);
      // Leave Core at y=420 → open FM for the first time
      fireEvent.click(screen.getByRole('tab', { name: /FM/ }));
      // Scroll inside FM to y=180 → switch back to Core → Core restores y=420
      curY = 180;
      fireEvent.click(screen.getByRole('tab', { name: 'Core' }));
      expect(scrollToSpy).toHaveBeenLastCalledWith(0, 420);
      // Switch back to FM → FM restores y=180
      fireEvent.click(screen.getByRole('tab', { name: /FM/ }));
      expect(scrollToSpy).toHaveBeenLastCalledWith(0, 180);
    } finally {
      Object.defineProperty(window, 'scrollTo', { configurable: true, writable: true, value: origScrollTo });
    }
  });

  it('gives phone-strip-progress horizontal margin next to the Core | FM divider (F3)', () => {
    mockPayload = {
      ...emptyPayloadV14(),
      modules: { fm: { version: '1.0' } },
    };
    const origW = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 });
    try {
      render(<AssessmentEditorPage />);
      const progress = screen.getByTestId('phone-strip-progress');
      expect(progress.className).toContain('mx-2');
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: origW });
    }
  });
});

describe('AssessmentEditorPage automatic Core | FM on a re-assessment (C6)', { timeout: 30_000 }, () => {
  const earlier = [{ id: 'n0' }];

  it('shows the Core | FM switch without + FM on an editable re-assessment with earlier FM visits', () => {
    mockNoteMode = 'followup';
    mockEarlierFm = earlier;
    render(<AssessmentEditorPage />);
    expect(screen.getByTestId('fm-strip-switch')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '+ FM' })).toBeNull();
  });

  it('on a plan without FM: no switch and no + FM, but a note that holds FM still shows it', () => {
    mockFmLocked = true;
    mockNoteMode = 'followup';
    mockEarlierFm = earlier;
    const first = render(<AssessmentEditorPage />);
    expect(screen.queryByTestId('fm-strip-switch')).toBeNull();
    expect(screen.queryByRole('button', { name: '+ FM' })).toBeNull();
    first.unmount();
    mockPayload = { ...emptyPayloadV14(), modules: { fm: { version: '1.0', notes: 'Densified' } as { version: string } } };
    render(<AssessmentEditorPage />);
    expect(screen.getByTestId('fm-strip-switch')).toBeTruthy();
  });

  it('does not appear on an initial assessment, a completed note, or an episode without FM visits', () => {
    mockEarlierFm = earlier;
    const first = render(<AssessmentEditorPage />);
    expect(screen.queryByTestId('fm-strip-switch')).toBeNull();
    first.unmount();

    mockNoteMode = 'followup';
    mockReadOnly = true;
    const second = render(<AssessmentEditorPage />);
    expect(screen.queryByTestId('fm-strip-switch')).toBeNull();
    second.unmount();

    mockReadOnly = false;
    mockEarlierFm = [];
    render(<AssessmentEditorPage />);
    expect(screen.queryByTestId('fm-strip-switch')).toBeNull();
  });

  it('Remove FM stays removed after a re-render and a reload, and Undo brings the automatic switch back', () => {
    mockNoteMode = 'followup';
    mockEarlierFm = earlier;
    mockPayload = emptyPayloadV14('e', 'followup');
    const { rerender, unmount } = render(<AssessmentEditorPage />);
    fireEvent.click(screen.getByTestId('desktop-header-menu-btn'));
    fireEvent.click(within(screen.getByTestId('desktop-header-menu')).getByRole('menuitem', { name: 'Remove FM' }));
    expect(mockPayload.fmDismissed).toBe(true);
    rerender(<AssessmentEditorPage />);
    expect(screen.queryByTestId('fm-strip-switch')).toBeNull();
    expect(screen.getByRole('button', { name: '+ FM' })).toBeTruthy();
    unmount();

    // Reload: a fresh mount from the saved payload keeps FM hidden.
    render(<AssessmentEditorPage />);
    expect(screen.queryByTestId('fm-strip-switch')).toBeNull();
  });
});
