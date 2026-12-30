import { Button } from '@/components/Button';
import { btnPrimary } from '@/components/ui';
import { formatDateDM } from '@/domain/fiscalYear';
import { extendChoices } from './programRows';

/** The lengths a program can be extended by, each with the last day it would give (Programs tab and patient chart). */
export function ExtendChoices({ startDate, durationDays, today, disabled, onPick }: {
  startDate: string;
  durationDays: number;
  today: string;
  disabled?: boolean;
  onPick: (days: number) => void;
}) {
  const choices = extendChoices(startDate, durationDays, today);
  if (choices.every((c) => c.endsOn == null)) {
    return (
      <p className="text-sm text-[var(--ink)]">
        A program can run for 90 days from its start, and this one has no room for another week. Prescribe the next program instead.
      </p>
    );
  }
  return (
    <ul className="space-y-2">
      {choices.map((c) => (
        <li key={c.days} className="flex items-center gap-3">
          <Button type="button" className={btnPrimary} disabled={disabled || c.endsOn == null} onClick={() => onPick(c.days)}>{c.days} days</Button>
          <span className="text-sm text-[var(--muted)]">{c.endsOn ? `Last day ${formatDateDM(c.endsOn)}` : 'Goes past the 90-day limit'}</span>
        </li>
      ))}
    </ul>
  );
}
