// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { clinicToday } from '@/domain/clinicRegion';

const clinic = { id: 'c1', name: 'Clinic', clinicalDocsEnabled: true, timezone: 'Asia/Kolkata' };
const navigate = vi.fn();
const startWalkIn = vi.fn().mockResolvedValue('walk-1');
let visits: unknown[] = [];
let notes: unknown[] = [];

vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('@/app/useWorkspaceScope', () => ({ useWorkspaceScope: () => ({ isClinicWideView: false, myTherapistId: 't1' }) }));
vi.mock('@/app/usePermissions', () => ({ usePermissions: () => ({ canViewClinicalNotes: true }) }));
vi.mock('@/components/usePatientDirectory', () => ({ usePatientDirectory: () => ({ lastVisitOn: new Map() }) }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));
vi.mock('@/services/walkInStart', () => ({ startWalkInSynced: (...a: unknown[]) => startWalkIn(...a) }));
vi.mock('@/services', () => ({
  repos: {
    patients: { list: async () => [{ id: 'p1', name: 'Anita Roy', phone: null }] },
    therapists: { list: async () => [{ id: 't1', name: 'Dr Prem', active: true }] },
    visits: { list: async () => visits },
    consultationNotes: { listByPatient: async () => notes },
  },
  bookingService: {},
  patientService: {},
}));
vi.mock('dexie-react-hooks', async () => {
  const React = await import('react');
  return {
    useLiveQuery: (query: () => unknown, deps: unknown[]) => {
      const [value, setValue] = React.useState<unknown>();
      React.useEffect(() => {
        void Promise.resolve(query()).then(setValue);
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      return value;
    },
  };
});

import { StartVisitSheet } from './StartVisitSheet';

const today = clinicToday(clinic as never);
const visit = { id: 'v1', patientId: 'p1', therapistId: 't1', visitDate: today, deleted: false, location: 'clinic' };
const start = async (secondVisit = false) => {
  render(<StartVisitSheet open initialPatientId="p1" secondVisit={secondVisit} onClose={() => {}} />);
  const button = await screen.findByRole('button', { name: 'Start note' });
  await screen.findByText('Anita Roy');
  await waitFor(() => expect(button).toBeEnabled());
  return button;
};

beforeEach(() => {
  visits = [];
  notes = [];
  navigate.mockClear();
  startWalkIn.mockClear();
});
afterEach(cleanup);

it("goes on today's visit when it is logged already, with no walk-in", async () => {
  visits = [{ ...visit, id: 'v0', visitDate: '2026-01-05' }, visit];
  const button = await start();
  expect(await screen.findByText(/The note goes on that visit/)).toBeInTheDocument();
  fireEvent.click(button);
  expect(navigate).toHaveBeenCalledWith({ to: '/patients/$patientId/notes/new-session', params: { patientId: 'p1' }, search: { from: '/workspace', visitId: 'v1' } });
  expect(startWalkIn).not.toHaveBeenCalled();
});

it('continues the draft that visit already has', async () => {
  visits = [visit];
  notes = [{ id: 'n1', visitId: 'v1', status: 'draft' }];
  const button = await start();
  await screen.findByText(/The note goes on that visit/);
  fireEvent.click(button);
  expect(navigate).toHaveBeenCalledWith({ to: '/patients/$patientId/notes/$noteId', params: { patientId: 'p1', noteId: 'n1' }, search: { from: '/workspace' } });
});

it('starts a walk-in when nothing is logged today, and for a second visit', async () => {
  fireEvent.click(await start());
  await waitFor(() => expect(startWalkIn).toHaveBeenCalledTimes(1));
  cleanup();
  visits = [visit];
  fireEvent.click(await start(true));
  await waitFor(() => expect(startWalkIn).toHaveBeenCalledTimes(2));
});
