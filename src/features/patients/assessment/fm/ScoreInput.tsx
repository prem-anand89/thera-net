/**
 * A 0–10 pain score field (pain, Mo/Ve): digits only, no browser spinner arrows, the number centred in a small square
 * field with "/10" outside it, and a value held to 0–10. Empty = no score. Dashed = suggested, not yet typed; tinted at 7+.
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
  const high = !muted && value !== undefined && value >= 7;
  return (
    <span className="inline-flex items-baseline gap-1">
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
        className={`font-num h-8 w-10 rounded-lg border bg-[var(--surface)] text-center text-[15px] font-semibold tabular-nums focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/20 disabled:opacity-60 ${
          muted
            ? 'border-dashed border-[#8a949b] font-medium text-[var(--muted)]'
            : high
              ? 'border-[var(--rust)] bg-[var(--rust-light)] text-[var(--rust-text)]'
              : 'border-[#d5dde3]'
        }`}
      />
      <span aria-hidden="true" className="text-xs text-[var(--muted)]">
        /10
      </span>
    </span>
  );
}
