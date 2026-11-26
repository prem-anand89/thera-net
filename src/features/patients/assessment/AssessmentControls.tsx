import type { ReactNode } from 'react';
import { painScoreTone, toneClasses, type Tone } from './assessmentColours';
import { Button } from '@/components/Button';

export const assessmentInputCls =
  'w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]/70 focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/20 disabled:bg-[var(--paper)] disabled:opacity-70';

export const assessmentSelectCls =
  'rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-sm text-[var(--ink)] focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/20 disabled:bg-[var(--paper)] disabled:opacity-70';

/** Removes native browser spin buttons on numeric exam boxes so only our ▲▼ controls show. */
export const noSpinnerCls =
  '[appearance:textfield] [&::-webkit-inner-spin-button]:m-0 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:m-0 [&::-webkit-outer-spin-button]:appearance-none';

export function FieldLabel({
  children,
  hint,
  htmlFor,
  action,
}: {
  children: ReactNode;
  hint?: ReactNode;
  htmlFor?: string;
  action?: ReactNode;
}) {
  // Owner, 2026-11-27: field labels are the third heading level (section title > block heading > label), so
  // they are medium weight, and grey hints are no longer shown (examples live in placeholders instead).
  void hint;
  const inner = <span className="text-[13px] font-medium text-[var(--ink)]">{children}</span>;
  return (
    <div className="mb-1.5 flex items-center justify-between gap-2">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="block">
          {inner}
        </label>
      ) : (
        <span className="block">{inner}</span>
      )}
      {action}
    </div>
  );
}

/**
 * A titled group of fields inside a section (owner, 2026-11-27): the second heading level, small capitals,
 * with a rule and space above every block but the first. Layout only.
 */
export function Block({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} className="border-t border-[var(--border)]/70 py-4 first:border-t-0 first:pt-2 last:pb-1">
      <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--muted)]">{title}</h3>
      <div className="space-y-3.5">{children}</div>
    </div>
  );
}

const SEG_ACTIVE_TONE: Record<Tone | 'quiet', string> = {
  neutral: 'bg-[var(--teal-mid)] text-white',
  caution: 'bg-[var(--amber-light)] text-[var(--amber-strong)]',
  concern: 'bg-[var(--rust-light)] text-[var(--rust)]',
  clear: 'bg-[var(--moss-light)] text-[var(--moss-strong)]',
  quiet: 'bg-[var(--slate-light)] text-[var(--ink)]',
};

/**
 * Joined segmented control for mutually exclusive choices (Side, Onset, Episode, Trend, Pattern).
 * Clicking the selected option clears it (`onChange(undefined)`), preserving the "untouched means absent" rule.
 */
export function SegmentedChoice<T extends string>({
  options,
  value,
  onChange,
  disabled,
  ariaLabel,
  allowDeselect = true,
}: {
  options: readonly { key: T; label: string; tone?: Tone | 'quiet' }[];
  value?: T;
  onChange: (next: T | undefined) => void;
  disabled?: boolean;
  ariaLabel?: string;
  allowDeselect?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex max-w-full flex-wrap overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]"
    >
      {options.map((opt, idx) => {
        const active = value === opt.key;
        const activeTone = opt.tone ?? 'neutral';
        return (
          <Button
            key={opt.key}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            data-tone={active ? activeTone : undefined}
            onClick={() => onChange(active && allowDeselect ? undefined : opt.key)}
            className={`min-h-8 px-3 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${idx > 0 ? 'border-l border-[var(--border)]' : ''
              } ${active
                ? SEG_ACTIVE_TONE[activeTone]
                : 'bg-transparent text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]'
              }`}
          >
            {opt.label}
          </Button>
        );
      })}
    </div>
  );
}

/** Pill chip for single- or multi-select clinical options. Uses tone from `assessmentColours.ts` when selected. */
export function ChipButton({
  selected,
  onClick,
  disabled,
  dashed,
  warningMark,
  tone = 'neutral',
  children,
}: {
  selected: boolean;
  onClick: () => void;
  disabled?: boolean;
  dashed?: boolean;
  warningMark?: boolean;
  /** Colour meaning when selected (see `assessmentColours.ts`). Default: neutral teal. */
  tone?: Tone;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      data-tone={selected ? tone : undefined}
      onClick={onClick}
      className={`inline-flex min-h-7 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${dashed ? 'border-dashed' : ''
        } ${toneClasses(tone, selected)}`}
    >
      {warningMark && (
        <span
          aria-hidden="true"
          className={selected && tone === 'neutral' ? 'text-white' : 'text-[var(--amber-strong)]'}
          title="Also a medical red-flag symptom"
        >
          ⚠
        </span>
      )}
      {children}
    </Button>
  );
}

/** Quiet "+" chip that reveals optional sub-fields directly below itself. Shows `· count` when populated. */
export function InlinePlusToggle({
  open,
  label,
  openLabel,
  count,
  onToggle,
  disabled,
}: {
  open: boolean;
  label: string;
  openLabel?: string;
  count?: number;
  onToggle: () => void;
  disabled?: boolean;
}) {
  const hasCount = typeof count === 'number' && count > 0;
  const text = open ? (openLabel ?? `− ${label}`) : `+ ${label}`;
  // Owner, 2026-11-27: reveals are plain teal text (not pills), so they never look like an answer.
  return (
    <Button
      type="button"
      disabled={disabled}
      aria-expanded={open}
      onClick={onToggle}
      className="inline-flex min-h-9 items-center gap-1 rounded-md px-1 text-[13px] font-semibold text-[var(--teal)] transition-colors hover:text-[var(--teal-strong)] hover:underline disabled:opacity-50"
    >
      {hasCount ? `${text} · ${count}` : text}
    </Button>
  );
}

