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

export const CLINIC_STAFF_CHANGED_EVENT = 'theranet:clinic-staff-changed';

function notifyStaffChanged() {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(CLINIC_STAFF_CHANGED_EVENT));
  }
}

export function createClinicStaffService(repo: ClinicStaffRepo) {
  return {
    list: (clinicId: UUID) => repo.list(clinicId),

    /** The signed-in login's own staff record, or null when there is none or it cannot be read (offline, HR off). */
    async mine(clinicId: UUID): Promise<ClinicStaff | null> {
      try {
        return await repo.mine(clinicId);
      } catch {
        return null;
      }
    },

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
      notifyStaffChanged();
      return record;
    },

    async updateShifts(id: UUID, shiftSchedule: StaffShiftSchedule): Promise<void> {
      await repo.updateShifts(id, shiftSchedule);
      notifyStaffChanged();
    },

    async remove(id: UUID): Promise<void> {
      await repo.remove(id);
      notifyStaffChanged();
    },
  };
}

