import { useMemo, useState } from 'react';
import { Button } from '@/components/Button';
import { assessmentInputCls } from './AssessmentControls';

/**
 * Exercise name box with inline full-width typeahead suggestions. Typing calls `onChange`; tapping a suggestion calls
 * `onPick` (or `onChange` when there is no `onPick`), so the caller can also fill the dose of a library exercise.
 */
export function ExerciseNameTypeahead({
  id,
  ariaLabel,
  value,
  disabled,
  suggestions,
  onChange,
  onPick,
  placeholder = 'e.g. Bulgarian split squats',
}: {
  id: string;
  ariaLabel: string;
  value: string;
  disabled: boolean;
  suggestions: string[];
  onChange: (name: string) => void;
  onPick?: (name: string) => void;
  placeholder?: string;
}) {
  const [focused, setFocused] = useState(false);

  const matches = useMemo(() => {
    if (!focused || disabled || suggestions.length === 0) return [];
    const q = value.trim().toLowerCase();
    if (!q) return suggestions.slice(0, 6);
    return suggestions
      .filter((s) => {
        const lower = s.toLowerCase();
        return lower.includes(q) && lower !== q;
      })
      .slice(0, 8);
  }, [focused, disabled, suggestions, value]);

  return (
    <div className="relative">
      <input
        id={id}
        type="text"
        disabled={disabled}
        aria-label={ariaLabel}
        value={value}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            setFocused(false);
          }
        }}
        onChange={(e) => {
          setFocused(true);
          onChange(e.target.value);
        }}
        placeholder={placeholder}
        className={`${assessmentInputCls} font-medium`}
      />
      {matches.length > 0 && (
        <div
          data-testid="exercise-name-suggestions"
          className="absolute left-0 right-0 top-full z-20 mt-1 max-h-56 divide-y divide-[var(--border)]/70 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-md"
        >
          {matches.map((name) => (
            <Button
              key={name}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                (onPick ?? onChange)(name);
                setFocused(false);
              }}
              className="block min-h-8 w-full px-2.5 py-1.5 text-left text-sm text-[var(--ink)] transition-colors hover:bg-[var(--teal-light)]/50"
            >
              {name}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
