import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc }) }));
vi.mock('@/sync/engine', () => ({ syncEngine: { schedule: vi.fn() } }));
vi.mock('@/sync/pendingLinks', () => ({ enqueueAppointmentLink: vi.fn() }));
vi.mock('@/lib/pdfShare', () => ({ openPatientWhatsAppChat: vi.fn() }));

import { bookingService } from './bookingService';

const days = { '1': { templateId: 'm', breakStartMinute: null } };
beforeEach(() => vi.stubGlobal('navigator', { onLine: true }));
beforeEach(() => rpc.mockReset().mockResolvedValue({ data: 'r1', error: null }));

describe('custom hours', () => {
  it('sends which days are on a shift type, and nothing about them for clinic hours', async () => {
    await bookingService.assignCustomHours('t1', { '1': [[540, 780]] }, days);
    expect(rpc).toHaveBeenLastCalledWith('assign_custom_hours', { p_therapist_id: 't1', p_custom_hours: { '1': [[540, 780]] }, p_day_shifts: days });
    await bookingService.assignCustomHours('t1', null);
    expect(rpc).toHaveBeenLastCalledWith('assign_custom_hours', { p_therapist_id: 't1', p_custom_hours: null });
    await bookingService.requestCustomHours('t1', { '1': [[540, 780]] }, 'why', days);
    expect(rpc).toHaveBeenLastCalledWith('request_custom_hours', { p_therapist_id: 't1', p_custom_hours: { '1': [[540, 780]] }, p_note: 'why', p_day_shifts: days });
  });
});
