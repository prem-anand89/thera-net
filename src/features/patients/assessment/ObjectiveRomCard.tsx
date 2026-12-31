import { useContext, useEffect, useRef, useState } from 'react';
import { extensionAngle, extensionDirection, extensionText, isKneeExtension, type ExtensionDirection } from '@/domain/assessment/kneeExtension';
import { BACK_LEVELS, isLevelMovement } from '@/domain/assessment/handBehindBack';
import { isRegionKey } from '@/domain/assessment/upcast';
import { Button } from '@/components/Button';
import type { RetestItem } from '@/domain/assessment/retest';
import { inferRegionFromFindingName } from '@/domain/assessment/keyFindings';
import type { RegionKey, RomRowV14, Side } from '@/domain/assessment/payload';
import { regionPrefix, splitRegionPrefix, storedRowName } from '@/domain/assessment/regionPrefix';
import { regionLabel } from '@/domain/assessment/regions';
import { romDifference } from '@/domain/assessment/symmetry';
import { plausibleRange, type PlausibleRange } from '@/domain/sports/plausible';
import {
  assessmentInputCls,
  assessmentSelectCls,
  Block,
  ChipButton,
  FieldRow,
  noSpinnerCls,
} from './AssessmentControls';
import { handleNumberEnterNav, useUndoRemove } from './AssessmentRefinements';
import { QuickViewContext } from './QuickView';
import { NormalLine, RestNormal } from './RestNormal';
import { ExamAreaSelect } from './ExamAreaSelect';
import {
  END_FEEL_OPTIONS,
  isImplausibleDeg,
  makePinId,
  LIMITED_BY_OPTIONS,
  ROM_BY_REGION,
  ROM_MORE_BY_REGION,
  sidesForRegion,
} from './objectiveCatalogs';

interface RomEntry {
  id: string;
  name: string;
  sides: readonly ('R' | 'L' | 'Value')[];
  custom?: boolean;
  entryRegion?: RegionKey;
  /** Non-primary region prefix owned by this entry (set when created under a secondary activeRegion or loaded with a prefix). */
  prefixRegion?: RegionKey;
  regionManual?: boolean;
}

function romRowHasValue(row: RomRowV14): boolean {
  return Boolean(
    row.full ||
    (typeof row.active === 'number' && Number.isFinite(row.active)) ||
    (typeof row.passive === 'number' && Number.isFinite(row.passive)) ||
    (row.endFeel && row.endFeel.trim()) ||
    row.level ||
    row.painful
  );
}

/** Distances in cm, not joint angles: no degrees, Full or Passive. */
function isCmMovement(movement: string): boolean {
  return /prone hang|knee to wall|fingertip to floor/i.test(splitRegionPrefix(movement).display);
}

/** Not part of "rest normal": a lag and a distance have no "full". */
const HAS_NO_FULL = /extensor lag/i;

/** A row that says "full" and nothing else. */
const onlyFull = (row: RomRowV14): boolean =>
  Boolean(row.full) && !row.painful && !row.endFeel?.trim() && row.active === undefined && row.passive === undefined;

function isAffectedSide(complaintSide: Side | undefined, side: 'R' | 'L' | 'Value'): boolean {
  if (side === 'Value') return false;
  return (
    (complaintSide === 'Right' && side === 'R') ||
    (complaintSide === 'Left' && side === 'L') ||
    complaintSide === 'Bilateral'
  );
}

function formatPreviousRom(row: RomRowV14 | undefined, extension: boolean): string | null {
  if (!row) return null;
  const deg = (n: number) => (extension ? extensionText(n) : `${n}°`);
  if (row.full) return 'last: WNL';
  if (row.level) return `last: ${row.level}`;
  if (typeof row.active === 'number' && Number.isFinite(row.active)) {
    return `last: ${row.unit === 'cm' ? `${row.active} cm` : deg(row.active)}`;
  }
  if (typeof row.passive === 'number' && Number.isFinite(row.passive)) {
    return `last: ${deg(row.passive)} (pass.)`;
  }
  return null;
}

