import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { repos, therapistPayService } from '@/services';
import { clinicToday } from '@/domain/clinicRegion';
import { SheetDialog, btnPrimary, btnSecondary } from '@/components/ui';
import { PayPlanSheet } from '@/features/reports/PayPlanSheet';
import { ShiftSheet } from './ShiftSheet';

/**
 * Shown once, right after a person who treats patients is added: their working hours, then (admins) their pay plan.
 * Both can be skipped; nothing about it stays on the Team page afterwards. Each sheet is the same one used elsewhere.
 */
export function QuickSetupSheet({ therapistId, onClose }: { therapistId: string; onClose: () => void }) {
  const clinic = useClinic();
  const { canEditPayPlans } = usePermissions();
  const therapist = useLiveQuery(
    async () => (await repos.therapists.list(clinic.id, true)).find((t) => t.id === therapistId),
    [clinic.id, therapistId]
  );
  const rules = useLiveQuery(() => (canEditPayPlans ? therapistPayService.listRules(clinic.id) : []), [clinic.id, canEditPayPlans]);
  const [hoursOpen, setHoursOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);

  if (!therapist) return null;
  const first = therapist.name.split(/\s+/)[0];

  return (
    <>
      <SheetDialog
        open={!hoursOpen && !payOpen}
        title={`${therapist.name} is added`}
        onClose={onClose}
        footer={<button type="button" className={btnPrimary} onClick={onClose}>Done</button>}
      >
        <p className="mb-3 text-sm text-[var(--ink)]">
          Two things help from day one. Both are optional and can be set later from {first}&apos;s card or Numbers › Payouts.
        </p>
        <div className="flex flex-col gap-2">
          <button type="button" className={btnSecondary} onClick={() => setHoursOpen(true)}>
            {therapist.workingHours ? 'Working hours ✓ Change' : 'Set working hours'}
          </button>
          {canEditPayPlans && rules !== undefined && (
            <button type="button" className={btnSecondary} onClick={() => setPayOpen(true)}>
              {rules.some((r) => r.therapistId === therapistId && !r.deleted) ? 'Pay plan ✓ Change' : 'Set pay plan'}
            </button>
          )}
        </div>
      </SheetDialog>
      {hoursOpen && <ShiftSheet open therapistId={therapistId} onClose={() => setHoursOpen(false)} />}
      {payOpen && rules !== undefined && (
        <PayPlanSheet
          clinicId={clinic.id}
          therapistId={therapistId}
          name={therapist.name}
          rules={rules.filter((r) => r.therapistId === therapistId)}
          current={null}
          defaultFrom={`${clinicToday(clinic).slice(0, 7)}-01`}
          onDone={() => setPayOpen(false)}
          onSaved={() => undefined}
        />
      )}
    </>
  );
}
