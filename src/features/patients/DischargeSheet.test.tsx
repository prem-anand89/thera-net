// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Admission } from '@/domain/types';

const stay = { id: 's1', clinicId: 'c', patientId: 'p1', admittedOn: '2026-11-01', dischargedOn: null } as unknown as Admission;
const discharge = vi.fn(async (..._a: unknown[]) => stay);
const cancel = vi.fn(async (_id: string) => {});
const ask = vi.fn(async (_o: { title: string; confirmLabel?: string }) => true);
const later = new Date(Date.now() + 3_600_000).toISOString();
const earlier = new Date(Date.now() - 3_600_000).toISOString();
const round = (id: string, over: object = {}) => ({ id, patientId: 'p1', location: 'ward', status: 'confirmed', scheduledAt: later, ...over });
let booked: object[] = [];
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c', timezone: 'Asia/Kolkata' }) }));
vi.mock('@/services', () => ({
  admissionService: { discharge: (...a: unknown[]) => discharge(...a) },
  bookingService: { cancelAppointment: (id: string) => cancel(id) },
  repos: { appointments: { listByClinic: async () => booked } },
}));
vi.mock('@/lib/notify', () => ({ askConfirm: (o: { title: string }) => ask(o), notify: { info: vi.fn(), error: vi.fn() } }));

import { DischargeSheet } from './DischargeSheet';

const press = (onDischarged = vi.fn()) => {
  render(<DischargeSheet open onClose={vi.fn()} patient={{ name: 'Asha' }} stay={stay} onDischarged={onDischarged} />);
  fireEvent.click(screen.getByRole('button', { name: 'Discharge' }));
  return onDischarged;
};

describe('DischargeSheet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ask.mockResolvedValue(true);
    booked = [round('a'), round('b'), round('past', { scheduledAt: earlier }), round('op', { location: 'clinic' }), round('gone', { status: 'cancelled' }), round('other', { patientId: 'p2' })];
  });
  afterEach(cleanup);

  it('asks about the rounds still to come, and cancels just those on a yes', async () => {
    const after = press();
    await waitFor(() => expect(after).toHaveBeenCalled());
    expect(ask.mock.calls[0][0]).toMatchObject({ title: 'Cancel 2 booked rounds?', confirmLabel: 'Cancel them' });
    expect(cancel.mock.calls.map((c) => c[0])).toEqual(['a', 'b']);
  });

  it('keeps them on a no, and asks nothing when there are none', async () => {
    ask.mockResolvedValue(false);
    await waitFor(() => expect(discharge).toHaveBeenCalledTimes(0));
    const after = press();
    await waitFor(() => expect(after).toHaveBeenCalled());
    expect(cancel).not.toHaveBeenCalled();
    cleanup();
    ask.mockClear();
    booked = [];
    const again = press();
    await waitFor(() => expect(again).toHaveBeenCalled());
    expect(ask).not.toHaveBeenCalled();
  });

  it('does not offer a day that has not come', () => {
    render(<DischargeSheet open onClose={vi.fn()} patient={{ name: 'Asha' }} stay={stay} />);
    expect(screen.getByLabelText('Discharged on')).toHaveAttribute('max', (screen.getByLabelText('Discharged on') as HTMLInputElement).value);
  });
});
