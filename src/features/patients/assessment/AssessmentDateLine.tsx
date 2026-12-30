import { useState } from 'react';
import { Button } from '@/components/Button';
import { dmy } from '@/domain/assessment/sentences/secondary';
import { assessmentInputCls } from './AssessmentControls';

/**
 * The day of the assessment, for a note with no visit linked (a linked visit's date is used as it is). It is stamped when
 * the note is started; a note written up late can be moved back to the day the patient was seen.
 */
export function AssessmentDateLine({
  date,
  today,
  onChange,
}: {
  date: string;
  today: string;
  onChange: (date: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div data-testid="assessment-date-line" className="mb-2.5 flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
      <span>
        Assessment date <span className="font-num font-semibold text-[var(--ink)]">{dmy(date)}</span>
      </span>
      {open ? (
        <input
          type="date"
          aria-label="Assessment date"
          max={today}
          value={date}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => setOpen(false)}
          className={`${assessmentInputCls} w-auto`}
        />
      ) : (
        <Button
          type="button"
          aria-label="Change the assessment date"
          onClick={() => setOpen(true)}
          className="inline-flex min-h-8 items-center px-1 font-semibold text-[var(--teal-strong)] hover:underline"
        >
          Change
        </Button>
      )}
    </div>
  );
}
