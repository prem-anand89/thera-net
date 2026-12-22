import { useEffect, useMemo, useState } from 'react';
import { Field, SheetDialog, btnPrimary, btnSecondary, inputCls } from '@/components/ui';
import { clinicCountryCode, clinicToday } from '@/domain/clinicRegion';
import { findLeaveBalance, leaveBalanceText, leaveDaysFor, type LeaveBalance, type LeavePart, type LeaveRequest, type LeaveType } from '@/domain/leave';
import { toFriendlyMessage } from '@/lib/errors';
import { compOffService } from '@/services/compOffService';
import { leaveService } from '@/services/leaveService';
import type { Clinic } from '@/domain/types';
import { LeaveForm } from './LeaveForm';
import type { LeavePerson } from './useLeavePeople';

/**
 * Ask for leave (a therapist, for themselves) or record it (an admin or manager, for anyone). The days that count are
 * worked out here with the shared domain helper from the person's own working hours and closed days, and shown before
 * saving; the server checks them against the dates. Needs a connection.
 */
export function LeaveSheet({
  open,
  clinic,
  people,
  /** 'self': one person, a request. 'log': pick anyone, recorded as approved. */
  mode,
  editing,
  initial,
  onClose,
  onSaved,
}: {
  open: boolean;
  clinic: Clinic;
  people: LeavePerson[];
  mode: 'self' | 'log';
  editing?: LeaveRequest | null;
  /** Start on this person and day (from the leave calendar's "Record leave" on an absence). */
  initial?: { personKey: string; date: string } | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const india = clinicCountryCode(clinic) === '+91';
  const today = clinicToday(clinic);
  const [personKey, setPersonKey] = useState('');
  const [type, setType] = useState<LeaveType>('casual');
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [part, setPart] = useState<LeavePart>('full');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [compOffAvail, setCompOffAvail] = useState<number | null>(null);
  const [balances, setBalances] = useState<LeaveBalance[]>([]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setBusy(false);
    if (editing) {
      setPersonKey(editing.therapistId ? `t:${editing.therapistId}` : `s:${editing.staffId}`);
      setType(editing.leaveType);
      setStart(editing.startDate);
      setEnd(editing.endDate);
      setPart(editing.dayList.length === 1 && editing.dayList[0].part !== 'full' ? editing.dayList[0].part : 'full');
      setReason(editing.reason ?? '');
    } else {
      setPersonKey(initial?.personKey && people.some((p) => p.key === initial.personKey) ? initial.personKey : people[0]?.key ?? '');
      setType('casual');
      setStart(initial?.date ?? today);
      setEnd(initial?.date ?? today);
      setPart('full');
      setReason('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset on open only
  }, [open]);

  const person = people.find((p) => p.key === personKey) ?? null;
  const days = useMemo(
    () => (person && start && end && end >= start ? leaveDaysFor({ start, end, part, workingOn: person.workingOn, closedOn: person.closedOn }) : []),
    [person, start, end, part]
  );

  // The person's comp-off balance, read when the form opens and when the person changes. If it cannot be read, Comp-off
  // stays on offer and the server's own refusal is shown.
  const loadFor = person?.therapistId ?? person?.staffId ?? null;
  useEffect(() => {
    if (!open) return;
    setCompOffAvail(null);
    if (mode === 'log' && !loadFor) return;
    let live = true;
    const read = mode === 'self' ? compOffService.mine(clinic.id) : compOffService.ledger(clinic.id, person?.therapistId ? { therapistId: person.therapistId } : { staffId: person?.staffId });
    read
      .then((c) => {
        if (!live) return;
        setCompOffAvail(c.available);
        if (c.available <= 0 && !editing) setType((t) => (t === 'comp_off' ? 'casual' : t));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again when the form opens or the person changes
  }, [open, mode, loadFor, clinic.id]);

  // The yearly balances (own only for a person asking; everyone for an admin or manager). Quiet when they cannot be read.
  useEffect(() => {
    if (!open) return;
    let live = true;
    leaveService
      .balances(clinic.id)
      .then((rows) => live && setBalances(rows))
      .catch(() => live && setBalances([]));
    return () => {
      live = false;
    };
  }, [open, clinic.id]);
  const balance = person ? findLeaveBalance(balances, person, type) : null;

  async function save() {
    if (!person) return setError('Choose who the leave is for.');
    if (!start || !end || end < start) return setError('The last day cannot be before the first day.');
    if (days.length === 0) return setError('None of those days is a working day for them, so there is nothing to take leave on.');
    setBusy(true);
    setError(null);
    const input = { type, start, end, days, reason };
    try {
      if (editing) await leaveService.edit(editing.id, input);
      else if (mode === 'self') await leaveService.request(clinic.id, input);
      else await leaveService.log(clinic.id, person.therapistId ? { therapistId: person.therapistId } : { staffId: person.staffId }, input);
      onSaved();
      onClose();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const title = editing ? 'Change leave request' : mode === 'self' ? 'Ask for leave' : 'Record leave';
  return (
    <SheetDialog
      open={open}
      title={title}
      onClose={onClose}
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} onClick={() => void save()} disabled={busy}>
            {busy ? 'Saving…' : editing ? 'Save changes' : mode === 'self' ? 'Send request' : 'Record leave'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {mode === 'log' && !editing && (
          <Field label="Who" htmlFor="leave-person">
            <select id="leave-person" className={inputCls} value={personKey} onChange={(e) => setPersonKey(e.target.value)}>
              {people.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </select>
          </Field>
        )}
        <LeaveForm
          india={india}
          type={type}
          onType={setType}
          start={start}
          end={end}
          onStart={(v) => {
            setStart(v);
            if (end < v) setEnd(v);
          }}
          onEnd={setEnd}
          part={part}
          onPart={setPart}
          reason={reason}
          onReason={setReason}
          days={days}
          compOff={{ available: compOffAvail }}
          balance={balance ? leaveBalanceText(balance) : null}
        />
      </div>
    </SheetDialog>
  );
}
