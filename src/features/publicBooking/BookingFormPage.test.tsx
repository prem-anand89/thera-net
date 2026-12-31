// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { addDays } from '@/domain/schedule';
import { clinicNow } from '@/domain/publicBookingDays';

vi.mock('@tanstack/react-router', () => ({
  useParams: () => ({ clinicSlug: 'test-clinic' }),
}));

vi.mock('@/lib/env', () => ({
  hasSupabaseConfig: true,
}));

vi.mock('@/lib/supabase', () => ({
  publicLogoUrl: () => null,
}));

let mockClinicNowTime = { dateIso: '2026-10-13', minutes: 10 * 60 };

vi.mock('@/domain/publicBookingDays', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/domain/publicBookingDays')>();
  return {
    ...actual,
    clinicNow: () => mockClinicNowTime,
  };
});

const getBookingClinicContact = vi.fn(async (): Promise<{ name: string; phone: string } | null> => null);

const mockClinicInfo = {
  name: 'Sunrise Wellness',
  phone: '+91 9800000001',
  logoPath: null,
  slotDurationMinutes: 30,
  bookingStartHour: 9,
  bookingEndHour: 11, // 4 slots: 09:00, 09:30, 10:00, 10:30
};

const mockTherapists = [{ id: 't1', name: 'Dr. Asha' }];

let mockAvailability = {
  closedWeekdays: [] as number[],
  closedDates: [] as { date: string; label: string }[],
  appointments: [] as { scheduled_at: string; therapist_id: string; duration_minutes?: number }[],
  therapistHours: {} as Record<string, unknown>,
};

const submitAppointmentRequest = vi.fn(async () => ({ success: true }));

vi.mock('@/services', () => ({
  bookingService: {
    getBookingClinicInfo: vi.fn(async () => mockClinicInfo),
    listBookingTherapists: vi.fn(async () => mockTherapists),
    getBookingClinicContact: () => getBookingClinicContact(),
    getBookingAvailability: vi.fn(async () => mockAvailability),
    submitAppointmentRequest: (...args: unknown[]) => submitAppointmentRequest(...(args as [])),
  },
}));

import { BookingFormPage } from './BookingFormPage';
import { bookingService } from '@/services';

