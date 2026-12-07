import { useState } from 'react';
import { normalizeDuration, type ExactDuration } from '@/domain/assessment/duration';
import type { SinceBand, SinceUnit } from '@/domain/assessment/payload';

const UNITS: readonly SinceUnit[] = ['days', 'weeks', 'months', 'years'];
export const FIRST_STARTED_UNITS: readonly SinceUnit[] = ['months', 'years'];

/** Maps a legacy `since` band to a greyed placeholder number + unit for older notes without `sinceExact`. */
export function bandPlaceholder(band: SinceBand | string | undefined): { n: string; unit: SinceUnit } | null {
  switch (band) {
    case '<1 week':
      return { n: '<1', unit: 'weeks' };
    case '1-4 weeks':
      return { n: '1–4', unit: 'weeks' };
    case '1-3 months':
      return { n: '1–3', unit: 'months' };
    case '3-6 months':
      return { n: '3–6', unit: 'months' };
    case '6+ months':
      return { n: '6+', unit: 'months' };
    case 'Years':
      return { n: '', unit: 'years' };
    default:
      return null;
  }
}

export function DurationInput({
  label,
  value,
  legacyBand,
  readOnly = false,
  compact = false,
  units = UNITS,
  defaultUnit,
  onChange,
}: {
  /** Aria prefix, e.g. "Since", "First started", "GE duration". */
  label: string;
  value?: ExactDuration;
  /** Shown greyed as placeholder when `value` is absent; never saved until a number is typed. */
  legacyBand?: string;
  readOnly?: boolean;
  /** Tighter sizing for Card 1 table cells / popover (taller on touch widths). */
  compact?: boolean;
  /** Allowed units for new entries; any legacy saved unit outside this list still displays. */
  units?: readonly SinceUnit[];
  /** Initial unit when empty (defaults to 'weeks' if allowed, else the first allowed unit). */
  defaultUnit?: SinceUnit;
  onChange: (d: ExactDuration | null) => void;
}) {
  const legacy = !value ? bandPlaceholder(legacyBand) : null;
  const fallbackUnit: SinceUnit = defaultUnit ?? (units.includes('weeks') ? 'weeks' : units[0]);
  // The unit the therapist picked; null until they pick one, so an old band's unit can show as the hint.
  const [pickedUnit, setPickedUnit] = useState<SinceUnit | null>(null);
  const [toDraft, setToDraft] = useState<string | null>(null);

  const unit: SinceUnit = value?.unit ?? pickedUnit ?? legacy?.unit ?? fallbackUnit;
  const unitOptions = UNITS.filter((u) => units.includes(u) || u === value?.unit || u === legacy?.unit);
  const showTo = value?.to !== undefined;
  const toDisplay = toDraft !== null ? toDraft : value?.to !== undefined ? String(value.to) : '';

  const numCls = compact
    ? 'font-num h-8 max-tab:h-10 w-12 rounded-md border border-[var(--border)] bg-[var(--surface)] px-1.5 text-center text-xs tabular-nums text-[var(--ink)] placeholder:text-[var(--muted)]/75 focus:border-[var(--teal)] focus:outline-none disabled:bg-[var(--paper)] disabled:opacity-70'
    : 'font-num h-9 w-16 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-center text-sm tabular-nums text-[var(--ink)] placeholder:text-[var(--muted)]/75 focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/20 disabled:bg-[var(--paper)] disabled:opacity-70';
  const selCls = compact
    ? 'h-8 max-tab:h-10 rounded-md border border-[var(--border)] bg-[var(--surface)] px-1 text-xs text-[var(--ink)] focus:border-[var(--teal)] focus:outline-none disabled:bg-[var(--paper)] disabled:opacity-70'
    : 'h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-sm text-[var(--ink)] focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/20 disabled:bg-[var(--paper)] disabled:opacity-70';

  function emit(nextN: number | undefined, nextUnit: SinceUnit, nextTo: number | undefined) {
    onChange(normalizeDuration({ n: nextN, unit: nextUnit, to: nextTo }));
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <input
        type="text"
        inputMode="numeric"
        aria-label={`${label} number`}
        disabled={readOnly}
        placeholder={legacy ? legacy.n : 'e.g. 6'}
        value={value?.n ?? ''}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, '').slice(0, 3);
          const n = digits ? parseInt(digits, 10) : 0;
          if (!n) {
            setToDraft(null);
            onChange(null);
            return;
          }
          const parsedTo = toDisplay ? parseInt(toDisplay, 10) : undefined;
          emit(n, unit, parsedTo);
        }}
        className={numCls}
      />

      {showTo && (
        <>
          <span className="text-xs text-[var(--muted)]" aria-hidden="true">
            –
          </span>
          <input
            type="text"
            inputMode="numeric"
            aria-label={`${label} to`}
            disabled={readOnly}
            placeholder="to"
            value={toDisplay}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, '').slice(0, 3);
              setToDraft(digits);
              if (value?.n) {
                const upper = digits ? parseInt(digits, 10) : undefined;
                emit(value.n, unit, upper);
              }
            }}
            onBlur={() => {
              // Sync displayed value back to normalized stored value on blur so invalid ranges don't linger.
              setToDraft(null);
            }}
            className={numCls}
          />
        </>
      )}

      <select
        aria-label={`${label} unit`}
        disabled={readOnly}
        value={unit}
        onChange={(e) => {
          const nextUnit = e.target.value as SinceUnit;
          setPickedUnit(nextUnit);
          if (value?.n) {
            emit(value.n, nextUnit, value.to);
          }
        }}
        className={selCls}
      >
        {unitOptions.map((u) => (
          <option key={u} value={u}>
            {u}
          </option>
        ))}
      </select>
    </span>
  );
}
