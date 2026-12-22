// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AppointmentRequest } from '@/domain/types';

const svc = vi.hoisted(() => ({
  logEnquiryContact: vi.fn(),
  closeEnquiry: vi.fn(),
  reopenEnquiry: vi.fn(),
  setEnquiryKind: vi.fn(),
}));
vi.mock('@/services', () => ({ bookingService: svc, repos: { referringSourceCatalog: { list: async () => [] } } }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => undefined }));

import { CloseEnquirySheet, ContactedSheet, useEnquiryActions } from './EnquiryActions';

afterEach(() => {
  cleanup();
  Object.values(svc).forEach((m) => m.mockReset());
});

const req = (over: Partial<AppointmentRequest> = {}): AppointmentRequest =>
  ({ id: 'r1', clinicId: 'c1', name: 'Asha', phone: '9820000001', email: null, preferredTherapistId: null, notes: null, preferredDate: null, preferredTimeText: null, status: 'pending', appointmentId: null, createdAt: '2026-11-01T10:00:00Z', updatedAt: '', ...over }) as AppointmentRequest;

describe('ContactedSheet', () => {
  it('needs a result, then saves it with the note and follow-up date', async () => {
    svc.logEnquiryContact.mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(<ContactedSheet request={req()} today="2026-11-05" onClose={onClose} />);
    expect(screen.getByRole('dialog')).toHaveAccessibleName('How did it go?');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Choose how it went.')).toBeInTheDocument();
    expect(svc.logEnquiryContact).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'No reply' }));
    fireEvent.change(screen.getByLabelText('Note (optional)'), { target: { value: 'Voicemail' } });
    fireEvent.change(screen.getByLabelText('Follow up on (optional)'), { target: { value: '2026-11-07' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(svc.logEnquiryContact).toHaveBeenCalledWith({ requestId: 'r1', result: 'no_reply', note: 'Voicemail', followUpOn: '2026-11-07' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('quick follow-up chips fill the date from today and toggle off', async () => {
    svc.logEnquiryContact.mockResolvedValue(undefined);
    render(<ContactedSheet request={req()} today="2026-11-05" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));
    expect(screen.getByLabelText('Follow up on (optional)')).toHaveValue('2026-11-06');
    fireEvent.click(screen.getByRole('button', { name: 'In a week' }));
    expect(screen.getByLabelText('Follow up on (optional)')).toHaveValue('2026-11-12');
    fireEvent.click(screen.getByRole('button', { name: 'In a week' }));
    expect(screen.getByLabelText('Follow up on (optional)')).toHaveValue('');
  });

  it('offers Spoke to them and No reply, and stays open with the offline message when the save fails', async () => {
    svc.logEnquiryContact.mockRejectedValue(new TypeError('Failed to fetch'));
    const onClose = vi.fn();
    render(<ContactedSheet request={req()} today="2026-11-05" onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Spoke to them' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/offline/i)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('CloseEnquirySheet', () => {
  it('lists the eight reasons; one tap on a reason closes the enquiry', async () => {
    svc.closeEnquiry.mockResolvedValue(undefined);
    const onClose = vi.fn();
    const onClosed = vi.fn();
    render(<CloseEnquirySheet request={req()} onClose={onClose} onClosed={onClosed} />);
    const labels = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(labels).toEqual(['Chose another provider', 'Cost', 'Timing or location', 'Not suitable for our services', 'Unable to contact', 'Information only', 'Duplicate', 'Other']);
    expect(screen.getByText(/You can reopen this later/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cost' }));
    await waitFor(() => expect(svc.closeEnquiry).toHaveBeenCalledWith('r1', 'cost', null));
    expect(onClosed).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('Other asks for a note and cannot close without one', async () => {
    svc.closeEnquiry.mockResolvedValue(undefined);
    render(<CloseEnquirySheet request={req()} onClose={vi.fn()} onClosed={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Other' }));
    const close = screen.getByRole('button', { name: 'Close enquiry' });
    expect(close).toBeDisabled();
    expect(svc.closeEnquiry).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Note (required)'), { target: { value: 'Moved abroad' } });
    expect(close).toBeEnabled();
    fireEvent.click(close);
    await waitFor(() => expect(svc.closeEnquiry).toHaveBeenCalledWith('r1', 'other', 'Moved abroad'));
  });

  it('stays open with the offline message when the close fails', async () => {
    svc.closeEnquiry.mockRejectedValue(new TypeError('Failed to fetch'));
    const onClose = vi.fn();
    const onClosed = vi.fn();
    render(<CloseEnquirySheet request={req()} onClose={onClose} onClosed={onClosed} />);
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    expect(await screen.findByText(/offline/i)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(onClosed).not.toHaveBeenCalled();
  });
});

function Host({ onBook, request }: { onBook: (r: AppointmentRequest) => void; request: AppointmentRequest }) {
  const actions = useEnquiryActions({ today: '2026-11-05', therapists: [{ id: 't1', name: 'Dr Prem' }], onBook });
  return (
    <>
      <button type="button" onClick={() => actions.bookRequest(request)}>
        book
      </button>
      {actions.sheets}
    </>
  );
}

describe('useEnquiryActions: Book on a general enquiry', () => {
  it('goes straight to booking for an appointment request', () => {
    const onBook = vi.fn();
    render(<Host onBook={onBook} request={req()} />);
    fireEvent.click(screen.getByRole('button', { name: 'book' }));
    expect(onBook).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }));
    expect(svc.setEnquiryKind).not.toHaveBeenCalled();
  });

  it('changes a general enquiry to an appointment request first, then books it', async () => {
    svc.setEnquiryKind.mockResolvedValue(undefined);
    const onBook = vi.fn();
    render(<Host onBook={onBook} request={req({ kind: 'general' })} />);
    fireEvent.click(screen.getByRole('button', { name: 'book' }));
    expect(onBook).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Change to appointment request');
    fireEvent.click(screen.getByRole('button', { name: 'Change and book' }));
    await waitFor(() => expect(svc.setEnquiryKind).toHaveBeenCalledWith({ requestId: 'r1', preferredTherapistId: null, preferredDate: '2026-11-05', preferredTimeOfDay: 'any' }));
    expect(onBook).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1', kind: 'appointment', preferredDate: '2026-11-05' }));
  });

  it('does not book when the change fails, and shows the offline message', async () => {
    svc.setEnquiryKind.mockRejectedValue(new TypeError('Failed to fetch'));
    const onBook = vi.fn();
    render(<Host onBook={onBook} request={req({ kind: 'general' })} />);
    fireEvent.click(screen.getByRole('button', { name: 'book' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change and book' }));
    expect(await screen.findByText(/offline/i)).toBeInTheDocument();
    expect(onBook).not.toHaveBeenCalled();
  });
});