describe('BookingFormPage', () => {
  beforeEach(() => {
    mockAvailability = {
      closedWeekdays: [],
      closedDates: [],
      appointments: [],
      therapistHours: {},
    };
    submitAppointmentRequest.mockClear();
    window.scrollTo = vi.fn();
    mockClinicNowTime = { dateIso: '2026-10-13', minutes: 10 * 60 };
  });

  afterEach(() => {
    cleanup();
  });

  it('shows "Join the waitlist" on a fully booked future day', async () => {
    const today = clinicNow().dateIso;
    const tomorrow = addDays(today, 1);

    // Populate all slots for tomorrow so day is fully booked
    mockAvailability.appointments = [
      { scheduled_at: `${tomorrow}T09:00:00`, therapist_id: 't1', duration_minutes: 30 },
      { scheduled_at: `${tomorrow}T09:30:00`, therapist_id: 't1', duration_minutes: 30 },
      { scheduled_at: `${tomorrow}T10:00:00`, therapist_id: 't1', duration_minutes: 30 },
      { scheduled_at: `${tomorrow}T10:30:00`, therapist_id: 't1', duration_minutes: 30 },
    ];

    render(<BookingFormPage />);

    // Wait for clinic name to be loaded
    expect(await screen.findByText('Sunrise Wellness')).toBeInTheDocument();

    // Look for tomorrow button in the strip and click it
    const dateButtons = screen.getAllByRole('button', { name: new RegExp(new Date(`${tomorrow}T00:00:00`).getDate().toString()) });
    const tomorrowBtn = dateButtons.find((btn) => btn.getAttribute('aria-label')?.includes(tomorrow.slice(8, 10)) || btn.textContent?.includes(new Date(`${tomorrow}T00:00:00`).getDate().toString()));
    expect(tomorrowBtn).toBeDefined();
    fireEvent.click(tomorrowBtn!);

    // Should indicate no times left and prompt for waitlist
    expect(await screen.findByText(/No times left/i)).toBeInTheDocument();
    expect(screen.getByText(/Fill in your details below to join the waitlist/i)).toBeInTheDocument();

    // The submit button should say "Join the waitlist"
    const submitBtn = screen.getByRole('button', { name: 'Join the waitlist' });
    expect(submitBtn).toBeInTheDocument();
  });

  it('warns instead of showing everything as open when live availability cannot be loaded, and can retry', async () => {
    vi.mocked(bookingService.getBookingAvailability).mockRejectedValueOnce(new Error('network'));
    render(<BookingFormPage />);
    expect(await screen.findByText('Sunrise Wellness')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't check live availability/);

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await vi.waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('normalizes phone with leading 0 or pasted +91 upon submission', async () => {
    render(<BookingFormPage />);
    expect(await screen.findByText('Sunrise Wellness')).toBeInTheDocument();

    // Switch to flexible scheduling mode to avoid needing specific slot clicks
    fireEvent.click(screen.getByRole('button', { name: /Flexible/i }));

    // Fill in name and phone with leading 0
    fireEvent.change(screen.getByLabelText(/Patient’s name/), { target: { value: 'Priya Sharma' } });
    fireEvent.change(screen.getByLabelText(/Phone number/i), { target: { value: '098765 43210' } });

    fireEvent.click(screen.getByRole('button', { name: /Request appointment/i }));

    expect(submitAppointmentRequest).toHaveBeenCalledWith(
      'test-clinic',
      'Priya Sharma',
      '+91 9876543210', // Normalized!
      null,
      null,
      null,
      null,
      null,
      'any',
      false
    );

    expect(await screen.findByText('Request sent')).toBeInTheDocument();
  });

  it('keeps the phone and clears the rest when "Book for someone else" is clicked', async () => {
    render(<BookingFormPage />);
    expect(await screen.findByText('Sunrise Wellness')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Flexible/i }));
    fireEvent.change(screen.getByLabelText(/Patient’s name/), { target: { value: 'Anand Patel' } });
    fireEvent.change(screen.getByLabelText(/Phone number/i), { target: { value: '9876543210' } });

    fireEvent.click(screen.getByRole('button', { name: /Request appointment/i }));
    expect(await screen.findByText('Request sent')).toBeInTheDocument();

    // Click "Book for someone else"
    fireEvent.click(screen.getByRole('button', { name: /Book for someone else/i }));

    // Form is back to initial state
    expect(await screen.findByLabelText(/Patient’s name/)).toHaveValue('');
    expect(screen.getByLabelText(/Phone number/i)).toHaveValue('9876543210');
  });

  it('disables today in the 14-day strip when visited after closing (8 PM)', async () => {
    mockClinicNowTime = { dateIso: '2026-10-13', minutes: 20 * 60 }; // 8:00 PM (clinic closes at 11:00 AM in mockClinicInfo)
    render(<BookingFormPage />);

    expect(await screen.findByText('Sunrise Wellness')).toBeInTheDocument();

    const todayBtn = screen.getByRole('button', { name: /hours ended for today/i });
    expect(todayBtn).toBeDisabled();
    expect(todayBtn).toHaveAttribute('aria-label', expect.stringContaining('hours ended for today'));
  });

  it('a dropped connection offers Try again and never says the page is closed', async () => {
    vi.mocked(bookingService.getBookingClinicInfo).mockRejectedValueOnce(new Error('TypeError: Failed to fetch'));
    render(<BookingFormPage />);
    expect(await screen.findByText('Couldn’t load the booking page')).toBeInTheDocument();
    expect(screen.queryByText(/Online booking is not available/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Sunrise Wellness')).toBeInTheDocument();
  });

  it("the clinic's own closed answer still says so", async () => {
    vi.mocked(bookingService.getBookingClinicInfo).mockRejectedValueOnce(Object.assign(new Error('This booking page is not available.'), { name: 'BookingClosedError' }));
    render(<BookingFormPage />);
    expect(await screen.findByText(/Online booking is not available/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('after sending: whose number it will answer on, when the clinic replies, and Call and WhatsApp', async () => {
    mockClinicNowTime = { dateIso: '2026-10-13', minutes: 20 * 60 };
    render(<BookingFormPage />);
    fireEvent.click(await screen.findByRole('button', { name: /flexible/i }));
    fireEvent.change(screen.getByLabelText(/name/i), { target: { value: 'Sample Patient' } });
    fireEvent.change(screen.getByLabelText(/Phone number/i), { target: { value: '9876543210' } });
    fireEvent.click(screen.getByRole('button', { name: /Request appointment/i }));
    expect(await screen.findByText('The clinic is closed now. It opens tomorrow at 9:00 AM and will reply after that.')).toBeInTheDocument();
    expect(screen.getByText('+91 9876543210')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Call Sunrise Wellness' })).toHaveAttribute('href', 'tel:+919800000001');
    expect(screen.getByRole('link', { name: 'WhatsApp Sunrise Wellness' }).getAttribute('href')).toContain('wa.me/919800000001');
  });

  it("a switched-off page gives the clinic's number, and no WhatsApp for a landline", async () => {
    vi.mocked(bookingService.getBookingClinicInfo).mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'BookingClosedError' }));
    getBookingClinicContact.mockResolvedValueOnce({ name: 'Sunrise Wellness', phone: '040 2345 6789 / 9800000001' });
    render(<BookingFormPage />);
    expect(await screen.findByRole('link', { name: 'Call Sunrise Wellness' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /WhatsApp/ })).toBeNull();
  });

  describe('day and time', () => {
    const fill = () => {
      fireEvent.change(screen.getByLabelText(/Patient’s name/), { target: { value: 'Sample Patient' } });
      fireEvent.change(screen.getByLabelText(/Phone number/i), { target: { value: '9876543210' } });
    };
    it('opens on the first day with a free time, showing free times only', async () => {
      // 10:00 now and an hour's notice: nothing left today (last start 10:30), so tomorrow, where 9:00 is taken.
      mockAvailability.appointments = [{ scheduled_at: '2026-10-14T09:00:00', therapist_id: 't1', duration_minutes: 30 }];
      render(<BookingFormPage />);
      expect(await screen.findByRole('button', { name: /14 October/ })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('button', { name: '9:30 AM' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^9:00 AM/ })).toBeNull();
    });
    it('asks for a time before sending, and takes Any time as an answer', async () => {
      render(<BookingFormPage />);
      await screen.findByText('Sunrise Wellness');
      fill();
      fireEvent.click(screen.getByRole('button', { name: 'Request appointment' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Please choose a time, or Any time.');
      expect(submitAppointmentRequest).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Any time that day' }));
      expect(screen.queryByRole('alert')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Request appointment' }));
      await vi.waitFor(() => expect(submitAppointmentRequest).toHaveBeenCalledWith('test-clinic', 'Sample Patient', '+91 9876543210', null, null, null, '2026-10-14', null, 'any', false));
    });
    it('sends the time that was tapped', async () => {
      render(<BookingFormPage />);
      fireEvent.click(await screen.findByRole('button', { name: '9:30 AM' }));
      fill();
      fireEvent.click(screen.getByRole('button', { name: 'Request appointment' }));
      await vi.waitFor(() => expect(submitAppointmentRequest).toHaveBeenCalledWith('test-clinic', 'Sample Patient', '+91 9876543210', null, null, null, '2026-10-14', '9:30 AM', null, false));
    });
  });
});
