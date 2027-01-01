// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ConsultationNote } from '@/domain/types';
import { emptySessionPayload } from '@/domain/sessionNote';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { PatientNotesTab } from './PatientNotesTab';
import { PatientViewTabs } from './PatientViewTabs';

// A date of another year is shown with its year, so these run on a day of the year their notes are from.
beforeAll(() => void vi.useFakeTimers({ now: new Date('2026-12-30T06:00:00Z'), toFake: ['Date'] }));
afterAll(() => void vi.useRealTimers());

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return {
    ...actual,
    Link: ({ children, to, search, params, className }: { children: React.ReactNode; to?: string; search?: unknown; params?: Record<string, string>; className?: string }) => (
      <a href={to ?? '#'} className={className} data-search={JSON.stringify(search)} data-params={JSON.stringify(params)}>
        {children}
      </a>
    ),
  };
});

afterEach(cleanup);

function note(id: string, over: Partial<ConsultationNote> = {}): ConsultationNote {
  return {
    id, clinicId: 'c', patientId: 'p1', therapistId: 'th-1', visitId: null, enrollmentId: 'e', authorizedSessionCount: null,
    notesText: null, assessmentPayload: null, noteMode: 'initial', nrsScore: null, psfsMean: null, redFlagCount: 0,
    status: 'completed', updatedAt: '2026-11-20T09:00:00Z', ...over,
  };
}
const assessmentPayload = () => {
  const p = emptyPayloadV14();
  p.impression = { workingDiagnosis: 'Patellofemoral pain' };
  return p as unknown as Record<string, unknown>;
};
const sessionPayload = () => {
  const s = emptySessionPayload('e');
  s.subjective = { painNrs: null, oneLiner: 'Step-downs easier' };
  return s as unknown as Record<string, unknown>;
};

const notes = [
  note('a1', { updatedAt: '2026-11-01T09:00:00Z', assessmentPayload: assessmentPayload() }),
  note('s1', { noteMode: 'session', updatedAt: '2026-11-10T09:00:00Z', assessmentPayload: sessionPayload() }),
  note('s2', { noteMode: 'session', status: 'draft', updatedAt: '2026-11-15T09:00:00Z' }),
];

const base = {
  patientId: 'p1',
  notes,
  therapistName: () => 'Dr. Anita',
  needsNoteVisitIds: ['v1', 'v2'],
  canWriteNotes: true,
  noteAction: { kind: 'new' } as const,
  effectiveBack: '/patients' as const,
  sessionLogEnrollmentId: 'e',
};

describe('PatientNotesTab', () => {
  it('lists every note newest first with type, summary (or "No summary"), therapist and status', () => {
    render(<PatientNotesTab {...base} />);
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText('Session note')).toBeInTheDocument();
    expect(within(rows[0]).getByText('No summary')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Draft')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Step-downs easier')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Completed')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Assessment')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Patellofemoral pain')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Dr. Anita')).toBeInTheDocument();
    expect(rows[0].querySelector('a')).toHaveAttribute('data-params', JSON.stringify({ patientId: 'p1', noteId: 's2' }));
  });

  it('filters with counts on the chips', () => {
    render(<PatientNotesTab {...base} />);
    expect(screen.getByRole('button', { name: 'All (3)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Assessments (1)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Session notes (2)' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByText('Assessment')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Assessments (1)' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('"Add N missing notes" opens the batch page with the same visit ids, and is absent at zero', () => {
    const { rerender } = render(<PatientNotesTab {...base} />);
    const link = screen.getByRole('link', { name: 'Add 2 missing notes' });
    expect(link).toHaveAttribute('href', '/patients/$patientId/notes/session-batch');
    expect(JSON.parse(link.getAttribute('data-search') ?? '{}')).toEqual({ visitIds: ['v1', 'v2'], from: '/patients' });
    rerender(<PatientNotesTab {...base} needsNoteVisitIds={[]} />);
    expect(screen.queryByRole('link', { name: /Write \d+ session note/ })).toBeNull();
  });

  it('repeats the header note action and shows the session log / insurer packet links', () => {
    render(<PatientNotesTab {...base} noteAction={{ kind: 'continue', noteId: 'd1' }} />);
    expect(screen.getByRole('link', { name: 'Continue draft' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View session log' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Insurer packet' })).toBeInTheDocument();
  });

  it('shows a Reopened chip next to Completed only while reopenedAt is set (both assessment and session rows)', () => {
    const mixed = [
      note('a-reopen', {
        updatedAt: '2026-12-07T09:00:00Z',
        assessmentPayload: assessmentPayload(),
        reopenedAt: '2026-12-07T09:00:00Z',
      }),
      note('s-reopen', {
        noteMode: 'session',
        updatedAt: '2026-12-06T09:00:00Z',
        assessmentPayload: sessionPayload(),
        reopenedAt: '2026-12-06T09:00:00Z',
      }),
      note('a-locked', {
        updatedAt: '2026-12-05T09:00:00Z',
        assessmentPayload: assessmentPayload(),
        reopenedAt: null,
      }),
      note('s-draft', {
        noteMode: 'session',
        status: 'draft',
        updatedAt: '2026-12-04T09:00:00Z',
      }),
    ];
    render(<PatientNotesTab {...base} notes={mixed} />);
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(4);
    expect(within(rows[0]).getByText('Completed')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Reopened')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Completed')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Reopened')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Completed')).toBeInTheDocument();
    expect(within(rows[2]).queryByText('Reopened')).toBeNull();
    expect(within(rows[3]).getByText('Draft')).toBeInTheDocument();
    expect(within(rows[3]).queryByText('Reopened')).toBeNull();
  });
});

describe('PatientViewTabs Notes tab', () => {
  const tabs = (p: Partial<React.ComponentProps<typeof PatientViewTabs>> = {}) =>
    render(<PatientViewTabs active="visits" visitCount={1} invoiceCount={0} onChange={() => {}} {...p} />);

  it('is hidden unless showNotes is set', () => {
    tabs();
    expect(screen.queryByRole('tab', { name: 'Notes' })).toBeNull();
  });

  it('shows the amber dot only when notesDot is set', () => {
    const { unmount } = tabs({ showNotes: true });
    expect(screen.getByRole('tab', { name: 'Notes' })).toBeInTheDocument();
    expect(screen.queryByTitle('Draft in progress')).toBeNull();
    unmount();
    tabs({ showNotes: true, notesDot: true });
    expect(screen.getByTitle('Draft in progress')).toBeInTheDocument();
  });
});

describe('PatientNotesTab: dates and older notes', () => {
  it('shows each note date in the clinic zone, not as the UTC date', () => {
    // 20:00 UTC on the 20th is already the 21st in Auckland.
    render(
      <PatientNotesTab
        {...base}
        timezone="Pacific/Auckland"
        notes={[note('x1', { updatedAt: '2026-11-20T20:00:00Z', assessmentPayload: assessmentPayload() })]}
      />
    );
    expect(screen.getByText('21/11')).toBeInTheDocument();
    expect(screen.queryByText('20/11')).toBeNull();
  });

  it('offers older missing notes on their own line, separate from the main button', () => {
    render(<PatientNotesTab {...base} needsNoteVisitIds={['v1']} olderNeedsNoteVisitIds={['o1', 'o2']} />);
    expect(JSON.parse(screen.getByRole('link', { name: 'Add the missing note' }).getAttribute('data-search') ?? '{}').visitIds).toEqual(['v1']);
    const older = screen.getByRole('link', { name: '2 older need a note' });
    expect(JSON.parse(older.getAttribute('data-search') ?? '{}').visitIds).toEqual(['o1', 'o2']);
  });
});

