// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ConsultationNote, Patient, Therapist, Visit } from '@/domain/types';
import type { OutboxEntry } from '@/lib/db';

let mockIsAdmin = true;
let mockMyTherapistId: string | undefined;
let mockIsUnlinkedTherapist = false;
let mockTherapists: Therapist[] = [];
let mockVisit: Visit | undefined;
let mockExistingNote: ConsultationNote | undefined;
let mockOpenDraft: ConsultationNote | undefined;
let mockOutboxEntries: OutboxEntry[] = [];
let mockNotes: ConsultationNote[] = [];
let mockPatientVisits: Visit[] = [];
const saveSessionNoteMock = vi.fn();
const putEnrollmentMock = vi.fn();

vi.mock('@tanstack/react-router', () => ({
  useBlocker: () => undefined,
}));

vi.mock('@/app/clinicContext', () => ({
  useClinic: () => ({ id: 'c1', name: 'Test Clinic', timezone: 'Asia/Kolkata' }),
}));

vi.mock('@/app/usePermissions', () => ({
  usePermissions: () => ({ canViewClinicalNotes: true }),
}));

vi.mock('@/app/useWorkspaceScope', () => ({
  useWorkspaceScope: () => ({
    isAdmin: mockIsAdmin,
    myTherapistId: mockMyTherapistId,
    isUnlinkedTherapist: mockIsUnlinkedTherapist,
  }),
}));

vi.mock('@/lib/unsavedWork', () => ({
  useUnsavedWorkProbe: () => undefined,
}));

vi.mock('@/lib/db', () => ({
  db: {
    outbox: {
      filter: (fn: (e: OutboxEntry) => boolean) => ({
        first: async () => mockOutboxEntries.find(fn),
        toArray: async () => mockOutboxEntries.filter(fn),
      }),
    },
  },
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
    patients: {
      get: async () =>
        ({ id: 'p1', clinicId: 'c1', name: 'Test Patient', mrno: '001' }) as unknown as Patient,
    },
    therapists: {
      list: async () => mockTherapists,
    },
    consultationNotes: {
      get: async () => mockExistingNote,
      getOpenDraft: async () => mockOpenDraft,
    },
    visits: {
      get: async () => mockVisit,
      list: async () => mockPatientVisits,
    },
    patientModuleEnrollments: {
      get: async (id: string) => ({
        id,
        clinicId: 'c1',
        patientId: 'p1',
        moduleKey: 'consultation_notes',
        status: 'active',
        careSetting: 'clinic',
        enrolledAt: '2026-11-01T00:00:00Z',
        updatedAt: '2026-11-01T00:00:00Z',
      }),
      put: (...args: unknown[]) => putEnrollmentMock(...args),
    },
  },
  consultationNoteService: {
    getOrCreateActiveEnrollment: async () => ({ id: 'enr-1' }),
    listByPatient: async () => mockNotes,
    saveSessionNote: (...args: unknown[]) => saveSessionNoteMock(...args),
  },
}));

import { useSessionNoteEditor } from './useSessionNoteEditor';

