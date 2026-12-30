// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Appointment, ConsultationNote, Patient, Therapist, Visit } from '@/domain/types';
import type { OutboxEntry } from '@/lib/db';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';

let mockIsAdmin = true;
let mockMyTherapistId: string | undefined;
let mockIsUnlinkedTherapist = false;
let mockTherapists: Therapist[] = [];
let mockVisit: Visit | undefined;
let mockVisitList: Visit[] = [];
let mockPatientRow: Record<string, unknown> = {};
let mockExistingNote: ConsultationNote | undefined;
let mockOpenDraft: ConsultationNote | undefined;
let mockOutboxEntries: OutboxEntry[] = [];
let mockPatientNotes: ConsultationNote[] = [];
let mockAppointments: Appointment[] = [];
const saveAssessmentV14Mock = vi.fn();
const reopenMock = vi.fn();
const askConfirmMock = vi.fn(async (..._args: unknown[]) => true);
const onSavedMock = vi.fn();

vi.mock('@tanstack/react-router', () => ({
  useBlocker: () => undefined,
}));

vi.mock('@/app/clinicContext', () => ({
  useClinic: () => ({ id: 'c1', name: 'Test Clinic', timezone: 'Asia/Kolkata' }),
}));

vi.mock('@/app/usePermissions', () => ({
  usePermissions: () => ({ canViewClinicalNotes: true, canPrintNotes: true }),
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

vi.mock('@/lib/notify', () => ({
  askConfirm: (...args: unknown[]) => askConfirmMock(...args),
  notify: { info: vi.fn(), error: vi.fn() },
}));

vi.mock('@/lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/db')>();
  return {
    ...actual,
    db: {
      outbox: {
        filter: (fn: (e: OutboxEntry) => boolean) => ({
          first: async () => mockOutboxEntries.find(fn),
          toArray: async () => mockOutboxEntries.filter(fn),
        }),
      },
    },
  };
});

vi.mock('dexie-react-hooks', async () => {
  const React = await import('react');
  return {
    useLiveQuery: <T,>(querier: () => Promise<T> | T, deps: unknown[], initial?: unknown) => {
      const [val, setVal] = React.useState<T | undefined>(initial as T | undefined);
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
        ({ id: 'p1', clinicId: 'c1', name: 'Test Patient', mrno: '001', ...mockPatientRow }) as unknown as Patient,
    },
    therapists: {
      list: async () => mockTherapists,
    },
    consultationNotes: {
      get: async () => mockExistingNote,
      getOpenDraft: async () => mockOpenDraft,
      listByPatient: async () => mockPatientNotes,
      listByClinic: async () => [],
    },
    appointments: {
      listByClinic: async () => mockAppointments,
    },
    visits: {
      get: async () => mockVisit,
      list: async () => mockVisitList,
    },
  },
  consultationNoteService: {
    getOrCreateActiveEnrollment: async () => ({ id: 'enr-1' }),
    heavyModeFor: async () => 'initial',
    saveAssessmentV14: (...args: unknown[]) => saveAssessmentV14Mock(...args),
    reopen: (...args: unknown[]) => reopenMock(...args),
  },
}));

import { useAssessmentEditor } from './useAssessmentEditor';

let lastEditor: ReturnType<typeof useAssessmentEditor> | null = null;

function Harness({
  visitId = null,
  noteId,
  appointmentId = null,
  patientId = 'p1',
}: {
  visitId?: string | null;
  noteId?: string;
  appointmentId?: string | null;
  patientId?: string;
}) {
  const editor = useAssessmentEditor({
    patientId,
    noteId,
    visitId,
    appointmentId,
    onSaved: (s) => onSavedMock(s),
  });
  lastEditor = editor;
  return (
    <div>
      <div data-testid="not-found">{String(editor.notFound)}</div>
      <div data-testid="source-label">{editor.therapistSourceLabel}</div>
      <div data-testid="ready">{String(editor.ready)}</div>
      <div data-testid="therapist-id">{editor.therapistId}</div>
      <div data-testid="read-only">{String(editor.readOnly)}</div>
      <div data-testid="read-only-reason">{editor.readOnlyReason ?? ''}</div>
      <div data-testid="reopened">{String(editor.reopened)}</div>
      <div data-testid="can-reopen">{String(editor.canReopen)}</div>
      <div data-testid="read-only-banner">{editor.readOnlyBanner ?? ''}</div>
      <div data-testid="can-change-therapist">{String(editor.canChangeTherapist)}</div>
      <div data-testid="can-start-own">{String(editor.canStartOwnDraft)}</div>
      <div data-testid="save-indicator">{editor.saveIndicator}</div>
      <div data-testid="sync-error">{editor.syncError ?? ''}</div>
      <div data-testid="is-dirty">{String(editor.isDirty)}</div>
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
          Start my own assessment
        </button>
      )}
      <button type="button" onClick={() => void editor.save('draft')}>
        Save draft
      </button>
    </div>
  );
}

