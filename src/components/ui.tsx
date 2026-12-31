import { useEffect, useId, useRef, useState, type HTMLAttributes, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { BrandLogo } from './BrandMark';
import { useDialogBehavior } from './dialogBehavior';
import { paiseToRupees, rupeesToPaise, type Paise } from '@/domain/money';

export const inputCls =
  'w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base sm:text-sm focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/30 disabled:bg-[var(--paper)]';
/** Pill-shaped native select for a filter row — a compact alternative to
 *  `inputCls` (which is `w-full`, sized for a form field, not a filter
 *  chip). Originated in `HistoryView.tsx`'s Schedule filter row, then
 *  copied verbatim into `SchedulePage.tsx`'s Feedback filters; promoted
 *  here once `MonthlyStatementPage.tsx` became a third, byte-identical
 *  copy. Pair with `chipSelectChevron` for the dropdown arrow (a plain
 *  `<select>` can't take an SVG child, so the arrow has to be a
 *  background-image, applied via `style`, not a class). */
export const chipSelect =
  'min-h-9 shrink-0 appearance-none rounded-full border border-[var(--border)] bg-[var(--surface)] bg-[length:12px] bg-[right_10px_center] bg-no-repeat py-1 pl-3 pr-7 text-xs font-medium text-[var(--ink)] focus:outline-none focus-visible:border-[var(--teal)]';
export const chipSelectChevron = {
  backgroundImage:
    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4 6l4 4 4-4' fill='none' stroke='%2355636e' stroke-width='1.6' stroke-linecap='round'/%3E%3C/svg%3E\")",
} as const;
export const btnPrimary =
  'min-h-11 rounded-lg bg-[var(--teal)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--teal-strong)] disabled:opacity-50';
export const btnSecondary =
  'min-h-11 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--muted)] hover:bg-[var(--paper)] disabled:opacity-50';
/** Compact pill actions for list rows. One clear ladder so adjacent buttons never look alike:
 *  primary (the main action) > attention (needs doing) > accent (outlined teal, secondary) >
 *  neutral (quiet). */
const pillBase =
  'inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50';
export const pillPrimary = `${pillBase} bg-[var(--teal)] text-white hover:bg-[var(--teal-strong)]`;
export const pillAttention = `${pillBase} border border-[var(--amber)] bg-[var(--amber-light)] text-[var(--amber-strong)] hover:bg-[var(--amber)] hover:text-white`;
export const pillAccent = `${pillBase} border border-[var(--teal)] bg-[var(--surface)] text-[var(--teal)] hover:bg-[var(--teal-light)]`;
export const pillNeutral = `${pillBase} border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]`;
/** Compact versions of the same ladder (24px, 28px on touch) — the one size for actions on a row (a visit, a bill, a request, a
 *  follow-up). The full-size pills above stay for actions beside a card title. On a touch screen each is 4px
 *  taller, and an invisible band (6px above and below, 2px at the sides) makes it 40px to tap (owner, 2026-12-30: 4px
 *  taller on phone and iPad, never big; desktop stays). Side by side the bands never meet; between two wrapped rows they share a few
 *  pixels of the gap. Shape: pills are a row's actions, rounded rectangles (`btnPrimary`) the page's. */
const pillSmBase =
  "relative inline-flex min-h-6 pointer-coarse:min-h-7 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors disabled:opacity-50 pointer-coarse:before:absolute pointer-coarse:before:-inset-x-0.5 pointer-coarse:before:-inset-y-1.5 pointer-coarse:before:content-['']";
export const pillSmPrimary = `${pillSmBase} bg-[var(--teal)] text-white hover:bg-[var(--teal-strong)]`;
export const pillSmAttention = `${pillSmBase} border border-[var(--amber)] bg-[var(--amber-light)] text-[var(--amber-strong)] hover:bg-[var(--amber)] hover:text-white`;
export const pillSmAccent = `${pillSmBase} border border-[var(--teal)] bg-[var(--surface)] text-[var(--teal)] hover:bg-[var(--teal-light)]`;
export const pillSmNeutral = `${pillSmBase} border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]`;
export const pillSmDanger = `${pillSmBase} border border-[var(--rust)] bg-[var(--rust-light)] text-[var(--rust-text)] hover:bg-[var(--rust)] hover:text-white`;
/** An inline action that reads as a link in running UI (Open →, View, All notes →, + Advance): the same tinted chip as the
 *  assessment form's "+" reveals, so every quiet action looks the same and has a real tap area (owner, 2026-11-30). */
export const linkChip =
  'inline-flex min-h-8 items-center gap-1 rounded-lg bg-[var(--teal-mist)] px-2.5 py-1 text-[12.5px] font-semibold text-[var(--teal-strong)] transition-colors hover:bg-[var(--teal-light)] disabled:opacity-50 motion-reduce:transition-none';
/** Collect on a visit that still owes money: amber while due, rust once overdue. */
export const pillSmDue = `${pillSmBase} bg-[var(--amber-strong)] text-white hover:bg-[var(--amber)]`;
export const pillSmOverdue = `${pillSmBase} bg-[var(--rust)] text-white hover:opacity-90`;

/** Touch only: an invisible band above and below a small control, so it is easier to hit. */
const tapBand = "relative pointer-coarse:before:absolute pointer-coarse:before:inset-x-0 pointer-coarse:before:content-['']";
/** 5px each way: view switches, tabs and date presets, which are 28px on touch (38px to tap). */
export const tapBand5 = `${tapBand} pointer-coarse:min-h-7 pointer-coarse:before:-inset-y-[5px]`;
/** 4px each way: the small icon buttons of a row, and filter chips. */
export const tapBand4 = `${tapBand} pointer-coarse:before:-inset-y-1`;
/** A filter chip's height: 26px, 30px on touch (38px to tap with its band). */
export const chipHeight = 'min-h-[26px] pointer-coarse:min-h-[30px]';

/**
 * The bordered strip behind a row of tabs or presets, which scrolls sideways when it doesn't fit. A scrolling box cuts
 * off anything outside it, so the border is drawn separately and the scrolling part is a little taller on touch: the
 * tabs' tap bands (`tapBand5`) then reach past the border, and nothing moves on screen.
 */
export function TabStrip({
  look,
  children,
  className = '',
  ref,
  ...rest
}: { look: string; ref?: Ref<HTMLDivElement> } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div className="relative flow-root w-fit min-w-0 max-w-full">
      <span aria-hidden className={`pointer-events-none absolute inset-0 border border-[var(--border)] ${look}`} />
      <div
        ref={ref}
        {...rest}
        className={`hide-scrollbar relative flex gap-0.5 overflow-x-auto border border-transparent p-0.5 sm:gap-1 sm:p-1 pointer-coarse:-my-[5px] pointer-coarse:py-[7px] sm:pointer-coarse:py-[9px] ${className}`}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * Choices. Three looks, each used for one kind of choice; the selected one never relies on colour alone (a raised
 * tile, a border or a tick, plus heavier text). Always pair with `aria-pressed` (or `role="tab"` + `aria-selected`).
 * - `segTrack` + `segOption`: switch a view, one of 2–4 always on (All | Mine, Past | Upcoming).
 * - `filterChip`: narrow a list (Due / Missed / No-shows) or pick values; only the chosen chip is filled. For a
 *   multi-pick, put "✓ " before the label of each chosen chip.
 * - Status-coloured chips (the Schedule status filter) keep their own colour and get `ring-1 ring-current` when chosen.
 * Put a count inside the chip with `ChipCount`, not as "(3)".
 */
export const segTrack = 'inline-flex rounded-lg border border-[var(--border)] bg-[var(--paper)] p-0.5 text-xs';
export function segOption(active: boolean): string {
  return `${tapBand5} inline-flex min-h-6 items-center rounded-md px-3 py-0.5 text-xs transition-colors ${active
      ? 'bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-2xs ring-1 ring-[var(--border)]'
      : 'font-medium text-[var(--muted)] hover:text-[var(--ink)]'
    }`;
}
export function filterChip(active: boolean): string {
  return `${tapBand4} ${chipHeight} inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs transition-colors ${active
      ? 'border-[var(--teal)] bg-[var(--teal-light)] font-semibold text-[var(--teal-strong)]'
      : 'border-[var(--border)] bg-transparent font-medium text-[var(--muted)] hover:border-[var(--muted)] hover:text-[var(--ink)]'
    }`;
}
export function ChipCount({ n }: { n: number }) {
  // The space before keeps the accessible name readable ("Due 3", not "Due3"); a flex chip drops it visually.
  return (
    <>
      {' '}
      <span className="font-num tabular-nums opacity-80">{n}</span>
    </>
  );
}

export const pillDanger =
  'inline-flex min-h-9 sm:min-h-8 items-center gap-1.5 rounded-full border border-[var(--rust)] bg-[var(--rust-light)] px-3 py-1.5 text-xs font-medium text-[var(--rust-text)] transition-colors hover:bg-[var(--rust)] hover:text-white disabled:opacity-50';
/** A row inside a `KebabMenu` dropdown — pair with `menuItemDestructive` for Delete-style actions. */
export const menuItem =
  'block w-full px-3 py-1.5 text-left text-xs text-[var(--ink)] hover:bg-[var(--paper)]';
export const menuItemDestructive =
  'block w-full px-3 py-1.5 text-left text-xs text-[var(--rust-text)] hover:bg-[var(--rust-light)]';

/** Logo header for the sign-in/sign-up/reset-password screens. */
export function AuthBrandHeader({ subtitle }: { subtitle: string }) {
  return (
    <div className="mb-6 flex flex-col items-center gap-2">
      <h1>
        <BrandLogo height={40} />
      </h1>
      <p className="text-sm text-[var(--muted)]">{subtitle}</p>
    </div>
  );
}

export function Field({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: ReactNode;
  /** The control's id, when the field holds more than one control (e.g. a phone's country picker and number). */
  htmlFor?: string;
  /** Small note under the label — e.g. "From patient's note — edit if
   *  needed" on a pre-filled field. Omit when there's nothing to say. */
  hint?: ReactNode;
  children: ReactNode;
}) {
  if (htmlFor) {
    // A multi-control field: the label points at one control instead of wrapping them all.
    return (
      <div className="block">
        <label htmlFor={htmlFor} className="mb-1 block text-label font-medium text-[var(--muted)]">{label}</label>
        {children}
        {hint && <span className="mt-1 block text-hint text-[var(--muted)]">{hint}</span>}
      </div>
    );
  }
  return (
    <label className="block">
      <span className="mb-1 block text-label font-medium text-[var(--muted)]">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-hint text-[var(--muted)]">{hint}</span>}
    </label>
  );
}

/** Phones are strictly below the `tab:` breakpoint (46.5rem); same query as `useIsPhone`. */
const PHONE_QUERY = '(max-width: 46.49rem)';

function readCollapsed(storageKey: string | undefined, startCollapsed: boolean): boolean {
  if (storageKey) {
    try {
      const stored = window.localStorage.getItem(storageKey);
      if (stored === 'collapsed') return true;
      if (stored === 'open') return false;
    } catch {
      /* storage unavailable: fall through to the default */
    }
  }
  return startCollapsed || (typeof window.matchMedia === 'function' && window.matchMedia(PHONE_QUERY).matches);
}

export function SectionCard({
  id,
  title,
  badge,
  subtitle,
  action,
  collapsible = false,
  storageKey,
  startCollapsed = false,
  plain = false,
  expandSignal,
  children,
}: {
  /** Anchor for Settings search: the card scrolls into view at this id. */
  id?: string;
  title: ReactNode;
  badge?: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  /** A chevron at the start of the header hides the body; the header (title, badge, action) stays. */
  collapsible?: boolean;
  /** localStorage key remembering open/collapsed per device. With none stored: open from `tab:` up, collapsed on phones. */
  storageKey?: string;
  /** With none stored, start collapsed at every width (something rarely needed at the foot of a page). */
  startCollapsed?: boolean;
  /** White on the page with no outline or shadow, as the Attendance and Leave tables are. */
  plain?: boolean;
  /** Change this number to expand the card from outside (e.g. a stat tile that scrolls to it). */
  expandSignal?: number;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(() => collapsible && readCollapsed(storageKey, startCollapsed));
  const lastSignal = useRef(expandSignal);
  const toggle = (next: boolean) => {
    setCollapsed(next);
    if (storageKey) {
      try {
        window.localStorage.setItem(storageKey, next ? 'collapsed' : 'open');
      } catch {
        /* storage unavailable: the choice just is not remembered */
      }
    }
  };
  useEffect(() => {
    if (expandSignal === lastSignal.current) return;
    lastSignal.current = expandSignal;
    setCollapsed(false);
  }, [expandSignal]);
  const isCollapsed = collapsible && collapsed;
  const chevron = collapsible ? (
    <button
      type="button"
      aria-expanded={!isCollapsed}
      aria-label={`${isCollapsed ? 'Expand' : 'Collapse'} ${typeof title === 'string' ? title : 'section'}`}
      onClick={() => toggle(!isCollapsed)}
      className="-ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--paper)] pointer-coarse:h-9 pointer-coarse:w-9"
    >
      <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={`transition-transform ${isCollapsed ? '-rotate-90' : ''}`}>
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>
  ) : null;
  const heading = (
    <div>
      <div className="flex items-center gap-2">
        <h2 className="font-display text-base font-semibold text-[var(--ink)]">{title}</h2>
        {badge}
      </div>
      {subtitle && <p className="mt-0.5 text-xs text-[var(--muted)]">{subtitle}</p>}
    </div>
  );
  return (
    <section id={id} className={`scroll-mt-24 rounded-2xl bg-[var(--surface)] ${plain ? 'px-4 py-3' : 'border border-[var(--border)] p-4 shadow-sm sm:p-5'}`}>
      <div className={`${isCollapsed ? '' : 'mb-2.5 sm:mb-3'} flex flex-wrap justify-between gap-2 ${subtitle ? 'items-start' : 'items-center'}`}>
        {collapsible ? (
          <div className="flex min-w-0 items-center gap-1.5">
            {chevron}
            {heading}
          </div>
        ) : (
          heading
        )}
        {action}
      </div>
      {!isCollapsed && children}
    </section>
  );
}

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-md border border-[var(--rust)] bg-[var(--rust-light)] px-3 py-2 text-sm text-[var(--rust-text)]">
      {message}
    </p>
  );
}

/** Text input holding rupees, reporting paise. Blank ⇒ null. */
export function RupeeInput({
  valuePaise,
  onChange,
  onFocus,
  disabled,
  className,
  id,
  ariaLabel,
  placeholder,
}: {
  valuePaise: Paise | null;
  onChange: (paise: Paise | null) => void;
  onFocus?: (e: React.FocusEvent<HTMLInputElement>) => void;
  disabled?: boolean;
  className?: string;
  id?: string;
  ariaLabel?: string;
  placeholder?: string;
}) {
  return (
    <input
      id={id}
      type="number"
      min={0}
      step="1"
      inputMode="decimal"
      aria-label={ariaLabel}
      placeholder={placeholder}
      className={className ?? `font-num ${inputCls}`}
      disabled={disabled}
      value={valuePaise == null ? '' : paiseToRupees(valuePaise)}
      onFocus={onFocus}
      onChange={(e) => {
        const raw = e.target.value;
        onChange(raw === '' ? null : rupeesToPaise(Number(raw)));
      }}
    />
  );
}

/** Small caption-over-number tile for summary strips. Deliberately compact
 *  — sized to sit three-plus across even on a phone, not one per row — so a
 *  strip of them reads as a glanceable stat bar instead of eating most of
 *  the screen before any actual content shows. */
export type StatTone = 'teal' | 'moss' | 'amber' | 'sky' | 'plum';

export type StatCell = {
  /** Short label that carries its own period ("Collected", "Oct visits"). */
  label: string;
  value: ReactNode;
  /** Icon on a white badge in the tile's hue (StatIcons.tsx). */
  icon?: ReactNode;
  tone?: StatTone;
  /** Width by expected size: 'money' fits ₹99,999 (a day's takings),
   *  'money-lg' fits ₹99,99,999 (a month's net), 'count' (2–3 digits)
   *  stays compact. Money takes the spare room. */
  kind?: 'money' | 'money-lg' | 'count';
  /** Makes the cell a button — e.g. jump to the list behind the number. */
  onClick?: () => void;
};

// Each tile is lightly tinted in its own hue, the icon on a white badge.
const STAT_TILE: Record<StatTone, { tile: string; icon: string }> = {
  teal: { tile: 'bg-[var(--teal-light)]', icon: 'text-[var(--teal)]' },
  moss: { tile: 'bg-[var(--moss-light)]', icon: 'text-[var(--moss-strong)]' },
  amber: { tile: 'bg-[var(--amber-light)]', icon: 'text-[var(--amber)]' },
  sky: { tile: 'bg-[var(--sky-light)]', icon: 'text-[var(--sky)]' },
  plum: { tile: 'bg-[var(--plum-light)]', icon: 'text-[var(--plum)]' },
};

// Counts (2–3 digits) never take spare room: as wide as their label on
// phones, a fixed width from tab:. Money ranges from a day's ₹4,500 to
// ₹9,99,999 of dues, so it takes the flexible share (from tab: with a
// minimum that fits its largest expected value).
const STAT_WIDTH = {
  money: 'flex-1 tab:min-w-[8.5rem]',
  'money-lg': 'flex-1 tab:min-w-[10rem]',
  count: 'shrink-0 tab:w-[9rem]',
} as const;

const STAT_COLS = ['grid-cols-1', 'grid-cols-1', 'grid-cols-2', 'grid-cols-3', 'grid-cols-4'];

/**
 * Headline numbers as one row of tinted tiles — no captions; each label
 * carries its own period ("Collected", "Oct visits"). Each tile: a white
 * icon badge in the tile's hue (from `sm:`; phones drop it so three fit),
 * the number over a short label. Money flexes and counts stay compact at
 * every width; a phone row of one kind only is split evenly.
 * Workspace uses it; Reports and print keep `StatTile`.
 */
export function StatStrip({ cells }: { cells: StatCell[] }) {
  const counts = cells.filter((c) => (c.kind ?? 'count') === 'count').length;
  const mixed = counts > 0 && counts < cells.length;
  const phoneRow = mixed ? 'flex' : `grid ${STAT_COLS[Math.min(cells.length, 4)]}`;
  return (
    <div className={`${phoneRow} gap-1.5 tab:flex tab:gap-2`}>
      {cells.map((cell) => {
        const tone = STAT_TILE[cell.tone ?? 'teal'];
        const body = (
          <>
            {cell.icon && (
              <span
                aria-hidden
                className={`hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--surface)]/80 sm:flex tab:h-9 tab:w-9 [&>svg]:h-[18px] [&>svg]:w-[18px] tab:[&>svg]:h-5 tab:[&>svg]:w-5 ${tone.icon}`}
              >
                {cell.icon}
              </span>
            )}
            <span className="min-w-0">
              <span className="font-num block whitespace-nowrap text-[15px] font-semibold leading-tight tabular-nums text-[var(--ink)] tab:text-lg">
                {cell.value}
              </span>
              <span className="block truncate text-[11px] leading-tight text-[var(--muted)] tab:text-xs">{cell.label}</span>
            </span>
          </>
        );
        const cls = `flex min-w-0 items-center gap-2 rounded-xl px-2.5 py-1.5 tab:gap-2.5 tab:py-2 ${tone.tile} ${STAT_WIDTH[cell.kind ?? 'count']}`;
        return cell.onClick ? (
          <button
            key={cell.label}
            type="button"
            onClick={cell.onClick}
            className={`${cls} text-left outline-[var(--teal)] hover:brightness-[0.97] focus-visible:outline-2`}
          >
            {body}
          </button>
        ) : (
          <div key={cell.label} className={cls}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

export function StatTile({
  label,
  value,
  detail,
  className = '',
}: {
  label: string;
  value: ReactNode;
  /** Optional secondary line (reports/print only — workspace strip stays label + value). */
  detail?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`min-w-0 flex-1 basis-[86px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 shadow-sm sm:px-2.5 sm:py-2 ${className}`.trim()}
    >
      <div className="line-clamp-2 text-[11px] font-medium leading-snug text-[var(--muted)] sm:line-clamp-1 sm:truncate sm:text-[10px] sm:uppercase sm:tracking-wide">
        {label}
      </div>
      <div className="font-num mt-0.5 truncate text-base font-semibold tabular-nums text-[var(--ink)] sm:text-xl tab:text-2xl">
        {value}
      </div>
      {detail != null && detail !== '' && (
        <div className="mt-0.5 text-[11px] font-normal leading-snug text-[var(--muted)]">{detail}</div>
      )}
    </div>
  );
}

const PILL_TONES = {
  green: 'border border-[var(--border)] bg-[var(--moss-light)] text-[var(--moss-strong)]',
  // True amber (caution) — was aliased to the rust palette before the
  // Billing & Notes Rebuild Phase 1 badge collapse needed a genuinely
  // distinct, more urgent tone for Overdue than for Due/Partial. Callers
  // using "amber" today (the package "Not invoiced" pill, the "Stale"
  // patient badge) shift from rust- to amber-toned as a result — a
  // deliberate, coherent fix, not incidental: it now matches how the rest
  // of the app already uses these two colors (screening-banner/flag-pill's
  // amber = caution vs. rust = alert distinction).
  amber: 'border border-[var(--border)] bg-[var(--amber-light)] text-[var(--amber-strong)]',
  rust: 'border border-[var(--border)] bg-[var(--rust-light)] text-[var(--rust-text)]',
  // `slate-light` + border — not `paper` fill, which vanished on striped visit rows.
  slate:
    'border border-[var(--border)] bg-[var(--slate-light)] text-[var(--slate)]',
  teal: 'border border-[var(--border)] bg-[var(--teal-light)] text-[var(--teal-strong)]',
  sky: 'border border-[var(--border)] bg-[var(--sky-light)] text-[var(--sky)]',
  plum: 'border border-[var(--border)] bg-[var(--plum-light)] text-[var(--plum)]',
} as const;

/** Status badge. Pair color with words/icons — never color alone. */
export function Pill({
  tone,
  children,
  className = '',
  title,
}: {
  tone: keyof typeof PILL_TONES;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${PILL_TONES[tone]} ${className}`.trim()}
    >
      {children}
    </span>
  );
}

/** Therapist name badge — teal fill so "who treated" stands out from condition/treatment text. */
export function TherapistPill({
  children,
  className,
  title,
}: {
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <Pill tone="teal" className={className} title={title}>
      {children}
    </Pill>
  );
}

/**
 * A small numeric counter badge — genuinely new, not a relabeled `Pill`:
 * `SyncBadge` is a status pill (a word, not a count) and the Reports trend
 * badge is a %-with-arrow, neither fits a plain "N of these need
 * attention" count. Renders nothing at 0 — a badge reading "0" still reads
 * as something to look at, when there's nothing to do.
 */
export function CountBadge({ count, tone }: { count: number; tone: keyof typeof PILL_TONES }) {
  if (count === 0) return null;
  return (
    <span
      className={`ml-1.5 inline-flex min-w-[18px] items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none ${PILL_TONES[tone]}`}
    >
      {count}
    </span>
  );
}

/**
 * Generic ⋮ trigger + dropdown menu for a row's actions. Rendered via a
 * portal to `document.body`, positioned with `position: fixed` from the
 * trigger button's own `getBoundingClientRect()` — NOT nested inside the
 * trigger's own DOM subtree. This isn't cosmetic: a row-actions menu
 * lives inside a horizontally-scrollable table wrapper
 * (`overflow-x-auto`), and per the CSS Overflow spec, once one axis of a
 * box has a non-`visible` overflow, the UA forces the OTHER axis's
 * computed value to `auto` too, even if it's explicitly authored as
 * `visible` — there is no CSS-only way to scroll one axis while a
 * descendant genuinely overflows the other. (Confirmed directly: a bare
 * `overflow-x: auto; overflow-y: visible` div still computes
 * `overflow-y: auto`, clipping any child that pokes past its bottom
 * edge.) An earlier fix attempted `overflow-y-visible` on the wrapper for
 * exactly this reason and didn't actually solve it, for exactly this
 * reason — only escaping the scroll container's DOM subtree entirely
 * (this portal) does. Flips to open above the trigger whenever there
 * isn't room to open below within the viewport, computed at the moment
 * it's opened, and closes automatically on scroll (any scroll container,
 * captured via a window-level capture-phase listener since `scroll`
 * doesn't bubble) since a `position: fixed` menu can't track its trigger
 * moving under it.
 */
export function KebabMenu({
  children,
  ariaLabel = 'Row actions',
  trigger,
  wide = false,
}: {
  children: (close: () => void) => ReactNode;
  ariaLabel?: string;
  /** Room for a line of explanation under each choice. */
  wide?: boolean;
  /** A named button in place of the ⋮; its menu opens from the button's left edge, kept inside the screen. */
  trigger?: { label: ReactNode; className: string; title?: string };
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left?: number; right?: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  function toggle() {
    if (!open && buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      const estimatedMenuHeight = wide ? 260 : 170;
      const openUpward = window.innerHeight - rect.bottom < estimatedMenuHeight;
      const menuWidth = (wide ? 288 : 128) + 8; // w-72 or min-w-32, and a small margin
      const side = trigger ? { left: Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth)) } : { right: window.innerWidth - rect.right };
      setPos(
        openUpward
          ? { bottom: window.innerHeight - rect.top + 4, ...side }
          : { top: rect.bottom + 4, ...side }
      );
    }
    setOpen((o) => !o);
  }

  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  return (
    <div className="shrink-0">
      <button
        ref={buttonRef}
        type="button"
        aria-label={trigger ? undefined : ariaLabel}
        aria-expanded={open}
        title={trigger?.title}
        className={trigger?.className ?? 'flex h-10 w-10 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--paper)]'}
        onClick={toggle}
      >
        {trigger?.label ?? '⋮'}
      </button>
      {open &&
        pos &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[70]" onClick={close} />
            <div
              className={`fixed z-[71] ${wide ? 'w-72 max-w-[calc(100vw-1rem)]' : 'min-w-32'} rounded-md border border-[var(--border)] bg-[var(--surface)] py-1 shadow-lg`}
              style={{ top: pos.top, bottom: pos.bottom, left: pos.left, right: pos.right }}
            >
              {children(close)}
            </div>
          </>,
          document.body
        )}
    </div>
  );
}

/** Small "?" affordance explaining a jargon term inline. A tap/click toggles a
 * visible bubble — relying on the native `title` attribute alone doesn't
 * work on phones/tablets, since there's no hover state to trigger it, and
 * these are aimed squarely at non-technical staff who may be on one.
 */
export function InfoTip({ text, align = 'right' }: { text: string; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-block align-middle">
      <button
        type="button"
        aria-label={text}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onBlur={() => setOpen(false)}
        className="ml-1 inline-flex h-3.5 w-3.5 shrink-0 select-none items-center justify-center rounded-full bg-[var(--border)] text-[10px] font-semibold leading-none text-[var(--muted)] hover:bg-[var(--teal-light)]"
      >
        ?
      </button>
      {open && (
        <span
          className={`absolute top-full z-30 mt-1 w-56 max-w-[calc(100vw-2rem)] rounded-md bg-[var(--ink)] px-2.5 py-1.5 text-left text-xs font-normal leading-snug text-white ${
            align === 'left' ? 'left-0' : 'right-0'
          }`}
        >
          {text}
        </span>
      )}
    </span>
  );
}

/**
 * Compact dot-thread showing progress through a multi-session package —
 * filled for sessions logged, teal for the current one, hollow for the rest.
 * A glanceable stand-in for "session 2 of 3" that scans in a table row.
 */
export function PackageThread({
  sessionIndex,
  packageTotal,
}: {
  sessionIndex: number;
  packageTotal: number;
}) {
  // One dot per session reads well up to a dozen; a long package (20, 30 sessions) would run out of its cell, so it
  // becomes a slim progress bar of fixed width.
  if (packageTotal > 12) {
    const pct = Math.min(100, Math.max(0, Math.round((sessionIndex / packageTotal) * 100)));
    return (
      <span
        className="inline-block h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-[var(--border)] align-middle"
        title={`Session ${sessionIndex} of ${packageTotal}`}
        role="img"
        aria-label={`Session ${sessionIndex} of ${packageTotal}`}
      >
        <span className="block h-full rounded-full bg-[var(--teal)]" style={{ width: `${pct}%` }} />
      </span>
    );
  }
  return (
    <span
      className="inline-flex max-w-full items-center gap-0.5 align-middle"
      title={`Session ${sessionIndex} of ${packageTotal}`}
    >
      {Array.from({ length: packageTotal }, (_, i) => {
        const n = i + 1;
        const tone =
          n < sessionIndex
            ? 'bg-[var(--moss)]'
            : n === sessionIndex
              ? 'bg-[var(--teal)]'
              : 'bg-[var(--border)]';
        return <span key={n} className={`h-1.5 w-1.5 rounded-full ${tone}`} />;
      })}
    </span>
  );
}

const SUMMARY_BAR_TONES = {
  rust: 'bg-[var(--rust-light)] text-[var(--rust-text)]',
  neutral: 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]',
} as const;

/**
 * Collapsed entry point for a Panel — a slim tappable bar rather than
 * rendering its content inline. Two configured uses today: Needs-attention
 * (rust) and Recently-seen (neutral), sharing this one pair rather than two
 * bespoke implementations.
 */
export function SummaryBar({
  tone,
  label,
  count,
  onClick,
}: {
  tone: keyof typeof SUMMARY_BAR_TONES;
  label: string;
  count?: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left text-sm font-medium shadow-sm ${SUMMARY_BAR_TONES[tone]}`}
    >
      <span>
        {tone === 'rust' && count != null ? `⚠ ${count} ` : ''}
        {label}
      </span>
      <span aria-hidden>›</span>
    </button>
  );
}

/**
 * Bottom-sheet overlay opened by a SummaryBar. Full-screen scrim, sheet
 * anchored to the bottom edge (rounded top corners) rather than centered —
 * distinct from the existing centered invoice-issuance modal pattern.
 */
export function Panel({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const panelRef = useDialogBehavior<HTMLDivElement>(open, onClose);
  const titleId = useId();
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-[var(--ink)]/40"
      onClick={onClose}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[85dvh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 id={titleId} className="font-display text-base font-semibold text-[var(--ink)]">{title}</h2>
          <button
            type="button"
            aria-label="Close"
            className="flex min-h-9 min-w-9 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--paper)]"
            onClick={onClose}
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Centered confirm/type-to-confirm dialog — replaces native `confirm()` /
 * `prompt()` across the app with the same visual shell as TakePaymentDialog
 * / EditVisitModal / IssueInvoiceDialog. Plain confirms just need
 * onConfirm/onCancel; a destructive action that used to gate on `prompt()`
 * passes `typeToConfirm` — the confirm button stays disabled until
 * `isMatch` returns true, so there's no separate "name didn't match" alert
 * to write or dismiss.
 */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  typeToConfirm,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  typeToConfirm?: { placeholder: string; isMatch: (typed: string) => boolean };
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [typed, setTyped] = useState('');
  useEffect(() => {
    if (open) setTyped('');
  }, [open]);
  const panelRef = useDialogBehavior<HTMLDivElement>(open, onCancel);
  const titleId = useId();

  if (!open) return null;
  const canConfirm = !typeToConfirm || typeToConfirm.isMatch(typed);

  // Portalled to the body like the other dialogs, so no ancestor (a transformed or stacked page wrapper) can trap or hide it.
  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[var(--ink)]/40 p-4"
      onClick={onCancel}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="dialog-panel w-full max-w-sm space-y-3 rounded-[10px] bg-[var(--surface)] p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className="text-sm font-semibold text-[var(--ink)]">{title}</h2>
        <div className="whitespace-pre-line text-sm text-[var(--muted)]">{message}</div>
        {typeToConfirm && (
          <input
            autoFocus
            className={inputCls}
            placeholder={typeToConfirm.placeholder}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className={btnSecondary} onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={
              destructive
                ? 'min-h-11 rounded-lg border border-[var(--rust)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--rust)] hover:bg-[var(--rust-light)] disabled:opacity-50'
                : btnPrimary
            }
            disabled={!canConfirm}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/**
 * The shared add / edit sheet: a bottom sheet on phones (rounded top, the middle scrolls, the buttons stay pinned
 * above the safe area and the keyboard), a centred dialog from `sm:` up. Escape and Tab behave like every dialog
 * (`useDialogBehavior`). Pass the action buttons as `footer`; a problem shows in `error` right above them, where it
 * can't be scrolled away. A quiet destructive link (e.g. Delete) goes at the end of `children`.
 */
export function SheetDialog({
  open,
  title,
  onClose,
  children,
  footer,
  error,
  busy = false,
  wide = false,
  headerAction,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
  /** A small control at the right of the title row (e.g. a "Preview" button). */
  headerAction?: ReactNode;
  error?: string | null;
  /** While true, Escape and the backdrop don't close it (a save is in flight). */
  busy?: boolean;
  /** A wider panel on large screens, for forms with two columns. */
  wide?: boolean | 'xl';
}) {
  const panelRef = useDialogBehavior<HTMLDivElement>(open, onClose, () => !busy);
  const titleId = useId();
  if (!open) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-[var(--ink)]/40 sm:items-center sm:p-4"
      onClick={() => !busy && onClose()}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`flex max-h-[92dvh] w-full min-w-0 flex-col rounded-t-2xl bg-[var(--surface)] shadow-xl ${
          wide === 'xl'
            ? 'sm:max-w-md tab:max-w-3xl desktop:max-w-6xl'
            : wide
              ? 'sm:max-w-md tab:max-w-2xl desktop:max-w-4xl'
              : 'sm:max-w-md'
        } sm:rounded-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 px-5 pt-2.5 sm:pt-5">
          <div aria-hidden="true" className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--border)] sm:hidden" />
          <div className="flex items-center justify-between gap-3">
            <h2 id={titleId} className="font-display text-base font-semibold text-[var(--ink)]">{title}</h2>
            {headerAction}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4 pt-3">{children}</div>
        {(footer != null || Boolean(error)) && (
          <div className="shrink-0 space-y-2 border-t border-[var(--border)] px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <ErrorNote message={error ?? null} />
            {footer != null && <div className="flex flex-wrap gap-2 [&>*]:flex-1 [&>*]:min-w-[6.5rem]">{footer}</div>}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

/** Placeholder rows while a list's data is still loading — never show "nothing here" for data that hasn't arrived. */
export function LoadingRows({ rows = 3, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div className="animate-pulse space-y-2" role="status" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-12 rounded-xl bg-[var(--border)]/40" />
      ))}
    </div>
  );
}

/** A joined switch (two to four choices of one view, e.g. Today | Month, Calendar | List): 32px, text-xs semibold. */
export const segGroup = 'inline-flex rounded-full bg-[var(--ink)]/[0.06] p-[3px]';
export const segBtn = (on: boolean) =>
  `inline-flex min-h-[1.875rem] items-center rounded-full px-3.5 text-xs font-medium transition-colors ${on ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm' : 'text-[var(--muted)] hover:text-[var(--ink)]'}`;

export const th =
  'px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]';
export const td = 'px-3 py-3 text-sm text-[var(--ink)]';
export const tdNum = 'font-num px-3 py-3 text-sm text-[var(--ink)] text-right';
/**
 * Table cell typography, one rule everywhere: the value a column is about is 14px (`td` / `tdNum`, ink); a second line
 * under it ("3 visits", "₹500 due", an ID under a name) is 12px (`cellSub`, muted or a status colour). Never a
 * primary date or amount at 12px: `tableTypography.test.ts` fails on that.
 */
export const cellSub = 'text-xs text-[var(--muted)]';
export const thNum =
  'px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]';

export type MultiToggleOption = string | { value: string; label: string };

/** Toggle-chip multi-select: value is the array of selected option values.
 *  Options can be plain strings (value === label) or {value, label} pairs —
 *  the latter for pickers backed by an id (e.g. a clinic-editable catalog)
 *  where the displayed label isn't the value being stored. */
export function MultiToggle({
  options,
  value,
  onChange,
  trailing,
}: {
  options: readonly MultiToggleOption[];
  value: string[];
  onChange: (next: string[]) => void;
  /** An extra item at the end of the chip row (a "+ 3 more" button), so it flows with the chips, not onto its own row. */
  trailing?: ReactNode;
}) {
  return (
    <div className="chip-row">
      {options.map((opt) => {
        const { value: optValue, label } =
          typeof opt === 'string' ? { value: opt, label: opt } : opt;
        const on = value.includes(optValue);
        return (
          <button
            key={optValue}
            type="button"
            className={`toggle-chip ${on ? 'on' : ''}`}
            onClick={() =>
              onChange(on ? value.filter((v) => v !== optValue) : [...value, optValue])
            }
          >
            {label}
          </button>
        );
      })}
      {trailing}
    </div>
  );
}

/**
 * A small two-to-four option switch in one rounded bar (Continuous | Split). Radio semantics; each option can carry a
 * hint shown on hover. For one choice that is always set, unlike SingleToggle, which can be cleared.
 */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  /** `badge`: a count shown beside the label (e.g. pending requests); hidden at 0. */
  options: readonly { value: T; label: string; hint?: string; badge?: number }[];
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--paper)] p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          title={option.hint}
          onClick={() => option.value !== value && onChange(option.value)}
          className={`min-h-9 rounded-md px-3 text-xs font-medium ${value === option.value ? 'bg-[var(--surface)] text-[var(--teal-strong)] shadow-sm' : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
        >
          {option.label}
          {option.badge ? (
            <>
              <span aria-hidden="true" className="ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-[var(--teal)] px-1.5 text-caption font-semibold text-white">
                {option.badge}
              </span>
              <span className="sr-only">{` (${option.badge} pending)`}</span>
            </>
          ) : null}
        </button>
      ))}
    </div>
  );
}

/** Toggle-chip single-select: value is the one selected option value, or
 *  '' for none. Clicking the already-selected chip clears it back to ''
 *  rather than locking once picked, matching the "not assessed"
 *  empty-state convention other pickers in this app already use. Same
 *  .toggle-chip/.chip-row styling as MultiToggle, no new CSS. */
export function SingleToggle({
  options,
  value,
  onChange,
}: {
  options: readonly MultiToggleOption[];
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <div className="chip-row">
      {options.map((opt) => {
        const { value: optValue, label } =
          typeof opt === 'string' ? { value: opt, label: opt } : opt;
        const on = value === optValue;
        return (
          <button
            key={optValue}
            type="button"
            className={`toggle-chip ${on ? 'on' : ''}`}
            onClick={() => onChange(on ? '' : optValue)}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
