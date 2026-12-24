import { Button } from '@/components/Button';
import { formatDateDM } from '@/domain/fiscalYear';
import { MORNING_AFTER_OPTIONS, type MorningAfter as Answer } from '@/domain/sports/postOp';

/** How the knee was the morning after the last visit: the everyday guide to today's load. */
export function MorningAfter({ knee, lastVisitOn, value, readOnly, onChange }: {
  /** "Right knee" when the question stands on its own; inside the knee's row the row already says it. */
  knee?: string;
  lastVisitOn?: string;
  value: Answer | undefined;
  readOnly: boolean;
  onChange: (next: Answer | undefined) => void;
}) {
  const title = `${knee ? `${knee}, the` : 'The'} morning after last visit${lastVisitOn ? ` (${formatDateDM(lastVisitOn)})` : ''}`;
  return (
    <div data-testid="morning-after" className="space-y-1.5">
      <span className={knee ? 'block text-xs font-semibold text-[var(--ink)]' : 'block text-xs text-[var(--muted)]'}>{title}</span>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={title}>
        {MORNING_AFTER_OPTIONS.map((o) => {
          const on = value === o.value;
          return (
            <Button
              key={o.value}
              type="button"
              disabled={readOnly}
              aria-pressed={on}
              onClick={() => onChange(on ? undefined : o.value)}
              className={`min-h-9 rounded-full border px-3 text-xs font-medium pointer-coarse:min-h-10 ${
                on
                  ? o.value === 'sore'
                    ? 'border-[var(--amber)] bg-[var(--amber)] font-semibold text-white'
                    : 'border-[var(--teal)] bg-[var(--teal)] font-semibold text-white'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
              }`}
            >
              {o.label}
            </Button>
          );
        })}
      </div>
      {value === 'sore' && !readOnly && (
        <p className="rounded-lg bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--amber-strong)]">
          Keep today&rsquo;s load the same or lower, and check swelling before adding more.
        </p>
      )}
    </div>
  );
}
