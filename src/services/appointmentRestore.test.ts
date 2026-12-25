import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Appointment } from '@/domain/types';

const h = vi.hoisted(() => ({ rpc: vi.fn(), log: [] as string[] }));
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc: h.rpc }) }));
vi.mock('@/sync/engine', () => ({
  syncEngine: { syncAndWait: async () => void h.log.push('sync'), schedule: () => void h.log.push('schedule') },
}));
import { RESTORE_CHUNK, restoreAppointmentsOnServer } from './appointmentRestore';

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `a${i}`, clinicId: 'c1', patientName: 'P' })) as Appointment[];
const online = (value: boolean) => vi.stubGlobal('navigator', { onLine: value });

describe('restoreAppointmentsOnServer', () => {
  beforeEach(() => {
    h.log.length = 0;
    h.rpc.mockReset().mockImplementation(async (_name: string, args: { p_rows: unknown[] }) => {
      h.log.push('rpc');
      return { data: { restored: args.p_rows.length - 1, existing: 0, failed: [{ id: 'x', reason: 'Its patient is not on the server.' }] }, error: null };
    });
    online(true);
  });

  it('sends the other records first, then the appointments in chunks, and adds up the answers', async () => {
    const result = await restoreAppointmentsOnServer('c1', rows(RESTORE_CHUNK + 5));
    expect(h.log).toEqual(['sync', 'rpc', 'rpc', 'schedule']);
    expect(h.rpc.mock.calls[0][1].p_clinic_id).toBe('c1');
    expect(h.rpc.mock.calls[0][1].p_rows[0]).toMatchObject({ id: 'a0', clinic_id: 'c1', patient_name: 'P' });
    expect(result.restored).toBe(RESTORE_CHUNK + 3);
    expect(result.failed).toHaveLength(2);
  });

  it('offline, sends nothing and says to import again', async () => {
    online(false);
    const result = await restoreAppointmentsOnServer('c1', rows(1));
    expect(h.rpc).not.toHaveBeenCalled();
    expect(result.error).toMatch(/Import this file again/);
  });

  it('reports a refused call instead of throwing', async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: 'Only a clinic admin can restore appointments.', code: '42501' } });
    const result = await restoreAppointmentsOnServer('c1', rows(1));
    expect(result.restored).toBe(0);
    expect(result.error).toBeTruthy();
  });
});