/** 0–10 tabular-nums NRS strip with keyboard digit shortcuts (`0`–`9`) and severity-toned selection. */
export function NrsStrip({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value?: number;
  onChange: (next: number | undefined) => void;
  disabled?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex flex-wrap gap-1"
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key >= '0' && e.key <= '9') {
          e.preventDefault();
          const n = Number(e.key);
          onChange(value === n ? undefined : n);
        }
      }}
    >
      {Array.from({ length: 11 }, (_, n) => {
        const active = value === n;
        const tone = painScoreTone(n);
        return (
          <Button
            key={n}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            data-tone={active ? tone : undefined}
            onClick={() => onChange(active ? undefined : n)}
            className={`font-num h-7 w-7 rounded-md border text-xs font-semibold tabular-nums transition-colors disabled:opacity-50 ${toneClasses(
              tone,
              active,
            )}`}
          >
            {n}
          </Button>
        );
      })}
    </div>
  );
}

/**
 * One continuous-sheet section inside the Assessment canvas.
 * The whole header row expands or collapses its own section; on drafts, sections 1–6 show a
 * bottom-right "Next: <section> →" button so clinicians never scroll back up to advance.
 */
export function SectionShell({
  id,
  number,
  title,
  folded,
  summary,
  secondarySummary,
  emptyText,
  headerState,
  onToggleFold,
  nextLabel,
  onNext,
  children,
}: {
  id: string;
  number: number;
  title: string;
  folded: boolean;
  summary: string;
  secondarySummary?: string;
  emptyText: string;
  /** Optional semantic header state (Safety: rust when any flag is Yes, moss once cleared). */
  headerState?: 'concern' | 'clear';
  onToggleFold: () => void;
  /** Label of the next section for the bottom-right "Next: <title> →" button (omit on Plan & goals or read-only). */
  nextLabel?: string;
  onNext?: () => void;
  children: ReactNode;
}) {
  const hasSummary = Boolean(summary || secondarySummary);
  const headerBg =
    headerState === 'concern'
      ? 'bg-[var(--rust-light)]/55 hover:bg-[var(--rust-light)]/75'
      : headerState === 'clear'
        ? 'bg-[var(--moss-light)]/55 hover:bg-[var(--moss-light)]/75'
        : 'hover:bg-[var(--paper)]/70';
  const badgeCls =
    headerState === 'concern'
      ? 'bg-[var(--rust-light)] text-[var(--rust)] border border-[var(--rust)]/30'
      : headerState === 'clear'
        ? 'bg-[var(--moss-light)] text-[var(--moss-strong)] border border-[var(--moss)]/30'
        : 'bg-[var(--teal-light)] text-[var(--teal-strong)]';
  return (
    <section
      id={id}
      className="scroll-mt-[calc(var(--app-header-h,3.5rem)+var(--assess-bar-h,5.25rem)+0.5rem)] rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs"
    >
      {/* The open section's header stays pinned under the assessment bar while you scroll inside it. */}
      <div
        data-header-state={headerState ?? 'none'}
        className={
          folded
            ? 'rounded-2xl'
            : // Not pinned on short landscape screens (<= 500 px tall): the bars would leave too little room to write.
              'top-[calc(var(--app-header-h,3.5rem)+var(--assess-bar-h,5.25rem))] z-10 rounded-t-2xl border-b border-[var(--border)] bg-[var(--surface)] [@media(min-height:501px)]:sticky'
        }
      >
        <Button
          type="button"
          onClick={onToggleFold}
          aria-expanded={!folded}
          aria-label={folded ? `Expand ${title}` : `Collapse ${title}`}
          className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors sm:px-6 ${folded ? 'rounded-2xl' : 'rounded-t-2xl'} ${headerBg}`}
        >
          <span
            className={`font-num inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[13px] font-semibold tabular-nums ${badgeCls}`}
          >
            {number}
          </span>
          <h2 className="font-display shrink-0 text-lg font-semibold leading-tight text-[var(--ink)]">
            {title}
          </h2>
          <span
            aria-hidden="true"
            className={`ml-auto inline-flex h-5 w-5 shrink-0 items-center justify-center text-base leading-none text-[var(--muted)] transition-transform motion-reduce:transition-none ${
              !folded ? 'rotate-90 text-[var(--teal)]' : ''
            }`}
          >
            ›
          </span>
        </Button>
      </div>

      {folded ? (
        <div
          data-testid={`${id}-folded`}
          onClick={onToggleFold}
          className="cursor-pointer px-4 pb-3.5 pl-14 text-sm leading-relaxed sm:px-6 sm:pl-16"
        >
          {hasSummary ? (
            <div className="space-y-1 text-[var(--ink)]">
              {summary && <p>{summary}</p>}
              {secondarySummary && <p className="text-[var(--muted)]">{secondarySummary}</p>}
            </div>
          ) : (
            <p className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
              <span aria-hidden="true" className="text-[10px]">
                ▸
              </span>
              <span>{emptyText}</span>
            </p>
          )}
        </div>
      ) : (
        <div className="px-4 pb-5 pt-2 sm:px-6">
          {children}
          {nextLabel && onNext && (
            <div className="mt-4 flex justify-end border-t border-dashed border-[var(--border)] pt-3">
              <Button
                type="button"
                onClick={onNext}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--paper)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--teal)] hover:bg-[var(--teal-light)]/50 hover:text-[var(--teal-strong)]"
              >
                Next: {nextLabel} →
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
