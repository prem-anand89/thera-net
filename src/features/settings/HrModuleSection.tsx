import { useEffect, useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { useEntitlements } from '@/app/useEntitlements';
import { repos } from '@/services';
import { minimumTierFor, PLAN_TIER_LABELS } from '@/domain/plans';
import { hrAvailableForClinic } from '@/domain/hrAccess';
import { toFriendlyMessage } from '@/lib/errors';
import { ErrorNote, Field, inputCls, Pill, pillSmPrimary, SectionCard } from '@/components/ui';
import { SAVED_NOTE_MS, SwitchRow } from './settingsShared';

type AttendanceKey = 'attendanceLateGraceMin' | 'attendanceBufferMin' | 'attendanceLastChanceMin';

const ATTENDANCE_FIELDS: { key: AttendanceKey; label: string; hint?: string; max: number; fallback: number }[] = [
  {
    key: 'attendanceLateGraceMin',
    label: 'Late after',
    hint: 'Someone who clocks in later than this after their shift starts is marked Late.',
    max: 60,
    fallback: 10,
  },
  { key: 'attendanceBufferMin', label: 'Ask about clocking out after the shift ends', max: 720, fallback: 30 },
  {
    key: 'attendanceLastChanceMin',
    label: 'Close a forgotten clock-out after',
    hint: 'It closes at the scheduled end and is marked Auto-closed, please check.',
    max: 720,
    fallback: 120,
  },
];

const COMP_OFF_DEFAULT = 90;
const COMP_OFF_MAX = 365;

/** Whole days from 1 to 365, or null when it is not. Blank is the default. */
function parseExpiryDays(text: string): number | null {
  const t = text.trim();
  if (t === '') return COMP_OFF_DEFAULT;
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= COMP_OFF_MAX ? n : null;
}

const MIN_THERAPISTS_MAX = 50;

/** Blank is null (no warning); whole numbers from 1 to 50; anything else is 'bad'. */
function parseMinTherapists(text: string): number | null | 'bad' {
  const t = text.trim();
  if (t === '') return null;
  if (!/^\d+$/.test(t)) return 'bad';
  const n = Number(t);
  return n >= 1 && n <= MIN_THERAPISTS_MAX ? n : 'bad';
}

const ORDER_MESSAGE = 'Must be later than "Ask about clocking out", or the question never comes first';

/** True when the clock-out question would come at or after the automatic close (both fields valid). */
function questionAfterClose(minutes: Record<AttendanceKey, string>): boolean {
  const ask = ATTENDANCE_FIELDS.find((f) => f.key === 'attendanceBufferMin');
  const close = ATTENDANCE_FIELDS.find((f) => f.key === 'attendanceLastChanceMin');
  if (!ask || !close) return false;
  const a = parseMinutes(minutes.attendanceBufferMin, ask.max, ask.fallback);
  const c = parseMinutes(minutes.attendanceLastChanceMin, close.max, close.fallback);
  return a !== null && c !== null && a >= c;
}

/** Whole minutes in range, or null when it is not. Blank is the default. */
function parseMinutes(text: string, max: number, fallback: number): number | null {
  const t = text.trim();
  if (t === '') return fallback;
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n <= max ? n : null;
}

/**
 * Opt-in toggle for the Clinic+ HR & Expenses module (`clinics.hr_enabled`).
 * Re-fetches the latest clinic row before saving so concurrent edits in other Settings cards aren't clobbered.
 * Turning it off hides HR/Expenses UI and blocks HR RLS server-side without deleting data.
 */
export function HrModuleSection() {
  const clinic = useClinic();
  const entitlements = useEntitlements(clinic.id);
  const allowed = entitlements.can('hr');
  const { isAdmin } = usePermissions();
  const enabled = Boolean(clinic.hrEnabled);
  // Still being built: only the testing clinics may switch it on; any other clinic sees it as coming soon.
  const inBeta = !hrAvailableForClinic(clinic) && !enabled;
  const [busy, setBusy] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [minutes, setMinutes] = useState<Record<AttendanceKey, string>>(() => ({
    attendanceLateGraceMin: String(clinic.attendanceLateGraceMin ?? 10),
    attendanceBufferMin: String(clinic.attendanceBufferMin ?? 30),
    attendanceLastChanceMin: String(clinic.attendanceLastChanceMin ?? 120),
  }));
  const [expiryDays, setExpiryDays] = useState(() => String(clinic.compOffExpiryDays ?? COMP_OFF_DEFAULT));
  const [minTherapists, setMinTherapists] = useState(() => (clinic.minTherapistsIn ? String(clinic.minTherapistsIn) : ''));
  const [rangeShown, setRangeShown] = useState(false);

  useEffect(() => {
    if (!justSaved) return;
    const t = setTimeout(() => setJustSaved(false), SAVED_NOTE_MS);
    return () => clearTimeout(t);
  }, [justSaved]);

  async function toggle(next: boolean) {
    setBusy(true);
    setError(null);
    setJustSaved(false);
    try {
      const current = await repos.clinics.get(clinic.id);
      if (!current) throw new Error('Clinic not found');
      await repos.clinics.put({
        ...current,
        hrEnabled: next,
        updatedAt: new Date().toISOString(),
      });
      setJustSaved(true);
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function saveAttendance() {
    const values = {} as Record<AttendanceKey, number>;
    for (const f of ATTENDANCE_FIELDS) {
      const n = parseMinutes(minutes[f.key], f.max, f.fallback);
      if (n === null) {
        setRangeShown(true);
        return;
      }
      values[f.key] = n;
    }
    const days = parseExpiryDays(expiryDays);
    const minIn = parseMinTherapists(minTherapists);
    if (days === null || minIn === 'bad' || questionAfterClose(minutes)) {
      setRangeShown(true);
      return;
    }
    setRangeShown(false);
    setBusy(true);
    setError(null);
    setJustSaved(false);
    try {
      const current = await repos.clinics.get(clinic.id);
      if (!current) throw new Error('Clinic not found');
      await repos.clinics.put({ ...current, ...values, compOffExpiryDays: days, minTherapistsIn: minIn, updatedAt: new Date().toISOString() });
      setJustSaved(true);
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard
      id="settings-card-hr-module"
      title="HR & Expenses"
      action={
        inBeta ? (
          <Pill tone="slate">Coming soon</Pill>
        ) : !allowed ? (
          <Pill tone="slate">{PLAN_TIER_LABELS[minimumTierFor('hr')]}</Pill>
        ) : undefined
      }
    >
      <SwitchRow
        label="Enable HR & Expenses module"
        hint={
          inBeta
            ? 'Leave, shifts and attendance for your team are coming soon.'
            : allowed
            ? 'Enables Operations Manager HR access, clinic expenses and monthly P&L. Turning this off pauses HR access without deleting saved records.'
            : `Included on ${PLAN_TIER_LABELS[minimumTierFor('hr')]}. Therapist pay stays available under Numbers › Payouts.`
        }
        checked={enabled}
        disabled={busy || inBeta || (!allowed && !enabled)}
        saved={justSaved}
        onChange={(next) => void toggle(next)}
      />
      {enabled && isAdmin && (
        <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-4">
          <p className="text-sm font-medium text-[var(--ink)]">Attendance</p>
          {ATTENDANCE_FIELDS.map((f) => {
            const bad = rangeShown && parseMinutes(minutes[f.key], f.max, f.fallback) === null;
            return (
              <div key={f.key}>
                <Field label={`${f.label} (minutes)`} hint={f.hint}>
                  <input
                    type="text"
                    inputMode="numeric"
                    className={`font-num ${inputCls} max-w-[8rem]`}
                    value={minutes[f.key]}
                    placeholder={String(f.fallback)}
                    onChange={(e) => setMinutes((m) => ({ ...m, [f.key]: e.target.value }))}
                  />
                </Field>
                {bad && <p className="mt-1 text-hint text-[var(--rust)]">Between 0 and {f.max} minutes</p>}
                {!bad && rangeShown && f.key === 'attendanceLastChanceMin' && questionAfterClose(minutes) && (
                  <p className="mt-1 text-hint text-[var(--rust)]">{ORDER_MESSAGE}</p>
                )}
              </div>
            );
          })}
          <div>
            <Field label="Comp-off expires after (days)" hint="A day worked on an off day can be taken as time off until then. Credits already approved keep their date.">
              <input
                type="text"
                inputMode="numeric"
                className={`font-num ${inputCls} max-w-[8rem]`}
                value={expiryDays}
                placeholder={String(COMP_OFF_DEFAULT)}
                onChange={(e) => setExpiryDays(e.target.value)}
              />
            </Field>
            {rangeShown && parseExpiryDays(expiryDays) === null && <p className="mt-1 text-hint text-[var(--rust)]">Between 1 and 365 days</p>}
          </div>
          <div>
            <Field
              label="Minimum therapists in (per day)"
              hint="The leave calendar warns when approving leave would leave fewer therapists than this. Leave blank for no warning."
            >
              <input
                type="text"
                inputMode="numeric"
                className={`font-num ${inputCls} max-w-[8rem]`}
                value={minTherapists}
                onChange={(e) => setMinTherapists(e.target.value)}
              />
            </Field>
            {rangeShown && parseMinTherapists(minTherapists) === 'bad' && <p className="mt-1 text-hint text-[var(--rust)]">Between 1 and 50, or blank</p>}
          </div>
          <button type="button" className={pillSmPrimary} disabled={busy} onClick={() => void saveAttendance()}>
            Save attendance settings
          </button>
        </div>
      )}
      <ErrorNote message={error} />
    </SectionCard>
  );
}
