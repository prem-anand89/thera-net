// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const add = vi.hoisted(() => vi.fn());
vi.mock('@/services', () => ({ bookingService: { addEnquiry: (p: unknown) => add(p) } }));
vi.mock('@/lib/supabase', () => ({ getSupabase: () => null }));
vi.mock('@/components/usePatientDirectory', () => ({
  usePatientDirectory: () => ({
    patients: [
      { id: 'p1', clinicId: 'c1', mrno: 'BM26-0001', name: 'Suresh Kumar', phone: '9820000001' },
      { id: 'p2', clinicId: 'c1', mrno: 'BM26-0002', name: 'Meera Nair', phone: null },
    ],
    lastVisitOn: new Map(),
    mrnoFor: () => undefined,
  }),
}));

import { AddToWaitlistSheet } from './AddToWaitlistSheet';

beforeEach(() => {
  add.mockResolvedValue('r1');
});
afterEach(() => {
  cleanup();
  add.mockReset();
});

const open = (extra: Partial<React.ComponentProps<typeof AddToWaitlistSheet>> = {}) =>
  render(<AddToWaitlistSheet open clinicId="c1" today="2026-11-05" therapists={[{ id: 't1', name: 'Dr Prem' }]} onClose={vi.fn()} {...extra} />);

describe('AddToWaitlistSheet', () => {
  it('is titled "New enquiry" and says it needs a connection', () => {
    open();
    expect(screen.getByRole('dialog')).toHaveAccessibleName('New enquiry');
    expect(screen.getByText(/Needs a connection/)).toBeInTheDocument();
  });

  it('choosing an existing patient fills in their phone, and it saves as any day unless one is picked', async () => {
    const onAdded = vi.fn();
    const onClose = vi.fn();
    open({ onAdded, onClose });
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'sure' } });
    fireEvent.click(within(screen.getByRole('list', { name: 'Matching patients' })).getByRole('button', { name: /Suresh Kumar/ }));
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Suresh Kumar');
    expect(screen.queryByRole('list', { name: 'Matching patients' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add enquiry' }));
    await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    expect(add.mock.calls[0][0]).toMatchObject({ clinicId: 'c1', kind: 'appointment', name: 'Suresh Kumar', preferredDate: null, preferredTimeOfDay: 'any' });
    expect(String(add.mock.calls[0][0].phone)).toContain('9820000001');
    expect(onAdded).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('says quietly when the number is already has an open enquiry or is booked, and still lets them add', async () => {
    const pending = [{ id: 'r', name: 'Suresh', phone: '+91 9820000001', status: 'pending', createdAt: '2026-11-03T10:00:00Z' }] as never;
    open({ pending });
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'sure' } });
    fireEvent.click(within(screen.getByRole('list', { name: 'Matching patients' })).getByRole('button', { name: /Suresh Kumar/ }));
    expect(screen.getByRole('note')).toHaveTextContent('Suresh already has an open enquiry (added 3 Nov).');
    expect(screen.getByRole('note')).toHaveTextContent('You can still add them.');
    fireEvent.click(screen.getByRole('button', { name: 'Add enquiry' }));
    await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
  });

  it('says when the typed number belongs to a patient, and Use this patient fills their name', () => {
    open();
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '9820000001' } });
    expect(screen.getByRole('note')).toHaveTextContent('This number belongs to Suresh Kumar, an existing patient.');
    fireEvent.click(screen.getByRole('button', { name: 'Use this patient' }));
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Suresh Kumar');
    expect(screen.queryByRole('button', { name: 'Use this patient' })).toBeNull();
  });

  it('a name with no phone cannot be added, and says why', async () => {
    open();
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Walk In' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add enquiry' }));
    expect(await screen.findByText(/phone number is needed/)).toBeInTheDocument();
    expect(add).not.toHaveBeenCalled();
  });

  it('shows the offline message and stays open when the save fails', async () => {
    add.mockRejectedValue(new TypeError('Failed to fetch'));
    const onClose = vi.fn();
    open({ onClose });
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'sure' } });
    fireEvent.click(within(screen.getByRole('list', { name: 'Matching patients' })).getByRole('button', { name: /Suresh Kumar/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add enquiry' }));
    expect(await screen.findByText(/offline/i)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('has an Appointment request | General enquiry switch; a general enquiry has no day, time or therapist and gains a topic', async () => {
    open();
    expect(screen.getByRole('button', { name: 'Appointment request' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText(/Preferred day/)).toBeInTheDocument();
    expect(screen.getByLabelText('Preferred therapist')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'General enquiry' }));
    expect(screen.getByRole('dialog')).toHaveAccessibleName('New enquiry');
    expect(screen.queryByLabelText(/Preferred day/)).toBeNull();
    expect(screen.queryByLabelText('Time of day')).toBeNull();
    expect(screen.queryByLabelText('Preferred therapist')).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Asha' } });
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '9820000009' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add enquiry' }));
    expect(await screen.findByText('Choose what they asked about.')).toBeInTheDocument();
    expect(add).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Fees' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add enquiry' }));
    await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    expect(add.mock.calls[0][0]).toMatchObject({ kind: 'general', topic: 'fees', preferredDate: null, preferredTherapistId: null, preferredTimeOfDay: null });
  });

  it('offers the clinic\'s active sources under "Source" and sends the one chosen', async () => {
    open({ sources: [{ id: 's1', clinicId: 'c1', name: 'Google', detailLabel: null, active: true, updatedAt: '' }] });
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Asha' } });
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '9820000009' } });
    fireEvent.change(screen.getByLabelText('Source'), { target: { value: 's1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add enquiry' }));
    await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    expect(add.mock.calls[0][0]).toMatchObject({ referringSourceId: 's1' });
  });

  it('refuses a number too short to reach anyone, and only points out an unusual Indian one', async () => {
    open();
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Mavi' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Phone' }), { target: { value: '23947' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add enquiry' }));
    expect(await screen.findByText(/too short/)).toBeInTheDocument();
    expect(add).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Phone' }), { target: { value: '24567890' } });
    expect(screen.getByText(/usually have 10 digits/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add enquiry' }));
    await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
  });
});
