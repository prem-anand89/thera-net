import { useEffect, useState, useSyncExternalStore } from 'react';
import { therapistPayService } from '@/services';
import { memberNames } from '@/repositories/payRemote';
import { formatDateDM } from '@/domain/fiscalYear';
import { formatAmount, type Paise } from '@/domain/money';
import { monthName, type FyMonth } from '@/domain/fiscalYear';
import { adjustmentKindsFor, adjustmentLabel, isEarningKind, lockBlockedReason, type PayAdjustmentKind, type PayMonthStatus } from '@/domain/payAdjustments';
import type { LockDiff } from '@/services/therapistPayService';
import { syncStatus } from '@/sync/status';
import { toFriendlyMessage } from '@/lib/errors';
import { askConfirm } from '@/lib/notify';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { useInFlight } from './useInFlight';
import { clinicToday, isGstIndia } from '@/domain/clinicRegion';
import { btnPrimary, btnSecondary, ErrorNote, Field, inputCls, RupeeInput } from '@/components/ui';

const nextMonthStart = (m: FyMonth) => (m.month === 12 ? `${m.year + 1}-01-01` : `${m.year}-${String(m.month + 1).padStart(2, '0')}-01`);
const signedAmount = (p: number) => (p < 0 ? `−${formatAmount(-p as Paise)}` : `+${formatAmount(p as Paise)}`);

