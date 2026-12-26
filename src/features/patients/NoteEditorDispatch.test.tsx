// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PAYLOAD_VERSION_V14 } from '@/domain/assessment/payload';
import type { ConsultationNote } from '@/domain/types';

let mockParams: { patientId: string; noteId?: string } = { patientId: 'p1' };
let mockNoteById: ConsultationNote | undefined;
let mockCanView = true;
/** The child route in view: /new, /new-session or /$noteId. */
let mockChild = '/notes/new';

const getMock = vi.fn(async () => mockNoteById);

/** Like the real router: a new address is an outside-store update, which React renders before an ordinary state update. */
const routeListeners = new Set<() => void>();
function moveTo(child: string, params: typeof mockParams) {
  mockChild = child;
  mockParams = params;
  routeListeners.forEach((l) => l());
}

vi.mock('@tanstack/react-router', async () => {
  const { useSyncExternalStore } = await import('react');
  return {
  useParams: () => useSyncExternalStore((l) => { routeListeners.add(l); return () => routeListeners.delete(l); }, () => mockParams),
  useChildMatches: ({ select }: { select: (m: { routeId: string }[]) => unknown }) => select([{ routeId: `/note-editor/patients/$patientId${mockChild}` }]),
  };
});

vi.mock('@/app/usePermissions', () => ({
  usePermissions: () => ({ canViewClinicalNotes: mockCanView }),
}));

vi.mock('@/services', () => ({
  repos: {
    consultationNotes: {
      get: (...args: unknown[]) => getMock(...(args as [])),
    },
  },
}));

