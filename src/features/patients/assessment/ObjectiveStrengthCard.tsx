import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/Button';
import type { MmtGrade, Side, StrengthRowV14 } from '@/domain/assessment/payload';
import { peakOf, strengthLsi, trialMean } from '@/domain/assessment/symmetry';
import { assessmentInputCls, assessmentSelectCls, ChipButton } from './AssessmentControls';
import {
  isImplausibleForce,
  makePinId,
  MMT_BY_REGION,
  sidesForRegion,
} from './objectiveCatalogs';

interface StrengthEntry {
  id: string;
  name: string;
  sides: readonly ('R' | 'L' | 'Value')[];
  custom?: boolean;
  /** True for Grip strength: always dynamometer-only in kg, no make/break. */
  fixedHhd?: boolean;
}

interface RowMeasureConfig {
  showMmt: boolean;
  showHhd: boolean;
  unit: 'N' | 'kg' | 'lb';
  overridden?: boolean;
}

const MRC_NUMBERS = ['0', '1', '2', '3', '4', '5'] as const;
const MODIFIABLE_MRC = new Set(['2', '3', '4']);

function parseGrade(grade?: MmtGrade): { num: string; mod: '' | '-' | '+' } {
  if (!grade) return { num: '', mod: '' };
  const m = /^([0-5])([+-]?)$/.exec(grade);
  if (!m) return { num: '', mod: '' };
  return { num: m[1], mod: (m[2] as '' | '-' | '+') || '' };
}

function gradeNumericValue(grade?: MmtGrade): number | null {
  const { num, mod } = parseGrade(grade);
  if (!num) return null;
  return Number(num) + (mod === '+' ? 0.33 : mod === '-' ? -0.33 : 0);
}

function strengthRowHasValue(row: StrengthRowV14): boolean {
  const hasGrade = !row.gradeHidden && Boolean(row.grade);
  const hasPeak = typeof row.peak === 'number' && Number.isFinite(row.peak) && row.peak > 0;
  const hasTrials = Boolean(row.trials?.some((n) => typeof n === 'number' && Number.isFinite(n) && n > 0));
  return Boolean(hasGrade || hasPeak || hasTrials || row.painful);
}

function isAffectedSide(complaintSide: Side | undefined, side: 'R' | 'L' | 'Value'): boolean {
  if (side === 'Value') return false;
  return (
    (complaintSide === 'Right' && side === 'R') ||
    (complaintSide === 'Left' && side === 'L') ||
    complaintSide === 'Bilateral'
  );
}

/**
 * Strength / MMT card:
 * - Measure strip (Manual grade / Dynamometer, either or both; unit N/kg/lb; Make/Break)
 * - Region-suggested muscle chips + "+ Other"
 * - Grip rows open dynamometer-only in kg
 * - Per-row 0–5 MRC with −/+ (disabled on 0, 1, 5), dynamometer Peak + boxed Mean,
 *   `⋯` detail with 3 trials per side + Make/Break + Position + per-row measure override,
 *   "Pain" pill, LSI/symmetry readout via `strengthLsi`, quiet outline on implausible force, ⭐ pin.
 */