/** The month's state at the top of the sheet: how many are still to pay, and Lock / Unlock. */
export function MonthBanner({
  clinicId, month, status, toPay, started, ended, changed, totals, unplannedWithVisits = [], lossNotDeducted = [], lossUnread = false, onChanged,
}: {
  clinicId: string;
  month: FyMonth;
  status: PayMonthStatus | null;
  toPay: number;
  started: boolean;
  ended: boolean;
  changed: LockDiff[];
  totals?: { netPaise: number; paidPaise: number; duePaise: number };
  unplannedWithVisits?: Array<{ name: string; visits: number }>;
  /** Unpaid leave still not deducted, one per therapist: "Meera, 2 days unpaid leave". Only warned about. */
  lossNotDeducted?: string[];
  /** Unpaid leave could not be read, so the lock cannot say whether any is left. */
  lossUnread?: boolean;
  onChanged: () => void;
}) {
  const clinic = useClinic();
  const { canLockPayMonth } = usePermissions();
  const sync = useSyncExternalStore(syncStatus.subscribe, () => syncStatus.get());
  const [error, setError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = status?.status === 'locked';
  const [names, setNames] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    if (locked) void memberNames(clinicId).then(setNames);
  }, [locked, clinicId]);
  const lockedOn = status?.lockedAt ? formatDateDM(clinicToday(clinic, new Date(status.lockedAt))) : null;
  const lockedBy = status?.lockedBy ? (names.get(status.lockedBy) ?? 'an admin') : null;
  const label = `${monthName(month.month)} ${month.year}`;

  async function lock() {
    setError(null);
    const blocked = lockBlockedReason(sync, Date.now());
    if (blocked) { setError(blocked); return; }
    setBusy(true);
    try {
      // After an unlock the old figures are still saved: show what would change before saving over them.
      const diff = await therapistPayService.diffAgainstSnapshot(clinicId, month.year, month.month);
      const detail = diff.length ? ` Since the last lock: ${diff.map((d) => `${d.name} ${signedAmount(d.deltaPaise)}`).join(', ')}.` : '';
      const unplannedNote = unplannedWithVisits.length
        ? ` Warning: ${unplannedWithVisits
            .map((u) => {
              const v = Math.round(u.visits * 100) / 100;
              return `${u.name} has ${v} visit${v === 1 ? '' : 's'} with no pay plan (${formatAmount(0 as Paise)} pay)`;
            })
            .join('; ')}.`
        : '';
      const lossText = lossUnread ? ' Unpaid leave could not be checked.' : lossNotDeducted.length ? ` Not deducted: ${lossNotDeducted.join('; ')}.` : '';
      const ok = await askConfirm({
        title: `Lock ${label}?`,
        message: `${clinicToday(clinic) < nextMonthStart(month) ? `${label} has not ended yet: visits logged later this month will not be counted. ` : ''}The earnings and adjustments are saved as they are now. Visits changed after this will not alter them. Payments can still be recorded.${unplannedNote}${lossText}${detail}`,
        confirmLabel: 'Lock month',
      });
      if (!ok) return;
      await therapistPayService.lockMonth(clinicId, month.year, month.month);
      onChanged();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function unlock() {
    setError(null);
    setBusy(true);
    try {
      await therapistPayService.unlockMonth(clinicId, month.year, month.month, reason);
      setUnlocking(false);
      setReason('');
      onChanged();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 rounded-md bg-[var(--paper)] p-3" data-testid="month-banner">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-[var(--ink)]" data-testid="month-status">
            {locked ? `Locked${lockedOn ? ` ${lockedOn}` : ''}${lockedBy ? ` by ${lockedBy}` : ''}` : ended ? 'Open' : 'Month still running'} · {!ended && !locked ? 'pay is worked out as visits are logged' : toPay === 0 ? 'everyone is paid' : `${toPay} ${toPay === 1 ? 'person' : 'people'} still to pay`}
          </p>
          {totals && (
            <p className="mt-0.5 text-xs text-[var(--muted)]" data-testid="month-payroll-totals">
              Total net pay <strong className="font-num text-[var(--ink)]">{formatAmount(totals.netPaise as Paise)}</strong>
              {' · '}Paid <strong className="font-num text-[var(--ink)]">{formatAmount(totals.paidPaise as Paise)}</strong>
              {' · '}Balance due{' '}
              <strong className={`font-num ${totals.duePaise > 0 ? 'text-[var(--rust)]' : 'text-[var(--ink)]'}`}>
                {formatAmount(Math.max(0, totals.duePaise) as Paise)}
              </strong>
            </p>
          )}
        </div>
        {canLockPayMonth &&
          (locked ? (
            <button type="button" className={btnSecondary} onClick={() => setUnlocking(true)} disabled={busy || unlocking}>Unlock…</button>
          ) : (
            <button type="button" className={ended ? btnPrimary : btnSecondary} onClick={() => void lock()} disabled={busy || !started}>Lock month</button>
          ))}
      </div>
      {!locked && !started && <p className="mt-1 text-xs text-[var(--muted)]">A month can be locked once it has started.</p>}
      {locked && changed.length > 0 && (
        <p className="mt-1 text-xs text-[var(--rust)]" data-testid="changed-since-lock">
          Visits changed since the lock: {changed.map((d) => `${d.name} ${signedAmount(d.deltaPaise)}`).join(', ')}. The saved figures are still shown; unlock to update them.
        </p>
      )}
      {status?.status === 'open' && status.unlockReason && <p className="mt-1 text-xs text-[var(--muted)]">Unlocked: {status.unlockReason}</p>}
      {unlocking && (
        <div className="mt-2 space-y-2">
          <Field label="Why unlock this month?"><input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. a visit was missed" /></Field>
          <div className="flex gap-2">
            <button type="button" className={btnPrimary} onClick={() => void unlock()} disabled={busy || !reason.trim()}>Unlock month</button>
            <button type="button" className={btnSecondary} onClick={() => { setUnlocking(false); setReason(''); }}>Cancel</button>
          </div>
        </div>
      )}
      <ErrorNote message={error} />
    </div>
  );
}

/** Adds a bonus, reimbursement or deduction to one therapist's month. */
export function AdjustmentForm({
  clinicId, therapistId, month, onDone, onSaved,
}: {
  clinicId: string; therapistId: string; month: FyMonth; onDone: () => void; onSaved: () => void;
}) {
  const india = isGstIndia(useClinic());
  const [kind, setKind] = useState<PayAdjustmentKind>('bonus');
  const [amount, setAmount] = useState<Paise | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useInFlight();
  const submit = () => run(submitNow);
  async function submitNow() {
    setError(null);
    try {
      await therapistPayService.addAdjustment(clinicId, therapistId, month.year, month.month, { kind, amountPaise: (amount ?? 0) as Paise, note });
      onSaved();
      onDone();
    } catch (e) {
      setError(toFriendlyMessage(e));
    }
  }
  return (
    <div className="mt-2 rounded-md bg-[var(--paper)] p-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Type">
          <select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value as PayAdjustmentKind)}>
            {adjustmentKindsFor(india).map((k) => (
              <option key={k} value={k}>{adjustmentLabel(k, india)}{isEarningKind(k) ? ' (adds)' : ' (deducts)'}</option>
            ))}
          </select>
        </Field>
        <Field label="Amount"><RupeeInput valuePaise={amount} onChange={setAmount} /></Field>
      </div>
      {kind === 'advance_recovery' && (
        <p className="mt-2 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--muted)]">
          Only deduct an advance here if you did not already reduce a recorded payment — otherwise it will be subtracted twice.
        </p>
      )}
      <div className="mt-2"><Field label="Note (optional)"><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field></div>
      <div className="mt-2 flex gap-2">
        <button type="button" className={btnPrimary} onClick={() => void submit()} disabled={busy}>Add</button>
        <button type="button" className={btnSecondary} onClick={onDone}>Cancel</button>
      </div>
      <ErrorNote message={error} />
    </div>
  );
}
