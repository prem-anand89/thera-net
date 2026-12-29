import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { linkChip, pillAccent, segBtn, segGroup } from '@/components/ui';
import { ShiftSheet } from './ShiftSheet';
import { ShiftTemplatesSection } from './ShiftTemplatesSection';
import { ShiftWeekView } from './ShiftWeekView';
import { SoloWorkingHours } from './SoloWorkingHours';
import { useSupportStaff } from './useSupportStaff';

/**
 * Team › Shifts: the clinic's usual week (by person or by day) and its shift types. A clinic with one therapist and no
 * support staff gets just that person's week. Shift requests waiting are answered in Approvals, not here.
 */
export function ShiftsTab({ onOpenClinicHours }: { onOpenClinicHours?: () => void } = {}) {
  const clinic = useClinic();
  const { canManageHr } = usePermissions();
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const templates = useLiveQuery(() => repos.shiftTemplates.list(clinic.id, true), [clinic.id]);
  const assignments = useLiveQuery(() => repos.therapistShiftAssignments.listByClinic(clinic.id), [clinic.id]);
  // Support staff belong to HR and are read from the server; without them the therapists still show.
  const { staff, error } = useSupportStaff(clinic.id, canManageHr);
  const [part, setPart] = useState<'week' | 'types'>('week');
  const [several, setSeveral] = useState(false);

  const active = useMemo(() => (therapists ?? []).filter((t) => t.active !== false), [therapists]);
  const activeStaff = useMemo(() => (staff ?? []).filter((s) => s.active && !s.deleted), [staff]);
  const approved = useMemo(() => (assignments ?? []).filter((a) => a.status === 'approved'), [assignments]);

  if (!therapists || !templates || !assignments) return null;

  const clinicHours = (
    <p className="px-1 text-label text-[var(--muted)]">
      Clinic opening hours and closed days:{' '}
      {onOpenClinicHours ? (
        <button type="button" onClick={onOpenClinicHours} className={linkChip}>
          Hours &amp; closures
        </button>
      ) : (
        <span className="font-medium text-[var(--ink)]">Hours &amp; booking → Hours &amp; closures</span>
      )}
    </p>
  );

  if (active.length === 1 && activeStaff.length === 0) {
    return (
      <div id="settings-card-team-shifts" className="scroll-mt-24 space-y-4" data-testid="shifts-tab">
        <SoloWorkingHours therapist={active[0]} templates={templates} approvedAssignments={approved} clinic={clinic} />
        <ShiftTemplatesSection />
        {clinicHours}
      </div>
    );
  }

  return (
    <div id="settings-card-team-shifts" className="scroll-mt-24 space-y-4" data-testid="shifts-tab">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className={segGroup} role="group" aria-label="Shifts">
          <button type="button" aria-pressed={part === 'week'} className={segBtn(part === 'week')} onClick={() => setPart('week')}>
            Week
          </button>
          <button type="button" aria-pressed={part === 'types'} className={segBtn(part === 'types')} onClick={() => setPart('types')}>
            Shift types
          </button>
        </div>
        {part === 'week' && active.length + activeStaff.length > 1 && (
          <button type="button" className={pillAccent} onClick={() => setSeveral(true)}>
            Set for several
          </button>
        )}
      </div>
      {part === 'week' ? (
        <ShiftWeekView therapists={active} staff={activeStaff} staffError={error} templates={templates} approved={approved} clinic={clinic} />
      ) : (
        <ShiftTemplatesSection />
      )}
      {clinicHours}
      {several && <ShiftSheet open therapistId={null} staff={activeStaff} onClose={() => setSeveral(false)} />}
    </div>
  );
}