const twoTherapists: Therapist[] = [
  { id: 'th-1', clinicId: 'c1', name: 'Dr First', active: true } as Therapist,
  { id: 'th-2', clinicId: 'c1', name: 'Dr Second', active: true } as Therapist,
];

describe('useAssessmentEditor default therapist & self-lockout protection', () => {
  beforeEach(() => {
    mockIsAdmin = true;
    mockTherapists = twoTherapists;
    mockMyTherapistId = undefined;
    mockIsUnlinkedTherapist = false;
    mockVisit = undefined;
    // The patient's most recent visit: the admin's fallback attending therapist (th-1) when nothing else applies.
    mockVisitList = [{ id: 'v-last', therapistId: 'th-1', visitDate: '2026-11-01' } as Visit];
    mockPatientRow = {};
    mockExistingNote = undefined;
    mockOpenDraft = undefined;
    mockOutboxEntries = [];
    mockPatientNotes = [];
    mockAppointments = [];
    lastEditor = null;
    saveAssessmentV14Mock.mockReset();
    saveAssessmentV14Mock.mockResolvedValue({ id: 'n-saved', updatedAt: '2026-11-29T10:00:00Z' });
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('admin prefers myTherapistId when present in therapists list', async () => {
    mockIsAdmin = true;
    mockMyTherapistId = 'th-2';
    render(<Harness />);
    expect(await screen.findByText('th-2')).toBeInTheDocument();
    expect(screen.getByLabelText('Attending therapist')).not.toBeDisabled();
  });

  it("admin with no own profile and no visit link gets the patient's most recent visit therapist", async () => {
    mockIsAdmin = true;
    mockMyTherapistId = undefined;
    mockVisitList = [
      { id: 'v-old', therapistId: 'th-1', visitDate: '2026-10-01' } as Visit,
      { id: 'v-new', therapistId: 'th-2', visitDate: '2026-11-20' } as Visit,
    ];
    render(<Harness />);
    expect(await screen.findByText('th-2')).toBeInTheDocument();
  });

  it('admin with nothing to go on is NOT given the first therapist: nobody is chosen and saving asks for one', async () => {
    mockIsAdmin = true;
    mockMyTherapistId = undefined;
    mockVisitList = [];
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    expect(screen.getByTestId('therapist-id').textContent).toBe('');
    fireEvent.click(screen.getByText('Save draft'));
    await new Promise((r) => setTimeout(r, 50));
    expect(saveAssessmentV14Mock).not.toHaveBeenCalled();
  });

  it('admin keeps the linked visit therapist when a linked visit exists', async () => {
    mockIsAdmin = true;
    mockMyTherapistId = 'th-2';
    mockVisit = { id: 'v1', therapistId: 'th-1' } as Visit;
    render(<Harness visitId="v1" />);
    expect(await screen.findByText('th-1')).toBeInTheDocument();
  });

  it('non-admin new assessment uses myTherapistId even when linked visit is a colleague and disables dropdown', async () => {
    mockIsAdmin = false;
    mockMyTherapistId = 'th-2';
    mockVisit = { id: 'v1', therapistId: 'th-1' } as Visit;
    render(<Harness visitId="v1" />);

    expect(await screen.findByText('th-2')).toBeInTheDocument();
    expect(screen.getByTestId('can-change-therapist').textContent).toBe('false');
    expect(screen.getByLabelText('Attending therapist')).toBeDisabled();
  });

  it('non-admin opening a colleague draft is read-only with banner and never saves (A2)', async () => {
    mockIsAdmin = false;
    mockMyTherapistId = 'th-2';
    mockExistingNote = {
      id: 'n-colleague',
      clinicId: 'c1',
      patientId: 'p1',
      therapistId: 'th-1',
      enrollmentId: 'enr-1',
      noteMode: 'initial',
      status: 'draft',
      updatedAt: '2026-11-29T09:00:00Z',
    } as ConsultationNote;

    render(<Harness noteId="n-colleague" />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));

    expect(screen.getByTestId('read-only').textContent).toBe('true');
    expect(screen.getByTestId('read-only-reason').textContent).toBe('colleague');
    expect(screen.getByTestId('read-only-banner').textContent).toBe(
      'Written by Dr First — only they or an admin can edit'
    );
    expect(screen.getByTestId('is-dirty').textContent).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(saveAssessmentV14Mock).not.toHaveBeenCalled();
  });

  it('non-admin on /notes/new with a colleague open draft sees read-only banner + "Start my own assessment" (A1)', async () => {
    mockIsAdmin = false;
    mockMyTherapistId = 'th-2';
    mockOpenDraft = {
      id: 'n-colleague',
      clinicId: 'c1',
      patientId: 'p1',
      therapistId: 'th-1',
      enrollmentId: 'enr-1',
      noteMode: 'initial',
      status: 'draft',
      updatedAt: '2026-11-29T09:00:00Z',
    } as ConsultationNote;

    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));

    expect(screen.getByTestId('read-only').textContent).toBe('true');
    expect(screen.getByTestId('can-start-own').textContent).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Start my own assessment' }));
    await waitFor(() => expect(screen.getByTestId('therapist-id').textContent).toBe('th-2'));
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    expect(screen.getByTestId('read-only').textContent).toBe('false');
  });

  it('unlinked therapist is read-only with setup banner', async () => {
    mockIsAdmin = false;
    mockMyTherapistId = undefined;
    mockIsUnlinkedTherapist = true;
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));

    expect(screen.getByTestId('read-only').textContent).toBe('true');
    expect(screen.getByTestId('read-only-reason').textContent).toBe('unlinked');
    expect(screen.getByTestId('read-only-banner').textContent).toBe(
      "Your login isn't linked to a therapist profile — ask an admin to link it"
    );
  });

  it('admin changing the therapist dropdown marks dirty and autosaves', async () => {
    vi.useFakeTimers();
    mockIsAdmin = true;
    mockMyTherapistId = 'th-1';
    render(<Harness />);
    await act(async () => {
      await vi.runAllTimersAsync();
    });
    expect(screen.getByTestId('therapist-id').textContent).toBe('th-1');
    expect(screen.getByTestId('is-dirty').textContent).toBe('false');

    fireEvent.change(screen.getByLabelText('Attending therapist'), { target: { value: 'th-2' } });
    expect(screen.getByTestId('is-dirty').textContent).toBe('true');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2600);
    });
    expect(saveAssessmentV14Mock).toHaveBeenCalledTimes(1);
    expect(saveAssessmentV14Mock.mock.calls[0][0]).toMatchObject({ therapistId: 'th-2' });
  });

  it('failed outbox entry for this note shows saveIndicator="failed" with 42501 plain reason; pending entry without error stays saved', async () => {
    mockIsAdmin = true;
    mockExistingNote = {
      id: 'n-1',
      clinicId: 'c1',
      patientId: 'p1',
      therapistId: 'th-1',
      enrollmentId: 'enr-1',
      noteMode: 'initial',
      status: 'draft',
      updatedAt: '2026-11-29T09:00:00Z',
    } as ConsultationNote;

    // 1. Pending entry without error -> NOT a failure
    mockOutboxEntries = [
      { seq: 1, table: 'consultation_notes', rowId: 'n-1', op: 'upsert', ts: 1 } as OutboxEntry,
    ];
    const { unmount } = render(<Harness noteId="n-1" />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    expect(screen.getByTestId('save-indicator').textContent).toBe('saved');
    unmount();

    // 2. Failed entry with 42501 -> saveIndicator = 'failed' and plain owner message
    mockOutboxEntries = [
      {
        seq: 2,
        table: 'consultation_notes',
        rowId: 'n-1',
        op: 'upsert',
        ts: 2,
        error: 'new row violates row-level security policy',
        errorCode: '42501',
      } as OutboxEntry,
    ];
    render(<Harness noteId="n-1" />);
    await waitFor(() => expect(screen.getByTestId('save-indicator').textContent).toBe('failed'));
    expect(screen.getByTestId('sync-error').textContent).toBe(
      'This note belongs to Dr First. Only they or an admin can save changes.'
    );
  });
});

