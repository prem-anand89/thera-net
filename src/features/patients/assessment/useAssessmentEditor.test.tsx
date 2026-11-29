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
let mockVisitList: Visit[] = [];
let mockExistingNote: ConsultationNote | undefined;
let mockOpenDraft: ConsultationNote | undefined;
let mockOutboxEntries: OutboxEntry[] = [];
const saveAssessmentV14Mock = vi.fn();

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
      listByPatient: async () => [],
      listByClinic: async () => [],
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
  },
}));

import { useAssessmentEditor } from './useAssessmentEditor';

function Harness({ visitId = null, noteId }: { visitId?: string | null; noteId?: string }) {
  const editor = useAssessmentEditor({
    patientId: 'p1',
    noteId,
    visitId,
    appointmentId: null,
    onSaved: () => {},
  });
  return (
    <div>
      <div data-testid="ready">{String(editor.ready)}</div>
      <div data-testid="therapist-id">{editor.therapistId}</div>
      <div data-testid="read-only">{String(editor.readOnly)}</div>
      <div data-testid="read-only-reason">{editor.readOnlyReason ?? ''}</div>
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
    mockExistingNote = undefined;
    mockOpenDraft = undefined;
    mockOutboxEntries = [];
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