vi.mock('dexie-react-hooks', async () => {
  const React = await import('react');
  return {
    useLiveQuery: <T,>(querier: () => Promise<T>, deps: unknown[], defaultResult?: T) => {
      const [val, setVal] = React.useState<T | undefined>(defaultResult);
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

/** An editor with something half-typed in it, and a first save that takes the id "saved-1". */
const Stub = vi.hoisted(() => (testId: string) => ({ onNoteIdTaken }: { onNoteIdTaken?: (id: string) => void }) => (
  <div data-testid={testId}>
    <input aria-label="Half typed" defaultValue="" />
    <button type="button" onClick={() => onNoteIdTaken?.('saved-1')}>First save</button>
    <button
      type="button"
      onClick={() => setTimeout(() => {
        onNoteIdTaken?.('saved-1');
        moveTo('/notes/$noteId', { patientId: 'p1', noteId: 'saved-1' });
      })}
    >
      Autosave
    </button>
  </div>
));

vi.mock('./SessionNoteEditorPage', () => ({
  SessionNoteEditorPage: Stub('session-editor'),
}));

vi.mock('./assessment/AssessmentEditorPage', () => ({
  AssessmentEditorPage: Stub('v14-editor'),
}));

import { NoteEditorDispatch } from './NoteEditorDispatch';

function makeNote(over: Partial<ConsultationNote> = {}): ConsultationNote {
  return {
    id: 'n1',
    clinicId: 'c1',
    patientId: 'p1',
    therapistId: 't1',
    visitId: null,
    enrollmentId: 'e1',
    authorizedSessionCount: null,
    notesText: null,
    assessmentPayload: { version: '1.3' },
    noteMode: 'initial',
    nrsScore: null,
    psfsMean: null,
    redFlagCount: 0,
    status: 'draft',
    updatedAt: '2026-11-28T10:00:00Z',
    ...over,
  };
}

describe('NoteEditorDispatch', () => {
  beforeEach(() => {
    mockParams = { patientId: 'p1' };
    mockNoteById = undefined;
    mockCanView = true;
    mockChild = '/notes/new';
    getMock.mockClear();
  });

  afterEach(() => {
    cleanup();
  });

  it('opens the v1.4 editor for a new note in any clinic ("Any Clinic")', async () => {
    render(<NoteEditorDispatch />);
    expect(await screen.findByTestId('v14-editor')).toBeInTheDocument();
  });

  it('opens an existing v1.3 note by id in the v1.4 editor (the legacy editor is gone)', async () => {
    mockParams = { patientId: 'p1', noteId: 'note-v13' };
    mockNoteById = makeNote({
      id: 'note-v13',
      status: 'completed',
      assessmentPayload: { version: '1.3' },
    });
    render(<NoteEditorDispatch />);
    expect(await screen.findByTestId('v14-editor')).toBeInTheDocument();
    expect(screen.queryByTestId('legacy-editor')).not.toBeInTheDocument();
    expect(getMock).toHaveBeenCalledWith('note-v13');
  });

  it('opens the v1.4 editor for an existing v1.4 note by id', async () => {
    mockParams = { patientId: 'p1', noteId: 'note-v14' };
    mockNoteById = makeNote({
      id: 'note-v14',
      status: 'completed',
      assessmentPayload: { version: PAYLOAD_VERSION_V14 },
    });
    render(<NoteEditorDispatch />);
    expect(await screen.findByTestId('v14-editor')).toBeInTheDocument();
    expect(getMock).toHaveBeenCalledWith('note-v14');
  });

  it('opens the session editor for a session note by id', async () => {
    mockParams = { patientId: 'p1', noteId: 'note-session' };
    mockNoteById = makeNote({
      id: 'note-session',
      noteMode: 'session',
      assessmentPayload: null,
    });
    render(<NoteEditorDispatch />);
    expect(await screen.findByTestId('session-editor')).toBeInTheDocument();
    expect(getMock).toHaveBeenCalledWith('note-session');
  });

  it('mounts neither editor for a user who cannot view clinical notes and shows the denial', () => {
    mockCanView = false;
    render(<NoteEditorDispatch />);
    expect(screen.getByText('You do not have permission to view clinical assessments.')).toBeInTheDocument();
    expect(screen.queryByTestId('v14-editor')).not.toBeInTheDocument();
    expect(screen.queryByTestId('session-editor')).not.toBeInTheDocument();
    expect(getMock).not.toHaveBeenCalled();
  });

  const half = () => screen.getByLabelText('Half typed') as HTMLInputElement;
  const go = async (view: ReturnType<typeof render>, child: string, params: typeof mockParams) => {
    mockChild = child;
    mockParams = params;
    await act(async () => { view.rerender(<NoteEditorDispatch />); });
  };

  it.each([['/notes/new', 'v14-editor'], ['/notes/new-session', 'session-editor']])('%s keeps its editor when the first save gives the note its id', async (child, testId) => {
    mockChild = child;
    const view = render(<NoteEditorDispatch />);
    await screen.findByTestId(testId);
    fireEvent.change(half(), { target: { value: '04' } });
    fireEvent.click(screen.getByText('First save'));
    await go(view, '/notes/$noteId', { patientId: 'p1', noteId: 'saved-1' });
    expect(screen.getByTestId(testId)).toBeInTheDocument();
    expect(half().value).toBe('04');
    // New again is a fresh editor.
    await go(view, child, { patientId: 'p1' });
    expect(half().value).toBe('');
  });

  it('keeps its editor when an autosave changes the address in the same moment (the address renders first)', async () => {
    render(<NoteEditorDispatch />);
    await screen.findByTestId('v14-editor');
    fireEvent.change(half(), { target: { value: '04' } });
    const before = half();
    // Outside `act`, which would apply both updates at once and hide the order a browser renders them in.
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    env.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      screen.getByText('Autosave').click();
      // An autosave runs with no event under way; jsdom leaves the click there, which React would treat as urgent.
      vi.stubGlobal('event', undefined);
      await new Promise((done) => setTimeout(done, 50));
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = true;
      vi.unstubAllGlobals();
    }
    expect(getMock).not.toHaveBeenCalled();
    expect(half()).toBe(before);
    expect(half().value).toBe('04');
  });

  it('another note opens a fresh editor, of the kind that note needs', async () => {
    mockParams = { patientId: 'p1', noteId: 'n1' };
    mockNoteById = makeNote({ id: 'n1' });
    const view = render(<NoteEditorDispatch />);
    await screen.findByTestId('v14-editor');
    fireEvent.change(half(), { target: { value: '04' } });
    mockNoteById = makeNote({ id: 'n2' });
    await go(view, '/notes/$noteId', { patientId: 'p1', noteId: 'n2' });
    expect(half().value).toBe('');
    mockNoteById = makeNote({ id: 'n3', noteMode: 'session' });
    await go(view, '/notes/$noteId', { patientId: 'p1', noteId: 'n3' });
    expect(screen.getByTestId('session-editor')).toBeInTheDocument();
    expect(screen.queryByTestId('v14-editor')).toBeNull();
  });
});
