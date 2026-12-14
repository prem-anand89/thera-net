import type { ClinicStaff, StaffRoleKind, StaffShiftSchedule } from '@/domain/clinicStaff';
import type { ClinicStaffRepo } from '@/repositories/clinicStaffRemote';
import type { UUID } from '@/domain/types';

export interface SaveClinicStaffInput {
  id?: UUID;
  name: string;
  roleKind: StaffRoleKind;
  userId?: UUID | null;
  phone?: string | null;
  joinedDate?: string | null;
  shiftSchedule?: StaffShiftSchedule;
  active?: boolean;
}

export function createClinicStaffService(repo: ClinicStaffRepo) {
  return {
    list: (clinicId: UUID) => repo.list(clinicId),

    async save(clinicId: UUID, input: SaveClinicStaffInput): Promise<ClinicStaff> {
      const name = input.name.trim();
      if (!name) throw new Error('Name is required.');
      const record: ClinicStaff = {
        id: input.id ?? crypto.randomUUID(),
        clinicId,
        userId: input.userId ?? null,
        name,
        roleKind: input.roleKind,
        phone: input.phone?.trim() || null,
        joinedDate: input.joinedDate?.trim() || null,
        shiftSchedule: input.shiftSchedule ?? {},
        active: input.active ?? true,
        deleted: false,
        updatedAt: new Date().toISOString(),
      };
      await repo.put(record);
      return record;
    },

    updateShifts: (id: UUID, shiftSchedule: StaffShiftSchedule) => repo.updateShifts(id, shiftSchedule),

    remove: (id: UUID) => repo.remove(id),
  };
}