function DegreeBox({
  value,
  disabled,
  placeholder,
  ariaLabel,
  onChange,
  cm = false,
  range,
  min,
}: {
  value: number | undefined;
  disabled: boolean;
  placeholder: string;
  ariaLabel: string;
  onChange: (next: number | undefined) => void;
  /** A distance in cm (prone hang): no degree plausibility check. */
  cm?: boolean;
  /** Figures this movement can have, when known (knee): anything else is highlighted. */
  range?: PlausibleRange;
  /** The steppers stop here. */
  min?: number;
}) {
  const implausible = !cm && !disabled && (range && value !== undefined ? value < range.min || value > range.max : isImplausibleDeg(value));

  function step(delta: number) {
    if (disabled) return;
    const base = typeof value === 'number' && Number.isFinite(value) ? value : 0;
    onChange(Math.max(Math.round(base + delta), min ?? -Infinity));
  }

  return (
    <span className="inline-flex shrink-0 items-stretch">
      <input
        type="number"
        inputMode="numeric"
        disabled={disabled}
        aria-label={ariaLabel}
        data-implausible={implausible ? 'true' : undefined}
        title={implausible ? `Check value (expected ${range ? `${range.min}° to ${range.max}°` : '−40° to 200°'})` : undefined}
        placeholder={placeholder}
        value={value === undefined ? '' : String(value)}
        onChange={(e) => {
          const raw = e.target.value.trim();
          if (raw === '') {
            onChange(undefined);
            return;
          }
          const n = Number(raw);
          if (Number.isFinite(n)) onChange(n);
        }}
        className={`${noSpinnerCls} font-num w-[48px] tab:w-[56px] rounded-l-md border bg-[var(--surface)] px-1 py-0.5 text-center text-label tabular-nums text-[var(--ink)] focus:z-10 focus:border-[var(--teal)] focus:outline-none disabled:opacity-60 disabled:text-[var(--muted)] ${
          implausible
            ? 'border-[var(--amber)] ring-1 ring-[var(--amber)]/40'
            : 'border-[var(--border)]'
        }`}
      />
      <span className="flex flex-col overflow-hidden rounded-r-md border border-l-0 border-[var(--border)] bg-[var(--surface)]">
        <Button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          aria-label={`${ariaLabel} up one degree`}
          onClick={() => step(1)}
          // eslint-disable-next-line no-restricted-syntax -- a ▲ / ▼ glyph in a 14px stepper, not text
          className="flex h-3.5 w-4 items-center justify-center text-[8px] leading-none text-[var(--muted)] hover:bg-[var(--teal-light)] hover:text-[var(--teal-strong)] disabled:opacity-40"
        >
          ▲
        </Button>
        <Button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          aria-label={`${ariaLabel} down one degree`}
          onClick={() => step(-1)}
          // eslint-disable-next-line no-restricted-syntax -- a ▲ / ▼ glyph in a 14px stepper, not text
          className="flex h-3.5 w-4 items-center justify-center border-t border-[var(--border)] text-[8px] leading-none text-[var(--muted)] hover:bg-[var(--teal-light)] hover:text-[var(--teal-strong)] disabled:opacity-40"
        >
          ▼
        </Button>
      </span>
    </span>
  );
}

const DIRECTION: Record<ExtensionDirection, string> = { short: 'short of straight', past: 'past straight' };

/**
 * Knee extension: plain degrees and a button for the direction, as in the ACL goals list. The sign the angle is stored
 * with is never typed or shown.
 */
function KneeExtensionBox({ value, disabled, placeholder, name, onChange }: {
  value: number | undefined;
  disabled: boolean;
  placeholder: string;
  /** "Extension R active" */
  name: string;
  onChange: (next: number | undefined) => void;
}) {
  const [picked, setPicked] = useState<ExtensionDirection>('short');
  const direction = extensionDirection(value) ?? picked;
  const other = direction === 'short' ? 'past' : 'short';
  const range = plausibleRange('knee.ext.rom')!;
  return (
    <>
      <DegreeBox
        value={value === undefined ? undefined : Math.abs(value)}
        disabled={disabled}
        placeholder={placeholder}
        ariaLabel={`${name} degrees`}
        range={{ min: 0, max: direction === 'short' ? -range.min : range.max }}
        min={0}
        onChange={(n) => {
          setPicked(direction); // an emptied box keeps its direction
          onChange(n === undefined ? undefined : extensionAngle(n, direction));
        }}
      />
      <Button
        type="button"
        disabled={disabled}
        aria-label={`${name}: ${DIRECTION[direction]}. Change to ${DIRECTION[other]}`}
        onClick={() => {
          setPicked(other);
          if (value) onChange(extensionAngle(value, other));
        }}
        className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-hint font-medium text-[var(--ink)] transition-colors hover:border-[var(--teal)] disabled:opacity-50"
      >
        ° {direction} <span aria-hidden="true">⇄</span>
      </Button>
    </>
  );
}

/**
 * Range of motion card: one bordered card with divided lines (no inner card borders),
 * borderless lightly-tinted R / L blocks, side-by-side R & L on phones (< 744px) for ~110px
 * row height, fixed-width difference column on >= 744px so nothing jumps while typing.
 */
