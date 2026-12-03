/**
 * A 0–10 pain score field (VRS, Mo/Ve): digits only, no browser spinner arrows, a faint "/10" after the number so the
 * scale is clear, and a value held to 0–10. Empty = no score.
 */
export function ScoreInput({
  value,
  onValue,
  label,
  disabled,
  title,
  muted = false,
}: {
  value: number | undefined;
  onValue: (v: number | null) => void;
  label: string;
  disabled?: boolean;
  title?: string;
  /** A suggested value, shown in light italics until the therapist types. */
  muted?: boolean;
}) {
  return (
    <span className="relative inline-block">
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={2}
        aria-label={label}
        title={title}
        disabled={disabled}
        value={value ?? ''}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, '');
          onValue(digits === '' ? null : Math.min(10, Number(digits)));
        }}
        className={`font-num h-9 w-[4.25rem] rounded-lg border border-[var(--border)] bg-[var(--surface)] pl-2 pr-7 text-right text-[15px] font-semibold tabular-nums focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/20 disabled:opacity-60 ${muted ? 'font-normal italic text-[var(--muted)]' : ''}`}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-[var(--muted)]"
      >
        /10
      </span>
    </span>
  );
}
