// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';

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

  it('shows empty, started, and done ✓ pill states based on content and fold state', () => {
    mockPayload = emptyPayloadV14();
    mockPayload.chiefComplaint.anatomicalRegion = 'Knee';
    mockPayload.chiefComplaint.side = 'Right';
    mockPayload.history.medicalConditions = ['Hypertension'];

    render(<AssessmentEditorPage />);

    const strip = screen.getByTestId('section-strip');
    // Chief complaint starts unfolded with content -> started
    const ccPill = within(strip).getByRole('button', { name: /Chief complaint/ });
    expect(ccPill.getAttribute('data-state')).toBe('started');

    // History starts folded with content -> done ✓
    const hxPill = within(strip).getByRole('button', { name: /History/ });
    expect(hxPill.getAttribute('data-state')).toBe('done');
    expect(hxPill.textContent).toContain('✓');

    // Safety has no content -> empty
    const safetyPill = within(strip).getByRole('button', { name: /Safety/ });
    expect(safetyPill.getAttribute('data-state')).toBe('empty');
  });
});
