import { Field, inputCls } from '@/components/ui';
import { LEAVE_TYPES, leaveDayTotal, leaveDaysLabel, leaveTypeLabel, type LeaveDay, type LeavePart, type LeaveType } from '@/domain/leave';

/** The leave fields shared by every leave sheet: type, dates, part of the day, the counted days and the reason. The caller works out `days`. */
export function LeaveForm({
  india,
  type,
  onType,
  start,
  end,
  onStart,
  onEnd,
  part,
  onPart,
  reason,
  onReason,
  days,
}: {
  india: boolean;
  type: LeaveType;
  onType: (v: LeaveType) => void;
  start: string;
  end: string;
  onStart: (v: string) => void;
  onEnd: (v: string) => void;
  part: LeavePart;
  onPart: (v: LeavePart) => void;
  reason: string;
  onReason: (v: string) => void;
  days: LeaveDay[];
}) {
  const single = start === end;
  const total = leaveDayTotal(days);
  return (
    <>
      <Field label="Type" htmlFor="leave-type">
        <select id="leave-type" className={inputCls} value={type} onChange={(e) => onType(e.target.value as LeaveType)}>
          {LEAVE_TYPES.map((t) => (
            <option key={t} value={t}>
              {leaveTypeLabel(t, india)}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="From" htmlFor="leave-from">
          <input id="leave-from" type="date" className={inputCls} value={start} onChange={(e) => onStart(e.target.value)} />
        </Field>
        <Field label="To" htmlFor="leave-to">
          <input id="leave-to" type="date" className={inputCls} value={end} min={start} onChange={(e) => onEnd(e.target.value)} />
        </Field>
      </div>
      {single && (
        <Field label="Part of the day" htmlFor="leave-part">
          <select id="leave-part" className={inputCls} value={part} onChange={(e) => onPart(e.target.value as LeavePart)}>
            <option value="full">Full day</option>
            <option value="am">First half (morning)</option>
            <option value="pm">Second half (afternoon)</option>
          </select>
        </Field>
      )}
      <p role="status" className={`rounded-lg px-3 py-2 text-sm ${days.length > 0 ? 'bg-[var(--teal-light)] text-[var(--ink)]' : 'bg-[var(--amber-light)] text-[var(--ink)]'}`}>
        {days.length > 0 ? `${leaveDaysLabel(total, single ? part : undefined)} of leave. Days off and closed days are not counted.` : 'No working days in these dates.'}
      </p>
      <Field label="Reason (optional)" htmlFor="leave-reason" hint="Only admins and managers can read this.">
        <textarea id="leave-reason" className={inputCls} rows={2} value={reason} onChange={(e) => onReason(e.target.value)} />
      </Field>
    </>
  );
}
