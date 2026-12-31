// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const startWalkInSynced = vi.fn();
vi.mock('@/services/walkInStart', () => ({ startWalkInSynced: (...a: unknown[]) => startWalkInSynced(...a) }));
const enquiryCheckedIn = vi.fn();
vi.mock('@/services', () => ({ bookingService: { enquiryCheckedIn: (...a: unknown[]) => enquiryCheckedIn(...a) } }));
vi.mock('@/components/usePatientDirectory', () => ({
  usePatientDirectory: () => ({
    patients: [{ id: 'p1', name: 'Asha Rao', phone: '9876543210', mrno: 'A-1' }],
  }),
}));
// Without Supabase config (as in CI) the real helper turns every error into its offline text; show the message as given.
vi.mock('@/lib/errors', () => ({ toFriendlyMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)) }));
vi.mock('@/features/patients/AddPatientSheet', () => ({
  AddPatientSheet: ({ open, onCreated }: { open: boolean; onCreated: (p: unknown) => void }) =>
    open ? (
      <button type="button" onClick={() => onCreated({ id: 'p2', name: 'New Person', phone: '1112223334', mrno: 'A-2' })}>
        save new patient
      </button>
    ) : null,
}));

import { CheckInSheet } from './CheckInSheet';

const therapists = [{ id: 't1', name: 'Dr Rao' }];
function setup() {
  const onClose = vi.fn();
  const onCheckedIn = vi.fn();
  render(<CheckInSheet open clinicId="c1" therapists={therapists} onClose={onClose} onCheckedIn={onCheckedIn} />);
  return { onClose, onCheckedIn };
}

beforeEach(() => {
  startWalkInSynced.mockReset().mockResolvedValue('a1');
});
afterEach(cleanup);

describe('CheckInSheet from a new enquiry', () => {
  const show = (enquiry: { id: string; name: string; phone: string }) =>
    render(<CheckInSheet open clinicId="c1" therapists={therapists} enquiry={enquiry} onClose={vi.fn()} />);

  it('has the known patient chosen already, and marks the enquiry booked with that appointment', async () => {
    enquiryCheckedIn.mockReset().mockResolvedValue(undefined);
    show({ id: 'e1', name: 'Asha Rao', phone: '+91 98765 43210' });
    expect(await screen.findByText(/Patient ID A-1/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check in' }));
    expect(enquiryCheckedIn).toHaveBeenCalledWith('e1', 'a1');
  });

  it('starts from the name for someone new, and still checks them in when the enquiry cannot be marked', async () => {
    enquiryCheckedIn.mockReset().mockRejectedValue(new Error('offline'));
    show({ id: 'e2', name: 'New Person', phone: '1112223334' });
    expect(screen.getByLabelText('Find patient')).toHaveValue('New Person');
    await userEvent.click(screen.getByRole('button', { name: '+ Add new patient' }));
    await userEvent.click(screen.getByRole('button', { name: 'save new patient' }));
    await userEvent.click(screen.getByRole('button', { name: 'Check in' }));
    expect(startWalkInSynced).toHaveBeenCalled();
    expect(enquiryCheckedIn).toHaveBeenCalledWith('e2', 'a1');
  });
});

describe('CheckInSheet', () => {
  it('finds a patient, defaults to Any therapist and checks them in', async () => {
    const { onClose, onCheckedIn } = setup();
    fireEvent.change(screen.getByLabelText('Find patient'), { target: { value: 'asha' } });
    await userEvent.click(await screen.findByRole('button', { name: /Asha Rao/ }));
    expect(screen.getByText(/Patient ID A-1/)).toBeInTheDocument();
    expect(screen.getByLabelText('Therapist')).toHaveValue('');
    await userEvent.click(screen.getByRole('button', { name: 'Check in' }));
    expect(startWalkInSynced).toHaveBeenCalledWith({
      clinicId: 'c1', therapistId: null, patientName: 'Asha Rao', patientPhone: '9876543210', patientId: 'p1',
    });
    expect(onCheckedIn).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('passes the chosen therapist', async () => {
    setup();
    fireEvent.change(screen.getByLabelText('Find patient'), { target: { value: 'asha' } });
    await userEvent.click(await screen.findByRole('button', { name: /Asha Rao/ }));
    fireEvent.change(screen.getByLabelText('Therapist'), { target: { value: 't1' } });
    await userEvent.click(screen.getByRole('button', { name: 'Check in' }));
    expect(startWalkInSynced).toHaveBeenCalledWith(expect.objectContaining({ therapistId: 't1' }));
  });

  it('a new patient goes straight to the therapist step', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: '+ Add new patient' }));
    await userEvent.click(screen.getByRole('button', { name: 'save new patient' }));
    expect(screen.getByText(/Patient ID A-2/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check in' }));
    expect(startWalkInSynced).toHaveBeenCalledWith(expect.objectContaining({ patientId: 'p2', patientName: 'New Person' }));
  });

  it('shows the server message and stays open when check in fails', async () => {
    startWalkInSynced.mockRejectedValue(new Error('This needs a connection — reconnect and try again.'));
    const { onClose } = setup();
    fireEvent.change(screen.getByLabelText('Find patient'), { target: { value: 'asha' } });
    await userEvent.click(await screen.findByRole('button', { name: /Asha Rao/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Check in' }));
    expect(await screen.findByText(/needs a connection/)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
