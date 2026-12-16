import { useEffect, useMemo, useState } from 'react';
import { Field, SheetDialog, btnPrimary, btnSecondary, inputCls } from '@/components/ui';
import { clinicCountryCode, clinicToday } from '@/domain/clinicRegion';
import { LEAVE_TYPES, leaveDayTotal, leaveDaysFor, leaveDaysLabel, leaveTypeLabel, type LeavePart, type LeaveRequest, type LeaveType } from '@/domain/leave';
import { toFriendlyMessage } from '@/lib/errors';
import { leaveService } from '@/services/leaveService';
import type { Clinic } from '@/domain/types';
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
  onClose,
  onSaved,
}: {
  open: boolean;
  clinic: Clinic;
  people: LeavePerson[];
  mode: 'self' | 'log';
  editing?: LeaveRequest | null;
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
      setPersonKey(people[0]?.key ?? '');
      setType('casual');
      setStart(today);
      setEnd(today);
      setPart('full');
      setReason('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset on open only
  }, [open]);

  const person = people.find((p) => p.key === personKey) ?? null;
  const single = start === end;
  const days = useMemo(
    () => (person && start && end && end >= start ? leaveDaysFor({ start, end, part, workingOn: person.workingOn, closedOn: person.closedOn }) : []),
    [person, start, end, part]
  );
  const total = leaveDayTotal(days);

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
        <Field label="Type" htmlFor="leave-type">
          <select id="leave-type" className={inputCls} value={type} onChange={(e) => setType(e.target.value as LeaveType)}>
            {LEAVE_TYPES.map((t) => (
              <option key={t} value={t}>
                {leaveTypeLabel(t, india)}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="From" htmlFor="leave-from">
            <input
              id="leave-from"
              type="date"
              className={inputCls}
              value={start}
              onChange={(e) => {
                setStart(e.target.value);
                if (end < e.target.value) setEnd(e.target.value);
              }}
            />
          </Field>
          <Field label="To" htmlFor="leave-to">
            <input id="leave-to" type="date" className={inputCls} value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
        {single && (
          <Field label="Part of the day" htmlFor="leave-part">
            <select id="leave-part" className={inputCls} value={part} onChange={(e) => setPart(e.target.value as LeavePart)}>
              <option value="full">Full day</option>
              <option value="am">First half (morning)</option>
              <option value="pm">Second half (afternoon)</option>
            </select>
          </Field>
        )}
        <p role="status" className={`rounded-lg px-3 py-2 text-sm ${days.length > 0 ? 'bg-[var(--teal-light)] text-[var(--ink)]' : 'bg-[var(--amber-light)] text-[var(--ink)]'}`}>
          {days.length > 0
            ? `${leaveDaysLabel(total, single ? part : undefined)} of leave. Days off and closed days are not counted.`
            : 'No working days in these dates.'}
        </p>
        <Field label="Reason (optional)" htmlFor="leave-reason" hint="Only admins and managers can read this.">
          <textarea id="leave-reason" className={inputCls} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
    </SheetDialog>
  );
}
