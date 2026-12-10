import { useEffect, useId, useState } from 'react';
import { PARTICIPATION_LABELS, PARTICIPATION_STATUSES, type ParticipationStatus } from '@/domain/sports/participation';
import { parseVital } from '@/domain/sports/vitals';
import { assessmentInputCls, ChipButton, noSpinnerCls } from './assessment/AssessmentControls';

/**
 * Sports context of a session note: today's body weight (kg, for per-kg figures) and participation status.
 * Shown only when the sports tests are (same rule as the Objective card's `sports` prop). Participation is asked
 * fresh each note; tap the chosen chip again to clear it.
 */
export function SessionSportsStrip({
  weightKg,
  participation,
  readOnly,
  onWeight,
  onParticipation,
}: {
  weightKg?: number;
  participation?: ParticipationStatus;
  readOnly: boolean;
  onWeight: (kg: number | undefined) => void;
  onParticipation: (status: ParticipationStatus | undefined) => void;
}) {
  const id = useId();
  const [text, setText] = useState(weightKg !== undefined ? String(weightKg) : '');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setText((t) => (parseVital('weightKg', t).value === weightKg ? t : weightKg !== undefined ? String(weightKg) : ''));
  }, [weightKg]);
  return (
    <section data-testid="session-sports-strip" className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="text-label font-semibold text-[var(--ink)]">
          Weight today (kg)
        </label>
        <input
          id={id}
          type="number"
          step="0.1"
          inputMode="decimal"
          disabled={readOnly}
          aria-invalid={error ? true : undefined}
          placeholder="—"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          onBlur={() => {
            // Validated when the box is left, not mid-typing ("1" on the way to "72" is not an error).
            const parsed = parseVital('weightKg', text);
            setError(parsed.error ?? null);
            if (!parsed.error && parsed.value !== weightKg) onWeight(parsed.value);
          }}
          className={`${assessmentInputCls} ${noSpinnerCls} min-h-11 w-24 text-center tabular-nums`}
        />
        {error && (
          <span role="alert" className="text-xs text-[var(--rust-text)]">
            {error}
          </span>
        )}
      </div>
      <div role="group" aria-label="Participation now" className="flex flex-wrap items-center gap-1.5">
        <span className="text-label font-semibold text-[var(--ink)]">Participation</span>
        {PARTICIPATION_STATUSES.map((st) => (
          <ChipButton
            key={st}
            selected={participation === st}
            disabled={readOnly}
            onClick={() => onParticipation(participation === st ? undefined : st)}
          >
            {PARTICIPATION_LABELS[st]}
          </ChipButton>
        ))}
      </div>
    </section>
  );
}
