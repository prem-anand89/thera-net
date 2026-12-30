// @vitest-environment jsdom
/** A session note never loses what was typed (master plan part 1a, 2026-12-30): fixes 14 to 18. */
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ConsultationNote, Patient, Therapist, Visit } from '@/domain/types';
import type { SessionNotePayload } from '@/domain/sessionNote';

let storedNotes: Record<string, ConsultationNote> = {};
let openDrafts: ConsultationNote[] = [];
let mockSearch: Record<string, unknown> = {};
const navigateMock = vi.fn();
const saveMock = vi.fn();
const enrollmentMock = vi.fn();
const confirmMock = vi.fn();

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="#x">{children}</a>,
  useBlocker: () => undefined,
  useNavigate: () => navigateMock,
  useParams: () => ({ patientId: 'p1' }),
  useSearch: () => mockSearch,
}));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Test Clinic', timezone: 'Asia/Kolkata' }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ canViewClinicalNotes: true }) }));
vi.mock('@/app/useWorkspaceScope', () => ({
  useWorkspaceScope: () => ({ isAdmin: false, myTherapistId: 'th-1', isUnlinkedTherapist: false }),
}));
vi.mock('@/lib/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db')>()),
  db: { outbox: { filter: () => ({ first: async () => undefined }) } },
}));
vi.mock('@/features/hep/HomeProgramNoteLine', () => ({ HomeProgramNoteLine: () => null }));
vi.mock('dexie-react-hooks', async () => {
  const React = await import('react');
  return {
    useLiveQuery: <T,>(querier: () => Promise<T> | T, deps: unknown[]) => {
      const [val, setVal] = React.useState<T | undefined>(undefined);
      React.useEffect(() => {
        let active = true;
        void Promise.resolve(querier()).then((res) => active && setVal(res));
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
    patients: { get: async () => ({ id: 'p1', clinicId: 'c1', name: 'Test Patient', mrno: '001' }) as unknown as Patient, put: vi.fn() },
    therapists: { list: async () => [{ id: 'th-1', clinicId: 'c1', name: 'Dr First', active: true } as Therapist] },
    consultationNotes: {
      get: async (id: string) => storedNotes[id],
      getOpenDraft: async (_c: string, _p: string, _m: string[], visitId: string | null) => openDrafts.find((n) => n.visitId === visitId),
    },
    visits: { get: async (id: string) => ({ id, visitDate: '2026-12-10', therapistId: 'th-1' }) as Visit, list: async () => [] },
    treatmentCatalog: { list: async () => [] },
    exercises: { list: async () => [] },
  },
  consultationNoteService: {
    getOrCreateActiveEnrollment: (...a: unknown[]) => enrollmentMock(...a),
    listByPatient: async () => [],
    saveSessionNote: (...a: unknown[]) => saveMock(...a),
  },
}));

import { useSessionNoteEditor, type SessionNoteEditor } from './useSessionNoteEditor';
import { SessionNoteBatchPage } from './SessionNoteBatchPage';
import { SessionNoteEditorBody } from './SessionNoteEditorBody';

let ed: SessionNoteEditor;
const onSaved = vi.fn();
function Harness({ noteId }: { noteId?: string }) {
  ed = useSessionNoteEditor({ patientId: 'p1', visitId: null, noteId, onSaved });
  return <div data-testid="ready">{String(ed.ready)}</div>;
}

type Saved = { note: { id?: string; enrollmentId: string | null }; text: string; status: string };
const saves = (): Saved[] =>
  saveMock.mock.calls.map(([note, payload, status]) => ({ note, text: (payload as SessionNotePayload).subjective.oneLiner, status }));
/** Holds every save until it is let go, in order. */
function heldSaves() {
  const waiting: (() => void)[] = [];
  saveMock.mockImplementation(
    (note: { id?: string }) => new Promise((ok) => waiting.push(() => ok({ id: note.id ?? 'made-by-service' })))
  );
  return { release: async () => act(async () => { waiting.shift()?.(); await vi.advanceTimersByTimeAsync(0); }) };
}
const tick = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const type = (text: string) => act(async () => ed.update('subjective', { ...ed.payload.subjective, oneLiner: text }));
const stored = (over: Partial<ConsultationNote> = {}): ConsultationNote =>
  ({
    id: 'n1', clinicId: 'c1', patientId: 'p1', therapistId: 'th-1', enrollmentId: 'enr-1', visitId: null, status: 'draft', noteMode: 'session',
    updatedAt: '2026-12-01T10:00:00Z', assessmentPayload: { subjective: { painNrs: null, oneLiner: 'stored words' } }, ...over,
  }) as unknown as ConsultationNote;

beforeEach(() => {
  vi.useFakeTimers();
  storedNotes = {};
  openDrafts = [];
  mockSearch = {};
  navigateMock.mockReset();
  onSaved.mockReset();
  enrollmentMock.mockReset().mockResolvedValue({ id: 'enr-1' });
  saveMock.mockReset().mockImplementation(async (note: { id?: string }) => ({ id: note.id ?? 'made-by-service' }));
  confirmMock.mockReset().mockReturnValue(false);
  vi.stubGlobal('confirm', confirmMock);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('typing while a save is running (fix 14)', () => {
  it('is saved afterwards, and the note does not say "saved" before that', async () => {
    const hold = heldSaves();
    render(<Harness />);
    await tick();
    await type('A');
    await tick(2500);
    expect(saves()).toHaveLength(1);
    await type('AB');
    await hold.release();
    expect(ed.saveIndicator).toBe('unsaved');
    await tick(2500);
    expect(saves().map((s) => s.text)).toEqual(['A', 'AB']);
    await hold.release();
    expect(ed.saveIndicator).toBe('saved');
  });

  it('"Save draft" writes words typed while it ran before it leaves the note', async () => {
    const hold = heldSaves();
    render(<Harness />);
    await tick();
    await type('A');
    await act(async () => void ed.save('draft'));
    await tick();
    await type('AB');
    await hold.release();
    expect(onSaved).not.toHaveBeenCalled();
    await hold.release();
    expect(saves().map((s) => s.text)).toEqual(['A', 'AB']);
    expect(onSaved).toHaveBeenCalledTimes(1);
  });
});

describe('one note per visit (fix 15)', () => {
  it('Complete during the first autosave keeps one note, and sends the words typed meanwhile', async () => {
    const hold = heldSaves();
    render(<Harness />);
    await tick();
    await type('A');
    await tick(2500);
    await act(async () => void ed.save('completed'));
    await type('AB');
    expect(saves()).toHaveLength(1); // Complete waits for the autosave
    await hold.release();
    await hold.release();
    const all = saves();
    expect(all.map((s) => s.status)).toEqual(['draft', 'completed']);
    expect(all[1].text).toBe('AB');
    expect(all[0].note.id).toBeTruthy();
    expect(all[1].note.id).toBe(all[0].note.id);
  });

  it('nothing is written after Complete: the server refuses changes to a completed note', async () => {
    const hold = heldSaves();
    render(<Harness />);
    await tick();
    await type('A');
    await act(async () => void ed.save('completed'));
    await tick();
    await type('AB'); // the locking write is under way: not taken in, so nothing is shown that is not saved
    expect(ed.payload.subjective.oneLiner).toBe('A');
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pagehide'));
    await tick(5000);
    await hold.release();
    await tick(5000);
    expect(saves().map((s) => s.status)).toEqual(['completed']);
    expect(ed.status).toBe('completed');
  });

  it('after a Complete that failed, typing works and is saved again', async () => {
    saveMock.mockRejectedValueOnce(new Error('disk full'));
    render(<Harness />);
    await tick();
    await type('A');
    await act(async () => void ed.save('completed'));
    await tick();
    expect(ed.error).toBeTruthy();
    await type('AB');
    await tick(2500);
    expect(saves().at(-1)).toMatchObject({ text: 'AB', status: 'draft' });
  });
});

describe('closing, Skip and Prev (fix 16)', () => {
  it('hiding the app saves at once; an untouched note saves nothing', async () => {
    render(<Harness />);
    await tick();
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await tick();
    expect(saves()).toHaveLength(0);
    await type('last words');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await tick();
    expect(saves().map((s) => s.text)).toEqual(['last words']);
    hidden.mockRestore();
  });

  const patientReport = () => screen.getAllByRole('textbox')[0];

  it('Skip and Prev save the last words first, each to its own visit', async () => {
    mockSearch = { visitIds: ['v1', 'v2'] };
    render(<SessionNoteBatchPage />);
    await tick();
    await tick();
    fireEvent.change(patientReport(), { target: { value: 'first visit words' } });
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await tick();
    await tick();
    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(saveMock.mock.calls[0][0]).toMatchObject({ visitId: 'v1' });
    expect(JSON.stringify(saveMock.mock.calls[0][1])).toContain('first visit words');
    expect(screen.getByText(/Visit 2 of 2/)).toBeInTheDocument();
    fireEvent.change(patientReport(), { target: { value: 'second visit words' } });
    fireEvent.click(screen.getByRole('button', { name: /Prev/ }));
    await tick();
    await tick();
    expect(saveMock.mock.calls[1][0]).toMatchObject({ visitId: 'v2' });
    expect(saveMock.mock.calls[1][0].id).not.toBe(saveMock.mock.calls[0][0].id);
  });

  it('Skip on an untouched visit makes no note, and a save that fails asks before leaving', async () => {
    mockSearch = { visitIds: ['v1', 'v2'] };
    render(<SessionNoteBatchPage />);
    await tick();
    await tick();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await tick();
    await tick();
    expect(saveMock).not.toHaveBeenCalled();
    saveMock.mockRejectedValue(new Error('disk full'));
    fireEvent.change(patientReport(), { target: { value: 'words' } });
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await tick();
    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Visit 2 of 2/)).toBeInTheDocument();
    expect(patientReport()).toHaveValue('words');
  });
});

describe("another patient's note (fix 17)", () => {
  it('is not shown and never saved', async () => {
    storedNotes = { n1: stored({ patientId: 'someone-else' }) };
    render(<SessionNoteEditorBody patientId="p1" visitId={null} noteId="n1" onSaved={onSaved} />);
    await tick();
    await tick();
    expect(screen.getByTestId('session-not-found')).toBeInTheDocument();
    expect(screen.queryByText(/stored words/)).not.toBeInTheDocument();
    window.dispatchEvent(new Event('pagehide'));
    await tick(5000);
    expect(saveMock).not.toHaveBeenCalled();
  });

  it("this patient's note opens as before", async () => {
    storedNotes = { n1: stored() };
    render(<Harness noteId="n1" />);
    await tick();
    expect(ed.notFound).toBe(false);
    expect(ed.payload.subjective.oneLiner).toBe('stored words');
  });
});

describe('a note with no treatment episode (fix 18)', () => {
  it('a draft joins the current episode when it is saved, and says so', async () => {
    storedNotes = { n1: stored({ enrollmentId: null }) };
    render(<Harness noteId="n1" />);
    await tick();
    expect(enrollmentMock).not.toHaveBeenCalled(); // opening alone changes nothing
    await type('more');
    await tick(2500);
    expect(saves()[0].note).toMatchObject({ id: 'n1', enrollmentId: 'enr-1' });
    expect(ed.episodeLinked).toBe(true);
  });

  it('a reopened completed note is saved without one: the server never lets its episode change', async () => {
    storedNotes = { n1: stored({ enrollmentId: null, status: 'completed', reopenedAt: '2026-12-02T10:00:00Z' }) };
    render(<Harness noteId="n1" />);
    await tick();
    await type('more');
    await tick(2500);
    expect(saves()[0]).toMatchObject({ status: 'completed', note: { id: 'n1', enrollmentId: null } });
    expect(enrollmentMock).not.toHaveBeenCalled();
  });
});

describe('the same note changed on another device (fix 32)', () => {
  it('says so at the top, stops saving over it, and opens it on request', async () => {
    storedNotes = { n1: stored() };
    render(<SessionNoteEditorBody patientId="p1" visitId={null} noteId="n1" onSaved={onSaved} />);
    await tick();
    expect(screen.queryByTestId('newer-copy-banner')).toBeNull();
    storedNotes = {
      n1: stored({ updatedAt: '2026-12-01T10:05:00Z', assessmentPayload: { subjective: { painNrs: null, oneLiner: 'words from the iPad' } } } as never),
    };
    fireEvent.change(screen.getByDisplayValue('stored words'), { target: { value: 'words typed here' } });
    await tick(2500);
    expect(saveMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('newer-copy-banner')).toHaveTextContent('changed on another device');
    expect(screen.getByDisplayValue('words typed here')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open the newer copy' }));
    await tick();
    expect(screen.getByDisplayValue('words from the iPad')).toBeInTheDocument();
    expect(screen.queryByTestId('newer-copy-banner')).toBeNull();
  });
});
