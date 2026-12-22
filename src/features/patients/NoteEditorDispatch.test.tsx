// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { PAYLOAD_VERSION_V14 } from '@/domain/assessment/payload';
import type { ConsultationNote } from '@/domain/types';

let mockParams: { patientId: string; noteId?: string } = { patientId: 'p1' };
let mockNoteById: ConsultationNote | undefined;
let mockCanView = true;

const getMock = vi.fn(async () => mockNoteById);

vi.mock('@tanstack/react-router', () => ({
  useParams: () => mockParams,
}));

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

vi.mock('./SessionNoteEditorPage', () => ({
  SessionNoteEditorPage: () => <div data-testid="session-editor">Session Editor</div>,
}));

vi.mock('./assessment/AssessmentEditorPage', () => ({
  AssessmentEditorPage: () => <div data-testid="v14-editor">v1.4 Assessment Editor</div>,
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
});
