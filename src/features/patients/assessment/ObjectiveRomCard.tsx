import { useEffect, useRef, useState } from 'react';
import { isRegionKey } from '@/domain/assessment/upcast';
import { Button } from '@/components/Button';
import { inferRegionFromFindingName } from '@/domain/assessment/keyFindings';
import type { RegionKey, RomRowV14, Side } from '@/domain/assessment/payload';
import { REGION_OPTIONS } from '@/domain/assessment/regions';
import { romDifference } from '@/domain/assessment/symmetry';
import {
  assessmentInputCls,
  assessmentSelectCls,
  ChipButton,
  noSpinnerCls,
} from './AssessmentControls';
import { handleNumberEnterNav, useUndoRemove } from './AssessmentRefinements';
import {
  END_FEEL_OPTIONS,
  isImplausibleDeg,
  makePinId,
  ROM_BY_REGION,
  sidesForRegion,
} from './objectiveCatalogs';

interface RomEntry {
  id: string;
  name: string;
  sides: readonly ('R' | 'L' | 'Value')[];
  custom?: boolean;
  entryRegion?: RegionKey;
  regionManual?: boolean;
}

function romRowHasValue(row: RomRowV14): boolean {
  return Boolean(
    row.full ||
      (typeof row.active === 'number' && Number.isFinite(row.active)) ||
      (typeof row.passive === 'number' && Number.isFinite(row.passive)) ||
      (row.endFeel && row.endFeel.trim()) ||
      row.painful,
  );
}

function isAffectedSide(complaintSide: Side | undefined, side: 'R' | 'L' | 'Value'): boolean {
  if (side === 'Value') return false;
  return (
    (complaintSide === 'Right' && side === 'R') ||
    (complaintSide === 'Left' && side === 'L') ||
    complaintSide === 'Bilateral'
  );
}

function formatPreviousRom(row: RomRowV14 | undefined): string | null {
  if (!row) return null;
  if (row.full) return 'last: WNL';
  if (typeof row.active === 'number' && Number.isFinite(row.active)) {
    return `last: ${row.active}°`;
  }
  if (typeof row.passive === 'number' && Number.isFinite(row.passive)) {
    return `last: ${row.passive}° (pass.)`;
  }
  return null;
}

