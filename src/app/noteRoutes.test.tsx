// @vitest-environment jsdom
/**
 * The real route tree with the real assessment editor over made-up data: the first autosave moves the address from
 * /notes/new to /notes/<id>, and nothing half-typed on the page may be lost when it does (ACL review, item 1).
 */
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { ConsultationNote } from '@/domain/types';

const store = vi.hoisted(() => ({ notes: new Map<string, unknown>(), saves: 0 }));
const notes = store.notes as Map<string, ConsultationNote>;

vi.mock('./Shell', async () => {
  const { Outlet } = await import('@tanstack/react-router');
  return { Shell: () => <Outlet /> };
});
vi.mock('@/features/workspace/WorkspacePage', () => ({ WorkspacePage: () => null }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Test Clinic', timezone: 'Asia/Kolkata' }), useOptionalClinic: () => null }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ canViewClinicalNotes: true, canPrintNotes: true }) }));
vi.mock('@/app/useWorkspaceScope', () => ({ useWorkspaceScope: () => ({ isAdmin: false, myTherapistId: 'th-1', isUnlinkedTherapist: false }) }));

// Like the real hook: a changed query keeps the previous answer until the new one arrives.
vi.mock('dexie-react-hooks', async () => {
  const React = await import('react');
  return {
    useLiveQuery: <T,>(querier: () => Promise<T> | T, deps: unknown[] = [], initial?: unknown) => {
      const [val, setVal] = React.useState<T | undefined>(initial as T | undefined);
      React.useEffect(() => {
        let on = true;
        void (async () => {
          let r: T | undefined;
          try { r = await querier(); } catch { return; }
          if (on) setVal(() => r);
        })();
        return () => { on = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      return val;
    },
  };
});

vi.mock('@/services', () => {
  const save = (kind: 'initial' | 'session') => async (n: Partial<ConsultationNote>, payload: unknown, status: string) => {
    store.saves += 1;
    const id = n.id ?? `note-${store.saves}`;
    const row = { ...n, id, noteMode: kind, assessmentPayload: JSON.parse(JSON.stringify(payload)), status, updatedAt: '2026-12-25T06:00:00Z' };
    store.notes.set(id, row);
    return row;
  };
  const named: Record<string, unknown> = {
    'patients.get': async () => ({ id: 'p1', clinicId: 'c1', name: 'Asha Test', mrno: '001' }),
    'therapists.list': async () => [{ id: 'th-1', clinicId: 'c1', name: 'Dr First', active: true }],
    'consultationNotes.get': async (id: string) => store.notes.get(id),
    'consultationNotes.getOpenDraft': async () => undefined,
    'consultationNotes.listByPatient': async () => [...store.notes.values()],
    listByPatient: async () => [...store.notes.values()],
    'visits.get': async () => undefined,
    'patientModuleEnrollments.get': async () => undefined,
    getOrCreateActiveEnrollment: async () => ({ id: 'enr-1' }),
    heavyModeFor: async () => 'initial',
    saveAssessmentV14: save('initial'),
    saveSessionNote: save('session'),
  };
  // Every other read answers with an empty list.
  const table = (name: string) => new Proxy({}, { get: (_t, m) => named[`${name}.${String(m)}`] ?? (async () => []) });
  const repos = new Proxy({}, { get: (_t, name) => table(String(name)) });
  const service = new Proxy({}, { get: (_t, m) => named[String(m)] ?? (async () => []) });
  return { repos, consultationNoteService: service, patientService: service, hepService: service, clinicService: service };
});

import { router as appRouter } from './router';
import { setClinicSports } from '@/domain/sports/aclSwitch';

function open(path: string) {
  const router = createRouter({ routeTree: appRouter.routeTree, history: createMemoryHistory({ initialEntries: [path] }) });
  render(<RouterProvider router={router as never} />);
  return router;
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 50)); });

// The pages load on demand; load them first, so a busy machine does not eat into the waits below.
beforeAll(async () => {
  await import('@/features/patients/NoteEditorDispatch');
  await import('@/features/patients/assessment/AssessmentEditorPage');
}, 180_000);
beforeEach(() => {
  notes.clear();
  store.saves = 0;
  setClinicSports(true);
  window.scrollTo = () => {};
  vi.stubGlobal('confirm', vi.fn(() => true));
});
afterEach(() => { cleanup(); window.localStorage.clear(); vi.unstubAllGlobals(); });

describe('the first save of a new note', () => {
  it('keeps the ACL start form open with everything typed in it', async () => {
    const router = open('/patients/p1/notes/new');
    // Naming the condition offers the pathway; the note is unsaved at this point.
    fireEvent.change(await screen.findByLabelText('Presenting problem', {}, { timeout: 20_000 }), { target: { value: 'right ACL reconstruction' } });
    fireEvent.click(await screen.findByRole('button', { name: /^Use .*ACL/ }));
    const sheet = within(await screen.findByTestId('attach-pathway-sheet'));
    fireEvent.click(sheet.getByRole('button', { name: 'Post-op' }));
    fireEvent.change(sheet.getByLabelText('Day'), { target: { value: '04' } });
    fireEvent.change(sheet.getByLabelText('Month'), { target: { value: '12' } });
    fireEvent.change(sheet.getByLabelText('Year'), { target: { value: '2026' } });
    fireEvent.change(sheet.getByLabelText('Surgeon'), { target: { value: 'Dr Rao' } });

    await waitFor(() => expect(router.state.location.pathname).toMatch(/\/notes\/(?!new)/), { timeout: 15_000 });
    await settle();

    const after = within(screen.getByTestId('attach-pathway-sheet'));
    expect((after.getByLabelText('Day') as HTMLInputElement).value).toBe('04');
    expect((after.getByLabelText('Year') as HTMLInputElement).value).toBe('2026');
    expect((after.getByLabelText('Surgeon') as HTMLInputElement).value).toBe('Dr Rao');
    expect(after.getByRole('button', { name: 'Post-op' })).toHaveAttribute('aria-pressed', 'true');
    expect(window.confirm).not.toHaveBeenCalled();
    expect(notes.size).toBe(1);
  }, 60_000);

  it('keeps a half-typed limit in a new session note', async () => {
    const assessmentPayload = {
      ...emptyPayloadV14('enr-1'),
      pathway: { kind: 'aclr', status: 'active', side: 'R', phase: 1, templateVersion: 'aclTemplate@1', surgeryDate: '2026-12-04', attachedAt: '2026-12-10T00:00:00Z', milestones: [], events: [] },
    };
    notes.set('a1', {
      id: 'a1', clinicId: 'c1', patientId: 'p1', therapistId: 'th-1', visitId: null, enrollmentId: 'enr-1', noteMode: 'initial', status: 'completed',
      assessmentPayload, updatedAt: '2026-12-10T06:00:00Z',
    } as unknown as ConsultationNote);
    const router = open('/patients/p1/notes/new-session');
    fireEvent.change(await screen.findByLabelText('Knee flexion, injured leg', {}, { timeout: 20_000 }), { target: { value: '85' } });
    fireEvent.click(screen.getByTestId('add-limit'));
    fireEvent.change(screen.getByLabelText('Limit'), { target: { value: 'No deep squ' } });

    await waitFor(() => expect(router.state.location.pathname).toMatch(/\/notes\/(?!new)/), { timeout: 15_000 });
    await settle();

    expect((screen.getByLabelText('Limit') as HTMLInputElement).value).toBe('No deep squ');
    expect((screen.getByLabelText('Knee flexion, injured leg') as HTMLInputElement).value).toBe('85');
    expect(notes.size).toBe(2);
  }, 60_000);

  it('opening another note, or starting a new one, still gives a fresh editor', async () => {
    const row = (id: string, presentingProblem: string) => {
      const p = emptyPayloadV14('enr-1');
      p.chiefComplaint.presentingProblem = presentingProblem;
      notes.set(id, { id, clinicId: 'c1', patientId: 'p1', therapistId: 'th-1', visitId: null, enrollmentId: 'enr-1', noteMode: 'initial', status: 'draft', assessmentPayload: p, updatedAt: '2026-12-10T06:00:00Z' } as unknown as ConsultationNote);
    };
    row('a1', 'Neck pain');
    row('a2', 'Heel pain');
    const router = open('/patients/p1/notes/a1');
    // A filled Chief complaint shows as its one-line summary or its open box, so look for the words in either.
    const shows = (words: string) => document.body.textContent!.includes(words) || screen.queryAllByDisplayValue(words).length > 0;
    await waitFor(() => expect(shows('Neck pain')).toBe(true), { timeout: 20_000 });
    await act(async () => { await router.navigate({ to: '/patients/$patientId/notes/$noteId', params: { patientId: 'p1', noteId: 'a2' } } as never); });
    await waitFor(() => expect(shows('Heel pain')).toBe(true), { timeout: 10_000 });
    expect(shows('Neck pain')).toBe(false);
    notes.clear(); // no open draft for New to resume
    await act(async () => { await router.navigate({ to: '/patients/$patientId/notes/new', params: { patientId: 'p1' } } as never); });
    expect(((await screen.findByLabelText('Presenting problem', {}, { timeout: 10_000 })) as HTMLTextAreaElement).value).toBe('');
    expect(shows('Heel pain')).toBe(false);
  }, 60_000);
});
