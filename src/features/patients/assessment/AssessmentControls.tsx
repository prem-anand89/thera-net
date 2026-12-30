import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { painScoreTone, toneClasses, type Tone } from './assessmentColours';
import { Button } from '@/components/Button';

/** Scroll-margin clearing the app header, sticky assessment strip, and sticky open section header. */
export const REVEAL_SCROLL_MT =
  'scroll-mt-[calc(var(--app-header-h,3.5rem)+var(--assess-bar-h,5rem)+3rem)]';

/** Subtle 800 ms highlight applied when a "+" reveal opens a block off-screen (skipped under reduced-motion). */
export const REVEAL_HIGHLIGHT_CLS = 'bg-[var(--teal-mist)]/55';

const FIRST_FIELD_SELECTOR = 'input:not(:disabled), select:not(:disabled), textarea:not(:disabled)';
const FIRST_BUTTON_SELECTOR = 'button:not(:disabled)';

/**
 * Scrolls a newly revealed block into view after layout settles (`requestAnimationFrame`),
 * only when it sits outside the visible area between the sticky header and the bottom bar,
 * and flashes a brief 800 ms soft-teal highlight (respecting `prefers-reduced-motion`).
 * Pass `{ focusFirst: true }` for "+ add row" triggers to focus the first interactive control.
 */
export function useRevealFocus() {
  const pendingRef = useRef<{ id: string; focusFirst: boolean } | null>(null);
  const timerRef = useRef<number | null>(null);
  const [tick, setTick] = useState(0);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  const reveal = useCallback((testId: string, options?: { focusFirst?: boolean }) => {
    pendingRef.current = { id: testId, focusFirst: Boolean(options?.focusFirst) };
    setTick((n) => n + 1);
  }, []);

  useEffect(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    pendingRef.current = null;

    const run = () => {
      const el = document.querySelector<HTMLElement>(`[data-testid="${pending.id}"]`);
      if (!el) return;
      const reduced =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      const vh = typeof window !== 'undefined' ? window.innerHeight || 0 : 0;
      const headerRect = document.querySelector<HTMLElement>('header')?.getBoundingClientRect();
      const topBound = headerRect && headerRect.bottom > 0 ? headerRect.bottom : 140;
      const bottomBarRect = document
        .querySelector<HTMLElement>('[data-testid="phone-bottom-bar"]')
        ?.getBoundingClientRect();
      const bottomBound =
        bottomBarRect && bottomBarRect.top > 0 ? bottomBarRect.top : Math.max(vh - 16, topBound);

      const rect = el.getBoundingClientRect();
      const isOutside = rect.height === 0 || rect.top < topBound || rect.bottom > bottomBound;

      if (isOutside && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
      }
      if (!reduced) {
        setHighlightedId(pending.id);
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => {
          setHighlightedId((cur) => (cur === pending.id ? null : cur));
          timerRef.current = null;
        }, 800);
      }
      if (pending.focusFirst) {
        const first =
          el.querySelector<HTMLElement>(FIRST_FIELD_SELECTOR) ??
          el.querySelector<HTMLElement>(FIRST_BUTTON_SELECTOR);
        if (first && typeof first.focus === 'function') {
          first.focus({ preventScroll: true });
        }
      }
    };

    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      const rafId = window.requestAnimationFrame(run);
      return () => window.cancelAnimationFrame(rafId);
    }
    run();
  }, [tick]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    []
  );

  return {
    reveal,
    isHighlighted: (testId: string) => highlightedId === testId,
  };
}

/**
 * Compact tap-to-open `?` reference key for clinical grading scales (Kaltenborn 0–6, MMT 0–5, Reflexes 0–4+,
 * Maitland I–V). Min 32 px touch target; closes on second tap, Escape, or outside tap. No hover dependency.
 */
