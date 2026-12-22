// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { buildSetupSteps, summarizeSetup, type SetupSignals } from '@/domain/setupGuide';

const mockClinic = {
  id: 'c1',
  name: 'Physio Clinic',
  bookingStartHour: 9,
  bookingEndHour: 17,
  closedWeekdays: [0],
  slotDurationMinutes: 30,
  updatedAt: '2026-12-01T00:00:00Z',
};
const clinicPut = vi.fn(async (_row: unknown) => undefined);

vi.mock('@/app/clinicContext', () => ({
  useClinic: () => mockClinic,
}));
vi.mock('@/services', () => ({
  repos: { clinics: { get: async () => mockClinic, put: (row: unknown) => clinicPut(row) } },
}));
vi.mock('@/lib/supabase', () => ({ getSupabase: () => null, publicLogoUrl: () => null }));

import { ClinicHoursSection } from './ClinicSections';

describe('Hours & closures with no Edit button', () => {
  afterEach(() => {
    cleanup();
    clinicPut.mockClear();
  });

  it('the open-days strip and "Add different hours" respond on the first click', () => {
    render(<ClinicHoursSection onDirtyChange={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    const sun = screen.getByRole('button', { name: 'Sun' });
    expect(sun).toBeEnabled();
    fireEvent.click(sun);
    expect(sun).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Add different hours/ })).toBeEnabled();
  });

  it('saving uniform 9-to-6 hours stamps hoursConfirmedAt in the same clinic update and completes clinic-hours', async () => {
    render(<ClinicHoursSection onDirtyChange={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Open ends'), { target: { value: '18:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(clinicPut).toHaveBeenCalledTimes(1));
    const saved = clinicPut.mock.calls[0][0] as {
      operatingHours?: unknown;
      bookingStartHour?: number;
      bookingEndHour?: number;
      hoursConfirmedAt?: string;
    };
    expect(saved.operatingHours ?? null).toBeNull();
    expect(saved.bookingStartHour).toBe(9);
    expect(saved.bookingEndHour).toBe(18);
    expect(typeof saved.hoursConfirmedAt).toBe('string');

    const signals: SetupSignals = {
      clinicProfileSet: true,
      servicesPriced: true,
      hasTherapist: true,
      teamInvited: true,
      therapistsLinked: true,
      visitLogged: true,
      backedUp: true,
      unlinkedTherapistCount: 0,
      catalogEmpty: false,
      clinicHoursSet: Boolean(saved.hoursConfirmedAt),
    };
    const progress = summarizeSetup(buildSetupSteps(true, true), signals, new Set());
    expect(progress.steps.find((s) => s.id === 'clinic-hours')?.status).toBe('done');
  });
});
