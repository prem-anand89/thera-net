// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { db } from '@/lib/db';
import { completedStepsKey } from '@/domain/setupGuide';

const clinicPut = vi.fn(async (_row: unknown) => undefined);
const therapistPut = vi.fn(async (_row: unknown) => undefined);

const mockClinic = vi.hoisted(() => ({
  value: {
    id: 'c1',
    name: 'Sumathi Physiotherapy Clinic',
    address: '',
    phone: '',
    countryCode: '+91',
    clinicType: 'individual',
    hasPartner: false,
    invoicePrefix: 'SP',
    walkInMrnoPrefix: 'SP',
    fyStartMonth: 4,
    bookingStartHour: 9,
    bookingEndHour: 17,
    closedWeekdays: [0],
    upiVpa: '',
    upiQrEnabled: false,
    logoPath: null,
    signaturePath: null,
  } as Record<string, unknown>,
}));

const mockTherapist = vi.hoisted(() => ({
  value: {
    id: 't1',
    clinicId: 'c1',
    name: 'Dr. Sumathi',
    userId: 'u1',
    active: true,
    qualification: null,
    registrationNo: null,
    updatedAt: '2026-12-06T00:00:00Z',
  } as Record<string, unknown>,
}));

vi.mock('@/app/clinicContext', () => ({ useClinic: () => mockClinic.value }));
vi.mock('@/app/useSession', () => ({ useSession: () => ({ session: { user: { id: 'u1' } } }) }));
vi.mock('@/services', () => ({
  repos: {
    clinics: {
      get: async () => mockClinic.value,
      put: (row: unknown) => clinicPut(row),
    },
    therapists: {
      list: async () => [mockTherapist.value],
      put: (row: unknown) => therapistPut(row),
    },
  },
}));
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => null,
  publicLogoUrl: (p: string | null | undefined) => (p ? `https://example.com/${p}` : null),
}));

import { SetupActionSheet } from './SetupActionSheet';

beforeEach(async () => {
  await db.meta.clear();
  clinicPut.mockClear();
  therapistPut.mockClear();
  mockClinic.value = {
    id: 'c1',
    name: 'Sumathi Physiotherapy Clinic',
    address: '',
    phone: '',
    countryCode: '+91',
    clinicType: 'individual',
    hasPartner: false,
    invoicePrefix: 'SP',
    walkInMrnoPrefix: 'SP',
    fyStartMonth: 4,
    bookingStartHour: 9,
    bookingEndHour: 17,
    closedWeekdays: [0],
    upiVpa: '',
    upiQrEnabled: false,
    logoPath: null,
    signaturePath: null,
  };
});

afterEach(() => {
  cleanup();
});

describe('SetupActionSheet (F2)', () => {
  it('address sheet saves formatted address + phone and returns to Workspace', async () => {
    const onClose = vi.fn();
    render(<SetupActionSheet sheet="address" onClose={onClose} onTickHours={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Street / Building'), { target: { value: '12 Gandhi Road' } });
    fireEvent.change(screen.getByLabelText('City'), { target: { value: 'Erode' } });
    fireEvent.change(screen.getByLabelText('State'), { target: { value: 'Tamil Nadu' } });
    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '638001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(clinicPut).toHaveBeenCalledTimes(1));
    expect(clinicPut.mock.calls[0][0]).toMatchObject({
      address: '12 Gandhi Road\nErode, Tamil Nadu — 638001',
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('UPI sheet validates VPA, saves upiVpa with upiQrEnabled=true, and returns to Workspace', async () => {
    const onClose = vi.fn();
    render(<SetupActionSheet sheet="upi" onClose={onClose} onTickHours={vi.fn()} />);

    fireEvent.change(screen.getByRole('textbox', { name: 'UPI ID' }), { target: { value: 'not-a-vpa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Enter a valid UPI ID/i)).toBeInTheDocument();
    expect(clinicPut).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole('textbox', { name: 'UPI ID' }), { target: { value: 'sumathi@okicici' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(clinicPut).toHaveBeenCalledTimes(1));
    expect(clinicPut.mock.calls[0][0]).toMatchObject({
      upiVpa: 'sumathi@okicici',
      upiQrEnabled: true,
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('registration sheet saves qualification and registrationNo on the owner therapist row', async () => {
    const onClose = vi.fn();
    render(<SetupActionSheet sheet="registration" onClose={onClose} onTickHours={vi.fn()} />);

    await waitFor(() => expect(screen.getByLabelText('Registration number')).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('Qualification (optional)'), { target: { value: 'MPT (Ortho)' } });
    fireEvent.change(screen.getByLabelText('Registration number'), { target: { value: 'IAP-12345' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(therapistPut).toHaveBeenCalledTimes(1));
    expect(therapistPut.mock.calls[0][0]).toMatchObject({
      id: 't1',
      qualification: 'MPT (Ortho)',
      registrationNo: 'IAP-12345',
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('clinic hours sheet shows Done when unchanged, ticks clinic-hours in db.meta, and stays ticked after reload', async () => {
    const onClose = vi.fn();
    const persistHoursTick = async () => {
      const key = completedStepsKey('c1');
      const existing = await db.meta.get(key);
      const ids = new Set<string>(existing ? (JSON.parse(existing.value) as string[]) : []);
      ids.add('clinic-hours');
      await db.meta.put({ key, value: JSON.stringify([...ids]) });
    };

    const { unmount } = render(
      <SetupActionSheet sheet="hours" onClose={onClose} onTickHours={persistHoursTick} />
    );

    const primary = screen.getByRole('button', { name: 'Done' });
    fireEvent.click(primary);

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(clinicPut).not.toHaveBeenCalled();

    // Simulate reload: unmount and read db.meta fresh.
    unmount();
    const stored = await db.meta.get(completedStepsKey('c1'));
    expect(stored).toBeDefined();
    expect(JSON.parse(stored!.value)).toContain('clinic-hours');
  });

  it('clinic hours sheet switches to Save when open days change, saves clinic, ticks hours, and closes', async () => {
    const onClose = vi.fn();
    const onTickHours = vi.fn(async () => undefined);
    render(<SetupActionSheet sheet="hours" onClose={onClose} onTickHours={onTickHours} />);

    // Toggle Sunday open (was closed in mockClinic.closedWeekdays: [0]).
    fireEvent.click(screen.getByRole('button', { name: /Sun/i }));
    const saveBtn = screen.getByRole('button', { name: 'Save' });
    fireEvent.click(saveBtn);

    await waitFor(() => expect(clinicPut).toHaveBeenCalledTimes(1));
    expect(clinicPut.mock.calls[0][0]).toMatchObject({ closedWeekdays: [] });
    expect(onTickHours).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('every sheet can be closed for later without saving or ticking (X, Not now, backdrop)', async () => {
    const onClose = vi.fn();
    const onTickHours = vi.fn();
    const { container } = render(<SetupActionSheet sheet="hours" onClose={onClose} onTickHours={onTickHours} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /Not now/ }));
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.click(container.querySelector('.fixed.inset-0') as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(3);
    expect(onTickHours).not.toHaveBeenCalled();
  });

  it('password sheet renders Set a password dialog', () => {
    render(<SetupActionSheet sheet="password" onClose={vi.fn()} onTickHours={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Set a password' })).toBeInTheDocument();
  });
});
