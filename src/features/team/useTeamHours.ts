import { useLiveQuery } from 'dexie-react-hooks';
import { repos } from '@/services';
import { hasCustomShifts, shouldShowWorkingHours } from '@/features/settings/sections';

/** Whether this clinic shows its weekly shifts (2+ active therapists, or custom shifts already set) and how many shift requests wait. */
export function useTeamHours(clinicId: string): { showHours: boolean; pendingShifts: number } {
  const therapists = useLiveQuery(() => repos.therapists.list(clinicId, true), [clinicId]);
  const assignments = useLiveQuery(() => repos.therapistShiftAssignments.listByClinic(clinicId), [clinicId]);
  const templates = useLiveQuery(() => repos.shiftTemplates.list(clinicId, true), [clinicId]);
  const active = (therapists ?? []).filter((t) => t.active !== false);
  const showHours = shouldShowWorkingHours(
    active.length,
    hasCustomShifts({ therapists: active, shiftAssignments: assignments ?? [], shiftTemplates: templates ?? [] })
  );
  return { showHours, pendingShifts: (assignments ?? []).filter((a) => a.status === 'pending').length };
}
