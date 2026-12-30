// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ConsultationNote, Patient, Therapist, Visit } from '@/domain/types';
import type { OutboxEntry } from '@/lib/db';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { emptySessionPayload } from '@/domain/sessionNote';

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
const treatmentListMock = vi.fn();
const saveSessionNoteMock = vi.fn();
const reopenMock = vi.fn();
const putEnrollmentMock = vi.fn();
const onSavedMock = vi.fn();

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
    treatmentCatalog: { list: (...args: unknown[]) => treatmentListMock(...args) },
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
    reopen: (...args: unknown[]) => reopenMock(...args),
  },
}));

import { useSessionNoteEditor, type SessionNoteEditor } from './useSessionNoteEditor';

let lastEditor: SessionNoteEditor | null = null;

function Harness({ visitId = null, noteId }: { visitId?: string | null; noteId?: string }) {
  const editor = useSessionNoteEditor({
    patientId: 'p1',
    visitId,
    noteId,
    onSaved: (...args) => onSavedMock(...args),
  });
  lastEditor = editor;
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
    treatmentListMock.mockReset();
    treatmentListMock.mockResolvedValue([
      { id: 't1', name: 'Exercise Therapy' },
      { id: 't2', name: 'mfr' },
    ]);
    saveSessionNoteMock.mockReset();
    saveSessionNoteMock.mockResolvedValue({ id: 'sn-1' });
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  const oldSession = () =>
    ({
      id: 'old', patientId: 'p1', enrollmentId: 'enr-1', status: 'completed', noteMode: 'session', nrsScore: 6,
      updatedAt: '2020-01-01T10:00:00Z',
      assessmentPayload: { subjective: { painNrs: 6, oneLiner: '' }, nextVisitMemo: 'step-downs' },
    }) as unknown as ConsultationNote;

  it('shows the last session without any assessment', async () => {
    mockNotes = [oldSession()];
    render(<Harness />);
    await waitFor(() => expect(lastEditor!.followUp.lastSession).toMatchObject({ painNrs: 6, nextVisitMemo: 'step-downs' }));
    expect(lastEditor!.picture).toBeNull();
    expect(lastEditor!.assessmentMissing).toEqual({ started: false });
  });

  it('starts a new note with the last session’s problems, still untouched, and counts visits without notes', async () => {
    mockIsAdmin = true;
    mockTherapists = [{ id: 'th-1', name: 'A' } as Therapist];
    mockVisit = { id: 'v3', visitDate: '2026-12-10', therapistId: 'th-1', treatmentIds: [] } as unknown as Visit;
    mockPatientVisits = [
      { id: 'v1', visitDate: '2026-12-01' },
      { id: 'v2', visitDate: '2026-12-05' },
      { id: 'v3', visitDate: '2026-12-10' },
    ] as unknown as Visit[];
    const payload = {
      version: '1.1',
      kind: 'session',
      enrollmentId: 'enr-1',
      problems: [{ key: 'knee:Right', label: 'Right knee', painNrs: 7 }],
      subjective: { painNrs: 7, oneLiner: '' },
    };
    mockNotes = [
      {
        id: 'n1',
        patientId: 'p1',
        visitId: 'v1',
        enrollmentId: 'enr-1',
        noteMode: 'session',
        status: 'completed',
        nrsScore: 7,
        updatedAt: '2026-12-01T10:00:00Z',
        assessmentPayload: payload,
      } as unknown as ConsultationNote,
    ];
    render(<Harness visitId="v3" />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    expect(lastEditor!.payload.problems).toEqual([{ key: 'knee:Right', label: 'Right knee' }]);
    await waitFor(() => expect(lastEditor!.sinceLastNote).toMatchObject({ noteOn: '2026-12-01', visits: 1, daysAgo: 5 }));
    expect(lastEditor!.problems[0].pain).toEqual([{ date: '2026-12-01', value: 7 }]);
    expect(screen.getByTestId('save-indicator').textContent).toBe('saved');
    expect(saveSessionNoteMock).not.toHaveBeenCalled();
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

  it("starts a new note with the visit's treatments only, not dirty, and saves them", async () => {
    mockVisit = { id: 'v1', therapistId: 'th-1', treatmentIds: ['t1', 't2', 'gone'] } as Visit;
    render(<Harness visitId="v1" />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    await waitFor(() => expect(screen.getByTestId('therapist-id').textContent).toBe('th-1'));
    expect(lastEditor!.payload.intervention.treatments).toEqual(['Exercise Therapy', 'MFR']);
    await waitFor(() => expect(lastEditor!.visitTreatments).toEqual(['Exercise Therapy', 'MFR']));
    expect(lastEditor!.payload.sinceLast ?? null).toBeNull();
    expect(lastEditor!.payload.safety ?? null).toBeNull();
    expect(screen.getByTestId('save-indicator').textContent).toBe('saved');
    fireEvent.click(screen.getByRole('button', { name: 'Save now' }));
    await waitFor(() => expect(saveSessionNoteMock).toHaveBeenCalledTimes(1));
    expect(JSON.stringify(saveSessionNoteMock.mock.calls[0])).toContain('Exercise Therapy');
  });

  it('keeps what an existing draft recorded', async () => {
    mockVisit = { id: 'v1', therapistId: 'th-1', treatmentIds: ['t1'] } as Visit;
    mockOpenDraft = completedSession('d1', 'v1', '2026-11-29T09:00:00Z', { intervention: { treatments: ['TENS'] } });
    mockOpenDraft = { ...mockOpenDraft, status: 'draft' };
    render(<Harness visitId="v1" />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    expect(lastEditor!.payload.intervention.treatments).toEqual(['TENS']);
  });

  it('opens blank when the treatments cannot be read', async () => {
    mockVisit = { id: 'v1', therapistId: 'th-1', treatmentIds: ['t1'] } as Visit;
    treatmentListMock.mockRejectedValue(new Error('db closed'));
    render(<Harness visitId="v1" />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    expect(lastEditor!.payload.intervention.treatments).toEqual([]);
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

  it('numbers the visit by the visits before it, even when none of them has a note', async () => {
    mockIsAdmin = true;
    mockVisit = { id: 'v3', therapistId: 'th-1', visitDate: '2026-11-10' } as Visit;
    mockPatientVisits = [
      { id: 'v1', visitDate: '2026-11-02' } as Visit,
      { id: 'v2', visitDate: '2026-11-05' } as Visit,
      { id: 'v3', visitDate: '2026-11-10' } as Visit,
      { id: 'v4', visitDate: '2026-11-25' } as Visit,
    ];
    mockNotes = [];
    render(<Harness visitId="v3" />);
    await waitFor(() => expect(screen.getByTestId('visit-number').textContent).toBe('3'));
  });

  it('only a progress review counts as the previous review, not a visit note (A1)', async () => {
    mockNotes = [
      completedSession('visit', null, '2026-11-20T09:00:00Z', { noteDepth: 'visit' }),
      completedSession('review', null, '2026-11-10T09:00:00Z', { noteDepth: 'progress', assessment: 'on_track', plan: 'continue' }),
    ];
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('previous-session').textContent).toBe('visit'));
    expect(screen.getByTestId('previous-review').textContent).toBe('review');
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

  describe('reopening a completed session note (Part 4)', () => {
    beforeEach(() => {
      reopenMock.mockReset();
      onSavedMock.mockReset();
      lastEditor = null;
    });

    function completedNote(overrides: Partial<ConsultationNote> = {}): ConsultationNote {
      return {
        id: 'sn-done',
        clinicId: 'c1',
        patientId: 'p1',
        therapistId: 'th-1',
        visitId: 'v1',
        enrollmentId: 'enr-1',
        authorizedSessionCount: null,
        notesText: 'Session summary',
        assessmentPayload: {
          version: '1.1',
          kind: 'session',
          noteDepth: 'visit',
          sinceLast: 'improved',
          subjective: { painNrs: 3, oneLiner: 'Less stiffness' },
          objective: 'Full ROM',
          intervention: { treatments: ['IFT'] },
          safety: { ok: true, flags: [] },
        },
        noteMode: 'session',
        nrsScore: 3,
        psfsMean: null,
        redFlagCount: 0,
        status: 'completed',
        reopenedAt: null,
        editedAfterCompletionAt: null,
        updatedAt: '2026-12-01T10:00:00Z',
        ...overrides,
      };
    }

    it('opens locked with canReopen=true for the author and admin, and false for a colleague', async () => {
      mockTherapists = [
        { id: 'th-1', name: 'Dr. Author' } as Therapist,
        { id: 'th-2', name: 'Dr. Colleague' } as Therapist,
      ];
      mockExistingNote = completedNote();

      // Author
      mockIsAdmin = false;
      mockMyTherapistId = 'th-1';
      const { unmount: unmountAuthor } = render(<Harness noteId="sn-done" />);
      await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
      expect(lastEditor!.readOnly).toBe(true);
      expect(lastEditor!.readOnlyReason).toBe('completed');
      expect(lastEditor!.reopened).toBe(false);
      expect(lastEditor!.canReopen).toBe(true);
      unmountAuthor();

      // Admin (not the author)
      mockIsAdmin = true;
      mockMyTherapistId = 'th-2';
      const { unmount: unmountAdmin } = render(<Harness noteId="sn-done" />);
      await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
      expect(lastEditor!.readOnly).toBe(true);
      expect(lastEditor!.canReopen).toBe(true);
      unmountAdmin();

      // Colleague (non-admin, not the author)
      mockIsAdmin = false;
      mockMyTherapistId = 'th-2';
      render(<Harness noteId="sn-done" />);
      await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
      expect(lastEditor!.readOnly).toBe(true);
      expect(lastEditor!.canReopen).toBe(false);
    });

    it('reopen makes the note editable, autosave and explicit save stay completed and keep reopenedAt, and finishEditing re-locks', async () => {
      mockIsAdmin = false;
      mockMyTherapistId = 'th-1';
      mockExistingNote = completedNote();
      reopenMock.mockResolvedValueOnce({
        ...mockExistingNote,
        reopenedAt: '2026-12-07T08:30:00.000Z',
        updatedAt: '2026-12-07T08:30:00.000Z',
      });

      render(<Harness noteId="sn-done" />);
      await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
      expect(lastEditor!.readOnly).toBe(true);

      await act(async () => {
        const ok = await lastEditor!.reopen();
        expect(ok).toBe(true);
      });

      expect(reopenMock).toHaveBeenCalledWith('sn-done', {
        isAdmin: false,
        therapistId: 'th-1',
      });
      expect(lastEditor!.status).toBe('completed');
      expect(lastEditor!.reopened).toBe(true);
      expect(lastEditor!.readOnly).toBe(false);
      expect(lastEditor!.readOnlyReason).toBeNull();
      expect(lastEditor!.canReopen).toBe(false);

      // Edit a field and save (even if a caller passed 'draft', persistDraft clamps to 'completed')
      saveSessionNoteMock.mockResolvedValueOnce({
        ...mockExistingNote,
        reopenedAt: '2026-12-07T08:30:00.000Z',
        editedAfterCompletionAt: '2026-12-07T08:31:00.000Z',
        updatedAt: '2026-12-07T08:31:00.000Z',
      });
      act(() => {
        lastEditor!.update('sinceLast', 'unchanged');
      });
      await act(async () => {
        await lastEditor!.save('draft');
      });

      expect(saveSessionNoteMock).toHaveBeenCalledTimes(1);
      const [metaArg, payloadArg, statusArg, optsArg] = saveSessionNoteMock.mock.calls[0];
      expect(statusArg).toBe('completed');
      expect(metaArg.reopenedAt).toBe('2026-12-07T08:30:00.000Z');
      expect(payloadArg.sinceLast).toBe('unchanged');
      expect(optsArg).toBeUndefined();
      // Mid-reopen save does not navigate away or trigger the completed banner
      expect(onSavedMock).not.toHaveBeenCalled();
      expect(lastEditor!.justCompleted).toBe(false);
      expect(lastEditor!.reopened).toBe(true);

      // flushDraft while reopened also stays completed
      saveSessionNoteMock.mockResolvedValueOnce({
        ...mockExistingNote,
        reopenedAt: '2026-12-07T08:30:00.000Z',
        editedAfterCompletionAt: '2026-12-07T08:32:00.000Z',
        updatedAt: '2026-12-07T08:32:00.000Z',
      });
      act(() => {
        lastEditor!.update('objective', 'ROM 125 deg');
      });
      await act(async () => {
        const flushed = await lastEditor!.flushDraft();
        expect(flushed).toBe(true);
      });
      expect(saveSessionNoteMock.mock.calls[1][2]).toBe('completed');
      expect(saveSessionNoteMock.mock.calls[1][0].reopenedAt).toBe('2026-12-07T08:30:00.000Z');

      // Finish editing clears reopenedAt, re-locks, and triggers justCompleted + onSaved('completed')
      saveSessionNoteMock.mockResolvedValueOnce({
        ...mockExistingNote,
        reopenedAt: null,
        editedAfterCompletionAt: '2026-12-07T08:33:00.000Z',
        updatedAt: '2026-12-07T08:33:00.000Z',
      });
      await act(async () => {
        const ok = await lastEditor!.finishEditing();
        expect(ok).toBe(true);
      });

      const finishCall = saveSessionNoteMock.mock.calls[2];
      expect(finishCall[2]).toBe('completed');
      expect(finishCall[3]).toEqual({ finishEditing: true });
      expect(lastEditor!.status).toBe('completed');
      expect(lastEditor!.reopened).toBe(false);
      expect(lastEditor!.readOnly).toBe(true);
      expect(lastEditor!.readOnlyReason).toBe('completed');
      expect(lastEditor!.justCompleted).toBe(true);
      expect(onSavedMock).toHaveBeenCalledWith('completed');
    });

    it('autosave timer while reopened persists with status completed and keeps reopenedAt', async () => {
      vi.useFakeTimers();
      try {
        mockIsAdmin = false;
        mockMyTherapistId = 'th-1';
        mockExistingNote = completedNote({ reopenedAt: '2026-12-07T08:30:00.000Z' });
        saveSessionNoteMock.mockResolvedValueOnce({
          ...mockExistingNote,
          reopenedAt: '2026-12-07T08:30:00.000Z',
          updatedAt: '2026-12-07T08:31:00.000Z',
        });

        render(<Harness noteId="sn-done" />);
        await act(async () => {
          await vi.advanceTimersByTimeAsync(100);
        });
        expect(screen.getByTestId('ready').textContent).toBe('true');
        expect(lastEditor!.reopened).toBe(true);
        expect(lastEditor!.readOnly).toBe(false);

        act(() => {
          lastEditor!.update('objective', 'Updated objective');
        });
        await act(async () => {
          await vi.advanceTimersByTimeAsync(2600);
        });

        expect(saveSessionNoteMock).toHaveBeenCalledTimes(1);
        expect(saveSessionNoteMock.mock.calls[0][2]).toBe('completed');
        expect(saveSessionNoteMock.mock.calls[0][0].reopenedAt).toBe('2026-12-07T08:30:00.000Z');
        expect(saveSessionNoteMock.mock.calls[0][3]).toBeUndefined();
      } finally {
        vi.useRealTimers();
      }
    });
  });
});

describe('its own episode, and copies from another device', () => {
  const assessmentPayload = (region: string, allergies = '') => {
    const p = emptyPayloadV14();
    p.chiefComplaint.anatomicalRegion = region as never;
    p.history.allergies = allergies;
    return p as unknown as Record<string, unknown>;
  };
  const row = (over: Partial<ConsultationNote>): ConsultationNote =>
    ({
      id: 'x', clinicId: 'c1', patientId: 'p1', therapistId: 'th-1', visitId: null, enrollmentId: 'enr-1', noteMode: 'initial',
      status: 'completed', updatedAt: '2026-11-01T10:00:00Z', nrsScore: null, assessmentPayload: assessmentPayload('Knee'), ...over,
    }) as ConsultationNote;
  const draft = (oneLiner: string, updatedAt = '2026-12-10T10:00:00Z') =>
    row({
      id: 's1', noteMode: 'session', status: 'draft', updatedAt,
      assessmentPayload: { ...emptySessionPayload('enr-1'), subjective: { ...emptySessionPayload('enr-1').subjective, oneLiner } } as unknown as Record<string, unknown>,
    });

  beforeEach(() => {
    mockIsAdmin = true;
    mockTherapists = twoTherapists;
    mockVisit = undefined;
    mockOpenDraft = undefined;
    mockOutboxEntries = [];
    mockPatientVisits = [];
    treatmentListMock.mockResolvedValue([]);
    saveSessionNoteMock.mockReset();
    saveSessionNoteMock.mockImplementation(async (n: Partial<ConsultationNote>, p: unknown, status: string) =>
      row({ ...n, assessmentPayload: p as Record<string, unknown>, status: status as 'draft', noteMode: 'session' }));
  });
  afterEach(cleanup);

  it('reads the latest assessment of the same episode, never a later one or another episode\'s, while safety follows the person (fix 31)', async () => {
    mockExistingNote = draft('hello');
    mockNotes = [
      mockExistingNote,
      row({ id: 'knee', updatedAt: '2026-11-01T10:00:00Z' }),
      row({ id: 'knee-later', updatedAt: '2026-12-20T10:00:00Z', assessmentPayload: assessmentPayload('Ankle / Foot') }),
      row({ id: 'shoulder', enrollmentId: 'enr-2', updatedAt: '2026-12-22T10:00:00Z', assessmentPayload: assessmentPayload('Shoulder', 'Penicillin') }),
    ];
    render(<Harness noteId="s1" />);
    await waitFor(() => expect(lastEditor!.latestAssessment?.chiefComplaint.anatomicalRegion).toBe('Knee'));
    expect(lastEditor!.safetyAssessment?.history.allergies).toBe('Penicillin');
  });

  it('never saves over a copy it has not seen; "Keep mine" does, once chosen (fix 32)', async () => {
    mockExistingNote = draft('first');
    mockNotes = [];
    render(<Harness noteId="s1" />);
    await waitFor(() => expect(lastEditor!.ready).toBe(true));
    // The other device's copy syncs in while words are typed here.
    mockExistingNote = draft('typed on the iPad', '2026-12-10T10:05:00Z');
    act(() => lastEditor!.update('subjective', { ...lastEditor!.payload.subjective, oneLiner: 'typed on the laptop' }));
    let ok = true;
    await act(async () => {
      ok = await lastEditor!.flushDraft();
    });
    expect(ok).toBe(false);
    expect(saveSessionNoteMock).not.toHaveBeenCalled();
    expect(lastEditor!.newerCopy?.updatedAt).toBe('2026-12-10T10:05:00Z');
    expect(lastEditor!.payload.subjective.oneLiner).toBe('typed on the laptop');
    act(() => lastEditor!.keepMine());
    expect(lastEditor!.newerCopy).toBeNull();
    await act(async () => {
      ok = await lastEditor!.flushDraft();
    });
    expect(ok).toBe(true);
    expect(saveSessionNoteMock.mock.calls[0][1].subjective.oneLiner).toBe('typed on the laptop');
  });

  it('this device\'s own save coming back from the server (new time, keys in another order) is not a newer copy', async () => {
    mockExistingNote = draft('first');
    mockNotes = [];
    render(<Harness noteId="s1" />);
    await waitFor(() => expect(lastEditor!.ready).toBe(true));
    act(() => lastEditor!.update('subjective', { ...lastEditor!.payload.subjective, oneLiner: 'second' }));
    await act(async () => void (await lastEditor!.save('draft')));
    const sent = saveSessionNoteMock.mock.calls[0][1] as Record<string, unknown>;
    mockExistingNote = {
      ...draft('x', '2026-12-10T11:00:00Z'),
      assessmentPayload: Object.fromEntries(Object.entries(JSON.parse(JSON.stringify(sent)) as Record<string, unknown>).reverse()),
    };
    act(() => lastEditor!.update('subjective', { ...lastEditor!.payload.subjective, oneLiner: 'third' }));
    let ok = false;
    await act(async () => {
      ok = await lastEditor!.flushDraft();
    });
    expect(ok).toBe(true);
    expect(lastEditor!.newerCopy).toBeNull();
  });
});
