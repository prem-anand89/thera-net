import { useEffect, useId, useState } from 'react';
import { parseAthleteNumber } from '@/domain/athleteProfile';
import { noSpinnerCls } from './AssessmentControls';

/** Optional shank length (cm) box on a knee dynamometer row, for Nm/kg. Saves when the box is left; same limits as the athlete profile. */
export function ShankLengthField({
  cm,
  onSave,
  readOnly,
  saveError,
}: {
  cm?: number;
  onSave: (cm: number | undefined) => void;
  readOnly: boolean;
  /** Message when the last save failed. */
  saveError?: string | null;
}) {
  const id = useId();
  const [text, setText] = useState(cm !== undefined ? String(cm) : '');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setText(cm !== undefined ? String(cm) : '');
    setError(null);
  }, [cm]);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <label htmlFor={id} className="text-hint font-medium text-[var(--muted)]">
        Shank length (cm) · for Nm/kg
      </label>
      <input
        id={id}
        type="number"
        step="0.5"
        inputMode="decimal"
        disabled={readOnly}
        aria-invalid={error ? true : undefined}
        placeholder="—"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const parsed = parseAthleteNumber('shankLengthCm', text);
          if (parsed.error) {
            setError(parsed.error);
            return;
          }
          setError(null);
          if (parsed.value !== cm) onSave(parsed.value);
        }}
        className={`${noSpinnerCls} font-num min-h-11 w-[72px] rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-center text-xs tabular-nums text-[var(--ink)] focus:border-[var(--teal)] focus:outline-none disabled:opacity-70`}
      />
      {(error || saveError) && (
        <span role="alert" className="text-hint text-[var(--rust-text)]">
          {error ?? saveError}
        </span>
      )}
    </div>
  );
}
