// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Appointment } from '@/domain/types';
import { ChangeTherapist } from './ChangeTherapist';

const { reschedule, therapists, appointments } = vi.hoisted(() => ({
  reschedule: vi.fn().mockResolvedValue(undefined),
  therapists: [
    { id: 't1', name: 'Asha', color: '#000', active: true },
    { id: 't2', name: 'Bala', color: '#111', active: true },
    { id: 't3', name: 'Chitra', color: '#222', active: true },
    { id: 't4', name: 'Divya', color: '#333', active: true, careLocations: ['clinic'] },
  ],
  appointments: [] as unknown[],
}));

vi.mock('@/services', () => ({
  bookingService: { rescheduleAppointment: reschedule },
  repos: { therapists: { list: async () => therapists }, appointments: { listByClinic: async () => appointments } },
}));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1' }) }));
vi.mock('@/features/leave/useLeaveLookup', () => ({ useLeaveLookup: () => () => [] }));

const booking = {
  id: 'a1',
  clinicId: 'c1',
  therapistId: 't1',
  patientName: 'Ravi',
  scheduledAt: '2026-12-22T11:00:00.000Z',
  durationMinutes: 45,
  status: 'confirmed',
} as Appointment;

describe('ChangeTherapist', () => {
  afterEach(cleanup);
  beforeEach(() => {
    reschedule.mockClear();
    appointments.length = 0;
    appointments.push(booking, { ...booking, id: 'a2', therapistId: 't2' });
  });

  it('moves the booking to a free therapist at the same time, and blocks a booked one', async () => {
    render(<ChangeTherapist appointment={booking} slotMinutes={30} therapistName="Asha" therapistColor="#000" />);
    await userEvent.click(screen.getByRole('button', { name: 'Therapist: Asha. Change' }));
    expect(await screen.findByRole('button', { name: /Bala.*Booked then/ })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /^Asha/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Chitra/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Move' }));
    expect(reschedule).toHaveBeenCalledWith('a1', booking.scheduledAt, 45, 't3');
  });

  it("offers only people who work in the booking's own department", async () => {
    render(<ChangeTherapist appointment={{ ...booking, location: 'home' }} slotMinutes={30} therapistName="Asha" therapistColor="#000" />);
    await userEvent.click(screen.getByRole('button', { name: 'Therapist: Asha. Change' }));
    expect(await screen.findByRole('button', { name: /Chitra/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Divya/ })).not.toBeInTheDocument();
  });

  it('Escape closes the confirm and leaves the list open', async () => {
    render(<ChangeTherapist appointment={booking} slotMinutes={30} therapistName="Asha" therapistColor="#000" />);
    await userEvent.click(screen.getByRole('button', { name: 'Therapist: Asha. Change' }));
    await userEvent.click(await screen.findByRole('button', { name: /Chitra/ }));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('button', { name: 'Move' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Chitra/ })).toBeInTheDocument();
    expect(reschedule).not.toHaveBeenCalled();
  });
});