export function ObjectiveStrengthCard({
  region,
  complaintSide,
  rows,
  onChangeRows,
  pinnedIds,
  onTogglePin,
  readOnly,
  namePrefix = '',
  heading = 'Strength / MMT',
  allowPin = true,
}: {
  region: string;
  complaintSide?: Side;
  rows: readonly StrengthRowV14[];
  onChangeRows: (next: StrengthRowV14[]) => void;
  pinnedIds?: readonly string[];
  onTogglePin?: (pinId: string, hasName: boolean) => void;
  readOnly: boolean;
  namePrefix?: string;
  heading?: string;
  allowPin?: boolean;
}) {
  const nextIdRef = useRef(1);

  // Measure strip defaults
  const [stripMmt, setStripMmt] = useState(true);
  const [stripHhd, setStripHhd] = useState(false);
  const [stripUnit, setStripUnit] = useState<'N' | 'kg' | 'lb'>('N');
  const [stripMethod, setStripMethod] = useState<'make' | 'break' | undefined>(undefined);

  // Per-row measure configs, meta (method/position before values exist), & open detail state
  const [rowConfigs, setRowConfigs] = useState<Record<string, RowMeasureConfig>>({});
  const [rowMeta, setRowMeta] = useState<
    Record<string, { method?: 'make' | 'break'; position?: string }>
  >({});
  const [detailOpen, setDetailOpen] = useState<Record<string, boolean>>({});
  // Local trial box strings (3 slots per side) so user can type/edit/clear smoothly
  const [trialDrafts, setTrialDrafts] = useState<Record<string, [string, string, string]>>({});
  // Track raw typed peak string so implausible <= 0 values can still show the quiet warning outline
  const [peakRaw, setPeakRaw] = useState<Record<string, string>>({});

  const [entries, setEntries] = useState<StrengthEntry[]>(() => {
    const seen = new Map<string, ('R' | 'L' | 'Value')[]>();
    for (const r of rows) {
      if (namePrefix && !r.muscle.startsWith(namePrefix)) continue;
      if (!namePrefix && r.muscle.includes(' — ')) continue;
      const display = namePrefix ? r.muscle.slice(namePrefix.length) : r.muscle;
      const cur = seen.get(display) ?? [];
      if (r.side && !cur.includes(r.side)) cur.push(r.side);
      seen.set(display, cur);
    }
    return [...seen.entries()].map(([name, seenSides]) => ({
      id: `mmt-${nextIdRef.current++}`,
      name,
      sides: seenSides.includes('Value') ? (['Value'] as const) : (['R', 'L'] as const),
      fixedHhd: /grip/i.test(name),
    }));
  });

  // Sync externally loaded rows into visible entries + infer their measure config
  useEffect(() => {
    setEntries((prev) => {
      const existing = new Set(prev.map((e) => e.name));
      const additions: StrengthEntry[] = [];
      for (const r of rows) {
        if (namePrefix && !r.muscle.startsWith(namePrefix)) continue;
        if (!namePrefix && r.muscle.includes(' — ')) continue;
        const display = namePrefix ? r.muscle.slice(namePrefix.length) : r.muscle;
        if (!display || existing.has(display)) continue;
        existing.add(display);
        const sameSides = rows
          .filter((x) => x.muscle === r.muscle)
          .map((x) => x.side ?? 'R');
        additions.push({
          id: `mmt-${nextIdRef.current++}`,
          name: display,
          sides: sameSides.includes('Value') ? (['Value'] as const) : (['R', 'L'] as const),
          fixedHhd: /grip/i.test(display),
        });
      }
      return additions.length ? [...prev, ...additions] : prev;
    });
  }, [rows, namePrefix]);

  function fullMuscleName(displayName: string): string {
    const trimmed = displayName.trim();
    return namePrefix && trimmed ? `${namePrefix}${trimmed}` : trimmed;
  }

  function rowsForEntry(displayName: string): StrengthRowV14[] {
    const muscle = fullMuscleName(displayName);
    if (!muscle) return [];
    return rows.filter((r) => r.muscle === muscle);
  }

  function getRowConfig(entry: StrengthEntry): RowMeasureConfig {
    if (entry.fixedHhd) {
      return { showMmt: false, showHhd: true, unit: 'kg', overridden: true };
    }
    const saved = rowConfigs[entry.id];
    if (saved) return saved;
    const existing = rowsForEntry(entry.name);
    if (existing.length > 0) {
      const hasHhd = existing.some(
        (r) => r.peak !== undefined || (r.trials && r.trials.length > 0) || Boolean(r.gradeHidden),
      );
      const hiddenMmt = existing.some((r) => r.gradeHidden);
      const unit = existing.find((r) => r.unit)?.unit ?? stripUnit;
      return { showMmt: !hiddenMmt, showHhd: hasHhd || stripHhd, unit };
    }
    return { showMmt: stripMmt, showHhd: stripHhd, unit: stripUnit };
  }

  function toggleStrip(kind: 'mmt' | 'hhd') {
    const nextMmt = kind === 'mmt' ? !stripMmt : stripMmt;
    const nextHhd = kind === 'hhd' ? !stripHhd : stripHhd;
    if (!nextMmt && !nextHhd) return; // one of the two always stays on
    setStripMmt(nextMmt);
    setStripHhd(nextHhd);
    // Apply to existing non-overridden non-grip rows
    setRowConfigs((prev) => {
      const next = { ...prev };
      for (const e of entries) {
        if (e.fixedHhd) continue;
        if (next[e.id]?.overridden) continue;
        next[e.id] = { showMmt: nextMmt, showHhd: nextHhd, unit: stripUnit };
      }
      return next;
    });
    // Update gradeHidden on existing non-overridden payload rows
    const nonOverriddenMuscles = new Set(
      entries
        .filter((e) => !e.fixedHhd && !rowConfigs[e.id]?.overridden)
        .map((e) => fullMuscleName(e.name)),
    );
    if (nonOverriddenMuscles.size > 0 && rows.length > 0) {
      onChangeRows(
        rows.map((r) => {
          if (!nonOverriddenMuscles.has(r.muscle)) return r;
          const copy = { ...r };
          if (!nextMmt) copy.gradeHidden = true;
          else delete copy.gradeHidden;
          return copy;
        }),
      );
    }
  }

  function changeStripUnit(nextUnit: 'N' | 'kg' | 'lb') {
    setStripUnit(nextUnit);
    setRowConfigs((prev) => {
      const next = { ...prev };
      for (const e of entries) {
        if (e.fixedHhd || next[e.id]?.overridden) continue;
        const cur = next[e.id] ?? { showMmt: stripMmt, showHhd: stripHhd, unit: nextUnit };
        next[e.id] = { ...cur, unit: nextUnit };
      }
      return next;
    });
    const nonOverridden = new Set(
      entries
        .filter((e) => !e.fixedHhd && !rowConfigs[e.id]?.overridden)
        .map((e) => fullMuscleName(e.name)),
    );
    if (nonOverridden.size > 0 && rows.length > 0) {
      onChangeRows(
        rows.map((r) => (nonOverridden.has(r.muscle) && r.unit ? { ...r, unit: nextUnit } : r)),
      );
    }
  }

  function changeStripMethod(nextMethod: 'make' | 'break' | undefined) {
    setStripMethod(nextMethod);
    const nonOverridden = new Set(
      entries
        .filter((e) => !e.fixedHhd && !rowConfigs[e.id]?.overridden)
        .map((e) => fullMuscleName(e.name)),
    );
    if (nonOverridden.size > 0 && rows.length > 0) {
      onChangeRows(
        rows.map((r) => {
          if (!nonOverridden.has(r.muscle)) return r;
          const copy = { ...r };
          if (nextMethod) copy.method = nextMethod;
          else delete copy.method;
          return copy;
        }),
      );
    }
  }

  function findSideRow(displayName: string, side: 'R' | 'L' | 'Value'): StrengthRowV14 | undefined {
    const muscle = fullMuscleName(displayName);
    return rows.find((r) => r.muscle === muscle && (r.side ?? 'Value') === side);
  }

  function upsertSideRow(
    entry: StrengthEntry,
    side: 'R' | 'L' | 'Value',
    updater: (cur: StrengthRowV14) => StrengthRowV14,
  ) {
    const muscle = fullMuscleName(entry.name);
    if (!muscle) return;
    const cfg = getRowConfig(entry);
    const siblings = rowsForEntry(entry.name);
    const meta = rowMeta[entry.id];
    const sharedMethod = entry.fixedHhd
      ? undefined
      : (meta?.method ?? siblings.find((r) => r.method)?.method ?? (cfg.showHhd ? stripMethod : undefined));
    const sharedPosition = meta?.position ?? siblings.find((r) => r.position)?.position;

    const base: StrengthRowV14 = findSideRow(entry.name, side) ?? {
      muscle,
      side,
      ...(cfg.showHhd ? { unit: cfg.unit } : {}),
      ...(!cfg.showMmt ? { gradeHidden: true } : {}),
      ...(sharedMethod ? { method: sharedMethod } : {}),
      ...(sharedPosition ? { position: sharedPosition } : {}),
    };
    const updated = updater({ ...base });

    if (!updated.grade) delete updated.grade;
    if (!updated.gradeHidden) delete updated.gradeHidden;
    if (updated.peak === undefined || !Number.isFinite(updated.peak) || updated.peak <= 0) {
      delete updated.peak;
    }
    if (!updated.trials?.length) delete updated.trials;
    if (!updated.painful) delete updated.painful;
    if (!updated.method) delete updated.method;
    if (!updated.position?.trim()) delete updated.position;
    if (updated.peak === undefined && !updated.trials?.length) {
      delete updated.unit;
    } else if (!updated.unit) {
      updated.unit = cfg.unit;
    }

    const idx = rows.findIndex((r) => r.muscle === muscle && (r.side ?? 'Value') === side);
    if (strengthRowHasValue(updated)) {
      if (idx >= 0) {
        const next = [...rows];
        next[idx] = updated;
        onChangeRows(next);
      } else {
        onChangeRows([...rows, updated]);
      }
    } else if (idx >= 0) {
      onChangeRows(rows.filter((_, i) => i !== idx));
    }
  }

  function updateMuscleShared(
    entry: StrengthEntry,
    patch: Partial<Pick<StrengthRowV14, 'unit' | 'method' | 'position' | 'gradeHidden'>>,
  ) {
    if ('method' in patch || 'position' in patch) {
      setRowMeta((prev) => ({
        ...prev,
        [entry.id]: {
          ...prev[entry.id],
          ...('method' in patch ? { method: patch.method } : {}),
          ...('position' in patch ? { position: patch.position } : {}),
        },
      }));
    }
    const muscle = fullMuscleName(entry.name);
    if (!muscle) return;
    onChangeRows(
      rows.map((r) => {
        if (r.muscle !== muscle) return r;
        const copy = { ...r, ...patch };
        if (!copy.method) delete copy.method;
        if (!copy.position?.trim()) delete copy.position;
        if (!copy.gradeHidden) delete copy.gradeHidden;
        return copy;
      }),
    );
  }

  function addMuscle(name: string, custom = false) {
    if (!custom && entries.some((e) => e.name === name)) return;
    const isGrip = /grip/i.test(name);
    const id = `mmt-${nextIdRef.current++}`;
    setEntries((prev) => [
      ...prev,
      { id, name, sides: sidesForRegion(region), custom, fixedHhd: isGrip },
    ]);
    if (isGrip) {
      setRowConfigs((prev) => ({
        ...prev,
        [id]: { showMmt: false, showHhd: true, unit: 'kg', overridden: true },
      }));
    } else {
      setRowConfigs((prev) => ({
        ...prev,
        [id]: { showMmt: stripMmt, showHhd: stripHhd, unit: stripUnit },
      }));
    }
  }

  function removeEntry(entry: StrengthEntry) {
    setEntries((prev) => prev.filter((e) => e.id !== entry.id));
    const muscle = fullMuscleName(entry.name);
    if (muscle) {
      onChangeRows(rows.filter((r) => r.muscle !== muscle));
    }
  }

  function renameCustomEntry(entry: StrengthEntry, nextName: string) {
    const oldMuscle = fullMuscleName(entry.name);
    const newMuscle = fullMuscleName(nextName);
    const isGrip = /grip/i.test(nextName);
    setEntries((prev) =>
      prev.map((e) => (e.id === entry.id ? { ...e, name: nextName, fixedHhd: isGrip } : e)),
    );
    if (oldMuscle && oldMuscle !== newMuscle) {
      onChangeRows(
        rows
          .map((r) => (r.muscle === oldMuscle ? { ...r, muscle: newMuscle } : r))
          .filter((r) => Boolean(r.muscle)),
      );
    }
  }

  function getTrialSlotStrings(
    entry: StrengthEntry,
    side: 'R' | 'L' | 'Value',
  ): [string, string, string] {
    const key = `${entry.id}:${side}`;
    if (trialDrafts[key]) return trialDrafts[key];
    const existing = findSideRow(entry.name, side)?.trials ?? [];
    return [
      existing[0] !== undefined ? String(existing[0]) : '',
      existing[1] !== undefined ? String(existing[1]) : '',
      existing[2] !== undefined ? String(existing[2]) : '',
    ];
  }

  function handleTrialChange(
    entry: StrengthEntry,
    side: 'R' | 'L' | 'Value',
    slotIdx: 0 | 1 | 2,
    raw: string,
  ) {
    const key = `${entry.id}:${side}`;
    const cur = getTrialSlotStrings(entry, side);
    const nextSlots: [string, string, string] = [...cur] as [string, string, string];
    nextSlots[slotIdx] = raw;
    setTrialDrafts((prev) => ({ ...prev, [key]: nextSlots }));

    const nums = nextSlots
      .map((s) => (s.trim() === '' ? NaN : Number(s)))
      .filter((n) => Number.isFinite(n) && n > 0);

    const cfg = getRowConfig(entry);
    upsertSideRow(entry, side, (row) => {
      if (nums.length > 0) {
        return {
          ...row,
          trials: nums,
          peak: peakOf(nums) ?? undefined,
          unit: cfg.unit,
          ...(!cfg.showMmt ? { gradeHidden: true } : {}),
        };
      }
      const copy = { ...row };
      delete copy.trials;
      delete copy.peak;
      return copy;
    });
  }

  const suggestions = region ? (MMT_BY_REGION[region] ?? []) : [];
  const activeEntryNames = new Set(entries.map((e) => e.name));

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--paper)]/45 p-3.5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
          {heading}
          <span className="ml-2 font-normal normal-case tracking-normal text-[var(--muted)]/80">
            standard 0–5 grading or dynamometer
          </span>
        </h3>

        {/* Measure strip */}
        <div
          role="group"
          aria-label="Strength measure strip"
          className="flex flex-wrap items-center gap-1.5"
        >
          <span className="text-[11px] font-semibold text-[var(--muted)]">Measure:</span>
          <div className="inline-flex overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
            <Button
              type="button"
              disabled={readOnly}
              aria-pressed={stripMmt}
              onClick={() => toggleStrip('mmt')}
              className={`px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                stripMmt
                  ? 'bg-[var(--teal)] font-semibold text-white'
                  : 'text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]'
              }`}
            >
              Manual grade
            </Button>
            <Button
              type="button"
              disabled={readOnly}
              aria-pressed={stripHhd}
              onClick={() => toggleStrip('hhd')}
              className={`border-l border-[var(--border)] px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                stripHhd
                  ? 'bg-[var(--teal)] font-semibold text-white'
                  : 'text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]'
              }`}
            >
              Dynamometer
            </Button>
          </div>

          {stripHhd && (
            <>
              <div
                role="group"
                aria-label="Dynamometer unit"
                className="inline-flex overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]"
              >
                {(['N', 'kg', 'lb'] as const).map((u, idx) => (
                  <Button
                    key={u}
                    type="button"
                    disabled={readOnly}
                    aria-pressed={stripUnit === u}
                    onClick={() => changeStripUnit(u)}
                    className={`px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                      idx > 0 ? 'border-l border-[var(--border)]' : ''
                    } ${
                      stripUnit === u
                        ? 'bg-[var(--teal)] font-semibold text-white'
                        : 'text-[var(--muted)] hover:bg-[var(--paper)]'
                    }`}
                  >
                    {u}
                  </Button>
                ))}
              </div>

              <div
                role="group"
                aria-label="Dynamometer test method"
                className="inline-flex overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]"
              >
                {(['make', 'break'] as const).map((m, idx) => (
                  <Button
                    key={m}
                    type="button"
                    disabled={readOnly}
                    aria-pressed={stripMethod === m}
                    onClick={() => changeStripMethod(stripMethod === m ? undefined : m)}
                    className={`px-2 py-1 text-[11px] font-medium capitalize transition-colors disabled:opacity-50 ${
                      idx > 0 ? 'border-l border-[var(--border)]' : ''
                    } ${
                      stripMethod === m
                        ? 'bg-[var(--teal)] font-semibold text-white'
                        : 'text-[var(--muted)] hover:bg-[var(--paper)]'
                    }`}
                  >
                    {m === 'make' ? 'Make' : 'Break'}
                  </Button>
                ))}
              </div>
            </>
          )}
        </div>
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
              onClick={() => addMuscle(name)}
            >
              {added ? `✓ ${name}` : `+ ${name}`}
            </ChipButton>
          );
        })}
        <Button
          type="button"
          disabled={readOnly}
          onClick={() => addMuscle('', true)}
          className="inline-flex min-h-7 items-center rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--teal)] disabled:opacity-50"
        >
          + Other
        </Button>
      </div>

      {/* Muscle rows */}
      {entries.length > 0 && (
        <div className="space-y-2">
          {entries.map((entry) => {
            const cfg = getRowConfig(entry);
            const entryRows = rowsForEntry(entry.name);
            const meta = rowMeta[entry.id];
            const rowMethod = meta && 'method' in meta ? meta.method : entryRows.find((r) => r.method)?.method;
            const rowPosition =
              meta && 'position' in meta
                ? (meta.position ?? '')
                : (entryRows.find((r) => r.position)?.position ?? '');
            const hasMoreData = Boolean(
              rowPosition ||
                (rowMethod && rowMethod !== stripMethod) ||
                entryRows.some((r) => r.trials && r.trials.length > 0),
            );
            const isDetailOpen =
              detailOpen[entry.id] !== undefined ? detailOpen[entry.id] : cfg.showHhd && hasMoreData;

            // Difference / LSI summary
            const diffParts: string[] = [];
            let diffFlagged = false;
            if (entry.sides.length === 2) {
              if (cfg.showMmt) {
                const rVal = gradeNumericValue(findSideRow(entry.name, 'R')?.grade);
                const lVal = gradeNumericValue(findSideRow(entry.name, 'L')?.grade);
                if (rVal !== null && lVal !== null) {
                  const gap = Math.abs(rVal - lVal);
                  diffParts.push(gap < 0.01 ? 'equal' : rVal < lVal ? 'R weaker' : 'L weaker');
                  if (gap >= 1) diffFlagged = true;
                }
              }
              if (cfg.showHhd) {
                const lsi = strengthLsi(entryRows, complaintSide);
                if (lsi) {
                  diffParts.push(`${lsi.label} ${lsi.pct}%`);
                  if (lsi.flagged) diffFlagged = true;
                }
              }
            }

            const pinId = makePinId('mmt', region, entry.name);
            const isPinned = Boolean(pinnedIds?.includes(pinId));

            return (
              <div
                key={entry.id}
                data-testid={`strength-row-${entry.name || entry.id}`}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5"
              >
                <div className="flex flex-wrap items-start gap-2.5">
                  {/* Muscle label */}
                  <div className="min-w-[115px] pt-1">
                    {entry.custom ? (
                      <input
                        type="text"
                        disabled={readOnly}
                        aria-label="Custom muscle group name"
                        placeholder="Muscle group…"
                        value={entry.name}
                        onChange={(e) => renameCustomEntry(entry, e.target.value)}
                        className={`${assessmentInputCls} !py-1 !text-xs`}
                      />
                    ) : (
                      <span className="text-xs font-semibold text-[var(--ink)]">{entry.name}</span>
                    )}
                  </div>

                  {/* R / L or Value controls */}
                  <div
                    className={`grid min-w-0 flex-1 gap-2 ${
                      entry.sides.length === 2 ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    {entry.sides.map((side) => {
                      const sideRow = findSideRow(entry.name, side);
                      const { num, mod } = parseGrade(sideRow?.grade);
                      const modDisabled = !num || !MODIFIABLE_MRC.has(num);
                      const affected = isAffectedSide(complaintSide, side);
                      const sideLabel =
                        side === 'Value' ? entry.name || 'Strength' : `${entry.name || 'Strength'} ${side}`;
                      const sideKey = `${entry.id}:${side}`;
                      const hasTrials = Boolean(sideRow?.trials && sideRow.trials.length > 0);
                      const derivedPeak = peakOf(sideRow?.trials, sideRow?.peak);
                      const mean = trialMean(sideRow?.trials);

                      const displayPeak =
                        hasTrials && derivedPeak !== null
                          ? String(derivedPeak)
                          : peakRaw[sideKey] !== undefined
                            ? peakRaw[sideKey]
                            : sideRow?.peak !== undefined
                              ? String(sideRow.peak)
                              : '';
                      const parsedPeakNum = displayPeak.trim() === '' ? undefined : Number(displayPeak);
                      const peakImplausible =
                        parsedPeakNum !== undefined && isImplausibleForce(parsedPeakNum, cfg.unit);

                      return (
                        <div
                          key={side}
                          data-side={side}
                          className={`space-y-1.5 rounded-lg border px-2 py-1.5 ${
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

                            {/* Manual grade (0–5 + −/+) */}
                            {cfg.showMmt && (
                              <div
                                role="group"
                                aria-label={`${sideLabel} manual grade`}
                                className="flex flex-wrap items-center gap-1"
                              >
                                <div className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]">
                                  {MRC_NUMBERS.map((n, idx) => (
                                    <Button
                                      key={n}
                                      type="button"
                                      disabled={readOnly}
                                      aria-pressed={num === n}
                                      onClick={() =>
                                        upsertSideRow(entry, side, (cur) => {
                                          if (num === n) {
                                            return { ...cur, grade: undefined };
                                          }
                                          const keepMod = MODIFIABLE_MRC.has(n) ? mod : '';
                                          return {
                                            ...cur,
                                            grade: `${n}${keepMod}` as MmtGrade,
                                            gradeHidden: undefined,
                                          };
                                        })
                                      }
                                      className={`font-num h-7 w-6 text-xs font-semibold tabular-nums transition-colors disabled:opacity-50 ${
                                        idx > 0 ? 'border-l border-[var(--border)]' : ''
                                      } ${
                                        num === n
                                          ? 'bg-[var(--teal)] text-white'
                                          : 'text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]'
                                      }`}
                                    >
                                      {n}
                                    </Button>
                                  ))}
                                </div>

                                <div className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]">
                                  {(
                                    [
                                      ['-', '−'],
                                      ['+', '+'],
                                    ] as const
                                  ).map(([val, glyph], idx) => (
                                    <Button
                                      key={val}
                                      type="button"
                                      disabled={readOnly || modDisabled}
                                      aria-pressed={mod === val}
                                      aria-label={`${sideLabel} grade modifier ${val}`}
                                      onClick={() =>
                                        upsertSideRow(entry, side, (cur) => {
                                          if (!num || !MODIFIABLE_MRC.has(num)) return cur;
                                          const nextMod = mod === val ? '' : val;
                                          return {
                                            ...cur,
                                            grade: `${num}${nextMod}` as MmtGrade,
                                          };
                                        })
                                      }
                                      className={`h-7 w-6 text-xs font-semibold transition-colors disabled:opacity-35 ${
                                        idx > 0 ? 'border-l border-[var(--border)]' : ''
                                      } ${
                                        mod === val
                                          ? 'bg-[var(--teal)] text-white'
                                          : 'text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]'
                                      }`}
                                    >
                                      {glyph}
                                    </Button>
                                  ))}
                                </div>

                                <span
                                  className={`font-num min-w-[30px] text-xs tabular-nums ${
                                    sideRow?.grade
                                      ? 'font-semibold text-[var(--ink)]'
                                      : 'text-[var(--muted)]'
                                  }`}
                                >
                                  {sideRow?.grade ? `${sideRow.grade}/5` : '—'}
                                </span>
                              </div>
                            )}

                            {/* Pain pill — always labelled "Pain" */}
                            <Button
                              type="button"
                              disabled={readOnly}
                              aria-pressed={Boolean(sideRow?.painful)}
                              aria-label={`${sideLabel} Pain`}
                              onClick={() =>
                                upsertSideRow(entry, side, (cur) => ({
                                  ...cur,
                                  painful: !cur.painful,
                                }))
                              }
                              className={`ml-auto rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                                sideRow?.painful
                                  ? 'border-[var(--rust)] bg-[var(--rust)] font-semibold text-white'
                                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--rust)] hover:text-[var(--rust)]'
                              }`}
                            >
                              Pain
                            </Button>
                          </div>

                          {/* Dynamometer Peak + boxed Mean */}
                          {cfg.showHhd && (
                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              <span className="text-[11px] font-medium text-[var(--muted)]">
                                Peak
                              </span>
                              <input
                                type="number"
                                step="0.1"
                                inputMode="decimal"
                                disabled={readOnly}
                                readOnly={hasTrials}
                                aria-label={`${sideLabel} peak force`}
                                data-implausible={peakImplausible ? 'true' : undefined}
                                title={
                                  hasTrials
                                    ? 'Best of the trials'
                                    : peakImplausible
                                      ? `Check force value (${cfg.unit})`
                                      : undefined
                                }
                                placeholder="—"
                                value={displayPeak}
                                onChange={(e) => {
                                  if (hasTrials) return;
                                  const raw = e.target.value;
                                  setPeakRaw((prev) => ({ ...prev, [sideKey]: raw }));
                                  const n = raw.trim() === '' ? undefined : Number(raw);
                                  upsertSideRow(entry, side, (cur) => ({
                                    ...cur,
                                    peak: n !== undefined && Number.isFinite(n) && n > 0 ? n : undefined,
                                    unit: cfg.unit,
                                    ...(!cfg.showMmt ? { gradeHidden: true } : {}),
                                  }));
                                }}
                                className={`font-num w-[68px] rounded-md border bg-[var(--surface)] px-2 py-1 text-center text-xs tabular-nums text-[var(--ink)] focus:border-[var(--teal)] focus:outline-none read-only:bg-[var(--paper)] ${
                                  peakImplausible
                                    ? 'border-[var(--amber)] ring-1 ring-[var(--amber)]/40'
                                    : 'border-[var(--border)]'
                                }`}
                              />
                              <span className="text-[11px] font-medium text-[var(--muted)]">
                                {cfg.unit}
                              </span>

                              {mean !== null && (
                                <span className="inline-flex items-center gap-1 text-[11px] text-[var(--muted)]">
                                  <span>Mean</span>
                                  <span
                                    aria-label={`${sideLabel} mean force`}
                                    className="font-num rounded-md border border-[var(--border)] bg-[var(--paper)] px-2 py-0.5 font-semibold text-[var(--ink)] tabular-nums"
                                  >
                                    {mean} {cfg.unit}
                                  </span>
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Difference / LSI + More (⋯) + Pin + Remove */}
                  <div className="flex shrink-0 items-center gap-1 pt-0.5">
                    {diffParts.length > 0 && (
                      <div
                        data-testid={`strength-diff-${entry.name}`}
                        className={`font-num min-w-[74px] text-right text-[11px] leading-tight tabular-nums ${
                          diffFlagged ? 'font-semibold text-[var(--amber-strong)]' : 'text-[var(--muted)]'
                        }`}
                      >
                        <div>{diffParts[0]}</div>
                        {diffParts[1] && <div className="text-[10px] opacity-85">{diffParts[1]}</div>}
                      </div>
                    )}

                    <Button
                      type="button"
                      disabled={readOnly}
                      aria-expanded={isDetailOpen}
                      aria-label={`More options for ${entry.name || 'muscle'}`}
                      title="Trials, make / break, position, measures"
                      onClick={() =>
                        setDetailOpen((prev) => ({ ...prev, [entry.id]: !isDetailOpen }))
                      }
                      className={`rounded-md border px-1.5 py-0.5 text-xs font-bold leading-none transition-colors disabled:opacity-40 ${
                        isDetailOpen
                          ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
                          : 'border-[var(--border)] bg-[var(--paper)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
                      }`}
                    >
                      ⋯
                    </Button>

                    {allowPin && onTogglePin && (
                      <Button
                        type="button"
                        disabled={readOnly}
                        aria-label={`Pin ${entry.name || 'muscle'} for follow-up`}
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
                      aria-label={`Remove ${entry.name || 'muscle'}`}
                      onClick={() => removeEntry(entry)}
                      className="rounded-md px-1.5 py-1 text-xs text-[var(--muted)] hover:text-[var(--rust)] disabled:opacity-40"
                    >
                      ✕
                    </Button>
                  </div>
                </div>

                {/* Collapsible detail drawer: per-row measures, trials under each side, Make/Break, Position */}
                {isDetailOpen && (
                  <div className="mt-2 space-y-2 border-t border-[var(--border)]/70 pt-2">
                    {/* Trials line (when Dynamometer is on) */}
                    {cfg.showHhd && (
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="text-[11px] font-semibold text-[var(--muted)]">
                          Trials
                        </span>
                        {entry.sides.map((side) => {
                          const slots = getTrialSlotStrings(entry, side);
                          const sideRow = findSideRow(entry.name, side);
                          const sideMean = trialMean(sideRow?.trials);
                          const sidePrefix =
                            side === 'Value'
                              ? entry.name || 'Strength'
                              : `${entry.name || 'Strength'} ${side}`;
                          return (
                            <div key={side} className="inline-flex flex-wrap items-center gap-1">
                              {side !== 'Value' && (
                                <span className="text-[11px] font-bold text-[var(--muted)]">
                                  {side}
                                </span>
                              )}
                              {([0, 1, 2] as const).map((slotIdx) => {
                                const v = slots[slotIdx].trim() === '' ? undefined : Number(slots[slotIdx]);
                                const bad = v !== undefined && isImplausibleForce(v, cfg.unit);
                                return (
                                  <input
                                    key={slotIdx}
                                    type="number"
                                    step="0.1"
                                    inputMode="decimal"
                                    disabled={readOnly}
                                    aria-label={`${sidePrefix} trial ${slotIdx + 1}`}
                                    data-implausible={bad ? 'true' : undefined}
                                    placeholder={`T${slotIdx + 1}`}
                                    value={slots[slotIdx]}
                                    onChange={(e) =>
                                      handleTrialChange(entry, side, slotIdx, e.target.value)
                                    }
                                    className={`font-num w-[56px] rounded-md border bg-[var(--surface)] px-1.5 py-0.5 text-center text-xs tabular-nums text-[var(--ink)] focus:border-[var(--teal)] focus:outline-none ${
                                      bad
                                        ? 'border-[var(--amber)] ring-1 ring-[var(--amber)]/40'
                                        : 'border-[var(--border)]'
                                    }`}
                                  />
                                );
                              })}
                              {sideMean !== null && (
                                <span className="font-num text-[11px] text-[var(--muted)] tabular-nums">
                                  mean {sideMean}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Per-row measure toggle, unit, Make/Break, Position */}
                    <div className="flex flex-wrap items-center gap-2.5">
                      {!entry.fixedHhd && (
                        <div
                          role="group"
                          aria-label={`Measures for ${entry.name || 'muscle'}`}
                          className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]"
                        >
                          <Button
                            type="button"
                            disabled={readOnly}
                            aria-pressed={cfg.showMmt}
                            onClick={() => {
                              const nextMmt = !cfg.showMmt;
                              if (!nextMmt && !cfg.showHhd) return;
                              setRowConfigs((prev) => ({
                                ...prev,
                                [entry.id]: { ...cfg, showMmt: nextMmt, overridden: true },
                              }));
                              updateMuscleShared(entry, {
                                gradeHidden: nextMmt ? undefined : true,
                              });
                            }}
                            className={`px-2 py-0.5 text-[11px] font-medium transition-colors ${
                              cfg.showMmt
                                ? 'bg-[var(--teal)] font-semibold text-white'
                                : 'text-[var(--muted)] hover:bg-[var(--paper)]'
                            }`}
                          >
                            MMT
                          </Button>
                          <Button
                            type="button"
                            disabled={readOnly}
                            aria-pressed={cfg.showHhd}
                            onClick={() => {
                              const nextHhd = !cfg.showHhd;
                              if (!cfg.showMmt && !nextHhd) return;
                              setRowConfigs((prev) => ({
                                ...prev,
                                [entry.id]: { ...cfg, showHhd: nextHhd, overridden: true },
                              }));
                            }}
                            className={`border-l border-[var(--border)] px-2 py-0.5 text-[11px] font-medium transition-colors ${
                              cfg.showHhd
                                ? 'bg-[var(--teal)] font-semibold text-white'
                                : 'text-[var(--muted)] hover:bg-[var(--paper)]'
                            }`}
                          >
                            Dynamometer
                          </Button>
                        </div>
                      )}

                      {cfg.showHhd && (
                        <>
                          {!entry.fixedHhd && (
                            <select
                              disabled={readOnly}
                              aria-label={`${entry.name || 'Muscle'} unit`}
                              value={cfg.unit}
                              onChange={(e) => {
                                const u = e.target.value as 'N' | 'kg' | 'lb';
                                setRowConfigs((prev) => ({
                                  ...prev,
                                  [entry.id]: { ...cfg, unit: u, overridden: true },
                                }));
                                updateMuscleShared(entry, { unit: u });
                              }}
                              className={`${assessmentSelectCls} !py-0.5 !text-xs`}
                            >
                              <option value="N">N</option>
                              <option value="kg">kg</option>
                              <option value="lb">lb</option>
                            </select>
                          )}

                          {!entry.fixedHhd && (
                            <div className="inline-flex items-center gap-1">
                              <span className="text-[11px] text-[var(--muted)]">Test</span>
                              <div
                                role="group"
                                aria-label={`${entry.name || 'Muscle'} test method`}
                                className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]"
                              >
                                {(['make', 'break'] as const).map((m, idx) => (
                                  <Button
                                    key={m}
                                    type="button"
                                    disabled={readOnly}
                                    aria-pressed={rowMethod === m}
                                    onClick={() =>
                                      updateMuscleShared(entry, {
                                        method: rowMethod === m ? undefined : m,
                                      })
                                    }
                                    className={`px-2 py-0.5 text-[11px] font-medium transition-colors ${
                                      idx > 0 ? 'border-l border-[var(--border)]' : ''
                                    } ${
                                      rowMethod === m
                                        ? 'bg-[var(--teal)] font-semibold text-white'
                                        : 'text-[var(--muted)] hover:bg-[var(--paper)]'
                                    }`}
                                  >
                                    {m === 'make' ? 'Make' : 'Break'}
                                  </Button>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="inline-flex w-full min-w-0 flex-1 items-center gap-1.5 tab:w-auto tab:min-w-[180px]">
                            <span className="text-[11px] text-[var(--muted)]">Position</span>
                            <input
                              type="text"
                              disabled={readOnly}
                              aria-label={`${entry.name || 'Muscle'} test position`}
                              placeholder="e.g. seated, knee 90°"
                              value={rowPosition}
                              onChange={(e) =>
                                updateMuscleShared(entry, {
                                  position: e.target.value.trim() ? e.target.value : undefined,
                                })
                              }
                              className={`${assessmentInputCls} !py-0.5 !text-xs`}
                            />
                          </div>
                        </>
                      )}
                    </div>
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
