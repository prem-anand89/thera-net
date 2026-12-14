import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { repos, therapistPayService } from '@/services';
import { toFriendlyMessage } from '@/lib/errors';
import { clinicCountryCode, clinicToday } from '@/domain/clinicRegion';
import { therapistReadiness, type ReadinessItem } from '@/domain/teamReadiness';
import { buildInviteWhatsAppUrl } from '@/domain/teamInvite';
import { PhoneField } from '@/components/PhoneField';
import { Field, SheetDialog, btnPrimary, btnSecondary, inputCls } from '@/components/ui';
import { PayPlanSheet } from '@/features/reports/PayPlanSheet';
import { ShiftSheet } from './ShiftSheet';

type Step = 'details' | 'hours' | 'pay' | 'done';

/** The step to open on: the first thing still missing, or the summary. */
function firstStep(missing: ReadinessItem[], canPay: boolean): Step {
  if (missing.includes('joining_date') || missing.includes('phone')) return 'details';
  if (missing.includes('hours')) return 'hours';
  if (missing.includes('pay') && canPay) return 'pay';
  return 'done';
}

/**
 * Finish setting up a team member: joining date and phone, working hours, then (admins) the pay plan. Every step can
 * be skipped; what was saved stays saved. Reopened from the member card's "Finish setup" and its missing-item pills.
 */
export function QuickSetupSheet({ therapistId, onClose, email }: { therapistId: string; onClose: () => void; email?: string | null }) {
  const clinic = useClinic();
  const { canEditPayPlans } = usePermissions();
  const therapist = useLiveQuery(async () => (await repos.therapists.list(clinic.id, true)).find((t) => t.id === therapistId), [clinic.id, therapistId]);
  const rules = useLiveQuery(() => (canEditPayPlans ? therapistPayService.listRules(clinic.id) : []), [clinic.id, canEditPayPlans]);
  const [step, setStep] = useState<Step | null>(null);
  const [joined, setJoined] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hoursOpen, setHoursOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);

  const hasPay = canEditPayPlans ? (rules ?? []).some((r) => r.therapistId === therapistId && !r.deleted) : null;
  const missing = useMemo(() => (therapist ? therapistReadiness(therapist, hasPay) : []), [therapist, hasPay]);

  useEffect(() => {
    if (!therapist || rules === undefined || step !== null) return;
    setJoined(therapist.joinedDate ?? clinicToday(clinic));
    setPhone(therapist.phone ?? '');
    setStep(firstStep(missing, canEditPayPlans));
  }, [therapist, rules, step, clinic, missing, canEditPayPlans]);

  if (!therapist || step === null) return null;
  const name = therapist.name;
  const order: Step[] = canEditPayPlans ? ['details', 'hours', 'pay', 'done'] : ['details', 'hours', 'done'];
  const next = () => setStep(order[Math.min(order.indexOf(step) + 1, order.length - 1)]);

  async function saveDetails() {
    if (!therapist) return;
    setBusy(true);
    setError(null);
    try {
      await repos.therapists.put({
        ...therapist,
        joinedDate: joined.trim() || null,
        phone: phone.trim() || null,
        updatedAt: new Date().toISOString(),
      });
      next();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const inviteUrl = buildInviteWhatsAppUrl({ name, phone: therapist.phone, email, clinicName: clinic.name, countryCode: clinicCountryCode(clinic) });
  const title = `Set up ${name}`;
  const stepNo = order.indexOf(step) + 1;

  return (
    <>
      <SheetDialog
        open
        title={title}
        onClose={onClose}
        busy={busy}
        error={error}
        footer={
          step === 'details' ? (
            <>
              <button type="button" className={btnSecondary} onClick={next}>Skip</button>
              <button type="button" className={btnPrimary} disabled={busy} onClick={() => void saveDetails()}>Save and continue</button>
            </>
          ) : step === 'done' ? (
            <button type="button" className={btnPrimary} onClick={onClose}>Done</button>
          ) : (
            <>
              <button type="button" className={btnSecondary} onClick={next}>Skip</button>
              <button type="button" className={btnPrimary} onClick={next}>Continue</button>
            </>
          )
        }
      >
        <p className="mb-3 text-xs text-[var(--muted)]">Step {stepNo} of {order.length}. Every step can be skipped and finished later from {name}&apos;s card.</p>
        {step === 'details' && (
          <div className="space-y-3">
            <Field label="Joining date" htmlFor="qs-joined">
              <input id="qs-joined" type="date" className={inputCls} value={joined} onChange={(e) => setJoined(e.target.value)} />
            </Field>
            <Field label="Phone" htmlFor="qs-phone">
              <PhoneField id="qs-phone" placeholder="WhatsApp number" value={phone} onChange={setPhone} />
            </Field>
          </div>
        )}
        {step === 'hours' && (
          <div className="space-y-3">
            <p className="text-sm text-[var(--ink)]">
              {therapist.workingHours ? 'Working hours are set.' : 'Using the clinic hours until you set their own.'}
            </p>
            <button type="button" className={btnSecondary} onClick={() => setHoursOpen(true)}>Set working hours</button>
          </div>
        )}
        {step === 'pay' && (
          <div className="space-y-3">
            <p className="text-sm text-[var(--ink)]">{hasPay ? 'A pay plan is set.' : 'No pay plan yet.'}</p>
            <button type="button" className={btnSecondary} onClick={() => setPayOpen(true)}>Set pay plan</button>
          </div>
        )}
        {step === 'done' && (
          <div className="space-y-3">
            <p className="text-sm text-[var(--ink)]">
              {missing.length === 0 ? `${name} is all set.` : `Still to do: ${missing.length} item${missing.length === 1 ? '' : 's'}. Use Finish setup on the card any time.`}
            </p>
            {inviteUrl && (
              <a className={btnSecondary} href={inviteUrl} target="_blank" rel="noopener noreferrer">
                Remind {name.split(/\s+/)[0]} on WhatsApp
              </a>
            )}
          </div>
        )}
      </SheetDialog>
      {hoursOpen && <ShiftSheet open therapistId={therapistId} onClose={() => setHoursOpen(false)} />}
      {payOpen && rules !== undefined && (
        <PayPlanSheet
          clinicId={clinic.id}
          therapistId={therapistId}
          name={name}
          rules={rules.filter((r) => r.therapistId === therapistId)}
          current={null}
          defaultFrom={(therapist.joinedDate ?? clinicToday(clinic)).slice(0, 7) + '-01'}
          onDone={() => setPayOpen(false)}
          onSaved={() => undefined}
        />
      )}
    </>
  );
}
