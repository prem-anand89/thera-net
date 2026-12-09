import { useEffect, useRef, useState } from 'react';
import { inputCls } from '@/components/ui';
import { ageFromDateOfBirth, localDateStr } from '@/domain/athleteProfile';

/** Three typed boxes (day, month, year) on a number keypad; the cursor moves on when a part is complete. */
export function DateOfBirthField({
  id,
  value,
  onChange,
  disabled = false,
}: {
  id: string;
  /** YYYY-MM-DD, or '' while incomplete or invalid. */
  value: string;
  onChange: (iso: string) => void;
  disabled?: boolean;
}) {
  const split = (v: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    return m ? { d: m[3], m: m[2], y: m[1] } : { d: '', m: '', y: '' };
  };
  const [parts, setParts] = useState(() => split(value));
  const monthRef = useRef<HTMLInputElement>(null);
  const yearRef = useRef<HTMLInputElement>(null);
  const today = localDateStr();

  // A date loaded or changed from outside (an edit form opening) replaces the typed parts.
  const lastEmitted = useRef(value);
  useEffect(() => {
    if (value !== lastEmitted.current) {
      lastEmitted.current = value;
      setParts(split(value));
    }
  }, [value]);

  const complete = parts.d.length >= 1 && parts.m.length >= 1 && parts.y.length === 4;
  const iso = complete ? `${parts.y}-${parts.m.padStart(2, '0')}-${parts.d.padStart(2, '0')}` : '';
  const age = iso ? ageFromDateOfBirth(iso, today) : null;
  const problem =
    complete && age == null
      ? iso > today
        ? "That date hasn't happened yet."
        : 'That is not a valid date.'
      : null;

  function update(next: { d: string; m: string; y: string }) {
    setParts(next);
    const ok = next.d && next.m && next.y.length === 4;
    const candidate = ok ? `${next.y}-${next.m.padStart(2, '0')}-${next.d.padStart(2, '0')}` : '';
    const valid = candidate && ageFromDateOfBirth(candidate, today) != null ? candidate : '';
    lastEmitted.current = valid;
    onChange(valid);
  }

  const digits = (s: string, max: number) => s.replace(/\D/g, '').slice(0, max);
  const box = `${inputCls} text-center font-num`;

  return (
    <div>
      <div role="group" aria-label="Date of birth" className="flex items-center gap-2">
        <input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          aria-label="Day"
          placeholder="DD"
          className={`${box} w-16`}
          value={parts.d}
          disabled={disabled}
          onChange={(e) => {
            const d = digits(e.target.value, 2);
            update({ ...parts, d });
            if (d.length === 2) monthRef.current?.focus();
          }}
        />
        <span aria-hidden="true" className="text-[var(--muted)]">/</span>
        <input
          ref={monthRef}
          inputMode="numeric"
          autoComplete="off"
          aria-label="Month"
          placeholder="MM"
          className={`${box} w-16`}
          value={parts.m}
          disabled={disabled}
          onChange={(e) => {
            const m = digits(e.target.value, 2);
            update({ ...parts, m });
            if (m.length === 2) yearRef.current?.focus();
          }}
        />
        <span aria-hidden="true" className="text-[var(--muted)]">/</span>
        <input
          ref={yearRef}
          inputMode="numeric"
          autoComplete="off"
          aria-label="Year"
          placeholder="YYYY"
          className={`${box} w-24`}
          value={parts.y}
          disabled={disabled}
          onChange={(e) => update({ ...parts, y: digits(e.target.value, 4) })}
        />
        {age != null && <span className="ml-1 text-sm text-[var(--muted)]">Age {age}</span>}
      </div>
      {problem && (
        <p role="alert" className="mt-1 text-xs text-[var(--danger,#b42318)]">
          {problem}
        </p>
      )}
    </div>
  );
}