function Harness({ visitId = null, noteId }: { visitId?: string | null; noteId?: string }) {
  const editor = useSessionNoteEditor({
    patientId: 'p1',
    visitId,
    noteId,
    onSaved: () => {},
  });
  return (
    <div>
      <div data-testid="ready">{String(editor.ready)}</div>
      <div data-testid="therapist-id">{editor.therapistId}</div>
      <div data-testid="read-only">{String(editor.readOnly)}</div>
      <div data-testid="read-only-banner">{editor.readOnlyBanner ?? ''}</div>
      <div data-testid="editor-error">{editor.error ?? ''}</div>
      <button type="button" onClick={() => void editor.updateEnrollmentSettings({ careSetting: 'home' })}>
        Switch to home
      </button>
      <div data-testid="previous-session">{editor.previousSession?.note.id ?? ''}</div>
      <div data-testid="previous-review">{editor.previousReview?.note.id ?? ''}</div>
      <div data-testid="visit-number">{editor.visitNumber}</div>
      <button type="button" onClick={() => void editor.save('draft')}>
        Save now
      </button>
      <div data-testid="can-change-therapist">{String(editor.canChangeTherapist)}</div>
      <div data-testid="can-start-own">{String(editor.canStartOwnDraft)}</div>
      <div data-testid="save-indicator">{editor.saveIndicator}</div>
      <div data-testid="sync-error">{editor.syncError ?? ''}</div>
      <select
        aria-label="Attending therapist"
        disabled={!editor.canChangeTherapist}
        value={editor.therapistId}
        onChange={(e) => editor.setTherapistId(e.target.value)}
      >
        {(editor.therapists ?? []).map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      {editor.canStartOwnDraft && (
        <button type="button" onClick={() => void editor.startOwnDraft()}>
          Start my own session note
        </button>
      )}
    </div>
  );
}

const twoTherapists: Therapist[] = [
  { id: 'th-1', clinicId: 'c1', name: 'Dr First', active: true } as Therapist,
  { id: 'th-2', clinicId: 'c1', name: 'Dr Second', active: true } as Therapist,
];

describe('useSessionNoteEditor authorship & self-lockout protection', () => {
  beforeEach(() => {
    mockIsAdmin = true;
    mockTherapists = twoTherapists;
    mockMyTherapistId = undefined;
    mockIsUnlinkedTherapist = false;
    mockVisit = undefined;
    mockExistingNote = undefined;
    mockOpenDraft = undefined;
    mockOutboxEntries = [];
    mockNotes = [];
    mockPatientVisits = [];
    saveSessionNoteMock.mockReset();
    saveSessionNoteMock.mockResolvedValue({ id: 'sn-1' });
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('non-admin new session note uses myTherapistId even when linked visit belongs to a colleague', async () => {
    mockIsAdmin = false;
    mockMyTherapistId = 'th-2';
    mockVisit = { id: 'v1', therapistId: 'th-1' } as Visit;
    render(<Harness visitId="v1" />);

    expect(await screen.findByText('th-2')).toBeInTheDocument();
    expect(screen.getByTestId('can-change-therapist').textContent).toBe('false');
    expect(screen.getByLabelText('Attending therapist')).toBeDisabled();
  });

  it('non-admin landing on a colleague open session draft sees read-only banner + "Start my own session note" (A1)', async () => {
    mockIsAdmin = false;
    mockMyTherapistId = 'th-2';
    mockOpenDraft = {
      id: 'sn-colleague',
      clinicId: 'c1',
      patientId: 'p1',
      therapistId: 'th-1',
      enrollmentId: 'enr-1',
      noteMode: 'session',
      status: 'draft',
      updatedAt: '2026-11-29T09:00:00Z',
    } as ConsultationNote;

    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));

    expect(screen.getByTestId('read-only').textContent).toBe('true');
    expect(screen.getByTestId('read-only-banner').textContent).toBe(
      'Written by Dr First — only they or an admin can edit'
    );
    expect(screen.getByTestId('can-start-own').textContent).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Start my own session note' }));
    await waitFor(() => expect(screen.getByTestId('therapist-id').textContent).toBe('th-2'));
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    expect(screen.getByTestId('read-only').textContent).toBe('false');
  });

  it('admin changing therapist dropdown autosaves and failed outbox entry sets saveIndicator="failed"', async () => {
    vi.useFakeTimers();
    mockIsAdmin = true;
    mockMyTherapistId = 'th-1';
    mockExistingNote = {
      id: 'sn-1',
      clinicId: 'c1',
      patientId: 'p1',
      therapistId: 'th-1',
      enrollmentId: 'enr-1',
      noteMode: 'session',
      status: 'draft',
      updatedAt: '2026-11-29T09:00:00Z',
    } as ConsultationNote;
    mockOutboxEntries = [
      {
        seq: 10,
        table: 'consultation_notes',
        rowId: 'sn-1',
        op: 'upsert',
        ts: 1,
        error: 'permission denied',
        errorCode: '42501',
      } as OutboxEntry,
    ];

    render(<Harness noteId="sn-1" />);
    await act(async () => {
      await vi.runAllTimersAsync();
    });

    expect(screen.getByTestId('save-indicator').textContent).toBe('failed');
    expect(screen.getByTestId('sync-error').textContent).toBe(
      'This note belongs to Dr First. Only they or an admin can save changes.'
    );

    fireEvent.change(screen.getByLabelText('Attending therapist'), { target: { value: 'th-2' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2600);
    });
    expect(saveSessionNoteMock).toHaveBeenCalledTimes(1);
    expect(saveSessionNoteMock.mock.calls[0][0]).toMatchObject({ therapistId: 'th-2' });
  });

  it('surfaces an explicit error when saving episode settings fails', async () => {
    mockIsAdmin = true;
    mockMyTherapistId = 'th-1';
    putEnrollmentMock.mockRejectedValueOnce(new Error('disk full'));

    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));

    fireEvent.click(screen.getByRole('button', { name: 'Switch to home' }));
    await waitFor(() =>
      expect(screen.getByTestId('editor-error').textContent).toMatch(/Could not save episode settings/i)
    );
  });

  const completedSession = (id: string, visitId: string | null, updatedAt: string, over: Record<string, unknown> = {}) =>
    ({
      id,
      clinicId: 'c1',
      patientId: 'p1',
      therapistId: 'th-1',
      visitId,
      enrollmentId: 'enr-1',
      noteMode: 'session',
      status: 'completed',
      updatedAt,
      assessmentPayload: {
        version: '1.1',
        kind: 'session',
        noteDepth: 'visit',
        subjective: { painNrs: 3, oneLiner: '' },
        intervention: { treatments: ['IFT'] },
        ...over,
      },
    }) as unknown as ConsultationNote;

  it('a retrospective note reads the session BEFORE its own visit date as "last", not a later one, and numbers by clinical date (A4)', async () => {
    mockIsAdmin = true;
    mockVisit = { id: 'v-old', therapistId: 'th-1', visitDate: '2026-11-10' } as Visit;
    mockPatientVisits = [
      { id: 'v-early', visitDate: '2026-11-05' } as Visit,
      { id: 'v-old', visitDate: '2026-11-10' } as Visit,
      { id: 'v-late', visitDate: '2026-11-25' } as Visit,
    ];
    mockNotes = [
      completedSession('early', 'v-early', '2026-12-01T09:00:00Z'), // edited last, but clinically first
      completedSession('late', 'v-late', '2026-11-25T09:00:00Z'),
      { ...completedSession('other-episode', null, '2026-11-08T09:00:00Z'), enrollmentId: 'enr-other' } as ConsultationNote,
    ];
    render(<Harness visitId="v-old" />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    await waitFor(() => expect(screen.getByTestId('previous-session').textContent).toBe('early'));
    expect(screen.getByTestId('visit-number').textContent).toBe('2');
  });

  it('only a v1.1 review counts as the previous review, not a legacy v1.0 session (A1)', async () => {
    mockNotes = [
      completedSession('legacy', null, '2026-11-20T09:00:00Z', { version: '1.0', noteDepth: undefined, assessment: 'improving', plan: 'continue' }),
      completedSession('review', null, '2026-11-10T09:00:00Z', { noteDepth: 'progress', assessment: 'on_track', plan: 'continue' }),
    ];
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('previous-session').textContent).toBe('legacy'));
    expect(screen.getByTestId('previous-review').textContent).toBe('review');
  });

  it('stamps version 1.1 on save, even for an edited v1.0 draft (A13)', async () => {
    mockExistingNote = {
      ...completedSession('d1', null, '2026-11-29T09:00:00Z'),
      status: 'draft',
      assessmentPayload: {
        version: '1.0',
        kind: 'session',
        enrollmentId: 'enr-1',
        subjective: { painNrs: 4, oneLiner: '' },
        objective: '',
        intervention: { treatments: [] },
        assessment: 'improving',
        plan: 'continue',
      },
    } as ConsultationNote;
    render(<Harness noteId="d1" />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    fireEvent.click(screen.getByRole('button', { name: 'Save now' }));
    await waitFor(() => expect(saveSessionNoteMock).toHaveBeenCalled());
    expect(saveSessionNoteMock.mock.calls[0][1]).toMatchObject({ version: '1.1', noteDepth: 'progress', assessment: 'improving' });
  });

  it('a failed push of the episode (patient_module_enrollments) shows the Not synced state (A15)', async () => {
    mockOutboxEntries = [
      {
        seq: 11,
        table: 'patient_module_enrollments',
        rowId: 'enr-1',
        op: 'upsert',
        ts: 1,
        error: 'column care_setting does not exist',
        errorCode: 'PGRST204',
      } as OutboxEntry,
    ];
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('save-indicator').textContent).toBe('failed'));
    expect(screen.getByTestId('sync-error').textContent).not.toBe('');
  });
});
