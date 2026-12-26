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

import { CloseEnquirySheet, UpdateEnquirySheet, useEnquiryActions } from './EnquiryActions';

afterEach(() => {
  cleanup();
  Object.values(svc).forEach((m) => m.mockReset());
});

const req = (over: Partial<AppointmentRequest> = {}): AppointmentRequest =>
  ({ id: 'r1', clinicId: 'c1', name: 'Asha', phone: '9820000001', email: null, preferredTherapistId: null, notes: null, preferredDate: null, preferredTimeText: null, status: 'pending', appointmentId: null, createdAt: '2026-11-01T10:00:00Z', updatedAt: '', ...over }) as AppointmentRequest;

describe('UpdateEnquirySheet', () => {
  function open(request: AppointmentRequest = req()) {
    const fns = { onClose: vi.fn(), onBook: vi.fn(), onClosed: vi.fn() };
    render(<UpdateEnquirySheet request={request} today="2026-11-05" {...fns} />);
    return fns;
  }
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed');

  it('names the person, shows the phone and what they asked for, and needs a choice', async () => {
    open(req({ kind: 'general', topic: 'fees', notes: 'Cost of six sessions' }));
    expect(screen.getByRole('dialog')).toHaveAccessibleName('What happened with Asha?');
    expect(screen.getByRole('link', { name: '9820000001' })).toHaveAttribute('href', 'tel:9820000001');
    expect(screen.getByText('Fees')).toBeInTheDocument();
    expect(screen.getByText('Cost of six sessions')).toBeInTheDocument();
    click('Save');
    expect(await screen.findByText('Choose what happened.')).toBeInTheDocument();
    expect(svc.logEnquiryContact).not.toHaveBeenCalled();
  });

  it('No reply is set for tomorrow without another tap', async () => {
    svc.logEnquiryContact.mockResolvedValue(undefined);
    const f = open();
    click('No reply');
    expect(pressed('Tomorrow')).toBe('true');
    fireEvent.change(screen.getByLabelText('Note (optional)'), { target: { value: 'Voicemail' } });
    click('Save');
    await waitFor(() => expect(svc.logEnquiryContact).toHaveBeenCalledWith({ requestId: 'r1', result: 'no_reply', note: 'Voicemail', followUpOn: '2026-11-06' }));
    expect(f.onClose).toHaveBeenCalled();
    expect(f.onBook).not.toHaveBeenCalled();
  });

  it('after No reply offers the WhatsApp, once the call is saved', async () => {
    svc.logEnquiryContact.mockResolvedValue(undefined);
    const onMessage = vi.fn();
    const onClose = vi.fn();
    render(<UpdateEnquirySheet request={req()} today="2026-11-05" onClose={onClose} onBook={vi.fn()} onClosed={vi.fn()} onMessage={onMessage} />);
    click('No reply');
    click('Save');
    expect(await screen.findByText(/You will be reminded to call again on 6 Nov/)).toBeInTheDocument();
    expect(svc.logEnquiryContact).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    click('Message on WhatsApp');
    expect(onMessage).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1', lastContactResult: 'no_reply' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('Spoke needs a reminder choice; No reminder is a choice', async () => {
    svc.logEnquiryContact.mockResolvedValue(undefined);
    open();
    click('Spoke, call again');
    click('Save');
    expect(await screen.findByText('Choose when to call again, or No reminder.')).toBeInTheDocument();
    expect(svc.logEnquiryContact).not.toHaveBeenCalled();
    click('No reminder');
    click('Save');
    await waitFor(() => expect(svc.logEnquiryContact).toHaveBeenCalledWith({ requestId: 'r1', result: 'spoke', note: '', followUpOn: null }));
  });

  it('shows the date box only for Pick a date, and refuses an empty or past date', async () => {
    svc.logEnquiryContact.mockResolvedValue(undefined);
    open();
    click('Spoke, call again');
    expect(screen.queryByLabelText('Reminder date')).toBeNull();
    click('Pick a date');
    click('Save');
    expect(await screen.findByText('Pick a date.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Reminder date'), { target: { value: '2026-11-01' } });
    click('Save');
    expect(await screen.findByText('Pick today or a later date.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Reminder date'), { target: { value: '2026-11-20' } });
    click('Save');
    await waitFor(() => expect(svc.logEnquiryContact).toHaveBeenCalledWith(expect.objectContaining({ followUpOn: '2026-11-20' })));
  });

  it('keeps a later reminder that was already set, and says so when another choice replaces it', async () => {
    svc.logEnquiryContact.mockResolvedValue(undefined);
    open(req({ followUpOn: '2026-11-12' }));
    click('Spoke, call again');
    expect(screen.getByLabelText('Reminder date')).toHaveValue('2026-11-12');
    click('Tomorrow');
    expect(screen.getByText('This replaces the reminder for 12 Nov.')).toBeInTheDocument();
    click('Pick a date');
    click('Save');
    await waitFor(() => expect(svc.logEnquiryContact).toHaveBeenCalledWith(expect.objectContaining({ followUpOn: '2026-11-12' })));
  });

  it('Wants to book saves the call for today, then opens booking', async () => {
    svc.logEnquiryContact.mockResolvedValue(undefined);
    const f = open();
    click('Wants to book');
    click('Save and book');
    await waitFor(() => expect(f.onBook).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' })));
    expect(svc.logEnquiryContact).toHaveBeenCalledWith({ requestId: 'r1', result: 'spoke', note: '', followUpOn: '2026-11-05' });
  });

  it('Not going ahead asks why, then closes without logging a call; Other needs a note', async () => {
    svc.closeEnquiry.mockResolvedValue(undefined);
    const f = open();
    click('Not going ahead');
    click('Close enquiry');
    expect(await screen.findByText('Choose why they are not going ahead.')).toBeInTheDocument();
    click('Other');
    click('Close enquiry');
    expect(await screen.findByText('Add a note for Other.')).toBeInTheDocument();
    click('Cost');
    fireEvent.change(screen.getByLabelText('Note (optional)'), { target: { value: 'Too far too' } });
    click('Close enquiry');
    await waitFor(() => expect(svc.closeEnquiry).toHaveBeenCalledWith('r1', 'cost', 'Too far too'));
    expect(svc.logEnquiryContact).not.toHaveBeenCalled();
    expect(f.onClosed).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }));
  });

  it('stays open with the offline message, and does not book, when the save fails', async () => {
    svc.logEnquiryContact.mockRejectedValue(new TypeError('Failed to fetch'));
    const f = open();
    click('Wants to book');
    click('Save and book');
    expect(await screen.findByText(/offline/i)).toBeInTheDocument();
    expect(f.onClose).not.toHaveBeenCalled();
    expect(f.onBook).not.toHaveBeenCalled();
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

describe('useEnquiryActions: WhatsApp after No reply', () => {
  function UpdateHost({ allowed }: { allowed: boolean }) {
    const actions = useEnquiryActions({ today: '2026-11-05', therapists: [], onBook: vi.fn(), onMessage: vi.fn(), canMessage: () => allowed });
    return (
      <>
        <button type="button" onClick={() => actions.updateRequest(req())}>
          update
        </button>
        {actions.sheets}
      </>
    );
  }
  it.each([true, false])('is offered only to someone who may be messaged (%s)', async (allowed) => {
    svc.logEnquiryContact.mockResolvedValue(undefined);
    render(<UpdateHost allowed={allowed} />);
    fireEvent.click(screen.getByRole('button', { name: 'update' }));
    fireEvent.click(screen.getByRole('button', { name: 'No reply' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    if (allowed) expect(await screen.findByRole('button', { name: 'Message on WhatsApp' })).toBeInTheDocument();
    else await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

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
