import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos } from '@/services';
import { linkChip } from '@/components/ui';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { PendingShiftRequestsStrip } from './PendingShiftRequestsStrip';
import { ShiftCoverageGrid } from './ShiftCoverageGrid';
import { SoloWorkingHours } from './SoloWorkingHours';
import { SupportStaffShiftsCard } from './SupportStaffShiftsCard';

export function ShiftAssignmentsSection({ onOpenClinicHours }: { onOpenClinicHours?: () => void } = {}) {
  const clinic = useClinic();
  const { isAdmin, canManageHr } = usePermissions();
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const templates = useLiveQuery(() => repos.shiftTemplates.list(clinic.id, true), [clinic.id]);
  const assignments = useLiveQuery(
    () => repos.therapistShiftAssignments.listByClinic(clinic.id),
    [clinic.id]
  );

  const activeTherapists = useMemo(
    () => (therapists ?? []).filter((t) => t.active !== false),
    [therapists]
  );

  const pendingRequests = useMemo(
    () => (assignments ?? []).filter((a) => a.status === 'pending'),
    [assignments]
  );

  const approvedAssignments = useMemo(
    () => (assignments ?? []).filter((a) => a.status === 'approved'),
    [assignments]
  );

  if (!therapists || !templates || !assignments) return null;

  return (
    <div id="settings-card-team-shifts" className="scroll-mt-4 space-y-4" data-testid="shift-assignments-section">
      {/* 1. Pending Shift Requests Strip (admins, and managers with HR on; shows when pending requests exist) */}
      {(isAdmin || canManageHr) && (
        <PendingShiftRequestsStrip
          requests={pendingRequests}
          therapists={activeTherapists}
          templates={templates}
        />
      )}

      {/* 2. One therapist: just their week. Otherwise the Weekly shifts card. */}
      {activeTherapists.length === 1 ? (
        <SoloWorkingHours
          therapist={activeTherapists[0]}
          templates={templates}
          approvedAssignments={approvedAssignments}
          clinic={clinic}
        />
      ) : (
        <ShiftCoverageGrid
          therapists={activeTherapists}
          templates={templates}
          approvedAssignments={approvedAssignments}
          clinic={clinic}
        />
      )}

      {/* 3. Non-clinical support & front-desk weekly shifts (Clinic+ HR only; never alters clinical coverage). */}
      <SupportStaffShiftsCard templates={templates} clinic={clinic} />

      <p className="text-xs text-[var(--muted)]">
        Clinic opening hours and closed days are in{' '}
        {onOpenClinicHours ? (
          <button
            type="button"
            onClick={onOpenClinicHours}
            className={linkChip}
          >
            Hours &amp; booking → Hours &amp; closures
          </button>
        ) : (
          <span className="font-medium text-[var(--ink)]">Hours &amp; booking → Hours &amp; closures</span>
        )}
        .
      </p>
    </div>
  );
}
