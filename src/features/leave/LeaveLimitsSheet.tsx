import { useEffect, useState } from 'react';
import { Field, SheetDialog, btnPrimary, btnSecondary, inputCls } from '@/components/ui';
import { leaveTypeLabel, type LeaveType } from '@/domain/leave';
import { toFriendlyMessage } from '@/lib/errors';
import { leaveService } from '@/services/leaveService';
import { TRACKED_LEAVE } from './leaveChange';

/** The clinic's yearly days of each kind of leave (admin only; 0 means that type is not tracked). Needs a connection. */
export function LeaveLimitsSheet({ clinicId, india, onClose, onSaved }: { clinicId: string; india: boolean; onClose: () => void; onSaved: () => void }) {
  const [limits, setLimits] = useState<Partial<Record<LeaveType, string>> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    leaveService
      .limits(clinicId)
      .then((l) => live && setLimits({ casual: String(l.casual), sick: String(l.sick), earned: String(l.earned) }))
      .catch((e: unknown) => live && setError(toFriendlyMessage(e)));
    return () => {
      live = false;
    };
  }, [clinicId]);

  async function save() {
    if (!limits) return;
    const [casual, sick, earned] = TRACKED_LEAVE.map((t) => Number(limits[t]));
    if ([casual, sick, earned].some((v) => !Number.isFinite(v) || v < 0 || v > 366)) return setError('Enter a number of days from 0 to 366.');
    setBusy(true);
    setError(null);
    try {
      await leaveService.setLimits(clinicId, { casual, sick, earned });
      onSaved();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetDialog
      open
      title="Yearly leave days"
      onClose={onClose}
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} onClick={() => void save()} disabled={busy || !limits}>
            {busy ? 'Saving…' : 'Save yearly days'}
          </button>
        </>
      }
    >
      {limits && (
        <div className="grid grid-cols-3 gap-3">
          {TRACKED_LEAVE.map((t) => (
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
      )}
      <p className="mt-2 text-label text-[var(--muted)]">
        Days for each person in a calendar year; 0 means not tracked. Someone who joined part-way through gets a share for the months left. A
        request for more than is left is refused with a prompt to ask for the rest as unpaid leave; an admin or manager recording leave is not
        held to it.
      </p>
    </SheetDialog>
  );
}
