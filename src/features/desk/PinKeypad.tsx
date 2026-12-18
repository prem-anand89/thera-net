const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'ok'] as const;

/** The dots and the 12-key pad shared by every desk PIN entry. Calls onComplete when `length` digits are in (or on the Confirm key). */
export function PinKeypad({ length, value, onChange, onComplete, disabled }: { length: number; value: string; onChange: (v: string) => void; onComplete: (v: string) => void; disabled: boolean }) {
  function press(key: (typeof KEYS)[number]) {
    if (disabled) return;
    if (key === 'back') return onChange(value.slice(0, -1));
    if (key === 'ok') return value.length === length ? onComplete(value) : undefined;
    if (value.length >= length) return;
    const next = value + key;
    onChange(next);
    if (next.length === length) onComplete(next);
  }
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex gap-3" aria-label={`${value.length} of ${length} digits entered`}>
        {Array.from({ length }, (_, i) => (
          <span key={i} aria-hidden className={`h-3.5 w-3.5 rounded-full border border-[var(--teal)] ${i < value.length ? 'bg-[var(--teal)]' : 'bg-transparent'}`} />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {KEYS.map((k) => (
          <button
            key={k}
            type="button"
            disabled={disabled}
            aria-label={k === 'back' ? 'Delete' : k === 'ok' ? 'Confirm' : k}
            onClick={() => press(k)}
            className="h-[52px] w-[52px] rounded-xl border border-[var(--border)] bg-[var(--surface)] text-lg font-semibold text-[var(--ink)] hover:bg-[var(--paper)] disabled:opacity-50"
          >
            {k === 'back' ? '⌫' : k === 'ok' ? '✓' : k}
          </button>
        ))}
      </div>
    </div>
  );
}
