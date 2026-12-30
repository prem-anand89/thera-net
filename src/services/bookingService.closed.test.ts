import { afterEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc }) }));
vi.mock('@/sync/engine', () => ({ syncEngine: { schedule: vi.fn() } }));

import { BookingClosedError, bookingService } from './bookingService';

afterEach(() => rpc.mockReset());

describe('a closed booking page and a failed request are told apart', () => {
  it("the server's refusal is a BookingClosedError", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'This booking page is not available.' } });
    await expect(bookingService.getBookingClinicInfo('x')).rejects.toBeInstanceOf(BookingClosedError);
    await expect(bookingService.listBookingTherapists('x')).rejects.toBeInstanceOf(BookingClosedError);
  });
  it('a network failure or a busy server is not', async () => {
    for (const error of [{ code: '', message: 'TypeError: Failed to fetch' }, { code: 'P0001', message: 'Too many attempts. Please try again shortly.' }]) {
      rpc.mockResolvedValue({ data: null, error });
      await expect(bookingService.getBookingClinicInfo('x')).rejects.not.toBeInstanceOf(BookingClosedError);
    }
  });
});