const draftNote = (over: Partial<ConsultationNote> = {}): ConsultationNote =>
  ({
    id: 'n-x',
    clinicId: 'c1',
    patientId: 'p1',
    therapistId: 'th-1',
    enrollmentId: 'enr-1',
    noteMode: 'initial',
    status: 'draft',
    updatedAt: '2026-11-29T09:00:00Z',
    ...over,
  }) as ConsultationNote;

function typeProblem(text: string) {
  act(() => {
    lastEditor!.updatePayload((p) => ({ ...p, chiefComplaint: { ...p.chiefComplaint, presentingProblem: text } }));
  });
}

describe('useAssessmentEditor review fixes', () => {
  beforeEach(() => {
    mockIsAdmin = true;
    mockTherapists = twoTherapists;
    mockMyTherapistId = 'th-1';
    mockIsUnlinkedTherapist = false;
    mockVisit = undefined;
    mockVisitList = [];
    mockExistingNote = undefined;
    mockOpenDraft = undefined;
    mockOutboxEntries = [];
    mockPatientNotes = [];
    mockAppointments = [];
    lastEditor = null;
    saveAssessmentV14Mock.mockReset();
    saveAssessmentV14Mock.mockImplementation(async (note: { id?: string }) => ({
      id: note.id ?? 'generated',
      updatedAt: '2026-11-29T10:00:00Z',
    }));
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('edits typed while a save is in flight are autosaved afterwards and the indicator is not "saved" meanwhile', async () => {
    vi.useFakeTimers();
    let resolveFirst!: (v: unknown) => void;
    saveAssessmentV14Mock.mockImplementationOnce(
      (note: { id?: string }) =>
        new Promise((resolve) => {
          resolveFirst = () => resolve({ id: note.id ?? 'n-new', updatedAt: '2026-11-29T10:00:00Z' });
        })
    );
    render(<Harness />);
    await act(async () => {
      await vi.runAllTimersAsync();
    });
    typeProblem('first');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2600);
    });
    expect(saveAssessmentV14Mock).toHaveBeenCalledTimes(1);

    typeProblem('second');
    await act(async () => {
      resolveFirst(undefined);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByTestId('save-indicator').textContent).toBe('unsaved');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2600);
    });
    expect(saveAssessmentV14Mock).toHaveBeenCalledTimes(2);
    const second = saveAssessmentV14Mock.mock.calls[1][1] as { chiefComplaint: { presentingProblem?: string } };
    expect(second.chiefComplaint.presentingProblem).toBe('second');
    expect(screen.getByTestId('save-indicator').textContent).toBe('saved');
  });

  it('two overlapping saves of a new note use the same note id', async () => {
    let resolveFirst!: () => void;
    saveAssessmentV14Mock.mockImplementationOnce(
      (note: { id?: string }) =>
        new Promise((resolve) => {
          resolveFirst = () => resolve({ id: note.id, updatedAt: '2026-11-29T10:00:00Z' });
        })
    );
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    await waitFor(() => expect(screen.getByTestId('therapist-id').textContent).toBe('th-1'));
    let p1!: Promise<boolean>;
    let p2!: Promise<boolean>;
    await act(async () => {
      p1 = lastEditor!.save('draft', { stay: true });
      p2 = lastEditor!.save('draft', { stay: true });
      await Promise.resolve();
    });
    await waitFor(() => expect(saveAssessmentV14Mock).toHaveBeenCalledTimes(1));
    await act(async () => {
      resolveFirst();
      await Promise.all([p1, p2]);
    });
    expect(saveAssessmentV14Mock).toHaveBeenCalledTimes(2);
    const ids = saveAssessmentV14Mock.mock.calls.map((c) => (c[0] as { id?: string }).id);
    expect(ids[0]).toBeTruthy();
    expect(ids[1]).toBe(ids[0]);
  });

  it("an admin opening a colleague's arrived appointment (no visit yet) is attributed to the appointment's therapist", async () => {
    mockMyTherapistId = 'th-1';
    mockAppointments = [{ id: 'a1', therapistId: 'th-2', visitId: null } as unknown as Appointment];
    render(<Harness appointmentId="a1" />);
    await waitFor(() => expect(screen.getByTestId('therapist-id').textContent).toBe('th-2'), { timeout: 4000 });
    expect(screen.getByTestId('source-label').textContent).toBe('From the appointment');
  });

  it('a non-admin is still themselves when opening a colleague appointment', async () => {
    mockIsAdmin = false;
    mockMyTherapistId = 'th-1';
    mockAppointments = [{ id: 'a1', therapistId: 'th-2', visitId: null } as unknown as Appointment];
    render(<Harness appointmentId="a1" />);
    await waitFor(() => expect(screen.getByTestId('therapist-id').textContent).toBe('th-1'));
  });

  it('a note id that is not on this device is "not found" (never ready, never saved) once loading finishes', async () => {
    mockExistingNote = undefined;
    render(<Harness noteId="missing" />);
    expect(screen.getByTestId('not-found').textContent).toBe('false'); // still loading
    await waitFor(() => expect(screen.getByTestId('not-found').textContent).toBe('true'));
    expect(screen.getByTestId('ready').textContent).toBe('false');
    await act(async () => {
      expect(await lastEditor!.save('draft')).toBe(false);
    });
    expect(saveAssessmentV14Mock).not.toHaveBeenCalled();
  });

  it('a new note that has just taken its id is never "not found" while that id loads', async () => {
    const seen: string[] = [];
    const view = render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    mockExistingNote = draftNote({ id: 'n-saved' });
    const watch = new MutationObserver(() => seen.push(screen.getByTestId('not-found').textContent!));
    watch.observe(screen.getByTestId('not-found'), { characterData: true, childList: true, subtree: true });
    view.rerender(<Harness noteId="n-saved" />);
    seen.push(screen.getByTestId('not-found').textContent!);
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    watch.disconnect();
    expect(seen).not.toContain('true');
  });

  it('a draft with no treatment episode joins the current one when it is saved, and says so (part 1a, fix 18)', async () => {
    mockExistingNote = {
      id: 'n-none', patientId: 'p1', therapistId: 'th-1', enrollmentId: null, status: 'draft', noteMode: 'initial',
      updatedAt: '2026-11-01T10:00:00Z', assessmentPayload: emptyPayloadV14(),
    } as unknown as ConsultationNote;
    render(<Harness noteId="n-none" />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    expect(lastEditor!.episodeLinked).toBe(false);
    await act(async () => {
      await lastEditor!.save('draft');
    });
    expect(saveAssessmentV14Mock.mock.calls[0][0]).toMatchObject({ id: 'n-none', enrollmentId: 'enr-1' });
    expect(lastEditor!.episodeLinked).toBe(true);
  });

  it('a reopened completed assessment with no episode is saved without one (part 1a, fix 18)', async () => {
    mockExistingNote = {
      id: 'n-none', patientId: 'p1', therapistId: 'th-1', enrollmentId: null, status: 'completed', noteMode: 'initial',
      reopenedAt: '2026-11-02T10:00:00Z', updatedAt: '2026-11-01T10:00:00Z', assessmentPayload: emptyPayloadV14(),
    } as unknown as ConsultationNote;
    render(<Harness noteId="n-none" />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    await act(async () => {
      await lastEditor!.save('completed', { stay: true });
    });
    expect(saveAssessmentV14Mock.mock.calls[0][0]).toMatchObject({ id: 'n-none', enrollmentId: null });
    expect(lastEditor!.episodeLinked).toBe(false);
  });

  it("another patient's note under this patient's URL is treated as not found", async () => {
    mockExistingNote = draftNote({ id: 'n-other', patientId: 'p2' });
    render(<Harness noteId="n-other" />);
    await waitFor(() => expect(screen.getByTestId('not-found').textContent).toBe('true'));
    expect(screen.getByTestId('ready').textContent).toBe('false');
    expect(saveAssessmentV14Mock).not.toHaveBeenCalled();
  });

  it("a non-admin on /notes/new gets their OWN open draft even when a colleague's is newer", async () => {
    mockIsAdmin = false;
    mockMyTherapistId = 'th-2';
    const theirs = draftNote({ id: 'n-theirs', therapistId: 'th-1', updatedAt: '2026-11-29T12:00:00Z' });
    const mine = draftNote({ id: 'n-mine', therapistId: 'th-2', updatedAt: '2026-11-28T12:00:00Z' });
    mockPatientNotes = [theirs, mine];
    mockOpenDraft = theirs;
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    expect(lastEditor!.persistedNoteId).toBe('n-mine');
    expect(screen.getByTestId('read-only').textContent).toBe('false');
  });

  it('"Start my own assessment" reopens the viewer\'s existing open draft instead of creating a second', async () => {
    mockIsAdmin = false;
    mockMyTherapistId = 'th-2';
    const theirs = draftNote({ id: 'n-theirs', therapistId: 'th-1' });
    mockPatientNotes = [theirs];
    mockOpenDraft = theirs;
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('can-start-own').textContent).toBe('true'));
    mockPatientNotes = [theirs, draftNote({ id: 'n-mine', therapistId: 'th-2', updatedAt: '2026-11-20T00:00:00Z' })];
    fireEvent.click(screen.getByRole('button', { name: 'Start my own assessment' }));
    await waitFor(() => expect(lastEditor!.persistedNoteId).toBe('n-mine'));
    expect(screen.getByTestId('read-only').textContent).toBe('false');
    expect(saveAssessmentV14Mock).not.toHaveBeenCalled();
  });

  it('late-resolving therapist flags do not reload the open draft over typed text', async () => {
    mockIsAdmin = true;
    mockMyTherapistId = undefined;
    mockOpenDraft = draftNote({ id: 'n-draft', therapistId: 'th-1' });
    const { rerender } = render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    typeProblem('typed text');
    mockMyTherapistId = 'th-2';
    rerender(<Harness />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(lastEditor!.payload.chiefComplaint.presentingProblem).toBe('typed text');
  });

  it('opening a new assessment with carried history is not an unsaved change, and creates no draft', async () => {
    mockIsAdmin = true;
    mockMyTherapistId = undefined;
    mockVisitList = [{ id: 'v-old', visitDate: '2026-11-01', therapistId: 'th-1' }] as unknown as typeof mockVisitList;
    const p = emptyPayloadV14('enr-1', 'initial');
    p.history = { ...p.history, allergies: 'Latex' };
    mockPatientNotes = [
      draftNote({ id: 'n-old', status: 'completed', assessmentPayload: p as unknown as Record<string, unknown> }),
    ];
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    await waitFor(() => expect(lastEditor!.therapistId).not.toBe(''));
    expect(lastEditor!.payload.history.allergies).toBe('Latex');
    expect(lastEditor!.isDirty).toBe(false);
    expect(lastEditor!.saveIndicator).toBe('saved');
  });

  it('a check-up note completes without a complaint area', async () => {
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    act(() => {
      lastEditor!.updatePayload((prev) => ({ ...prev, checkup: true }));
    });
    await act(async () => {
      expect(await lastEditor!.save('completed')).toBe(true);
    });
    expect(saveAssessmentV14Mock.mock.calls.at(-1)![2]).toBe('completed');
  });

  it('battery episode notes only include notes before the open one (a later-dated note is not "last" or baseline)', async () => {
    const done = (id: string, date: string) =>
      ({
        id, patientId: 'p1', enrollmentId: 'enr-1', status: 'completed', noteMode: 'followup',
        updatedAt: `${date}T10:00:00Z`, assessmentPayload: { clinicalDate: date, objective: { tests: [] } },
      }) as unknown as ConsultationNote;
    mockPatientNotes = [done('n-old', '2020-01-01'), done('n-future', '2099-01-01')];
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    await waitFor(() => expect(lastEditor!.episodeBatteryNotes.map((e) => e.note.id)).toEqual(['n-old']));
  });

  it('an older draft asks red flags for every region; an older completed note keeps the rule it was completed with', async () => {
    const stored = { ...emptyPayloadV14(), screening: { redFlags: { 'cancer-weight': 'No' } } };
    const base = {
      id: 'n1', clinicId: 'c1', patientId: 'p1', therapistId: 'th-1', visitId: null, enrollmentId: 'enr-1', noteMode: 'initial',
      assessmentPayload: stored, updatedAt: '2026-06-01T00:00:00Z',
    };
    mockExistingNote = { ...base, status: 'draft' } as unknown as ConsultationNote;
    render(<Harness noteId="n1" />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    expect(lastEditor!.payload.screening).toEqual({ redFlags: { 'cancer-weight': 'No' }, redFlagScope: 'all' });
    expect(saveAssessmentV14Mock).not.toHaveBeenCalled();
    cleanup();
    mockExistingNote = { ...base, status: 'completed' } as unknown as ConsultationNote;
    render(<Harness noteId="n1" />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    expect(lastEditor!.payload.screening).toEqual({ redFlags: { 'cancer-weight': 'No' } });
  });

  it('a new assessment brings in a blood thinner from an earlier one, to confirm', async () => {
    mockPatientNotes = [{
      id: 'old', clinicId: 'c1', patientId: 'p1', therapistId: 'th-1', visitId: null, enrollmentId: 'enr-1', noteMode: 'initial', status: 'completed',
      assessmentPayload: { ...emptyPayloadV14(), screening: { bloodThinner: { yes: true, details: 'Warfarin' }, pregnancy: 'Yes' } }, updatedAt: '2026-03-12T06:00:00Z',
    } as unknown as ConsultationNote];
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    expect(lastEditor!.payload.screening).toMatchObject({ bloodThinner: { yes: true, details: 'Warfarin' }, unconfirmed: { bloodThinner: '2026-03-12' } });
    expect(lastEditor!.payload.screening.pregnancy).toBeUndefined();
    expect(lastEditor!.lastSafety.pregnancy).toEqual({ answer: 'Yes', on: '2026-03-12' });
  });

  it('completing stores the athlete profile as athleteSnapshot in the note', async () => {
    mockPatientRow = { athleteProfile: { sport: 'Football', level: 'state', legDominance: 'left' } };
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
    await waitFor(() => expect(lastEditor!.patient?.athleteProfile).toBeTruthy());
    act(() => {
      lastEditor!.updatePayload((prev) => ({
        ...prev,
        chiefComplaint: { ...prev.chiefComplaint, anatomicalRegion: 'Knee' },
      }));
    });
    await act(async () => {
      expect(await lastEditor!.save('completed')).toBe(true);
    });
    const saved = saveAssessmentV14Mock.mock.calls.at(-1)!;
    expect(saved[2]).toBe('completed');
    expect((saved[1] as { athleteSnapshot?: unknown }).athleteSnapshot).toEqual({ sport: 'Football', level: 'state', legDominance: 'left' });
  });

  describe('reopening a completed assessment (Part 3)', () => {
    beforeEach(() => {
      reopenMock.mockReset();
      askConfirmMock.mockReset().mockResolvedValue(true);
      onSavedMock.mockReset();
    });

    function completedNote(overrides: Partial<ConsultationNote> = {}): ConsultationNote {
      const payload = emptyPayloadV14('enr-1', 'initial');
      payload.chiefComplaint.anatomicalRegion = 'Knee';
      return {
        id: 'n-done',
        clinicId: 'c1',
        patientId: 'p1',
        therapistId: 'th-1',
        visitId: null,
        enrollmentId: 'enr-1',
        authorizedSessionCount: null,
        notesText: 'Right knee pain',
        assessmentPayload: payload as unknown as Record<string, unknown>,
        noteMode: 'initial',
        nrsScore: 4,
        psfsMean: null,
        redFlagCount: 0,
        status: 'completed',
        reopenedAt: null,
        editedAfterCompletionAt: null,
        updatedAt: '2026-06-10T10:00:00.000Z',
        ...overrides,
      };
    }

    it('opens locked with canReopen=true for author and admin, and canReopen=false for a colleague', async () => {
      // Author (non-admin)
      mockIsAdmin = false;
      mockMyTherapistId = 'th-1';
      mockExistingNote = completedNote({ therapistId: 'th-1' });
      render(<Harness noteId="n-done" />);
      await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
      expect(screen.getByTestId('read-only').textContent).toBe('true');
      expect(screen.getByTestId('read-only-reason').textContent).toBe('completed');
      expect(screen.getByTestId('can-reopen').textContent).toBe('true');
      expect(screen.getByTestId('reopened').textContent).toBe('false');
      cleanup();

      // Admin (different therapistId)
      mockIsAdmin = true;
      mockMyTherapistId = 'th-2';
      render(<Harness noteId="n-done" />);
      await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
      expect(screen.getByTestId('can-reopen').textContent).toBe('true');
      cleanup();

      // Colleague (non-admin, different therapistId)
      mockIsAdmin = false;
      mockMyTherapistId = 'th-2';
      render(<Harness noteId="n-done" />);
      await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));
      expect(screen.getByTestId('can-reopen').textContent).toBe('false');
      expect(screen.getByTestId('read-only').textContent).toBe('true');
    });

    it('reopen makes sections editable, autosaves with status completed + reopenedAt, and finishEditing checks red flags and locks again', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date('2026-06-15T10:00:00.000Z'));
      try {
        mockIsAdmin = false;
        mockMyTherapistId = 'th-1';
        const note = completedNote({ therapistId: 'th-1' });
        mockExistingNote = note;
        reopenMock.mockResolvedValue({
          ...note,
          reopenedAt: '2026-06-15T10:00:00.000Z',
          updatedAt: '2026-06-15T10:00:00.000Z',
        });
        saveAssessmentV14Mock.mockImplementation(
          async (n: Record<string, unknown>, _p: unknown, st: string, opts?: { finishEditing?: boolean }) => ({
            ...note,
            ...n,
            status: st,
            reopenedAt: opts?.finishEditing ? null : (n.reopenedAt ?? null),
            updatedAt: '2026-06-15T10:05:00.000Z',
          })
        );

        render(<Harness noteId="n-done" />);
        await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('true'));

        // Reopen
        await act(async () => {
          expect(await lastEditor!.reopen()).toBe(true);
        });
        expect(reopenMock).toHaveBeenCalledWith('n-done', { isAdmin: false, therapistId: 'th-1' });
        expect(screen.getByTestId('reopened').textContent).toBe('true');
        expect(screen.getByTestId('read-only').textContent).toBe('false');
        expect(screen.getByTestId('can-reopen').textContent).toBe('false');

        // Edit and wait for debounced autosave (2500ms) -> MUST save as 'completed' and preserve reopenedAt
        act(() => {
          lastEditor!.updatePayload((prev) => ({
            ...prev,
            chiefComplaint: { ...prev.chiefComplaint, presentingProblem: 'Updated knee history' },
            screening: { ...prev.screening, redFlags: { 'constant-night-pain': 'Yes' } },
          }));
        });
        await act(async () => {
          vi.advanceTimersByTime(2600);
          await Promise.resolve();
        });
        await waitFor(() => expect(saveAssessmentV14Mock).toHaveBeenCalledTimes(1));
        expect(saveAssessmentV14Mock.mock.calls[0][2]).toBe('completed');
        expect((saveAssessmentV14Mock.mock.calls[0][0] as { reopenedAt?: string | null }).reopenedAt).toBe(
          '2026-06-15T10:00:00.000Z'
        );
        expect(saveAssessmentV14Mock.mock.calls[0][3]).toBeUndefined();
        expect(onSavedMock).not.toHaveBeenCalled();

        // Finish editing with red flag -> asks confirmation; declining keeps it open
        askConfirmMock.mockResolvedValueOnce(false);
        await act(async () => {
          expect(await lastEditor!.finishEditing()).toBe(false);
        });
        expect(askConfirmMock).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId('reopened').textContent).toBe('true');

        // Confirming Finish editing saves with { finishEditing: true }, locks again, and calls onSaved('completed')
        askConfirmMock.mockResolvedValueOnce(true);
        await act(async () => {
          expect(await lastEditor!.finishEditing()).toBe(true);
        });
        expect(saveAssessmentV14Mock).toHaveBeenCalledTimes(2);
        expect(saveAssessmentV14Mock.mock.calls[1][2]).toBe('completed');
        expect(saveAssessmentV14Mock.mock.calls[1][3]).toEqual({ finishEditing: true });
        expect(screen.getByTestId('reopened').textContent).toBe('false');
        expect(screen.getByTestId('read-only').textContent).toBe('true');
        expect(screen.getByTestId('read-only-reason').textContent).toBe('completed');
        expect(onSavedMock).toHaveBeenCalledWith('completed');
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it('an October assessment opened later compares with what came before it, and keeps its date when edited', async () => {
    const make = (id: string, clinicalDate: string | undefined, updatedAt: string, over: Partial<ConsultationNote> = {}) =>
      ({
        id, clinicId: 'c1', patientId: 'p1', therapistId: 'th-1', visitId: null, enrollmentId: 'enr-1', noteMode: 'initial', status: 'completed',
        assessmentPayload: { ...emptyPayloadV14('enr-1', 'initial'), ...(clinicalDate ? { clinicalDate } : {}) }, updatedAt, ...over,
      }) as unknown as ConsultationNote;
    mockIsAdmin = true;
    mockTherapists = [{ id: 'th-1', clinicId: 'c1', name: 'A', active: true } as Therapist];
    const oct = make('oct', undefined, '2026-10-10T06:00:00Z');
    mockExistingNote = oct;
    mockPatientNotes = [make('dec', '2026-12-10', '2026-12-10T06:00:00Z'), oct, make('sep', '2026-09-01', '2026-12-20T06:00:00Z')];
    render(<Harness noteId="oct" />);
    await waitFor(() => expect(lastEditor?.ready).toBe(true));
    expect(lastEditor!.previousDate).toBe('2026-09-01');
    expect(lastEditor!.payload.clinicalDate).toBe('2026-10-10');
    expect(lastEditor!.fmVisitDate).toBe('2026-10-10');
    act(() => lastEditor!.setAssessmentDate!('2026-12-15'));
    await waitFor(() => expect(lastEditor!.previousDate).toBe('2026-12-10'));
    expect(lastEditor!.fmVisitDate).toBe('2026-12-15');
    act(() => lastEditor!.setAssessmentDate!('2999-01-01'));
    expect(lastEditor!.fmVisitDate).toBe('2026-12-15');
  });

  it('a new assessment is stamped with its visit\'s day', async () => {
    mockExistingNote = undefined;
    mockOpenDraft = undefined;
    mockPatientNotes = [];
    mockVisit = { id: 'v1', clinicId: 'c1', patientId: 'p1', visitDate: '2026-11-02', therapistId: 'th-1' } as unknown as Visit;
    render(<Harness visitId="v1" />);
    await waitFor(() => expect(lastEditor?.ready).toBe(true));
    expect(lastEditor!.payload.clinicalDate).toBe('2026-11-02');
    expect(lastEditor!.isEmpty).toBe(true);
    expect(lastEditor!.isDirty).toBe(false);
    expect(lastEditor!.canSetAssessmentDate).toBe(false);
  });
});

