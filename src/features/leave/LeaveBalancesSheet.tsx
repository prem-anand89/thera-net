import { useEffect, useState } from 'react';
import { Field, SheetDialog, btnPrimary, btnSecondary, inputCls } from '@/components/ui';
import { clinicCountryCode } from '@/domain/clinicRegion';
import { findLeaveBalance, leaveBalanceText, leaveTypeLabel, type LeaveBalance, type LeaveLimits, type LeaveType } from '@/domain/leave';
import { toFriendlyMessage } from '@/lib/errors';
import { leaveService } from '@/services/leaveService';
import type { Clinic } from '@/domain/types';
import type { LeavePerson } from './useLeavePeople';

const TRACKED: LeaveType[] = ['casual', 'sick', 'earned'];

/**
 * Leave balances for the year: what each person has left of casual, sick and earned leave, and (admin only) the clinic's
 * yearly days for each. A limit of 0 means that type is not tracked. A person who joined part-way through the year gets a
 * prorated share. Needs a connection.
 */
export function LeaveBalancesSheet({
  open,
  clinic,
  people,
  balances,
  canEditLimits,
  onClose,
  onSaved,
}: {
  open: boolean;
  clinic: Clinic;
  people: LeavePerson[];
  balances: LeaveBalance[];
  canEditLimits: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const india = clinicCountryCode(clinic) === '+91';
  const [limits, setLimits] = useState<Record<LeaveType, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setLimits(null);
    let live = true;
    leaveService
      .limits(clinic.id)
      .then((l: LeaveLimits) => live && setLimits({ casual: String(l.casual), sick: String(l.sick), earned: String(l.earned), comp_off: '', unpaid: '' }))
      .catch((e: unknown) => live && setError(toFriendlyMessage(e)));
    return () => {
      live = false;
    };
  }, [open, clinic.id]);

  async function save() {
    if (!limits) return;
    const n = (v: string) => Number(v);
    const values = [n(limits.casual), n(limits.sick), n(limits.earned)];
    if (values.some((v) => !Number.isFinite(v) || v < 0 || v > 366)) return setError('Enter a number of days from 0 to 366.');
    setBusy(true);
    setError(null);
    try {
      await leaveService.setLimits(clinic.id, { casual: values[0], sick: values[1], earned: values[2] });
      onSaved();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetDialog
      open={open}
      title="Leave balances"
      onClose={onClose}
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onClose} disabled={busy}>
            {canEditLimits ? 'Cancel' : 'Close'}
          </button>
          {canEditLimits && (
            <button type="button" className={btnPrimary} onClick={() => void save()} disabled={busy || !limits}>
              {busy ? 'Saving…' : 'Save yearly days'}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {canEditLimits && limits && (
          <div>
            <h3 className="mb-1 text-sm font-semibold text-[var(--ink)]">Days a year (0 = not tracked)</h3>
            <div className="grid grid-cols-3 gap-3">
              {TRACKED.map((t) => (
                <Field key={t} label={leaveTypeLabel(t, india)} htmlFor={`leave-limit-${t}`}>
                  <input
                    id={`leave-limit-${t}`}
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={366}
                    step={0.5}
                    className={inputCls}
                    value={limits[t]}
                    onChange={(e) => setLimits({ ...limits, [t]: e.target.value })}
                  />
                </Field>
              ))}
            </div>
            <p className="mt-1 text-xs text-[var(--muted)]">
              Calendar year. Someone who joined part-way through gets a share of the days for the months left. A request for more than is left is
              refused with a prompt to ask for the rest as unpaid leave; an admin or manager recording leave is not held to it.
            </p>
          </div>
        )}
        <div>
          <h3 className="mb-1 text-sm font-semibold text-[var(--ink)]">This year</h3>
          {balances.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">No yearly days are set, so nothing is tracked.</p>
          ) : (
            <ul className="divide-y divide-[var(--border)]" aria-label="Balances">
              {people.map((p) => {
                const rows = TRACKED.map((t) => findLeaveBalance(balances, p, t)).filter((b): b is LeaveBalance => b !== null);
                if (rows.length === 0) return null;
                return (
                  <li key={p.key} className="py-2 text-sm">
                    <span className="font-medium text-[var(--ink)]">{p.label}</span>
                    <ul className="text-xs text-[var(--muted)]">
                      {rows.map((b) => (
                        <li key={b.leaveType}>
                          {leaveTypeLabel(b.leaveType, india)}: {leaveBalanceText(b)}
                          {b.pending > 0 ? ` (${b.pending} waiting)` : ''}
                        </li>
                      ))}
                    </ul>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </SheetDialog>
  );
}
