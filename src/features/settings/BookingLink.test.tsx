// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Clinic } from '@/domain/types';

const clinic = { id: 'c', name: 'Apex', bookingSlug: null, onlineBookingEnabled: true } as unknown as Clinic;
const put = vi.fn(async (_c: unknown) => {});
const update = vi.fn((_values: unknown) => {});
let answer: { error: { code: string; message: string } | null } = { error: null };
vi.mock('@/app/clinicContext', () => ({ useClinic: () => clinic }));
vi.mock('@/services', () => ({ repos: { clinics: { get: async () => clinic, put: (c: unknown) => put(c) } } }));
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({ from: () => ({ update: (v: unknown) => (update(v), { eq: async () => answer }), select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) }),
}));

import { PatientCommsSection } from './BookingSections';

const type = (link: string) => fireEvent.change(screen.getByPlaceholderText('my-clinic-name'), { target: { value: link } });

describe('Booking link', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    answer = { error: null };
  });
  afterEach(cleanup);

  it('is asked of the server first, and is not saved when another clinic has it', async () => {
    answer = { error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
    render(<PatientCommsSection onDirtyChange={vi.fn()} />);
    type('apex');
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    expect(await screen.findByText(/already taken by another clinic. Try another link \(for example, apex-2\)/)).toBeInTheDocument();
    expect(put).not.toHaveBeenCalled();
    type('apex-2');
    expect(screen.queryByText(/already taken/)).toBeNull();
  });

  it('is saved once the server has it', async () => {
    render(<PatientCommsSection onDirtyChange={vi.fn()} />);
    type('apex');
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(put).toHaveBeenCalledWith(expect.objectContaining({ bookingSlug: 'apex' })));
    expect(update).toHaveBeenCalledWith({ booking_slug: 'apex' });
  });
});