function DegreeBox({
  value,
  disabled,
  placeholder,
  ariaLabel,
  onChange,
}: {
  value: number | undefined;
  disabled: boolean;
  placeholder: string;
  ariaLabel: string;
  onChange: (next: number | undefined) => void;
}) {
  const implausible = !disabled && isImplausibleDeg(value);

  function step(delta: number) {
    if (disabled) return;
    const base = typeof value === 'number' && Number.isFinite(value) ? value : 0;
    onChange(Math.round(base + delta));
  }

  return (
    <span className="inline-flex shrink-0 items-stretch">
      <input
        type="number"
        inputMode="numeric"
        disabled={disabled}
        aria-label={ariaLabel}
        data-implausible={implausible ? 'true' : undefined}
        title={implausible ? 'Check value (expected −40° to 200°)' : undefined}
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
        className={`${noSpinnerCls} font-num w-[48px] tab:w-[56px] rounded-l-md border bg-[var(--surface)] px-1 py-0.5 text-center text-xs tabular-nums text-[var(--ink)] focus:z-10 focus:border-[var(--teal)] focus:outline-none disabled:bg-[var(--paper)] disabled:text-[var(--muted)] ${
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
          className="flex h-3.5 w-4 items-center justify-center border-t border-[var(--border)] text-[8px] leading-none text-[var(--muted)] hover:bg-[var(--teal-light)] hover:text-[var(--teal-strong)] disabled:opacity-40"
        >
          ▼
        </Button>
      </span>
    </span>
  );
}

/**
 * Range of motion card: one bordered card with divided lines (no inner card borders),
 * borderless lightly-tinted R / L blocks, side-by-side R & L on phones (< 744px) for ~110px
 * row height, fixed-width difference column on >= 744px so nothing jumps while typing.
 */
export function ObjectiveRomCard({
  region,
  complaintSide,
  rows,
  previousRom,
  onChangeRows,
  pinnedIds,
  onTogglePin,
  readOnly,
  namePrefix = '',
  heading = 'Range of motion',
  allowPin = true,
}: {
  region: string;
  complaintSide?: Side;
  rows: readonly RomRowV14[];
  /** Read-only ROM rows from the latest earlier completed assessment. */
  previousRom?: readonly RomRowV14[];
  onChangeRows: (next: RomRowV14[]) => void;
  pinnedIds?: readonly string[];
  onTogglePin?: (pinId: string, hasName: boolean) => void;
  readOnly: boolean;
  /** Optional prefix when rendered inside "+ Another region" (e.g. "Hip — "). */
  namePrefix?: string;
  heading?: string;
  allowPin?: boolean;
}) {
  const notifyRemove = useUndoRemove();
  const nextIdRef = useRef(1);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const [entries, setEntries] = useState<RomEntry[]>(() => {
    const seen = new Map<string, { sides: ('R' | 'L' | 'Value')[]; region?: RegionKey }>();
    for (const r of rows) {
      if (namePrefix && !r.movement.startsWith(namePrefix)) continue;
      if (!namePrefix && r.movement.includes(' — ')) continue;
      const display = namePrefix ? r.movement.slice(namePrefix.length) : r.movement;
      const cur = seen.get(display) ?? { sides: [] };
      if (r.side && !cur.sides.includes(r.side)) cur.sides.push(r.side);
      if (!cur.region) {
        cur.region = r.region ?? inferRegionFromFindingName(r.movement);
      }
      seen.set(display, cur);
    }
    return [...seen.entries()].map(([name, info]) => ({
      id: `rom-${nextIdRef.current++}`,
      name,
      sides: info.sides.includes('Value') ? (['Value'] as const) : (['R', 'L'] as const),
      entryRegion: info.region ?? (isRegionKey(region) ? region : undefined),
    }));
  });

  // Sync externally loaded rows into visible entries without dropping user rows
  useEffect(() => {
    setEntries((prev) => {
      const existing = new Set(prev.map((e) => e.name));
      const additions: RomEntry[] = [];
      for (const r of rows) {
        if (namePrefix && !r.movement.startsWith(namePrefix)) continue;
        if (!namePrefix && r.movement.includes(' — ')) continue;
        const display = namePrefix ? r.movement.slice(namePrefix.length) : r.movement;
        if (!display || existing.has(display)) continue;
        existing.add(display);
        const sameRows = rows.filter((x) => x.movement === r.movement);
        const sameNameSides = sameRows.map((x) => x.side ?? 'R');
        const rowRegion =
          sameRows.find((x) => x.region)?.region ??
          inferRegionFromFindingName(r.movement) ??
          (isRegionKey(region) ? region : undefined);
        additions.push({
          id: `rom-${nextIdRef.current++}`,
          name: display,
          sides: sameNameSides.includes('Value') ? (['Value'] as const) : (['R', 'L'] as const),
          entryRegion: rowRegion,
        });
      }
      return additions.length ? [...prev, ...additions] : prev;
    });
  }, [rows, namePrefix, region]);

  const [passiveOpen, setPassiveOpen] = useState<Record<string, boolean>>({});

  const suggestions = region ? (ROM_BY_REGION[region] ?? []) : [];
  const activeEntryNames = new Set(entries.map((e) => e.name));

  function fullMovementName(displayName: string): string {
    const trimmed = displayName.trim();
    return namePrefix && trimmed ? `${namePrefix}${trimmed}` : trimmed;
  }

  function findSideRow(displayName: string, side: 'R' | 'L' | 'Value'): RomRowV14 | undefined {
    const target = fullMovementName(displayName);
    return rows.find((r) => r.movement === target && (r.side ?? 'Value') === side);
  }

  function findPreviousSideRow(
    displayName: string,
    side: 'R' | 'L' | 'Value',
  ): RomRowV14 | undefined {
    if (!previousRom?.length) return undefined;
    const target = fullMovementName(displayName).toLowerCase();
    if (!target) return undefined;
    return previousRom.find(
      (r) => r.movement.trim().toLowerCase() === target && (r.side ?? 'Value') === side,
    );
  }

  function upsertSideRow(
    entry: RomEntry,
    side: 'R' | 'L' | 'Value',
    updater: (cur: RomRowV14) => RomRowV14,
  ) {
    const movement = fullMovementName(entry.name);
    if (!movement) return;
    const rowRegion = entry.entryRegion ?? (isRegionKey(region) ? region : undefined);
    const base: RomRowV14 = findSideRow(entry.name, side) ?? {
      movement,
      side,
      unit: 'deg',
      // The region this row was examined under, so the body chart places its finding correctly after a region change.
      ...(rowRegion ? { region: rowRegion } : {}),
    };
    const updated = updater({ ...base });
    if (!updated.full) delete updated.full;
    if (updated.active === undefined || !Number.isFinite(updated.active)) delete updated.active;
    if (updated.passive === undefined || !Number.isFinite(updated.passive)) delete updated.passive;
    if (!updated.endFeel) delete updated.endFeel;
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
    if (!custom && activeEntryNames.has(name)) return;
    const sides = sidesForRegion(region);
    const entryRegion = isRegionKey(region) ? region : undefined;
    setEntries((prev) => [
      ...prev,
      { id: `rom-${nextIdRef.current++}`, name, sides, custom, entryRegion },
    ]);
  }

  function removeEntry(entry: RomEntry) {
    const entryIdx = entries.findIndex((e) => e.id === entry.id);
    if (entryIdx < 0) return;
    const movement = fullMovementName(entry.name);
    const removedRowsWithIdx = movement
      ? rows
          .map((row, idx) => ({ row, idx }))
          .filter((item) => item.row.movement === movement)
      : [];
    setEntries((prev) => prev.filter((e) => e.id !== entry.id));
    if (movement) {
      onChangeRows(rows.filter((r) => r.movement !== movement));
    }
    notifyRemove(entry.name.trim() || 'ROM movement', () => {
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
            (r) => r.movement === row.movement && (r.side ?? 'Value') === (row.side ?? 'Value'),
          );
          if (!exists) next.splice(Math.min(idx, next.length), 0, row);
        }
        onChangeRows(next);
      }
    });
  }

  function renameCustomEntry(entry: RomEntry, nextName: string) {
    const oldMovement = fullMovementName(entry.name);
    const newMovement = fullMovementName(nextName);
    const inferred = !namePrefix && !entry.regionManual ? inferRegionFromFindingName(nextName) : undefined;
    const nextRegion = entry.regionManual
      ? entry.entryRegion
      : (inferred ?? (isRegionKey(region) ? region : undefined));
    const hasSavedRows = Boolean(oldMovement && rows.some((r) => r.movement === oldMovement));
    const nextSides =
      !hasSavedRows && nextRegion && entry.sides.length === 1 && sidesForRegion(nextRegion).length === 2
        ? (['R', 'L'] as const)
        : entry.sides;
    setEntries((prev) =>
      prev.map((e) =>
        e.id === entry.id
          ? { ...e, name: nextName, entryRegion: nextRegion, sides: nextSides }
          : e,
      ),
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
          .filter((r) => Boolean(r.movement)),
      );
    }
  }

  function changeCustomRegion(entry: RomEntry, nextRegion: RegionKey | undefined) {
    const movement = fullMovementName(entry.name);
    const hasSavedRows = Boolean(movement && rows.some((r) => r.movement === movement));
    const nextSides =
      !hasSavedRows && nextRegion && entry.sides.length === 1 && sidesForRegion(nextRegion).length === 2
        ? (['R', 'L'] as const)
        : entry.sides;
    setEntries((prev) =>
      prev.map((e) =>
        e.id === entry.id
          ? { ...e, entryRegion: nextRegion, regionManual: true, sides: nextSides }
          : e,
      ),
    );
    if (movement) {
      onChangeRows(
        rows.map((r) => {
          if (r.movement !== movement) return r;
          const copy: RomRowV14 = { ...r };
          if (nextRegion) copy.region = nextRegion;
          else delete copy.region;
          return copy;
        }),
      );
    }
  }

  const hintText = region
    ? `suggested for ${region}${sidesForRegion(region)[0] !== 'Value' ? ' · R/L for comparison' : ''}`
    : 'select a region in Chief complaint to suggest movements';

  return (
    <div
      className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 tab:p-3.5"
      onKeyDown={handleNumberEnterNav}
    >
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
          {heading}
          <span className="ml-2 font-normal normal-case tracking-normal text-[var(--muted)]/80">
            {hintText}
          </span>
        </h3>
      </div>

      {/* Suggestion chips + "+ Other" */}
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        {suggestions.map((name) => {
          const added = activeEntryNames.has(name);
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
        <Button
          type="button"
          disabled={readOnly}
          onClick={() => addMovement('', true)}
          className="inline-flex min-h-7 items-center rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--teal)] disabled:opacity-50"
        >
          + Other
        </Button>
      </div>

      {/* Divided lines inside the card (one level of boxes) */}
      {entries.length > 0 && (
        <div className="divide-y divide-[var(--border)]/80 border-t border-[var(--border)]/70">
          {entries.map((entry) => {
            const movement = fullMovementName(entry.name);
            const movementRows = movement ? rows.filter((r) => r.movement === movement) : [];
            const diff = entry.sides.length === 2 ? romDifference(movementRows) : null;
            const pinId = makePinId('rom', region, entry.name);
            const isPinned = Boolean(pinnedIds?.includes(pinId));

            const actionButtons = (
              <div className="flex shrink-0 items-center gap-1">
                {allowPin && onTogglePin && (
                  <Button
                    type="button"
                    disabled={readOnly}
                    aria-label={`Pin ${entry.name || 'movement'} for follow-up`}
                    aria-pressed={isPinned}
                    title="Pin to re-measure at every visit"
                    onClick={() => onTogglePin(pinId, Boolean(entry.name.trim()))}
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
                  aria-label={`Remove ${entry.name || 'movement'}`}
                  onClick={() => removeEntry(entry)}
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-xs text-[var(--muted)] hover:text-[var(--rust)] disabled:opacity-40"
                >
                  ✕
                </Button>
              </div>
            );

            return (
              <div
                key={entry.id}
                data-testid={`rom-row-${entry.name || entry.id}`}
                className="py-2 first:pt-2.5 last:pb-0.5"
              >
                <div className="flex flex-col gap-1.5 tab:flex-row tab:items-start tab:gap-2.5">
                  {/* Line 1 on phone: full-width movement name + ☆ and ✕ at right; fixed column on >= 744px */}
                  <div className="flex items-center justify-between gap-2 tab:w-[116px] tab:shrink-0 tab:pt-1">
                    <div className="min-w-0 flex-1">
                      {entry.custom ? (
                        <div className="space-y-1">
                          <input
                            type="text"
                            disabled={readOnly}
                            aria-label="Custom movement name"
                            placeholder="Movement name…"
                            value={entry.name}
                            onChange={(e) => renameCustomEntry(entry, e.target.value)}
                            className={`${assessmentInputCls} !py-1 !text-xs`}
                          />
                          {!namePrefix && (
                            <select
                              disabled={readOnly}
                              aria-label="Custom movement region"
                              value={entry.entryRegion ?? ''}
                              onChange={(e) =>
                                changeCustomRegion(
                                  entry,
                                  isRegionKey(e.target.value) ? e.target.value : undefined,
                                )
                              }
                              className={`${assessmentSelectCls} w-full !px-1.5 !py-0.5 !text-[11px]`}
                            >
                              <option value="">Region…</option>
                              {REGION_OPTIONS.map((opt) => (
                                <option key={opt.key} value={opt.key}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      ) : (
                        <span className="block truncate text-xs font-semibold text-[var(--ink)]">
                          {entry.name}
                        </span>
                      )}
                    </div>
                    <div className="tab:hidden">{actionButtons}</div>
                  </div>

                  {/* Line 2: R and L side by side (two equal columns even on 390px phone!) */}
                  <div
                    className={`grid min-w-0 flex-1 gap-1.5 tab:gap-2 ${
                      entry.sides.length === 2 ? 'grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    {entry.sides.map((side) => {
                      const sideRow = findSideRow(entry.name, side);
                      const prevRomText = formatPreviousRom(findPreviousSideRow(entry.name, side));
                      const isFull = Boolean(sideRow?.full);
                      const isPainful = Boolean(sideRow?.painful);
                      const sideKey = `${entry.id}:${side}`;
                      const hasPassiveData = Boolean(
                        sideRow?.passive !== undefined || sideRow?.endFeel,
                      );
                      const isPassiveOpen = Boolean(passiveOpen[sideKey] || hasPassiveData);
                      const affected = isAffectedSide(complaintSide, side);
                      const sideLabel =
                        side === 'Value' ? entry.name || 'ROM' : `${entry.name || 'ROM'} ${side}`;

                      return (
                        <div
                          key={side}
                          data-side={side}
                          className={`min-w-0 rounded-md px-1.5 py-1.5 tab:px-2 ${
                            affected ? 'bg-[var(--teal-light)]/40' : 'bg-[var(--paper)]/75'
                          }`}
                        >
                          {/* Phone: value+▲▼ on line 1, Full/Passive/Pain on line 2; desktop wraps cleanly */}
                          <div className="flex flex-col gap-1 desktop:flex-row desktop:flex-wrap desktop:items-center desktop:gap-1.5">
                            <div className="flex items-center gap-1">
                              {side !== 'Value' && (
                                <span
                                  className={`inline-flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded text-[10px] font-bold ${
                                    affected
                                      ? 'bg-[var(--teal-mid)] text-white'
                                      : 'bg-[var(--surface)] text-[var(--muted)]'
                                  }`}
                                >
                                  {side}
                                </span>
                              )}

                              <DegreeBox
                                value={sideRow?.active}
                                disabled={readOnly || isFull}
                                placeholder={isFull ? 'WNL' : '—'}
                                ariaLabel={`${sideLabel} active degrees`}
                                onChange={(val) =>
                                  upsertSideRow(entry, side, (cur) => ({
                                    ...cur,
                                    active: val,
                                  }))
                                }
                              />
                              <span className="text-[11px] text-[var(--muted)]">°</span>
                            </div>

                            <div className="flex flex-wrap items-center gap-1">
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
                                      ...(nextFull ? { active: undefined, passive: undefined } : {}),
                                    };
                                  })
                                }
                                className={`rounded border px-1.5 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-50 ${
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
                                className={`rounded border px-1.5 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                                  isPassiveOpen
                                    ? 'border-[var(--teal)] bg-[var(--teal-mid)] text-white'
                                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
                                }`}
                              >
                                Passive
                              </Button>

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
                                className={`rounded-full border px-1.5 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                                  isPainful
                                    ? 'border-[var(--rust)] bg-[var(--rust-light)] text-[var(--rust)]'
                                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--rust)] hover:text-[var(--rust)]'
                                }`}
                              >
                                Pain
                              </Button>
                            </div>
                          </div>

                          {/* Faint read-only value from the latest earlier completed assessment */}
                          {prevRomText && (
                            <div
                              data-testid={`rom-last-${entry.name}-${side}`}
                              className="font-num mt-0.5 text-[10px] leading-tight text-[var(--muted)]/80 tabular-nums"
                            >
                              {prevRomText}
                            </div>
                          )}

                          {/* Passive° + End-feel opens directly below its own side (grows downwards only) */}
                          {isPassiveOpen && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1 border-t border-[var(--border)]/50 pt-1.5">
                              <span className="text-[10px] font-medium text-[var(--muted)]">
                                Pass.
                              </span>
                              <span className="inline-flex items-center gap-0.5">
                                <DegreeBox
                                  value={sideRow?.passive}
                                  disabled={readOnly || isFull}
                                  placeholder={isFull ? 'WNL' : '—'}
                                  ariaLabel={`${sideLabel} passive degrees`}
                                  onChange={(val) =>
                                    upsertSideRow(entry, side, (cur) => ({
                                      ...cur,
                                      passive: val,
                                    }))
                                  }
                                />
                                <span className="text-[11px] text-[var(--muted)]">°</span>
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
                                className={`${assessmentSelectCls} max-w-full min-w-0 !px-1.5 !py-0.5 !text-[11px]`}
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
                            <div className="mt-1.5">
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
                                className={`${assessmentInputCls} !px-2 !py-0.5 !text-[11px]`}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Tablet/desktop: fixed-width difference column (always rendered so row never jumps) + ☆ ✕ */}
                  <div className="hidden shrink-0 items-center gap-1 pt-0.5 tab:flex">
                    <div
                      data-testid={`rom-diff-${entry.name}`}
                      className={`font-num w-[88px] shrink-0 text-right text-[11px] leading-tight tabular-nums ${
                        diff?.flagged
                          ? 'font-semibold text-[var(--amber-strong)]'
                          : 'text-[var(--muted)]'
                      }`}
                    >
                      {diff ? (
                        <>
                          <div>{diff.text}</div>
                          {diff.sub && <div className="text-[10px] opacity-85">{diff.sub}</div>}
                        </>
                      ) : (
                        <span aria-hidden="true">&nbsp;</span>
                      )}
                    </div>
                    {actionButtons}
                  </div>
                </div>

                {/* Phone (< 744px): difference text sits directly under the two side columns */}
                {diff && (
                  <div
                    data-testid={`rom-diff-phone-${entry.name}`}
                    className={`font-num mt-1 flex items-center gap-1.5 text-[11px] leading-tight tabular-nums tab:hidden ${
                      diff.flagged
                        ? 'font-semibold text-[var(--amber-strong)]'
                        : 'text-[var(--muted)]'
                    }`}
                  >
                    <span>{diff.text}</span>
                    {diff.sub && <span className="text-[10px] opacity-85">· {diff.sub}</span>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