export function ScaleKeyButton({
  title,
  rows,
  ariaLabel = 'Scale key',
}: {
  title: string;
  rows: readonly { label: string; text: string }[];
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const wrapRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent | PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [open]);

  function handleToggle() {
    if (!open && wrapRef.current && typeof window !== 'undefined' && window.innerWidth > 0) {
      const rect = wrapRef.current.getBoundingClientRect();
      setAlignRight(rect.left > window.innerWidth / 2);
    }
    setOpen((v) => !v);
  }

  return (
    <span ref={wrapRef} className="relative inline-flex items-center">
      <Button
        type="button"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={handleToggle}
        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--muted)] transition-colors hover:text-[var(--teal-strong)]"
      >
        <span
          aria-hidden="true"
          className={`inline-flex h-5 w-5 items-center justify-center rounded-full border text-hint font-bold leading-none transition-colors ${
            open
              ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
              : 'border-[var(--border)] bg-[var(--surface)]'
          }`}
        >
          ?
        </span>
      </Button>
      {open && (
        <div
          role="region"
          aria-label={title}
          data-testid="scale-key-popover"
          data-align={alignRight ? 'right' : 'left'}
          className={`fixed inset-x-4 bottom-20 z-40 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-left shadow-lg tab:absolute tab:inset-auto tab:top-full tab:bottom-auto tab:z-30 tab:mt-1 tab:w-80 tab:shadow-md ${
            alignRight ? 'tab:right-0 tab:left-auto' : 'tab:left-0 tab:right-auto'
          }`}
        >
          <div className="mb-1.5 text-hint font-semibold uppercase tracking-wide text-[var(--muted)]">
            {title}
          </div>
          <dl className="space-y-1 text-xs">
            {rows.map((row) => (
              <div key={row.label} className="flex items-baseline gap-2">
                <dt className="font-num w-7 shrink-0 font-semibold tabular-nums text-[var(--teal-strong)]">
                  {row.label}
                </dt>
                <dd className="min-w-0 flex-1 text-[var(--ink)]">{row.text}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </span>
  );
}

export const assessmentInputCls =
  'w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]/75 focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/20 disabled:bg-[var(--paper)] disabled:opacity-70';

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
  // Owner, 2026-11-27: field labels are the third heading level (section title > block heading > label); grey
  // hints are no longer shown (examples live in placeholders instead).
  void hint;
  // Semibold so a label never reads like the pills under it (pill text is regular weight).
  const inner = <span className="text-label font-semibold text-[var(--ink)]">{children}</span>;
  return (
    <div className="mb-1.5 flex min-h-7 items-center justify-between gap-2">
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
export function Block({
  title,
  subtitle,
  children,
  testId,
  highlighted = false,
}: {
  title: string;
  /** Short muted description beside the title, e.g. "provocative / diagnostic". */
  subtitle?: string;
  children: ReactNode;
  testId?: string;
  /** Brief subtle highlight when newly revealed via a "+" chip. */
  highlighted?: boolean;
}) {
  return (
    // Owner, 2026-11-27 ("Labels" layout): blocks are separated by a 2 px soft-teal line and space — a different
    // level from the 1 px pale lines between questions (FieldRow). Block title: sub-heading with a teal marker.
    <div
      data-testid={testId}
      data-highlighted={highlighted ? 'true' : undefined}
      className={`${REVEAL_SCROLL_MT} border-t-2 border-[var(--teal)]/30 pb-2 pt-4 transition-colors duration-700 first:border-t-0 first:pt-3 last:pb-0 tab:pt-5 motion-reduce:transition-none ${highlighted ? REVEAL_HIGHLIGHT_CLS : ''}`}
    >
      <h3 className="font-display mb-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-block font-semibold text-[var(--ink)]">
        <span aria-hidden="true" className="h-4 w-1 shrink-0 rounded-full bg-[var(--teal)]" />
        {title}
        {subtitle && (
          <span className="font-sans text-xs font-normal text-[var(--muted)]">{subtitle}</span>
        )}
      </h3>
      {/* Space rules (owner, 2026-11-27): plain stacked fields 12 px apart; FieldRows opt out (!mt-0) because they
          carry their own 8 px padding and 1 px line. */}
      <div className="[&>*+*]:mt-3">{children}</div>
    </div>
  );
}

/**
 * One question inside a Block (owner, 2026-11-27): the question in a 120 px left column with its answers on the
 * right from iPad portrait up; stacked (question above answers) on phones. A 1 px pale line separates questions.
 * Use it for single-row questions; wide compound layouts (side-by-side fields, timelines, treatment lists) keep a
 * stacked FieldLabel instead. `action` sits beside the question (e.g. "+ Best & worst").
 */
export function FieldRow({
  label,
  htmlFor,
  action,
  trailing,
  children,
  testId,
  highlighted = false,
}: {
  label: ReactNode;
  htmlFor?: string;
  action?: ReactNode;
  /** Row-level controls (e.g. pin / remove): sit beside the label on phones and at the far right from iPad up. */
  trailing?: ReactNode;
  children: ReactNode;
  testId?: string;
  highlighted?: boolean;
}) {
  const text = (
    <span className="text-label font-semibold text-[var(--ink)] tab:font-medium tab:text-[var(--muted)]">
      {label}
    </span>
  );
  const revealCls = testId
    ? `${REVEAL_SCROLL_MT} transition-colors duration-700 motion-reduce:transition-none ${highlighted ? REVEAL_HIGHLIGHT_CLS : ''}`
    : '';
  if (trailing) {
    return (
      <div
        data-testid={testId}
        data-highlighted={highlighted ? 'true' : undefined}
        className={`!mt-0 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1.5 border-t border-[var(--border)]/55 py-2 first:border-t-0 first:pt-0.5 tab:grid-cols-[120px_minmax(0,1fr)_auto] tab:gap-3 ${revealCls}`}
      >
        <div className="flex items-center justify-between gap-2 tab:flex-col tab:items-start tab:justify-start tab:pt-1">
          {htmlFor ? <label htmlFor={htmlFor}>{text}</label> : text}
          {action}
        </div>
        <div className="col-span-2 min-w-0 tab:col-span-1 tab:col-start-2 tab:row-start-1">
          {children}
        </div>
        <div className="col-start-2 row-start-1 flex shrink-0 items-center justify-end tab:col-start-3 tab:pt-0.5">
          {trailing}
        </div>
      </div>
    );
  }
  return (
    <div
      data-testid={testId}
      data-highlighted={highlighted ? 'true' : undefined}
      className={`!mt-0 grid grid-cols-1 gap-1.5 border-t border-[var(--border)]/55 py-2 first:border-t-0 first:pt-0.5 tab:grid-cols-[120px_minmax(0,1fr)] tab:gap-3 ${revealCls}`}
    >
      <div className="flex items-center justify-between gap-2 tab:flex-col tab:items-start tab:justify-start tab:pt-1">
        {htmlFor ? <label htmlFor={htmlFor}>{text}</label> : text}
        {action}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const SEG_ACTIVE_TONE: Record<Tone | 'quiet', string> = {
  neutral: 'bg-[var(--teal-mid)] text-white',
  caution: 'bg-[#f0dcb4] text-[var(--amber-strong)] ring-1 ring-inset ring-[var(--amber)]',
  concern: 'bg-[#ecd0c2] text-[var(--rust-text)] ring-1 ring-inset ring-[var(--rust)]',
  clear: 'bg-[#d3e4cc] text-[var(--moss-strong)] ring-1 ring-inset ring-[var(--moss)]',
  quiet: 'bg-[#d5dde3] text-[var(--ink)] ring-1 ring-inset ring-[#8a949b]',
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
      className="inline-flex w-fit max-w-full flex-wrap justify-self-start overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]"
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
            className={`min-h-8 px-3 py-1 text-label font-medium transition-colors disabled:opacity-50 ${
              idx > 0 ? 'border-l border-[var(--border)]' : ''
            } ${
              active
                ? SEG_ACTIVE_TONE[activeTone]
                : 'bg-transparent text-[#5c6469] hover:bg-[var(--paper)] hover:text-[var(--ink)]'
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
  open,
  warningMark,
  tone = 'neutral',
  title,
  ariaLabel,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  disabled?: boolean;
  dashed?: boolean;
  /** Waiting for a choice (an outline, not the filled "selected" look). */
  open?: boolean;
  warningMark?: boolean;
  /** Colour meaning when selected (see `assessmentColours.ts`). Default: neutral teal. */
  tone?: Tone;
  title?: string;
  ariaLabel?: string;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      aria-expanded={open || undefined}
      aria-label={ariaLabel}
      title={title}
      data-tone={selected ? tone : undefined}
      onClick={onClick}
      className={`inline-flex min-h-[30px] items-center gap-1 rounded-full border px-2.5 py-1 text-label font-medium transition-colors disabled:opacity-50 ${
        dashed ? 'border-dashed' : ''
      } ${toneClasses(tone, selected)} ${
        open && !selected ? '!border-[var(--teal)] !bg-[var(--surface)] !text-[var(--teal)]' : ''
      }`}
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
/** The tinted-chip look of every "+" reveal or "+ add" button (owner, 2026-11-27). Use with `Button`. */
export const revealChipCls =
  'inline-flex min-h-8 items-center gap-1 rounded-lg bg-[var(--teal-mist)] px-2.5 py-1 text-label font-semibold text-[var(--teal-strong)] transition-colors hover:bg-[var(--teal-light)] disabled:opacity-50 motion-reduce:transition-none';

/** Compact chip for a "+" placed in a label row (fits the 28 px label row height). */
export const revealChipSmCls =
  'inline-flex items-center gap-1 rounded-md bg-[var(--teal-mist)] px-2 py-0.5 text-xs font-semibold text-[var(--teal-strong)] transition-colors hover:bg-[var(--teal-light)] disabled:opacity-50 motion-reduce:transition-none';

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
  // Owner, 2026-11-27: every reveal is a pale-teal chip with no border — clearly a button, and never mistaken for an
  // answer (answers are white, outlined pills). An open reveal turns one shade deeper.
  return (
    <Button
      type="button"
      disabled={disabled}
      aria-expanded={open}
      onClick={onToggle}
      className={`inline-flex min-h-8 items-center gap-1 rounded-lg px-2.5 py-1 text-label font-semibold text-[var(--teal-strong)] transition-colors disabled:opacity-50 motion-reduce:transition-none ${
        open
          ? 'bg-[var(--teal-light)] hover:bg-[var(--teal-light)]/80'
          : 'bg-[var(--teal-mist)] hover:bg-[var(--teal-light)]'
      }`}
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
      // Phones: 0–10 always on one line (11 equal columns, taller taps); iPad and up: compact squares.
      className="grid w-full grid-cols-11 gap-1 tab:flex tab:w-auto tab:flex-wrap"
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
            className={`font-num min-h-9 w-full rounded-md border text-label font-semibold tabular-nums transition-colors disabled:opacity-50 tab:h-7 tab:min-h-0 tab:w-7 ${toneClasses(
              tone,
              active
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
        : // Owner, 2026-11-27: very light teal header; one shade deeper on hover, deeper still while pressed.
          'bg-[var(--teal-mist)] hover:bg-[var(--teal-light)] active:bg-[var(--teal-light)] active:brightness-95';
  const badgeCls =
    headerState === 'concern'
      ? 'bg-[var(--rust-light)] text-[var(--rust-text)] border border-[var(--rust)]/30'
      : headerState === 'clear'
        ? 'bg-[var(--moss-light)] text-[var(--moss-strong)] border border-[var(--moss)]/30'
        : 'bg-[var(--teal-light)] text-[var(--teal-strong)]';
  return (
    <section
      id={id}
      // Phones: edge to edge (no side border or rounding) so answers get the full width; cards from iPad up.
      className="-mx-4 scroll-mt-[calc(var(--app-header-h,3.5rem)+var(--assess-bar-h,5.25rem)+0.5rem)] border-y border-[var(--border)] bg-[var(--surface)] tab:mx-0 tab:rounded-2xl tab:border tab:shadow-xs"
    >
      {/* The open section's header stays pinned under the assessment bar while you scroll inside it. */}
      <div
        data-header-state={headerState ?? 'none'}
        className={
          folded
            ? 'tab:rounded-2xl'
            : // Pinned from iPad up only (on phones the strip already names the section), and not on short
              // landscape screens (<= 500 px tall), where the bars would leave too little room to write.
              'top-[calc(var(--app-header-h,3.5rem)+var(--assess-bar-h,5.25rem))] z-10 border-b border-[var(--border)] bg-[var(--surface)] tab:rounded-t-2xl tab:[@media(min-height:501px)]:sticky'
        }
      >
        <Button
          type="button"
          onClick={onToggleFold}
          aria-expanded={!folded}
          aria-label={folded ? `Expand ${title}` : `Collapse ${title}`}
          className={`group flex min-h-11 w-full items-center gap-2.5 px-3.5 py-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--teal)] motion-reduce:transition-none tab:gap-3 tab:px-6 tab:py-2 ${folded ? 'tab:rounded-2xl' : 'tab:rounded-t-2xl'} ${headerBg}`}
        >
          <span
            className={`font-num inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-semibold tabular-nums tab:h-7 tab:w-7 tab:rounded-lg tab:text-label ${badgeCls}`}
          >
            {number}
          </span>
          <h2 className="font-display shrink-0 text-base font-semibold leading-tight text-[var(--teal-strong)] tab:text-lg">
            {title}
          </h2>
          {folded && !hasSummary && (
            <span
              data-testid={`${id}-empty`}
              className="min-w-0 flex-1 truncate text-label font-normal text-[var(--muted)]"
            >
              {emptyText}
            </span>
          )}
          <span
            aria-hidden="true"
            className={`ml-auto inline-flex h-5 w-5 shrink-0 items-center justify-center text-base leading-none text-[var(--muted)] transition-transform group-hover:text-[var(--teal)] motion-reduce:transition-none ${
              !folded ? 'rotate-90 text-[var(--teal)]' : ''
            }`}
          >
            ›
          </span>
        </Button>
      </div>

      {folded ? (
        hasSummary ? (
          <div
            data-testid={`${id}-folded`}
            onClick={onToggleFold}
            className="cursor-pointer px-3.5 pb-2.5 pl-12 pt-1 text-sm leading-relaxed tab:px-6 tab:pb-3 tab:pl-16 tab:pt-1.5"
          >
            <div className="space-y-1 text-[var(--ink)]">
              {summary && <p>{summary}</p>}
              {secondarySummary && <p className="text-[var(--muted)]">{secondarySummary}</p>}
            </div>
          </div>
        ) : null
      ) : (
        <div className="px-3.5 pb-3 pt-1 tab:px-6">
          {children}
          {nextLabel && onNext && (
            <div className="mt-2 flex justify-end">
              <Button
                type="button"
                onClick={onNext}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--paper)] px-3 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--teal)] hover:bg-[var(--teal-light)]/50 hover:text-[var(--teal-strong)]"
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
