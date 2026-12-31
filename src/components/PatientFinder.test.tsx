// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const navigate = vi.fn();
let pathname = '/workspace';
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate, useRouterState: ({ select }: { select: (s: unknown) => unknown }) => select({ location: { pathname } }) }));
// The device's own zone, so "today" is one day here even while India is already on the next.
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }) }));
const at = new Date();
at.setHours(12, 0, 0, 0);
vi.mock('@/services', () => ({
  repos: {
    patients: {
      list: async () => [
        { id: 'p1', name: 'Asha Rao', mrno: 'AJ-1', phone: '9000012345' },
        { id: 'p2', name: 'Ashok', mrno: 'AJ-2', phone: null },
        { id: 'p3', name: 'Meera', mrno: 'AJ-3', phone: null },
        { id: 'p4', name: 'Zoya', mrno: 'AJ-4', phone: null },
      ],
    },
    appointments: {
      listByClinic: async () => [
        { patientId: 'p3', status: 'confirmed', scheduledAt: at.toISOString() },
        { patientId: 'p4', status: 'cancelled', scheduledAt: at.toISOString() },
        { patientId: 'p2', status: 'confirmed', scheduledAt: '2020-01-01T10:00:00Z' },
      ],
    },
    visits: { list: async () => [{ patientId: 'p1' }, { patientId: 'p3' }] },
  },
}));
vi.mock('dexie-react-hooks', async () => {
  const { useEffect, useState } = await import('react');
  return {
    useLiveQuery: (q: () => Promise<unknown>, deps: unknown[]) => {
      const [value, setValue] = useState<unknown>();
      // eslint-disable-next-line react-hooks/exhaustive-deps
      useEffect(() => void q().then(setValue), deps);
      return value;
    },
  };
});

import { PatientFinder } from './PatientFinder';

describe('PatientFinder', () => {
  afterEach(cleanup);

  it('opens the patient picked from the list', async () => {
    render(<PatientFinder look="icon" />);
    fireEvent.click(screen.getByRole('button', { name: 'Find a patient' }));
    const box = screen.getByRole('searchbox');
    fireEvent.change(box, { target: { value: 'ash' } });
    await screen.findByRole('button', { name: /Ashok/ });
    fireEvent.submit(box.closest('form')!);
    expect(navigate).not.toHaveBeenCalled(); // two people match, so Enter picks nobody
    fireEvent.click(screen.getByRole('button', { name: /Asha Rao/ }));
    expect(navigate).toHaveBeenCalledWith({ to: '/patients/$patientId', params: { patientId: 'p1' }, search: { from: '/workspace' } });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says so when nobody matches', async () => {
    render(<PatientFinder look="phone" />);
    fireEvent.click(screen.getByRole('button', { name: 'Find a patient' }));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zz' } });
    expect(await screen.findByText(/No patient found/)).toBeInTheDocument();
  });

  it("starts with today's patients: booked or seen, each once, cancelled ones left out", async () => {
    render(<PatientFinder look="phone" />);
    fireEvent.click(screen.getByRole('button', { name: 'Find a patient' }));
    expect(await screen.findByText("Today's patients")).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['MeeraAJ-3', 'Asha Rao9000012345AJ-1']);
  });

  it("goes back to the screen the search was opened on, else to the patients list", async () => {
    for (const [at, search] of [['/schedule', { from: '/schedule' }], ['/numbers', {}]] as const) {
      pathname = at;
      render(<PatientFinder look="icon" />);
      fireEvent.click(screen.getByRole('button', { name: 'Find a patient' }));
      fireEvent.click(await screen.findByRole('button', { name: /Meera/ }));
      expect(navigate).toHaveBeenLastCalledWith({ to: '/patients/$patientId', params: { patientId: 'p3' }, search });
      cleanup();
    }
  });
});