describe('a newer copy from another device (fix 32)', () => {
  it('is never overwritten: saving stops, what is typed stays, and it can be kept instead', async () => {
    const stored = (text: string, updatedAt: string) => {
      const p = emptyPayloadV14('enr-1', 'initial');
      p.chiefComplaint.presentingProblem = text;
      return {
        id: 'n1', clinicId: 'c1', patientId: 'p1', therapistId: 'th-1', visitId: null, enrollmentId: 'enr-1', noteMode: 'initial',
        status: 'draft', updatedAt, assessmentPayload: p as unknown as Record<string, unknown>,
      } as ConsultationNote;
    };
    mockIsAdmin = true;
    mockTherapists = twoTherapists;
    mockPatientNotes = [];
    mockOutboxEntries = [];
    saveAssessmentV14Mock.mockReset();
    saveAssessmentV14Mock.mockImplementation(async (n: Partial<ConsultationNote>) => ({ ...stored('', '2026-12-10T12:00:00Z'), ...n }));
    mockExistingNote = stored('first', '2026-12-10T10:00:00Z');
    render(<Harness noteId="n1" />);
    await waitFor(() => expect(lastEditor!.ready).toBe(true));
    mockExistingNote = stored('typed on the iPad', '2026-12-10T10:05:00Z');
    act(() => lastEditor!.updatePayload((p) => ({ ...p, chiefComplaint: { ...p.chiefComplaint, presentingProblem: 'typed here' } })));
    let ok = true;
    await act(async () => {
      ok = await lastEditor!.save('draft');
    });
    expect(ok).toBe(false);
    expect(saveAssessmentV14Mock).not.toHaveBeenCalled();
    expect(lastEditor!.newerCopy?.updatedAt).toBe('2026-12-10T10:05:00Z');
    expect(lastEditor!.payload.chiefComplaint.presentingProblem).toBe('typed here');
    act(() => lastEditor!.keepMine!());
    await act(async () => {
      ok = await lastEditor!.save('draft');
    });
    expect(ok).toBe(true);
    expect(saveAssessmentV14Mock.mock.calls[0][1].chiefComplaint.presentingProblem).toBe('typed here');
    cleanup();
  });
});
