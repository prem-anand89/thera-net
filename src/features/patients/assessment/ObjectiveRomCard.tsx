import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/Button';
import type { RomRowV14, Side } from '@/domain/assessment/payload';
import { romDifference } from '@/domain/assessment/symmetry';
import { assessmentInputCls, assessmentSelectCls, ChipButton } from './AssessmentControls';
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

function DegreeBox({
  value,
  disabled,
  placeholder,
  ariaLabel,
  onChange,
  onEnter,
  inputRef,
}: {
  value: number | undefined;
  disabled: boolean;
  placeholder: string;
  ariaLabel: string;
  onChange: (next: number | undefined) => void;
  onEnter?: () => void;
  inputRef?: (el: HTMLInputElement | null) => void;
}) {
  const implausible = !disabled && isImplausibleDeg(value);

  function step(delta: number) {
    if (disabled) return;
    const base = typeof value === 'number' && Number.isFinite(value) ? value : 0;
    onChange(Math.round(base + delta));
  }

  return (
    <span className="inline-flex items-stretch">
      <input
        ref={inputRef}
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
        onKeyDown={(e) => {
          if (e.key === 'Enter' && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
        className={`font-num w-[62px] rounded-l-md border bg-[var(--surface)] px-1.5 py-1 text-center text-xs tabular-nums text-[var(--ink)] focus:z-10 focus:border-[var(--teal)] focus:outline-none disabled:bg-[var(--paper)] disabled:text-[var(--muted)] ${
          implausible
            ? 'border-[var(--amber)] ring-1 ring-[var(--amber)]/40'
            : 'border-[var(--border)]'
        }`}
      />
      <span className="flex flex-col overflow-hidden rounded-r-md border border-l-0 border-[var(--border)] bg-[var(--paper)]">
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
 * Range of motion card: region-suggested chips + "+ Other" custom row, one line per movement
 * (R and L under their own side, or single Value for spine), ▲▼ steppers, Enter navigation,
 * Full/WNL, labelled Passive + end-feel per side, Pain pill + note, bilateral difference via
 * `romDifference`, and ⭐ pin support.
 */
export function ObjectiveRomCard({
  region,
  complaintSide,
  rows,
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
  onChangeRows: (next: RomRowV14[]) => void;
  pinnedIds?: readonly string[];
  onTogglePin?: (pinId: string, hasName: boolean) => void;
  readOnly: boolean;
  /** Optional prefix when rendered inside "+ Another region" (e.g. "Hip — "). */
  namePrefix?: string;
  heading?: string;
  allowPin?: boolean;
}) {
  const nextIdRef = useRef(1);
  const activeInputsRef = useRef<Map<string, HTMLInputElement>>(new Map());
  const [entries, setEntries] = useState<RomEntry[]>(() => {
    const seen = new Map<string, ('R' | 'L' | 'Value')[]>();
    for (const r of rows) {
      if (namePrefix && !r.movement.startsWith(namePrefix)) continue;
      if (!namePrefix && r.movement.includes(' — ')) continue;
      const display = namePrefix ? r.movement.slice(namePrefix.length) : r.movement;
      const cur = seen.get(display) ?? [];
      if (r.side && !cur.includes(r.side)) cur.push(r.side);
      seen.set(display, cur);
    }
    return [...seen.entries()].map(([name, seenSides]) => ({
      id: `rom-${nextIdRef.current++}`,
      name,
      sides: seenSides.includes('Value') ? (['Value'] as const) : (['R', 'L'] as const),
    }));
  });

  // Sync any externally loaded rows (e.g. from persisted note) into visible entries without dropping user rows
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
        const sameNameSides = rows
          .filter((x) => x.movement === r.movement)
          .map((x) => x.side ?? 'R');
        additions.push({
          id: `rom-${nextIdRef.current++}`,
          name: display,
          sides: sameNameSides.includes('Value') ? (['Value'] as const) : (['R', 'L'] as const),
        });
      }
      return additions.length ? [...prev, ...additions] : prev;
    });
  }, [rows, namePrefix]);

  // Track which side blocks have Passive / End-feel open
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

  function upsertSideRow(
    displayName: string,
    side: 'R' | 'L' | 'Value',
    updater: (cur: RomRowV14) => RomRowV14,
  ) {
    const movement = fullMovementName(displayName);
    if (!movement) return;
    const base: RomRowV14 = findSideRow(displayName, side) ?? {
      movement,
      side,
      unit: 'deg',
    };
    const updated = updater({ ...base });
    // Clean empty optional strings/flags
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
      // Keep R before L for consistent ordering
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
    setEntries((prev) => [
      ...prev,
      { id: `rom-${nextIdRef.current++}`, name, sides, custom },
    ]);
  }

  function removeEntry(entry: RomEntry) {
    setEntries((prev) => prev.filter((e) => e.id !== entry.id));
    const movement = fullMovementName(entry.name);
    if (movement) {
      onChangeRows(rows.filter((r) => r.movement !== movement));
    }
  }

  function renameCustomEntry(entry: RomEntry, nextName: string) {
    const oldMovement = fullMovementName(entry.name);
    const newMovement = fullMovementName(nextName);
    setEntries((prev) => prev.map((e) => (e.id === entry.id ? { ...e, name: nextName } : e)));
    if (oldMovement && oldMovement !== newMovement) {
      onChangeRows(
        rows
          .map((r) => (r.movement === oldMovement ? { ...r, movement: newMovement } : r))
          .filter((r) => Boolean(r.movement)),
      );
    }
  }

  function focusNextActive(entryIdx: number, sideIdx: number) {
    const entry = entries[entryIdx];
    if (!entry) return;
    if (sideIdx + 1 < entry.sides.length) {
      const nextKey = `${entry.id}:${entry.sides[sideIdx + 1]}`;
      activeInputsRef.current.get(nextKey)?.focus();
      return;
    }
    const nextEntry = entries[entryIdx + 1];
    if (nextEntry) {
      const nextKey = `${nextEntry.id}:${nextEntry.sides[0]}`;
      activeInputsRef.current.get(nextKey)?.focus();
    }
  }

  const hintText = region
    ? `suggested for ${region}${sidesForRegion(region)[0] !== 'Value' ? ' · R/L for comparison' : ''}`
    : 'select a region in Chief complaint to suggest movements';

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--paper)]/45 p-3.5">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
          {heading}
          <span className="ml-2 font-normal normal-case tracking-normal text-[var(--muted)]/80">
            {hintText}
          </span>
        </h3>
      </div>

      {/* Suggestion chips + "+ Other" */}
      <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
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

      {/* Active movement rows */}
      {entries.length > 0 && (
        <div className="space-y-2">
          {entries.map((entry, entryIdx) => {
            const movement = fullMovementName(entry.name);
            const movementRows = movement ? rows.filter((r) => r.movement === movement) : [];
            const diff = entry.sides.length === 2 ? romDifference(movementRows) : null;
            const pinId = makePinId('rom', region, entry.name);
            const isPinned = Boolean(pinnedIds?.includes(pinId));

            return (
              <div
                key={entry.id}
                data-testid={`rom-row-${entry.name || entry.id}`}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5"
              >
                <div className="flex flex-wrap items-start gap-2.5">
                  {/* Movement label */}
                  <div className="min-w-[115px] pt-1">
                    {entry.custom ? (
                      <input
                        type="text"
                        disabled={readOnly}
                        aria-label="Custom movement name"
                        placeholder="Movement name…"
                        value={entry.name}
                        onChange={(e) => renameCustomEntry(entry, e.target.value)}
                        className={`${assessmentInputCls} !py-1 !text-xs`}
                      />
                    ) : (
                      <span className="text-xs font-semibold text-[var(--ink)]">{entry.name}</span>
                    )}
                  </div>

                  {/* Side columns (R & L side-by-side on wide screens, stacked on narrow) */}
                  <div
                    className={`grid min-w-0 flex-1 gap-2 ${
                      entry.sides.length === 2 ? 'grid-cols-1 tab:grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    {entry.sides.map((side, sideIdx) => {
                      const sideRow = findSideRow(entry.name, side);
                      const isFull = Boolean(sideRow?.full);
                      const isPainful = Boolean(sideRow?.painful);
                      const sideKey = `${entry.id}:${side}`;
                      const hasPassiveData = Boolean(
                        sideRow?.passive !== undefined || sideRow?.endFeel,
                      );
                      const isPassiveOpen = Boolean(passiveOpen[sideKey] || hasPassiveData);
                      const affected = isAffectedSide(complaintSide, side);
                      const sideLabel = side === 'Value' ? entry.name || 'ROM' : `${entry.name || 'ROM'} ${side}`;

                      return (
                        <div
                          key={side}
                          data-side={side}
                          className={`rounded-lg border px-2 py-1.5 ${
                            affected
                              ? 'border-[var(--teal)]/35 bg-[var(--teal-light)]/25'
                              : 'border-[var(--border)]/70 bg-[var(--paper)]/40'
                          }`}
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            {side !== 'Value' && (
                              <span
                                className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px] font-bold ${
                                  affected
                                    ? 'bg-[var(--teal)] text-white'
                                    : 'bg-[var(--paper)] text-[var(--muted)]'
                                }`}
                              >
                                {side}
                              </span>
                            )}

                            <span className="inline-flex items-center gap-1">
                              <DegreeBox
                                value={sideRow?.active}
                                disabled={readOnly || isFull}
                                placeholder={isFull ? 'WNL' : '—'}
                                ariaLabel={`${sideLabel} active degrees`}
                                inputRef={(el) => {
                                  if (el) activeInputsRef.current.set(sideKey, el);
                                  else activeInputsRef.current.delete(sideKey);
                                }}
                                onEnter={() => focusNextActive(entryIdx, sideIdx)}
                                onChange={(val) =>
                                  upsertSideRow(entry.name, side, (cur) => ({
                                    ...cur,
                                    active: val,
                                  }))
                                }
                              />
                              <span className="text-[11px] text-[var(--muted)]">°</span>
                            </span>

                            <Button
                              type="button"
                              disabled={readOnly}
                              aria-pressed={isFull}
                              aria-label={`${sideLabel} Full`}
                              onClick={() =>
                                upsertSideRow(entry.name, side, (cur) => {
                                  const nextFull = !cur.full;
                                  return {
                                    ...cur,
                                    full: nextFull,
                                    ...(nextFull ? { active: undefined, passive: undefined } : {}),
                                  };
                                })
                              }
                              className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                                isFull
                                  ? 'border-[var(--teal)] bg-[var(--teal)] font-semibold text-white'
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
                              className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                                isPassiveOpen
                                  ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
                                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
                              }`}
                            >
                              {isPassiveOpen ? '− Passive' : 'Passive'}
                            </Button>

                            <Button
                              type="button"
                              disabled={readOnly}
                              aria-pressed={isPainful}
                              aria-label={`${sideLabel} Pain`}
                              onClick={() =>
                                upsertSideRow(entry.name, side, (cur) => ({
                                  ...cur,
                                  painful: !cur.painful,
                                  painNote: !cur.painful ? cur.painNote : undefined,
                                }))
                              }
                              className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                                isPainful
                                  ? 'border-[var(--rust)] bg-[var(--rust)] font-semibold text-white'
                                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--rust)] hover:text-[var(--rust)]'
                              }`}
                            >
                              Pain
                            </Button>
                          </div>

                          {/* Passive° + End-feel directly under its own side */}
                          {isPassiveOpen && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 border-t border-[var(--border)]/60 pt-1.5">
                              <span className="text-[11px] font-medium text-[var(--muted)]">
                                Passive
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <DegreeBox
                                  value={sideRow?.passive}
                                  disabled={readOnly || isFull}
                                  placeholder={isFull ? 'WNL' : '—'}
                                  ariaLabel={`${sideLabel} passive degrees`}
                                  onChange={(val) =>
                                    upsertSideRow(entry.name, side, (cur) => ({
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
                                  upsertSideRow(entry.name, side, (cur) => ({
                                    ...cur,
                                    endFeel: e.target.value || undefined,
                                  }))
                                }
                                className={`${assessmentSelectCls} !py-1 !text-xs`}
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

                          {/* Optional pain note under its own side */}
                          {isPainful && (
                            <div className="mt-1.5">
                              <input
                                type="text"
                                disabled={readOnly}
                                aria-label={`${sideLabel} pain note`}
                                placeholder="e.g. painful arc 60–120°"
                                value={sideRow?.painNote ?? ''}
                                onChange={(e) =>
                                  upsertSideRow(entry.name, side, (cur) => ({
                                    ...cur,
                                    painNote: e.target.value,
                                  }))
                                }
                                className={`${assessmentInputCls} !py-1 !text-xs`}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Difference readout + Pin + Remove */}
                  <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
                    {diff && (
                      <div
                        data-testid={`rom-diff-${entry.name}`}
                        className={`font-num min-w-[78px] text-right text-[11px] leading-tight tabular-nums ${
                          diff.flagged ? 'font-semibold text-[var(--amber-strong)]' : 'text-[var(--muted)]'
                        }`}
                      >
                        <div>{diff.text}</div>
                        {diff.sub && <div className="text-[10px] opacity-85">{diff.sub}</div>}
                      </div>
                    )}

                    {allowPin && onTogglePin && (
                      <Button
                        type="button"
                        disabled={readOnly}
                        aria-label={`Pin ${entry.name || 'movement'} for follow-up`}
                        aria-pressed={isPinned}
                        title="Pin to re-measure at every visit"
                        onClick={() => onTogglePin(pinId, Boolean(entry.name.trim()))}
                        className={`rounded-md px-1.5 py-1 text-sm leading-none transition-colors disabled:opacity-40 ${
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
                      className="rounded-md px-1.5 py-1 text-xs text-[var(--muted)] hover:text-[var(--rust)] disabled:opacity-40"
                    >
                      ✕
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
