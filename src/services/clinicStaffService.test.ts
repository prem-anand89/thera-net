import { beforeEach, describe, expect, it, vi } from 'vitest';

const sent = vi.hoisted(() => ({ upsert: vi.fn(), update: vi.fn(), rows: [{ id: 's1' }] as unknown[] }));
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    from: () => ({
      upsert: async (row: unknown) => (sent.upsert(row), { error: null }),
      update: (row: unknown) => (sent.update(row), { eq: () => ({ select: async () => ({ data: sent.rows, error: null }) }) }),
    }),
  }),
}));
import { remoteClinicStaff } from '@/repositories/clinicStaffRemote';
import { createClinicStaffService } from './clinicStaffService';

const service = createClinicStaffService(remoteClinicStaff);
beforeEach(() => {
  sent.upsert.mockClear();
  sent.rows = [{ id: 's1' }];
});

describe('support staff shifts', () => {
  it('saving a name, phone or status never writes the shifts, so an older page cannot undo a change to them', async () => {
    await service.save('c1', { id: 's1', name: 'Ramesh', roleKind: 'front_desk', phone: '98', active: false });
    expect(sent.upsert.mock.calls[0][0]).toMatchObject({ id: 's1', phone: '98', active: false });
    expect(sent.upsert.mock.calls[0][0]).not.toHaveProperty('shift_schedule');
  });

  it('says so when the server changed nothing', async () => {
    await expect(service.updateShifts('s1', { mon: { kind: 'off' } })).resolves.toBeUndefined();
    sent.rows = [];
    await expect(service.updateShifts('s1', { mon: { kind: 'off' } })).rejects.toThrow(/set by an admin/);
  });
});
