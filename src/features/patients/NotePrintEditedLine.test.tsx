// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { editedAfterCompletionLine } from '@/domain/notePrintTitle';
import type { Clinic, ConsultationNote, Patient, Therapist } from '@/domain/types';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="#">{children}</a>,
  useParams: () => ({}),
  useSearch: () => ({}),
}));
vi.mock('@/app/clinicContext', () => ({
  useClinic: () => ({ id: 'c1', name: 'Test Clinic', timezone: 'America/New_York' }),
}));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ canPrintNotes: true }) }));
vi.mock('@/services', () => ({ repos: {} }));
vi.mock('@/lib/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db')>()),
}));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => undefined }));
vi.mock('@/lib/supabase', () => ({ publicLogoUrl: () => null, getSupabase: () => null }));

import { NoteContent } from './NotePrintPage';

const patient = { id: 'p1', clinicId: 'c1', name: 'Meera Iyer', mrno: '001' } as unknown as Patient;
const therapist = { id: 'th-1', clinicId: 'c1', name: 'Dr. Author', active: true } as Therapist;
const nyClinic = { id: 'c1', name: 'NY Clinic', timezone: 'America/New_York' } as unknown as Clinic;

afterEach(cleanup);

describe('editedAfterCompletionLine (Part 5)', () => {
  it('returns null when unset or invalid', () => {
    expect(editedAfterCompletionLine(null, 'America/New_York')).toBeNull();
    expect(editedAfterCompletionLine(undefined, 'America/New_York')).toBeNull();
    expect(editedAfterCompletionLine('', 'America/New_York')).toBeNull();
    expect(editedAfterCompletionLine('not-a-date', 'America/New_York')).toBeNull();
  });

  it('formats a stamp near midnight UTC in the clinic timezone (non-India zones)', () => {
    // 02:00 UTC on 9 Dec 2026 is 21:00 on 8 Dec 2026 in America/New_York (UTC-5)
    expect(editedAfterCompletionLine('2026-12-09T02:00:00Z', 'America/New_York')).toBe(
      'Edited after completion on 8 Dec 2026'
    );
    // 23:30 UTC on 9 Dec 2026 is 12:30 on 10 Dec 2026 in Pacific/Auckland (UTC+13)
    expect(editedAfterCompletionLine('2026-12-09T23:30:00Z', 'Pacific/Auckland')).toBe(
      'Edited after completion on 10 Dec 2026'
    );
  });
});

describe('NoteContent print line (Part 5)', () => {
  it('shows "Edited after completion on <clinic-zone date>" on a v1.4 assessment only when stamped', () => {
    const payload = emptyPayloadV14('enr-1', 'initial');
    payload.chiefComplaint.anatomicalRegion = 'Knee';
    const baseNote: ConsultationNote = {
      id: 'n-v14',
      clinicId: 'c1',
      patientId: 'p1',
      therapistId: 'th-1',
      visitId: null,
      enrollmentId: 'enr-1',
      authorizedSessionCount: null,
      notesText: null,
      assessmentPayload: payload as unknown as Record<string, unknown>,
      noteMode: 'initial',
      nrsScore: null,
      psfsMean: null,
      redFlagCount: 0,
      status: 'completed',
      reopenedAt: null,
      editedAfterCompletionAt: null,
      updatedAt: '2026-12-01T12:00:00Z',
    };

    const { rerender } = render(
      <NoteContent
        note={baseNote}
        patient={patient}
        therapist={therapist}
        clinic={nyClinic}
        logoUrl={null}
        partnerLogoUrl={null}
      />
    );
    expect(screen.queryByTestId('note-edited-after-completion')).toBeNull();

    rerender(
      <NoteContent
        note={{ ...baseNote, editedAfterCompletionAt: '2026-12-09T02:00:00Z' }}
        patient={patient}
        therapist={therapist}
        clinic={nyClinic}
        logoUrl={null}
        partnerLogoUrl={null}
      />
    );
    expect(screen.getByTestId('note-edited-after-completion')).toHaveTextContent(
      'Edited after completion on 8 Dec 2026'
    );
  });

  it('shows "Edited after completion on <clinic-zone date>" on a legacy note only when stamped', () => {
    const baseNote: ConsultationNote = {
      id: 'n-legacy',
      clinicId: 'c1',
      patientId: 'p1',
      therapistId: 'th-1',
      visitId: null,
      enrollmentId: 'enr-1',
      authorizedSessionCount: null,
      notesText: 'Legacy clinical note body',
      assessmentPayload: null,
      noteMode: 'initial',
      nrsScore: null,
      psfsMean: null,
      redFlagCount: 0,
      status: 'completed',
      reopenedAt: null,
      editedAfterCompletionAt: null,
      updatedAt: '2026-12-01T12:00:00Z',
    };

    const { rerender } = render(
      <NoteContent
        note={baseNote}
        patient={patient}
        therapist={therapist}
        clinic={nyClinic}
        logoUrl={null}
        partnerLogoUrl={null}
      />
    );
    expect(screen.queryByTestId('note-edited-after-completion')).toBeNull();

    rerender(
      <NoteContent
        note={{ ...baseNote, editedAfterCompletionAt: '2026-12-09T02:00:00Z' }}
        patient={patient}
        therapist={therapist}
        clinic={nyClinic}
        logoUrl={null}
        partnerLogoUrl={null}
      />
    );
    expect(screen.getByTestId('note-edited-after-completion')).toHaveTextContent(
      'Edited after completion on 8 Dec 2026'
    );
  });
});

describe('the printed date', () => {
  it('is the day of the assessment; a later save gets its own line', () => {
    const payload = { ...emptyPayloadV14('enr-1', 'initial'), clinicalDate: '2026-10-05' };
    const note = { id: 'n', clinicId: 'c1', patientId: 'p1', therapistId: 'th-1', visitId: null, noteMode: 'initial', status: 'completed', assessmentPayload: payload, updatedAt: '2026-12-20T15:00:00Z', editedAfterCompletionAt: null } as unknown as ConsultationNote;
    const show = (visitDate?: string) =>
      render(<NoteContent note={note} patient={patient} therapist={therapist} clinic={nyClinic} logoUrl={null} partnerLogoUrl={null} visitDate={visitDate} />);
    show();
    expect(screen.getByTestId('print-signature-block')).toHaveTextContent('Dated 5 Oct 2026');
    expect(screen.getByTestId('note-edited-after-completion')).toHaveTextContent('Last saved on 20 Dec 2026');
    cleanup();
    show('2026-10-03');
    expect(screen.getByTestId('print-signature-block')).toHaveTextContent('Dated 3 Oct 2026');
  });
});
