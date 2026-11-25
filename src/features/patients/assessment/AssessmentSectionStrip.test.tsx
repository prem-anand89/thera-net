// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { chiefComplaintSentence } from '@/domain/assessment/sentences/chiefComplaint';
import { secondarySentence } from '@/domain/assessment/sentences/secondary';

let mockPayload: AssessmentPayloadV14 = emptyPayloadV14();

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
    therapists: [{ id: 'th-1', name: 'Dr. Kumar' }],
    therapistId: 'th-1',
    setTherapistId: vi.fn(),
    visitDate: '2026-11-24',
    status: 'draft',
    persistedNoteId: 'note-1',
    readOnly: false,
    busy: false,
    error: '',
    saveIndicator: 'saved',
    payload: mockPayload,
    updatePayload: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => {
      mockPayload = updater(mockPayload);
    },
    save: vi.fn(),
  }),
}));

import { AssessmentEditorPage } from './AssessmentEditorPage';

afterEach(() => {
  cleanup();
  mockPayload = emptyPayloadV14();
  delete document.documentElement.dataset.wideMain;
});

describe('AssessmentEditorPage sticky section strip (P3 slice 3 part 1)', () => {
  it('renders exactly 6 section pills, removes the old left rail, and scrolls to the target section on tap', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;

    render(<AssessmentEditorPage />);

    // Widening flag is preserved
    expect(document.documentElement.dataset.wideMain).toBe('1');

    // Only one nav exists — the sticky horizontal section strip; no left SOAP rail remains
    const navs = screen.getAllByRole('navigation');
    expect(navs).toHaveLength(1);
    const strip = screen.getByTestId('section-strip');
    expect(navs[0]).toBe(strip);
    expect(screen.queryByText('SUBJECTIVE')).toBeNull();
    expect(screen.queryByText('Subjective')).toBeNull();

    // Exactly 6 pills in the strip
    const pills = within(strip).getAllByRole('button');
    expect(pills.map((b) => b.textContent?.replace(/^✓/, '').trim())).toEqual([
      'Chief complaint',
      'History',
      'Safety',
      'Objective',
      'Impression',
      'Treatment & plan',
    ]);

    // Tapping Objective scrolls #sec-objective into view
    const objSec = document.getElementById('sec-objective');
    expect(objSec).not.toBeNull();
    const objSpy = vi.fn();
    objSec!.scrollIntoView = objSpy;

    fireEvent.click(within(strip).getByRole('button', { name: 'Objective' }));
    expect(objSpy).toHaveBeenCalledTimes(1);

    // Tapping Treatment & plan scrolls #sec-intervention into view
    const intSec = document.getElementById('sec-intervention');
    expect(intSec).not.toBeNull();
    const intSpy = vi.fn();
    intSec!.scrollIntoView = intSpy;

    fireEvent.click(within(strip).getByRole('button', { name: 'Treatment & plan' }));
    expect(intSpy).toHaveBeenCalledTimes(1);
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

  it('opens sections one at a time on a new assessment and Done opens the next section', () => {
    mockPayload = emptyPayloadV14();
    render(<AssessmentEditorPage />);

    const ccSec = document.getElementById('sec-chiefComplaint')!;
    const hxSec = document.getElementById('sec-history')!;

    // New empty assessment: only Chief complaint starts open; History shows one-line prompt
    expect(within(ccSec).getByRole('button', { name: 'Done' })).toBeTruthy();
    expect(hxSec.textContent).toContain('Tap to add history — or mark No relevant history');

    // Clicking Done on Chief complaint folds it and opens History
    fireEvent.click(within(ccSec).getByRole('button', { name: 'Done' }));
    expect(within(ccSec).getByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(within(hxSec).getByRole('button', { name: 'Done' })).toBeTruthy();
  });

  it('supports Expand all and Collapse all and docks the right rail at desktop (1000px+) for iPad landscape', () => {
    const origW = window.innerWidth;
    const origH = window.innerHeight;
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1133 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 744 });
    window.localStorage.removeItem('theranet.assessment.railOpen');

    try {
      mockPayload = emptyPayloadV14();
      render(<AssessmentEditorPage />);

      // On iPad Mini landscape (1133x744), rail opens by default and docks at `desktop:` (1000px+)
      const aside = document.querySelector('aside[aria-label="Body chart and visit snapshot"]');
      expect(aside).not.toBeNull();
      expect(aside?.className).toContain('desktop:flex');
      expect(aside?.className).not.toContain('xl:flex');

      const drawer = document.querySelector('div[role="dialog"][aria-label="Body chart and visit snapshot"]');
      expect(drawer?.className).toContain('desktop:hidden');

      // Expand all opens all 7 sections simultaneously
      fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
      expect(screen.getAllByRole('button', { name: 'Done' })).toHaveLength(7);
      expect(screen.queryByRole('button', { name: 'Expand all' })).toBeNull();

      // Folding one section while multiple are open only folds that section
      const hxSec = document.getElementById('sec-history')!;
      fireEvent.click(within(hxSec).getByRole('button', { name: 'Done' }));
      expect(within(hxSec).getByRole('button', { name: 'Edit' })).toBeTruthy();
      expect(screen.getAllByRole('button', { name: 'Done' })).toHaveLength(6);

      // Collapse all folds every section
      fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
      expect(screen.queryAllByRole('button', { name: 'Done' })).toHaveLength(0);
      expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(7);
      expect(screen.queryByRole('button', { name: 'Collapse all' })).toBeNull();
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: origW });
      Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: origH });
    }
  });
});
