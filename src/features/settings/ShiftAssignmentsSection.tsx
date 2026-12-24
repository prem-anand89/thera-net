import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos } from '@/services';
import { linkChip } from '@/components/ui';
import { useClinic } from '@/app/clinicContext';
import { ShiftCoverageGrid } from './ShiftCoverageGrid';
import { SoloWorkingHours } from './SoloWorkingHours';
import { SupportStaffShiftsCard } from './SupportStaffShiftsCard';

/**
 * The usual week: therapists, then support staff. Under today's table in Team › Attendance (`folding`), or a Shifts tab of
 * its own for a clinic without HR. Shift requests waiting are answered in Approvals, not here.
 */
export function ShiftAssignmentsSection({
  onOpenClinicHours,
  folding,
  reveal = false,
  onRevealed,
}: {
  onOpenClinicHours?: () => void;
  folding?: boolean;
  /** Arrived from a link to the shifts: open them and bring them into view, once. */
  reveal?: boolean;
  onRevealed?: () => void;
} = {}) {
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

  const ready = Boolean(therapists && templates && assignments);
  const box = useRef<HTMLDivElement>(null);
  const [expand, setExpand] = useState(0);
  useEffect(() => {
    if (!ready || !reveal) return;
    setExpand((n) => n + 1);
    onRevealed?.();
  }, [ready, reveal, onRevealed]);
  useEffect(() => {
    if (expand === 0) return;
    // Once the card has opened: on a phone the page is too short to scroll there before.
    const t = window.setTimeout(() => box.current?.scrollIntoView?.({ block: 'start' }), 0);
    return () => window.clearTimeout(t);
  }, [expand]);

  if (!therapists || !templates || !assignments) return null;

  return (
    <div ref={box} id="settings-card-team-shifts" className="scroll-mt-24 space-y-4" data-testid="shift-assignments-section">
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
          folding={folding}
          expandSignal={expand}
        />
      )}

      {/* 2. Non-clinical support & front-desk weekly shifts (Practice Pro HR only; never alters clinical coverage). */}
      <SupportStaffShiftsCard templates={templates} clinic={clinic} folding={folding} />

      <p className="px-4 text-label text-[var(--muted)]">
        Clinic opening hours and closed days:{' '}
        {onOpenClinicHours ? (
          <button
            type="button"
            onClick={onOpenClinicHours}
            className={linkChip}
          >
            Hours &amp; closures
          </button>
        ) : (
          <span className="font-medium text-[var(--ink)]">Hours &amp; booking → Hours &amp; closures</span>
        )}
      </p>
    </div>
  );
}
