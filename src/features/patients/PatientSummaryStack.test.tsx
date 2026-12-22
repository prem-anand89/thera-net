// @vitest-environment jsdom
// The Visit Summary page with the patient's home program: the "Include home program" tick, the one-line exercises pointer,
// the program sheet after the summary, and the note about exercises not on the program yet.
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { EXERCISES_IN_PROGRAM_TEXT } from '@/domain/assessment/patientSummary';

const notePayload = vi.hoisted(() => ({ value: null as unknown }));
const listPatientPrograms = vi.hoisted(() => vi.fn());
const perms = vi.hoisted(() => ({ canPrintNotes: true, canUseExercises: true, entitlementsLoading: false }));
const online = vi.hoisted(() => ({ value: true }));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="#">{children}</a>,
  useParams: () => ({ noteId: 'n1' }),
  useSearch: () => ({}),
}));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Test Clinic', timezone: 'Asia/Kolkata', phone: '90000 00000' }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('@/services', () => ({
  repos: {
    consultationNotes: { get: () => ({ id: 'n1', patientId: 'p1', therapistId: 'th1', updatedAt: '2026-12-07T10:00:00Z', assessmentPayload: notePayload.value }) },
    patients: { get: () => ({ id: 'p1', clinicId: 'c1', name: 'Sulochana', mrno: '12314' }) },
    therapists: { list: () => [{ id: 'th1', clinicId: 'c1', name: 'Dr First', active: true }] },
  },
}));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: (fn: () => unknown) => fn() }));
vi.mock('@/services/hepService', () => ({ hepService: { listCachedExercises: () => [], listPatientPrograms } }));
vi.mock('@/services/hepMediaService', () => ({ hepMediaService: { mintViewUrls: () => Promise.resolve({}) } }));
vi.mock('@/features/hep/useHepData', () => ({ clinicToday: () => '2026-12-07', useOnline: () => online.value }));

import { PatientSummaryPrintPage } from './PatientSummaryPrintPage';

const item = (title: string, extra: Record<string, unknown> = {}) => ({
  id: title, programId: 'pr1', sourceExerciseId: `lib-${title}`, title, bodyRegion: 'Knee', phase: 'strengthening', equipment: [], instructions: 'Lie down\nLift',
  mediaType: 'none', mediaKeys: [], mediaCaptions: [], sessionsSchedule: [], stopIf: '', specialInstructions: '', sortOrder: 0, addedOn: '2026-12-01',
  removedOn: null, doseType: 'reps', sets: 3, reps: 10, holdSeconds: null, durationSeconds: null, restSeconds: 30, side: 'both', sessionsPerDay: 1, optional: false, ...extra,
});

function program(items: unknown[]) {
  return { program: { id: 'pr1', title: 'Back Exercises', status: 'active', items }, access: { token: 'tok123', linkRevoked: false, openCount: 0, lastOpenedAt: null } };
}

function note(hepNames: string[]) {
  const p = emptyPayloadV14('enr-1');
  p.treatment.interventionDosage = [
    {
      category: 'Therapeutic exercise' as const,
      type: 'Strengthening (general)',
      exercises: hepNames.map((name) => ({ name, home: {} })),
    },
  ];
  notePayload.value = p;
}

beforeEach(() => {
  perms.canPrintNotes = true;
  perms.canUseExercises = true;
  online.value = true;
  listPatientPrograms.mockReset().mockResolvedValue([program([item('Cat-Camel'), item('Bridge', { sortOrder: 1 })])]);
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});
afterEach(cleanup);

describe('Visit Summary with the home program', () => {
  it('includes the program sheet after the summary and points to it from the exercises block', async () => {
    note(['Cat-Camel']);
    render(<PatientSummaryPrintPage />);
    expect(await screen.findByTestId('stack-program')).toHaveTextContent('Back Exercises');
    expect(screen.getByTestId('stack-program')).toHaveTextContent('Bridge');
    expect(screen.getByTestId('stack-program')).toHaveTextContent('tok123');
    expect(screen.getByText(EXERCISES_IN_PROGRAM_TEXT)).toBeInTheDocument();
    expect(screen.getByLabelText('Include home program')).toBeChecked();
    expect(screen.queryByTestId('stack-missing')).toBeNull();
  });

  it('unticking prints the summary alone, with its own exercise list', async () => {
    note(['Cat-Camel']);
    render(<PatientSummaryPrintPage />);
    fireEvent.click(await screen.findByLabelText('Include home program'));
    expect(screen.queryByTestId('stack-program')).toBeNull();
    expect(screen.queryByText(EXERCISES_IN_PROGRAM_TEXT)).toBeNull();
    expect(screen.getByText('Cat-Camel')).toBeInTheDocument();
  });

  it('names marked exercises that are not on the program yet', async () => {
    note(['Cat-Camel', 'Glute Stretch', 'Band External Rotation']);
    render(<PatientSummaryPrintPage />);
    const missing = await screen.findByTestId('stack-missing');
    expect(missing).toHaveTextContent('2 exercises in this assessment aren\'t on the home program yet: Glute Stretch, Band External Rotation');
  });

  it('shows no tick and keeps the exercise list when the patient has no current program or is offline', async () => {
    note(['Cat-Camel']);
    listPatientPrograms.mockResolvedValue([]);
    render(<PatientSummaryPrintPage />);
    await waitFor(() => expect(listPatientPrograms).toHaveBeenCalled());
    expect(screen.queryByLabelText('Include home program')).toBeNull();
    expect(screen.getByText('Cat-Camel')).toBeInTheDocument();
    cleanup();
    online.value = false;
    listPatientPrograms.mockClear();
    render(<PatientSummaryPrintPage />);
    expect(listPatientPrograms).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Include home program')).toBeNull();
  });
});
