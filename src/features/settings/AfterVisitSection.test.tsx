// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Clinic } from '@/domain/types';

const clinicRef: { current: Partial<Clinic> } = { current: {} };
const put = vi.fn(async (row: Partial<Clinic>) => {
  clinicRef.current = row;
});
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinicRef.current }));
vi.mock('@/services', () => ({
  repos: { clinics: { get: async () => clinicRef.current, put: (row: Partial<Clinic>) => put(row) } },
  visitService: { recomputeUninvoicedSplits: async () => ({ updated: 0 }) },
}));
// Without Supabase env (CI has no .env) toFriendlyMessage answers every error with the offline message.
vi.mock('@/lib/env', () => ({ hasSupabaseConfig: true }));
/** The server's answer to a new booking link. */
let linkAnswer: { error: { code: string; message: string } | null } = { error: null };
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ from: () => ({ update: () => ({ eq: async () => linkAnswer }) }), auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } }), publicLogoUrl: () => null }));

import { AfterVisitSection } from './ClinicSections';
import { PatientCommsSection } from './BookingSections';

beforeEach(() => {
  clinicRef.current = { id: 'c1', name: 'Physio Clinic', clinicalDocsEnabled: false, enablePatientComms: false, googleReviewUrl: null, bookingSlug: 'physio', onlineBookingEnabled: true };
  put.mockClear();
});
afterEach(cleanup);

describe('After a visit', () => {
  it('holds the clinical notes prompt and the feedback request as two switches', () => {
    render(<AfterVisitSection onDirtyChange={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'After a visit' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Remind therapists to write clinical notes' })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: 'Ask patients for feedback' })).not.toBeChecked();
    expect(screen.queryByPlaceholderText('https://g.page/r/…/review')).toBeNull();
  });

  it('saves switches immediately and saves the Google review link on Save, showing it only while feedback is on', async () => {
    render(<AfterVisitSection onDirtyChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Remind therapists to write clinical notes' }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][0]).toMatchObject({ clinicalDocsEnabled: true });

    fireEvent.click(screen.getByRole('switch', { name: 'Ask patients for feedback' }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
    expect(put.mock.calls[1][0]).toMatchObject({ enablePatientComms: true });

    fireEvent.change(screen.getByPlaceholderText('https://g.page/r/…/review'), { target: { value: 'https://g.page/r/abc/review' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(3));
    expect(put.mock.calls[2][0]).toMatchObject({
      clinicalDocsEnabled: true,
      enablePatientComms: true,
      googleReviewUrl: 'https://g.page/r/abc/review',
    });
  });

  it('offers which visits to remind about only while reminders are on, starting at key visits', async () => {
    const view = render(<AfterVisitSection onDirtyChange={vi.fn()} />);
    expect(screen.queryByRole('radiogroup', { name: 'Remind about notes for' })).toBeNull();
    view.unmount();
    clinicRef.current = { ...clinicRef.current, clinicalDocsEnabled: true };
    render(<AfterVisitSection onDirtyChange={vi.fn()} />);
    expect(screen.getByRole('radio', { name: 'Key visits only' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Every visit' }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][0]).toMatchObject({ noteReminders: 'every' });
    expect(screen.getByText('Every visit without a note is flagged.')).toBeInTheDocument();
  });

  it('keeps a saved review link when feedback is switched off, and shows it again when switched back on', async () => {
    clinicRef.current = { ...clinicRef.current, enablePatientComms: true, googleReviewUrl: 'https://g.page/r/abc/review' };
    render(<AfterVisitSection onDirtyChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Ask patients for feedback' }));
    await waitFor(() => expect(screen.queryByPlaceholderText('https://g.page/r/…/review')).toBeNull());
    fireEvent.click(screen.getByRole('switch', { name: 'Ask patients for feedback' }));
    await waitFor(() =>
      expect(screen.getByPlaceholderText('https://g.page/r/…/review')).toHaveValue('https://g.page/r/abc/review')
    );
  });
});

describe('Online booking page', () => {
  it('is only about the booking link: no feedback switch and no review link', () => {
    render(<PatientCommsSection onDirtyChange={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Online booking page' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('my-clinic-name')).toHaveValue('physio');
    expect(screen.queryByText('Feedback')).toBeNull();
    expect(screen.queryByText('Google review link')).toBeNull();
  });

  it('on a plan without online booking, says which plan has it instead of showing a switch that does nothing', () => {
    render(<PatientCommsSection onDirtyChange={vi.fn()} allowed={false} />);
    expect(screen.getByRole('heading', { name: 'Online booking page' })).toBeInTheDocument();
    expect(screen.getByText('Available on Solo and above.')).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Let patients book online' })).toBeNull();
  });
});

describe('Booking link', () => {
  const linkInput = () => screen.getByPlaceholderText('my-clinic-name');

  it('changing a link that already exists asks first; Cancel saves nothing', async () => {
    render(<PatientCommsSection onDirtyChange={vi.fn()} />);
    fireEvent.change(linkInput(), { target: { value: 'physio-care' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Anyone using the old link will no longer reach your booking page.');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change link' }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][0]).toMatchObject({ bookingSlug: 'physio-care' });
  });

  it('with booking on, an empty link cannot be saved: it says to add one or turn booking off', () => {
    render(<PatientCommsSection onDirtyChange={vi.fn()} />);
    fireEvent.change(linkInput(), { target: { value: '' } });
    expect(screen.getByText('Add a booking link, or turn online booking off.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('turning booking off asks first, hides the link and keeps it for next time', async () => {
    render(<PatientCommsSection onDirtyChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Let patients book online' }));
    expect(screen.queryByPlaceholderText('my-clinic-name')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Turn off online booking?');
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][0]).toMatchObject({ onlineBookingEnabled: false, bookingSlug: 'physio' });
  });

  it('turning booking on is its own switch and never touches feedback', async () => {
    clinicRef.current = { ...clinicRef.current, onlineBookingEnabled: false, enablePatientComms: false };
    render(<PatientCommsSection onDirtyChange={vi.fn()} />);
    expect(screen.queryByPlaceholderText('my-clinic-name')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Let patients book online' }));
    expect(linkInput()).toHaveValue('physio');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(put.mock.calls[0][0]).toMatchObject({ onlineBookingEnabled: true, enablePatientComms: false });
  });

  it('setting a link for the first time saves without asking', async () => {
    clinicRef.current = { ...clinicRef.current, bookingSlug: null };
    render(<PatientCommsSection onDirtyChange={vi.fn()} />);
    fireEvent.change(linkInput(), { target: { value: 'physio' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('suggests a slug from the edited clinic name when turning booking on with no saved slug, and reports a taken slug clearly', async () => {
    clinicRef.current = { ...clinicRef.current, onlineBookingEnabled: false, bookingSlug: null, name: 'Old Name' };
    render(<PatientCommsSection onDirtyChange={vi.fn()} clinicName="Sumathi Physio Clinic!" />);
    fireEvent.click(screen.getByRole('switch', { name: 'Let patients book online' }));
    expect(linkInput()).toHaveValue('sumathi-physio-clinic');

    linkAnswer = { error: { code: '23505', message: 'duplicate key value violates unique constraint "clinics_booking_slug_key"' } };
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/already taken by another clinic/i)).toBeInTheDocument();
    linkAnswer = { error: null };
  });
});

