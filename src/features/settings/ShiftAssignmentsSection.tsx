import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos } from '@/services';
import { linkChip } from '@/components/ui';
import { useClinic } from '@/app/clinicContext';
import { ShiftCoverageGrid } from './ShiftCoverageGrid';
import { SoloWorkingHours } from './SoloWorkingHours';
import { SupportStaffShiftsCard } from './SupportStaffShiftsCard';

/** Team › Shifts: the usual week. Shift requests waiting are answered in Approvals, not here. */
export function ShiftAssignmentsSection({ onOpenClinicHours }: { onOpenClinicHours?: () => void } = {}) {
  const clinic = useClinic();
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

  const approvedAssignments = useMemo(
    () => (assignments ?? []).filter((a) => a.status === 'approved'),
    [assignments]
  );

  if (!therapists || !templates || !assignments) return null;

  return (
    <div id="settings-card-team-shifts" className="scroll-mt-4 space-y-4" data-testid="shift-assignments-section">
      {/* 1. One therapist: just their week. Otherwise the Weekly shifts card. */}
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

      {/* 2. Non-clinical support & front-desk weekly shifts (Clinic+ HR only; never alters clinical coverage). */}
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