export function ObjectiveRomCard({
  region,
  primaryRegion,
  activeRegion,
  secondaryRegions,
  complaintSide,
  sideFor,
  rows,
  previousRom,
  retest,
  onChangeRows,
  pinnedIds,
  onTogglePin,
  readOnly,
  heading = 'Range of motion',
  highlighted,
  pastFlexionLimit,
}: {
  region: string;
  primaryRegion?: RegionKey | '';
  activeRegion?: RegionKey | '';
  /** Secondary regions currently examined; when provided, removing one prunes its entries from local state. */
  secondaryRegions?: readonly RegionKey[];
  complaintSide?: Side;
  /** The involved side for a row's region (each complaint has its own); falls back to `complaintSide`. */
  sideFor?: (region: string | undefined) => Side | undefined;
  rows: readonly RomRowV14[];
  /** Read-only ROM rows from the latest earlier completed assessment. */
  previousRom?: readonly RomRowV14[];
  /** "Re-test from last assessment" requests: empty entries are added (local only, nothing is stored until a value is entered). */
  retest?: readonly RetestItem[];
  onChangeRows: (next: RomRowV14[]) => void;
  pinnedIds?: readonly string[];
  onTogglePin?: (pinId: string, hasName: boolean) => void;
  readOnly: boolean;
  heading?: string;
  highlighted?: boolean;
  /** Said under a knee flexion figure that is past the limit in force (ACL pathway); null when it is not. */
  pastFlexionLimit?: (side: 'R' | 'L' | 'Value', angle: number) => string | null;
}) {
  const notifyRemove = useUndoRemove();
  const nextIdRef = useRef(1);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  const resolvedPrimary: RegionKey | '' =
    primaryRegion !== undefined ? primaryRegion : isRegionKey(region) ? region : '';
  const resolvedActive: RegionKey | '' =
    activeRegion !== undefined && activeRegion !== ''
      ? activeRegion
      : isRegionKey(region)
        ? region
        : resolvedPrimary;
  const suggestionRegion: string = resolvedActive || region;

  const [entries, setEntries] = useState<RomEntry[]>(() => {
    const seen = new Map<string, { sides: ('R' | 'L' | 'Value')[]; region?: RegionKey }>();
    for (const r of rows) {
      const stored = r.movement;
      if (!stored) continue;
      const cur = seen.get(stored) ?? { sides: [] };
      if (r.side && !cur.sides.includes(r.side)) cur.sides.push(r.side);
      if (!cur.region) {
        cur.region =
          splitRegionPrefix(stored).region ?? r.region ?? inferRegionFromFindingName(stored);
      }
      seen.set(stored, cur);
    }
    return [...seen.entries()].map(([name, info]) => ({
      id: `rom-${nextIdRef.current++}`,
      name,
      sides: info.sides.includes('Value') ? (['Value'] as const) : (['R', 'L'] as const),
      entryRegion: info.region ?? (resolvedPrimary || undefined),
    }));
  });

  // Sync externally loaded rows into visible entries without dropping user rows
  useEffect(() => {
    setEntries((prev) => {
      const existing = new Set(prev.map((e) => e.name));
      const additions: RomEntry[] = [];
      for (const r of rows) {
        const stored = r.movement;
        if (!stored || existing.has(stored)) continue;
        existing.add(stored);
        const sameRows = rows.filter((x) => x.movement === stored);
        const sameNameSides = sameRows.map((x) => x.side ?? 'R');
        const rowRegion =
          splitRegionPrefix(stored).region ??
          sameRows.find((x) => x.region)?.region ??
          inferRegionFromFindingName(stored) ??
          (resolvedPrimary || undefined);
        additions.push({
          id: `rom-${nextIdRef.current++}`,
          name: stored,
          sides: sameNameSides.includes('Value') ? (['Value'] as const) : (['R', 'L'] as const),
          entryRegion: rowRegion,
        });
      }
      return additions.length ? [...prev, ...additions] : prev;
    });
  }, [rows, resolvedPrimary]);

  // Re-test requests become empty entries once each (removing one is not undone by a later "Add all").
  const retestDoneRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const fresh = (retest ?? []).filter((i) => !retestDoneRef.current.has(i.name));
    if (!fresh.length) return;
    for (const i of fresh) retestDoneRef.current.add(i.name);
    setEntries((prev) => {
      const existing = new Set(prev.map((e) => e.name));
      const additions: RomEntry[] = fresh
        .filter((i) => !existing.has(i.name))
        .map((i) => ({
          id: `rom-${nextIdRef.current++}`,
          name: i.name,
          sides: i.single ? (['Value'] as const) : (['R', 'L'] as const),
          entryRegion: i.region ?? (resolvedPrimary || undefined),
        }));
      return additions.length ? [...prev, ...additions] : prev;
    });
  }, [retest, resolvedPrimary]);

  // Prune entries belonging to a secondary region that was removed
  useEffect(() => {
    if (!secondaryRegions) return;
    setEntries((prev) => {
      const next = prev.filter((e) => {
        const prefixReg = splitRegionPrefix(e.name).region;
        if (!prefixReg) return true;
        return prefixReg === resolvedPrimary || secondaryRegions.includes(prefixReg);
      });
      return next.length === prev.length ? prev : next;
    });
  }, [secondaryRegions, resolvedPrimary]);

  const [passiveOpen, setPassiveOpen] = useState<Record<string, boolean>>({});

  const [limitOpen, setLimitOpen] = useState<Record<string, boolean>>({});
  const [showMore, setShowMore] = useState(false);
  const moreItems = ROM_MORE_BY_REGION[suggestionRegion] ?? [];
  const suggestions = [...(ROM_BY_REGION[suggestionRegion] ?? []), ...(showMore ? moreItems : [])];
  const activeEntryNames = new Set(entries.map((e) => e.name));

  function storedMovementName(storedName: string): string {
    return storedName.trim();
  }

  function findSideRow(storedName: string, side: 'R' | 'L' | 'Value'): RomRowV14 | undefined {
    const target = storedMovementName(storedName);
    return rows.find((r) => r.movement === target && (r.side ?? 'Value') === side);
  }

  function findPreviousSideRow(
    storedName: string,
    side: 'R' | 'L' | 'Value'
  ): RomRowV14 | undefined {
    if (!previousRom?.length) return undefined;
    const target = storedMovementName(storedName).toLowerCase();
    if (!target) return undefined;
    return previousRom.find(
      (r) => r.movement.trim().toLowerCase() === target && (r.side ?? 'Value') === side
    );
  }

  const quick = useContext(QuickViewContext);
  // A row touched by hand stays open, so it never folds away while it is being filled.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const keepOpen = (names: readonly string[]) => setOpened((cur) => new Set([...cur, ...names]));

  function upsertSideRow(
    entry: RomEntry,
    side: 'R' | 'L' | 'Value',
    updater: (cur: RomRowV14) => RomRowV14
  ) {
    const movement = storedMovementName(entry.name);
    if (!movement) return;
    if (!opened.has(movement)) keepOpen([movement]);
    const rowRegion =
      splitRegionPrefix(movement).region ?? entry.entryRegion ?? (resolvedPrimary || undefined);
    const base: RomRowV14 = findSideRow(entry.name, side) ?? {
      movement,
      side,
      unit: isCmMovement(movement) ? 'cm' : 'deg',
      // The region this row was examined under, so the body chart places its finding correctly after a region change.
      ...(rowRegion ? { region: rowRegion } : {}),
    };
    const updated = updater({ ...base });
    if (!updated.full) delete updated.full;
    if (updated.active === undefined || !Number.isFinite(updated.active)) delete updated.active;
    if (updated.passive === undefined || !Number.isFinite(updated.passive)) delete updated.passive;
    if (!updated.endFeel) delete updated.endFeel;
    if (!updated.level) delete updated.level;
    if (!updated.limitedBy?.length || updated.full || !romRowHasValue(updated)) delete updated.limitedBy;
    if (!updated.painful) {
      delete updated.painful;
      delete updated.painNote;
    } else if (!updated.painNote?.trim()) {
      delete updated.painNote;
    }

    const without = rows.filter((r) => !(r.movement === movement && (r.side ?? 'Value') === side));
    if (romRowHasValue(updated)) {
      const idx = rows.findIndex((r) => r.movement === movement && (r.side ?? 'Value') === side);
      if (idx >= 0) {
        const next = [...rows];
        next[idx] = updated;
        onChangeRows(next);
      } else {
        onChangeRows([...without, updated]);
      }
    } else {
      onChangeRows(without);
    }
  }

  function addMovement(name: string, custom = false) {
    const stored = custom ? '' : storedRowName(name, resolvedActive, resolvedPrimary);
    if (!custom && activeEntryNames.has(stored)) return;
    const sides = sidesForRegion(suggestionRegion);
    const entryRegion = resolvedActive || (isRegionKey(region) ? region : undefined);
    const prefixRegion =
      resolvedActive && resolvedPrimary && resolvedActive !== resolvedPrimary
        ? resolvedActive
        : undefined;
    setEntries((prev) => [
      ...prev,
      { id: `rom-${nextIdRef.current++}`, name: stored, sides, custom, entryRegion, prefixRegion },
    ]);
  }

  function removeEntry(entry: RomEntry) {
    const entryIdx = entries.findIndex((e) => e.id === entry.id);
    if (entryIdx < 0) return;
    const movement = storedMovementName(entry.name);
    const display = splitRegionPrefix(entry.name).display;
    const removedRowsWithIdx = movement
      ? rows.map((row, idx) => ({ row, idx })).filter((item) => item.row.movement === movement)
      : [];
    setEntries((prev) => prev.filter((e) => e.id !== entry.id));
    if (movement) {
      onChangeRows(rows.filter((r) => r.movement !== movement));
    }
    notifyRemove(display.trim() || 'ROM movement', () => {
      setEntries((prev) => {
        if (prev.some((e) => e.id === entry.id || (entry.name && e.name === entry.name))) {
          return prev;
        }
        const copy = [...prev];
        copy.splice(Math.min(entryIdx, copy.length), 0, entry);
        return copy;
      });
      if (removedRowsWithIdx.length > 0) {
        const next = [...rowsRef.current];
        for (const { row, idx } of removedRowsWithIdx) {
          const exists = next.some(
            (r) => r.movement === row.movement && (r.side ?? 'Value') === (row.side ?? 'Value')
          );
          if (!exists) next.splice(Math.min(idx, next.length), 0, row);
        }
        onChangeRows(next);
      }
    });
  }

  function renameCustomEntry(entry: RomEntry, nextDisplay: string) {
    const oldMovement = storedMovementName(entry.name);
    const entryPrefixReg = entry.prefixRegion ?? splitRegionPrefix(entry.name).region;
    const inferred =
      !entryPrefixReg && !entry.regionManual ? inferRegionFromFindingName(nextDisplay) : undefined;
    const nextRegion = entry.regionManual
      ? entry.entryRegion
      : (inferred ?? entryPrefixReg ?? (resolvedActive || undefined));
    const nextStoredRaw =
      nextDisplay && entryPrefixReg && !splitRegionPrefix(nextDisplay).region
        ? `${regionPrefix(entryPrefixReg)}${nextDisplay}`
        : nextDisplay;
    const newMovement = storedRowName(nextDisplay, entryPrefixReg, resolvedPrimary);
    const hasSavedRows = Boolean(oldMovement && rows.some((r) => r.movement === oldMovement));
    const nextSides =
      !hasSavedRows &&
      nextRegion &&
      entry.sides.length === 1 &&
      sidesForRegion(nextRegion).length === 2
        ? (['R', 'L'] as const)
        : entry.sides;
    setEntries((prev) =>
      prev.map((e) =>
        e.id === entry.id
          ? { ...e, name: nextStoredRaw, entryRegion: nextRegion, sides: nextSides }
          : e
      )
    );
    if (oldMovement && (oldMovement !== newMovement || nextRegion !== entry.entryRegion)) {
      onChangeRows(
        rows
          .map((r) => {
            if (r.movement !== oldMovement) return r;
            const copy: RomRowV14 = { ...r, movement: newMovement };
            if (nextRegion) copy.region = nextRegion;
            else delete copy.region;
            return copy;
          })
          .filter((r) => Boolean(r.movement))
      );
    }
  }

  function changeCustomRegion(entry: RomEntry, nextRegion: RegionKey | undefined) {
    const movement = storedMovementName(entry.name);
    const hasSavedRows = Boolean(movement && rows.some((r) => r.movement === movement));
    const nextSides =
      !hasSavedRows &&
      nextRegion &&
      entry.sides.length === 1 &&
      sidesForRegion(nextRegion).length === 2
        ? (['R', 'L'] as const)
        : entry.sides;
    setEntries((prev) =>
      prev.map((e) =>
        e.id === entry.id
          ? {
              ...e,
              entryRegion: nextRegion,
              regionManual: true,
              sides: nextSides,
            }
          : e
      )
    );
    if (movement) {
      onChangeRows(
        rows.map((r) => {
          if (r.movement !== movement) return r;
          const copy: RomRowV14 = { ...r };
          if (nextRegion) copy.region = nextRegion;
          else delete copy.region;
          return copy;
        })
      );
    }
  }

  // "Rest normal": the region's usual movements that hold nothing yet, offered once one of them has a result.
  const usual = (ROM_BY_REGION[suggestionRegion] ?? []).map((name) => ({ name, movement: storedRowName(name, resolvedActive, resolvedPrimary) }));
  const held = (movement: string) => rows.some((r) => r.movement === movement && romRowHasValue(r));
  const pastItsLimit = (name: string) => suggestionRegion === 'Knee' && name === 'Flexion' && (['R', 'L'] as const).some((s) => pastFlexionLimit?.(s, 130));
  const rest = readOnly || !usual.some((u) => held(u.movement))
    ? []
    : usual.filter((u) => !held(u.movement) && !isCmMovement(u.movement) && !HAS_NO_FULL.test(u.name) && !pastItsLimit(u.name));

  function markRest(names: string[]) {
    const entryRegion = resolvedActive || (isRegionKey(region) ? region : undefined);
    const added = rest.filter((u) => names.includes(u.name)).flatMap((u) =>
      (entries.find((e) => e.name === u.movement)?.sides ?? sidesForRegion(suggestionRegion)).map(
        (side): RomRowV14 => ({ movement: u.movement, side, unit: 'deg', ...(entryRegion ? { region: entryRegion } : {}), full: true })
      )
    );
    onChangeRows([...rows, ...added]);
  }

  const foldable = quick && !readOnly
    ? entries.filter((e) => {
        const own = rows.filter((r) => r.movement === e.name);
        return own.length === e.sides.length && own.every(onlyFull) && !opened.has(e.name) &&
          !pinnedIds?.includes(makePinId('rom', splitRegionPrefix(e.name).region ?? e.entryRegion ?? region, splitRegionPrefix(e.name).display));
      })
    : [];
  const folded = foldable.length > 1 ? foldable : [];
  const shortName = (e: RomEntry) => {
    const { display, region: reg } = splitRegionPrefix(e.name);
    return reg ? `${regionLabel(reg)} ${display.toLowerCase()}` : display;
  };

  function clearFolded() {
    const names = new Set(folded.map((e) => e.name));
    const gone = rows.filter((r) => names.has(r.movement));
    setEntries((prev) => prev.filter((e) => !names.has(e.name)));
    onChangeRows(rows.filter((r) => !names.has(r.movement)));
    notifyRemove(`${names.size} full movements`, () => onChangeRows([...rowsRef.current, ...gone.filter((g) => !rowsRef.current.some((r) => r.movement === g.movement))]));
  }

  const hintText = suggestionRegion
    ? `suggested for ${regionLabel(suggestionRegion)}${sidesForRegion(suggestionRegion)[0] !== 'Value' ? ' · R/L for comparison' : ''}`
    : 'select a region in Chief complaint to suggest movements';

  return (
    <Block title={heading} testId="objective-block-rom" highlighted={highlighted}>
      <p className="pb-1 text-hint text-[var(--muted)]">{hintText}</p>

      <div onKeyDown={handleNumberEnterNav}>
        {/* Suggestion chips + "+ Other" as the first row of the block */}
        <FieldRow label="Add a movement">
          <div className="flex flex-wrap items-center gap-1.5">
            {suggestions.map((name) => {
              const stored = storedRowName(name, resolvedActive, resolvedPrimary);
              const added = activeEntryNames.has(stored);
              return (
                <ChipButton
                  key={name}
                  selected={added}
                  disabled={readOnly || added}
                  onClick={() => addMovement(name)}
                >
                  {added ? `✓ ${name}` : `+ ${name}`}
                </ChipButton>
              );
            })}
            {!readOnly && moreItems.length > 0 && (
              <ChipButton selected={false} dashed onClick={() => setShowMore((v) => !v)}>
                {showMore ? 'Less' : `+ ${moreItems.length} more`}
              </ChipButton>
            )}
            <Button
              type="button"
              disabled={readOnly}
              onClick={() => addMovement('', true)}
              className="inline-flex min-h-7 items-center rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--teal)] disabled:opacity-50"
            >
              + Other
            </Button>
            <RestNormal names={rest.map((u) => u.name)} normal="full" onMark={markRest} />
          </div>
        </FieldRow>

        {/* Movement measurement rows */}
        {folded.length > 0 && (
          <NormalLine label="Full" names={folded.map(shortName)} onEdit={() => keepOpen(folded.map((e) => e.name))} onClear={clearFolded} />
        )}
        {entries.filter((e) => !folded.includes(e)).map((entry) => {
          const movement = storedMovementName(entry.name);
          const { display, region: prefixRegion } = splitRegionPrefix(entry.name);
          const effectiveEntryRegion =
            prefixRegion ?? entry.entryRegion ?? (resolvedPrimary || undefined);
          const showRegionPill = Boolean(
            effectiveEntryRegion && resolvedPrimary && effectiveEntryRegion !== resolvedPrimary
          );
          const movementRows = movement ? rows.filter((r) => r.movement === movement) : [];
          const cmRow = isCmMovement(movement);
          const levelRow = isLevelMovement(movement);
          const extRow = isKneeExtension({ movement, region: effectiveEntryRegion });
          const flexRange = effectiveEntryRegion === 'Knee' && /^flexion$/i.test(display.trim()) ? plausibleRange('knee.flex.rom') : undefined;
          const diff = entry.sides.length === 2 && !cmRow ? romDifference(movementRows) : null;
          const pinId = makePinId('rom', effectiveEntryRegion ?? region, display);
          const isPinned = Boolean(pinnedIds?.includes(pinId));

          const actionButtons = (
            <div className="flex shrink-0 items-center gap-1">
              {onTogglePin && (
                <Button
                  type="button"
                  disabled={readOnly}
                  aria-label={`Pin ${display || 'movement'} for follow-up`}
                  aria-pressed={isPinned}
                  title="Pin to re-measure at every visit"
                  onClick={() => onTogglePin(pinId, Boolean(display.trim()))}
                  className={`inline-flex h-6 w-6 items-center justify-center rounded text-sm leading-none transition-colors disabled:opacity-40 ${
                    isPinned
                      ? 'text-[var(--amber-strong)]'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {isPinned ? '★' : '☆'}
                </Button>
              )}

              <Button
                type="button"
                disabled={readOnly}
                aria-label={`Remove ${display || 'movement'}`}
                onClick={() => removeEntry(entry)}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-xs text-[var(--muted)] hover:text-[var(--rust)] disabled:opacity-40"
              >
                ✕
              </Button>
            </div>
          );

          const rowLabel = entry.custom ? (
            <div className="flex flex-col gap-1">
              <input
                type="text"
                disabled={readOnly}
                aria-label="Custom movement name"
                placeholder="Movement name…"
                value={display}
                onChange={(e) => renameCustomEntry(entry, e.target.value)}
                className={`${assessmentInputCls} !py-1 !text-xs`}
              />
              <ExamAreaSelect
                ariaLabel="Custom movement region"
                disabled={readOnly}
                region={effectiveEntryRegion ?? ''}
                onPick={(pick) => changeCustomRegion(entry, pick?.region)}
              />
            </div>
          ) : (
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="truncate font-semibold text-[var(--ink)]">{display}</span>
              {showRegionPill && effectiveEntryRegion && (
                <span
                  data-testid="row-region-pill"
                  className="inline-flex shrink-0 items-center rounded-full border border-[var(--border)] bg-[var(--paper)] px-1.5 py-0.5 text-hint font-medium leading-none text-[var(--muted)]"
                >
                  {regionLabel(effectiveEntryRegion)}
                </span>
              )}
            </div>
          );

          return (
            <FieldRow
              key={entry.id}
              testId={`rom-row-${entry.name || entry.id}`}
              label={rowLabel}
              action={<div className="tab:hidden">{actionButtons}</div>}
            >
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-col gap-1.5 tab:flex-row tab:items-start tab:gap-2.5">
                  {/* R and L: stacked on phones, two plain side-by-side columns with a thin divider from iPad portrait up */}
                  <div
                    className={`grid min-w-0 flex-1 ${
                      entry.sides.length === 2
                        ? 'grid-cols-1 divide-y divide-[var(--border)]/70 tab:grid-cols-2 tab:divide-x tab:divide-y-0'
                        : 'grid-cols-1'
                    }`}
                  >
                    {entry.sides.map((side, sideIdx) => {
                      const sideRow = findSideRow(entry.name, side);
                      const prevRomText = formatPreviousRom(findPreviousSideRow(entry.name, side), extRow);
                      const isFull = Boolean(sideRow?.full);
                      const isPainful = Boolean(sideRow?.painful);
                      const sideKey = `${entry.id}:${side}`;
                      const hasPassiveData = Boolean(
                        sideRow?.passive !== undefined || sideRow?.endFeel
                      );
                      const isPassiveOpen =
                        !cmRow && !levelRow && Boolean(passiveOpen[sideKey] || hasPassiveData);
                      const affected = isAffectedSide(sideFor ? sideFor(effectiveEntryRegion) : complaintSide, side);
                      const bend = flexRange ? Math.max(sideRow?.active ?? -1, sideRow?.passive ?? -1) : -1;
                      const pastLimit = bend >= 0 ? pastFlexionLimit?.(side, bend) : null;
                      const sideLabel =
                        side === 'Value' ? display || 'ROM' : `${display || 'ROM'} ${side}`;

                      return (
                        <div
                          key={side}
                          data-side={side}
                          className={`flex min-w-0 flex-col gap-1.5 ${
                            entry.sides.length === 2
                              ? sideIdx === 0
                                ? 'pb-2 tab:pb-0 tab:pr-2.5'
                                : 'pt-2 tab:pt-0 tab:pl-2.5'
                              : ''
                          }`}
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <div className="flex items-center gap-1">
                              {side !== 'Value' && (
                                <span
                                  className={`inline-flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded text-hint font-bold ${
                                    affected
                                      ? 'bg-[var(--teal-mid)] text-white'
                                      : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]'
                                  }`}
                                >
                                  {side}
                                </span>
                              )}

                              {levelRow ? (
                                <select
                                  disabled={readOnly}
                                  aria-label={`${sideLabel} level`}
                                  value={sideRow?.level ?? ''}
                                  onChange={(e) => upsertSideRow(entry, side, (cur) => ({ ...cur, level: e.target.value || undefined }))}
                                  className={`${assessmentSelectCls} !w-auto !px-1.5 !py-1 !text-label`}
                                >
                                  <option value="">Thumb reaches…</option>
                                  {[...BACK_LEVELS].reverse().map((l) => <option key={l} value={l}>{l}</option>)}
                                </select>
                              ) : extRow ? (
                                <KneeExtensionBox
                                  value={sideRow?.active}
                                  disabled={readOnly || isFull}
                                  placeholder={isFull ? 'WNL' : '—'}
                                  name={`${sideLabel} active`}
                                  onChange={(val) => upsertSideRow(entry, side, (cur) => ({ ...cur, active: val }))}
                                />
                              ) : (
                                <>
                                  <DegreeBox
                                    value={sideRow?.active}
                                    disabled={readOnly || isFull}
                                    placeholder={isFull ? 'WNL' : '—'}
                                    ariaLabel={cmRow ? `${sideLabel} ${/prone hang/i.test(display) ? 'heel height ' : ''}cm` : `${sideLabel} active degrees`}
                                    cm={cmRow}
                                    range={flexRange}
                                    onChange={(val) => upsertSideRow(entry, side, (cur) => ({ ...cur, active: val }))}
                                  />
                                  <span className="text-hint text-[var(--muted)]">{cmRow ? 'cm' : '°'}</span>
                                </>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1">
                              {!cmRow && !levelRow && (
                                <>
                                  <Button
                                    type="button"
                                    disabled={readOnly}
                                    aria-pressed={isFull}
                                    aria-label={`${sideLabel} Full`}
                                    onClick={() =>
                                      upsertSideRow(entry, side, (cur) => {
                                        const nextFull = !cur.full;
                                        return {
                                          ...cur,
                                          full: nextFull,
                                          ...(nextFull
                                            ? { active: undefined, passive: undefined }
                                            : {}),
                                        };
                                      })
                                    }
                                    className={`rounded border px-1.5 py-0.5 text-hint font-medium transition-colors disabled:opacity-50 ${
                                      isFull
                                        ? 'border-[var(--teal)] bg-[var(--teal-mid)] text-white'
                                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
                                    }`}
                                  >
                                    Full
                                  </Button>

                                  <Button
                                    type="button"
                                    disabled={readOnly}
                                    aria-expanded={isPassiveOpen}
                                    aria-label={`${sideLabel} Passive`}
                                    onClick={() => {
                                      if (isPassiveOpen && hasPassiveData) return;
                                      setPassiveOpen((prev) => ({
                                        ...prev,
                                        [sideKey]: !isPassiveOpen,
                                      }));
                                    }}
                                    className={`rounded border px-1.5 py-0.5 text-hint font-medium transition-colors disabled:opacity-50 ${
                                      isPassiveOpen
                                        ? 'border-[var(--teal)] bg-[var(--teal-mid)] text-white'
                                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
                                    }`}
                                  >
                                    Passive
                                  </Button>
                                </>
                              )}
                              <Button
                                type="button"
                                disabled={readOnly}
                                aria-pressed={isPainful}
                                aria-label={`${sideLabel} Pain`}
                                onClick={() =>
                                  upsertSideRow(entry, side, (cur) => ({
                                    ...cur,
                                    painful: !cur.painful,
                                    painNote: !cur.painful ? cur.painNote : undefined,
                                  }))
                                }
                                className={`rounded-full border px-1.5 py-0.5 text-hint font-medium transition-colors disabled:opacity-50 ${
                                  isPainful
                                    ? 'border-[var(--rust)] bg-[var(--rust-light)] text-[var(--rust-text)]'
                                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--rust)] hover:text-[var(--rust)]'
                                }`}
                              >
                                Pain
                              </Button>
                            </div>
                          </div>

                          {pastLimit && (
                            <p role="status" data-testid={`rom-past-limit-${side}`} className="w-fit rounded bg-[var(--amber-light)] px-1.5 py-0.5 text-hint font-medium text-[var(--amber-strong)]">
                              {pastLimit}
                            </p>
                          )}

                          {/* Faint read-only value from the latest earlier completed assessment */}
                          {prevRomText && (
                            <div
                              data-testid={`rom-last-${entry.name}-${side}`}
                              className="font-num text-hint leading-tight text-[var(--muted)]/80 tabular-nums"
                            >
                              {prevRomText}
                            </div>
                          )}

                          {/* Passive° + End-feel opens directly below its own side (grows downwards only) */}
                          {isPassiveOpen && (
                            <div className="flex flex-wrap items-center gap-1 border-t border-[var(--border)]/50 pt-1.5">
                              <span className="text-hint font-medium text-[var(--muted)]">
                                Pass.
                              </span>
                              <span className="inline-flex items-center gap-0.5">
                                {extRow ? (
                                  <KneeExtensionBox
                                    value={sideRow?.passive}
                                    disabled={readOnly || isFull}
                                    placeholder={isFull ? 'WNL' : '—'}
                                    name={`${sideLabel} passive`}
                                    onChange={(val) => upsertSideRow(entry, side, (cur) => ({ ...cur, passive: val }))}
                                  />
                                ) : (
                                  <>
                                    <DegreeBox
                                      value={sideRow?.passive}
                                      disabled={readOnly || isFull}
                                      placeholder={isFull ? 'WNL' : '—'}
                                      ariaLabel={`${sideLabel} passive degrees`}
                                      range={flexRange}
                                      onChange={(val) => upsertSideRow(entry, side, (cur) => ({ ...cur, passive: val }))}
                                    />
                                    <span className="text-hint text-[var(--muted)]">°</span>
                                  </>
                                )}
                              </span>
                              <select
                                disabled={readOnly}
                                aria-label={`${sideLabel} end-feel`}
                                value={sideRow?.endFeel ?? ''}
                                onChange={(e) =>
                                  upsertSideRow(entry, side, (cur) => ({
                                    ...cur,
                                    endFeel: e.target.value || undefined,
                                  }))
                                }
                                className={`${assessmentSelectCls} max-w-full min-w-0 !px-1.5 !py-0.5 !text-hint`}
                              >
                                <option value="">End-feel…</option>
                                {END_FEEL_OPTIONS.map((ef) => (
                                  <option key={ef} value={ef}>
                                    {ef}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                          {/* Pain note opens strictly below its own side */}
                          {isPainful && (
                            <div>
                              <input
                                type="text"
                                disabled={readOnly}
                                aria-label={`${sideLabel} pain note`}
                                placeholder="e.g. painful arc 60–120°"
                                value={sideRow?.painNote ?? ''}
                                onChange={(e) =>
                                  upsertSideRow(entry, side, (cur) => ({
                                    ...cur,
                                    painNote: e.target.value,
                                  }))
                                }
                                className={`${assessmentInputCls} !px-2 !py-0.5 !text-hint`}
                              />
                            </div>
                          )}
                          {/* Why it is short: the therapist's own judgement, never filled in by the form */}
                          {sideRow && romRowHasValue(sideRow) && !isFull && (!readOnly || sideRow.limitedBy?.length) && (
                            sideRow.limitedBy?.length || limitOpen[sideKey] ? (
                              <div role="group" aria-label={`${sideLabel} likely limited by`} className="flex flex-wrap items-center gap-1">
                                <span className="text-hint font-medium text-[var(--muted)]">Likely limited by</span>
                                {LIMITED_BY_OPTIONS.filter((o) => !readOnly || sideRow.limitedBy?.includes(o)).map((o) => {
                                  const on = Boolean(sideRow.limitedBy?.includes(o));
                                  return (
                                    <ChipButton key={o} selected={on} disabled={readOnly} onClick={() => upsertSideRow(entry, side, (cur) => ({ ...cur, limitedBy: on ? cur.limitedBy?.filter((x) => x !== o) : [...(cur.limitedBy ?? []), o] }))}>
                                      {o}
                                    </ChipButton>
                                  );
                                })}
                              </div>
                            ) : (
                              <Button type="button" aria-label={`${sideLabel} limited by`} onClick={() => setLimitOpen((prev) => ({ ...prev, [sideKey]: true }))} className="w-fit text-hint font-medium text-[var(--teal-strong)] hover:underline">
                                + Limited by
                              </Button>
                            )
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop (>= 1000px): fixed-width difference column + ☆ ✕; iPad portrait (744–999px): ☆ ✕ only here */}
                  <div className="hidden shrink-0 items-center gap-1 pt-0.5 tab:flex">
                    <div
                      data-testid={`rom-diff-${entry.name}`}
                      className={`font-num hidden w-[88px] shrink-0 text-right text-hint leading-tight tabular-nums desktop:block ${
                        diff?.flagged
                          ? 'font-semibold text-[var(--amber-strong)]'
                          : 'text-[var(--muted)]'
                      }`}
                    >
                      {diff ? (
                        <>
                          <div>{diff.text}</div>
                          {diff.sub && <div className="text-hint opacity-85">{diff.sub}</div>}
                        </>
                      ) : (
                        <span aria-hidden="true">&nbsp;</span>
                      )}
                    </div>
                    {actionButtons}
                  </div>
                </div>

                {/* Phone & iPad portrait (< 1000px): difference text sits on its own line below R & L */}
                {diff && (
                  <div
                    data-testid={`rom-diff-phone-${entry.name}`}
                    className={`font-num flex items-center gap-1.5 text-hint leading-tight tabular-nums desktop:hidden ${
                      diff.flagged
                        ? 'font-semibold text-[var(--amber-strong)]'
                        : 'text-[var(--muted)]'
                    }`}
                  >
                    <span>{diff.text}</span>
                    {diff.sub && <span className="text-hint opacity-85">· {diff.sub}</span>}
                  </div>
                )}
              </div>
            </FieldRow>
          );
        })}
      </div>
    </Block>
  );
}
