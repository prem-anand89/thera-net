import { useState, type InputHTMLAttributes } from 'react';
import { inputCls } from '@/components/ui';

/**
 * A password box with a small eye to show what was typed. `autoComplete` is required, so a phone always knows whether to
 * offer the saved password (`current-password`) or a new one (`new-password`).
 */
export function PasswordInput({ autoComplete, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'> & { autoComplete: 'current-password' | 'new-password' }) {
  const [shown, setShown] = useState(false);
  return (
    <span className="relative block">
      <input {...props} type={shown ? 'text' : 'password'} autoComplete={autoComplete} autoCapitalize="none" autoCorrect="off" spellCheck={false} className={`${inputCls} pr-11`} />
      <button
        type="button"
        aria-label={shown ? 'Hide password' : 'Show password'}
        aria-pressed={shown}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-[var(--muted)] hover:text-[var(--ink)]"
        onClick={() => setShown((s) => !s)}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z" />
          <circle cx="12" cy="12" r="3" />
          {shown && <path d="M4 20L20 4" />}
        </svg>
      </button>
    </span>
  );
}
