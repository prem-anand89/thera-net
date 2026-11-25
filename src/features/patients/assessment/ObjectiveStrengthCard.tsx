import { useEffect, useRef, useState } from 'react';
import { isRegionKey } from '@/domain/assessment/upcast';
import { Button } from '@/components/Button';
import { inferRegionFromFindingName } from '@/domain/assessment/keyFindings';
import type { MmtGrade, RegionKey, Side, StrengthRowV14 } from '@/domain/assessment/payload';
import { REGION_OPTIONS } from '@/domain/assessment/regions';
import { peakOf, strengthLsi, trialMean } from '@/domain/assessment/symmetry';
import {
  assessmentInputCls,
  assessmentSelectCls,
  ChipButton,
  noSpinnerCls,
} from './AssessmentControls';
import { handleNumberEnterNav, useUndoRemove } from './AssessmentRefinements';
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
  entryRegion?: RegionKey;
  regionManual?: boolean;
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
  const hasTrials = Boolean(
    row.trials?.some((n) => typeof n === 'number' && Number.isFinite(n) && n > 0),
  );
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

function formatPreviousStrength(row: StrengthRowV14 | undefined): string | null {
  if (!row) return null;
  const parts: string[] = [];
  if (!row.gradeHidden && row.grade) {
    parts.push(`${row.grade}/5`);
  }
  const peak = peakOf(row.trials, row.peak);
  if (peak !== null) {
    parts.push(`${peak} ${row.unit ?? 'N'}`);
  }
  return parts.length > 0 ? `last: ${parts.join(' · ')}` : null;
}

/**
 * Strength / MMT card:
 * - One bordered card with divided lines, borderless lightly-tinted R / L side blocks
 * - Pain pill sits immediately after the grade text (no gap to far edge)
 * - Trials sit directly under their own side (R trials under R, L trials under L) on every width
 * - Position input capped at max-w-64 (16 rem), wrapping cleanly on narrow screens
 * - Detail (⋯) stays closed until tapped or a value is set; once touched it stays as left
 * - Fixed-width difference column on >= 744px so nothing jumps while typing
 */
export function ObjectiveStrengthCard({
  region,
  complaintSide,
  rows,
  previousStrength,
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
  /** Read-only strength rows from the latest earlier completed assessment. */
  previousStrength?: readonly StrengthRowV14[];
  onChangeRows: (next: StrengthRowV14[]) => void;
  pinnedIds?: readonly string[];
  onTogglePin?: (pinId: string, hasName: boolean) => void;
  readOnly: boolean;
  namePrefix?: string;
  heading?: string;
  allowPin?: boolean;
}) {
  const notifyRemove = useUndoRemove();
  const nextIdRef = useRef(1);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  // Measure strip defaults
  const [stripMmt, setStripMmt] = useState(true);
  const [stripHhd, setStripHhd] = useState(false);
  const [stripUnit, setStripUnit] = useState<'N' | 'kg' | 'lb'>('N');
  const [stripMethod, setStripMethod] = useState<'make' | 'break' | undefined>(undefined);

  // Per-row measure configs, meta, & detail open state (once touched, stays as left)
  const [rowConfigs, setRowConfigs] = useState<Record<string, RowMeasureConfig>>({});
  const [rowMeta, setRowMeta] = useState<
    Record<string, { method?: 'make' | 'break'; position?: string }>
  >({});
  const [detailOpen, setDetailOpen] = useState<Record<string, boolean>>({});
  const [trialDrafts, setTrialDrafts] = useState<Record<string, [string, string, string]>>({});
  const [peakRaw, setPeakRaw] = useState<Record<string, string>>({});

  const [entries, setEntries] = useState<StrengthEntry[]>(() => {
    const seen = new Map<string, { sides: ('R' | 'L' | 'Value')[]; region?: RegionKey }>();
    for (const r of rows) {
      if (namePrefix && !r.muscle.startsWith(namePrefix)) continue;
      if (!namePrefix && r.muscle.includes(' — ')) continue;
      const display = namePrefix ? r.muscle.slice(namePrefix.length) : r.muscle;
      const cur = seen.get(display) ?? { sides: [] };
      if (r.side && !cur.sides.includes(r.side)) cur.sides.push(r.side);
      if (!cur.region) {
        cur.region = r.region ?? inferRegionFromFindingName(r.muscle);
      }
      seen.set(display, cur);
    }
    return [...seen.entries()].map(([name, info]) => ({
      id: `mmt-${nextIdRef.current++}`,
      name,
      sides: info.sides.includes('Value') ? (['Value'] as const) : (['R', 'L'] as const),
      fixedHhd: /grip/i.test(name),
      entryRegion: info.region ?? (isRegionKey(region) ? region : undefined),
    }));
  });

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
        const sameRows = rows.filter((x) => x.muscle === r.muscle);
        const sameSides = sameRows.map((x) => x.side ?? 'R');
        const rowRegion =
          sameRows.find((x) => x.region)?.region ??
          inferRegionFromFindingName(r.muscle) ??
          (isRegionKey(region) ? region : undefined);
        additions.push({
          id: `mmt-${nextIdRef.current++}`,
          name: display,
          sides: sameSides.includes('Value') ? (['Value'] as const) : (['R', 'L'] as const),
          fixedHhd: /grip/i.test(display),
          entryRegion: rowRegion,
        });
      }
      return additions.length ? [...prev, ...additions] : prev;
    });
  }, [rows, namePrefix, region]);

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
    if (!nextMmt && !nextHhd) return;
    setStripMmt(nextMmt);
    setStripHhd(nextHhd);
    setRowConfigs((prev) => {
      const next = { ...prev };
      for (const e of entries) {
        if (e.fixedHhd || next[e.id]?.overridden) continue;
        next[e.id] = { showMmt: nextMmt, showHhd: nextHhd, unit: stripUnit };
      }
      return next;
    });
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

  function findPreviousSideRow(
    displayName: string,
    side: 'R' | 'L' | 'Value',
  ): StrengthRowV14 | undefined {
    if (!previousStrength?.length) return undefined;
    const muscle = fullMuscleName(displayName).toLowerCase();
    if (!muscle) return undefined;
    return previousStrength.find(
      (r) => r.muscle.trim().toLowerCase() === muscle && (r.side ?? 'Value') === side,
    );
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
      : (meta?.method ??
        siblings.find((r) => r.method)?.method ??
        (cfg.showHhd ? stripMethod : undefined));
    const sharedPosition = meta?.position ?? siblings.find((r) => r.position)?.position;

    const rowRegion = entry.entryRegion ?? (isRegionKey(region) ? region : undefined);
    const base: StrengthRowV14 = findSideRow(entry.name, side) ?? {
      muscle,
      side,
      ...(rowRegion ? { region: rowRegion } : {}),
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
    const entryRegion = isRegionKey(region) ? region : undefined;
    setEntries((prev) => [
      ...prev,
      { id, name, sides: sidesForRegion(region), custom, fixedHhd: isGrip, entryRegion },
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
    const entryIdx = entries.findIndex((e) => e.id === entry.id);
    if (entryIdx < 0) return;
    const muscle = fullMuscleName(entry.name);
    const removedRowsWithIdx = muscle
      ? rows
          .map((row, idx) => ({ row, idx }))
          .filter((item) => item.row.muscle === muscle)
      : [];
    setEntries((prev) => prev.filter((e) => e.id !== entry.id));
    if (muscle) {
      onChangeRows(rows.filter((r) => r.muscle !== muscle));
    }
    notifyRemove(entry.name.trim() || 'strength row', () => {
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
            (r) => r.muscle === row.muscle && (r.side ?? 'Value') === (row.side ?? 'Value'),
          );
          if (!exists) next.splice(Math.min(idx, next.length), 0, row);
        }
        onChangeRows(next);
      }
    });
  }

  function renameCustomEntry(entry: StrengthEntry, nextName: string) {
    const oldMuscle = fullMuscleName(entry.name);
    const newMuscle = fullMuscleName(nextName);
    const isGrip = /grip/i.test(nextName);
    const inferred = !namePrefix && !entry.regionManual ? inferRegionFromFindingName(nextName) : undefined;
    const nextRegion = entry.regionManual
      ? entry.entryRegion
      : (inferred ?? (isRegionKey(region) ? region : undefined));
    const hasSavedRows = Boolean(oldMuscle && rows.some((r) => r.muscle === oldMuscle));
    const nextSides =
      !hasSavedRows && nextRegion && entry.sides.length === 1 && sidesForRegion(nextRegion).length === 2
        ? (['R', 'L'] as const)
        : entry.sides;
    setEntries((prev) =>
      prev.map((e) =>
        e.id === entry.id
          ? { ...e, name: nextName, fixedHhd: isGrip, entryRegion: nextRegion, sides: nextSides }
          : e,
      ),
    );
    if (oldMuscle && (oldMuscle !== newMuscle || nextRegion !== entry.entryRegion)) {
      onChangeRows(
        rows
          .map((r) => {
            if (r.muscle !== oldMuscle) return r;
            const copy: StrengthRowV14 = { ...r, muscle: newMuscle };
            if (nextRegion) copy.region = nextRegion;
            else delete copy.region;
            return copy;
          })
          .filter((r) => Boolean(r.muscle)),
      );
    }
  }

  function changeCustomRegion(entry: StrengthEntry, nextRegion: RegionKey | undefined) {
    const muscle = fullMuscleName(entry.name);
    const hasSavedRows = Boolean(muscle && rows.some((r) => r.muscle === muscle));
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
    if (muscle) {
      onChangeRows(
        rows.map((r) => {
          if (r.muscle !== muscle) return r;
          const copy: StrengthRowV14 = { ...r };
          if (nextRegion) copy.region = nextRegion;
          else delete copy.region;
          return copy;
        }),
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
    <div
      className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 tab:p-3.5"
      onKeyDown={handleNumberEnterNav}
    >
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
                  ? 'bg-[var(--teal-mid)] text-white'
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
                  ? 'bg-[var(--teal-mid)] text-white'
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
                        ? 'bg-[var(--teal-mid)] text-white'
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
                    className={`px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                      idx > 0 ? 'border-l border-[var(--border)]' : ''
                    } ${
                      stripMethod === m
                        ? 'bg-[var(--teal-mid)] text-white'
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
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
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

      {/* Divided lines inside card (one level of boxes) */}
      {entries.length > 0 && (
        <div className="divide-y divide-[var(--border)]/80 border-t border-[var(--border)]/70">
          {entries.map((entry) => {
            const cfg = getRowConfig(entry);
            const entryRows = rowsForEntry(entry.name);
            const meta = rowMeta[entry.id];
            const rowMethod =
              meta && 'method' in meta ? meta.method : entryRows.find((r) => r.method)?.method;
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
              detailOpen[entry.id] !== undefined
                ? detailOpen[entry.id]
                : cfg.showHhd && hasMoreData;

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

            const actionButtons = (
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  disabled={readOnly}
                  aria-expanded={isDetailOpen}
                  aria-label={`More options for ${entry.name || 'muscle'}`}
                  title="Trials, make / break, position, measures"
                  onClick={() =>
                    setDetailOpen((prev) => ({ ...prev, [entry.id]: !isDetailOpen }))
                  }
                  className={`inline-flex h-6 items-center justify-center rounded border px-1.5 text-xs font-bold leading-none transition-colors disabled:opacity-40 ${
                    isDetailOpen
                      ? 'border-[var(--teal)] bg-[var(--teal-mid)] text-white'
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
                  aria-label={`Remove ${entry.name || 'muscle'}`}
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
                data-testid={`strength-row-${entry.name || entry.id}`}
                className="py-2 first:pt-2.5 last:pb-0.5"
              >
                <div className="flex flex-col gap-1.5 tab:flex-row tab:items-start tab:gap-2.5">
                  {/* Line 1 on phone: full-width muscle name + ⋯ ☆ ✕ at right */}
                  <div className="flex items-center justify-between gap-2 tab:w-[116px] tab:shrink-0 tab:pt-1">
                    <div className="min-w-0 flex-1">
                      {entry.custom ? (
                        <div className="space-y-1">
                          <input
                            type="text"
                            disabled={readOnly}
                            aria-label="Custom muscle group name"
                            placeholder="Muscle group…"
                            value={entry.name}
                            onChange={(e) => renameCustomEntry(entry, e.target.value)}
                            className={`${assessmentInputCls} !py-1 !text-xs`}
                          />
                          {!namePrefix && (
                            <select
                              disabled={readOnly}
                              aria-label="Custom muscle region"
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

                  {/* R and L side by side (two equal columns even on phone) */}
                  <div
                    className={`grid min-w-0 flex-1 gap-1.5 tab:gap-2 ${
                      entry.sides.length === 2 ? 'grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    {entry.sides.map((side) => {
                      const sideRow = findSideRow(entry.name, side);
                      const prevStrengthText = formatPreviousStrength(
                        findPreviousSideRow(entry.name, side),
                      );
                      const { num, mod } = parseGrade(sideRow?.grade);
                      const modDisabled = !num || !MODIFIABLE_MRC.has(num);
                      const affected = isAffectedSide(complaintSide, side);
                      const sideLabel =
                        side === 'Value'
                          ? entry.name || 'Strength'
                          : `${entry.name || 'Strength'} ${side}`;
                      const sideKey = `${entry.id}:${side}`;
                      const hasTrials = Boolean(sideRow?.trials && sideRow.trials.length > 0);
                      const derivedPeak = peakOf(sideRow?.trials, sideRow?.peak);
                      const mean = trialMean(sideRow?.trials);
                      const slots = getTrialSlotStrings(entry, side);

                      const displayPeak =
                        hasTrials && derivedPeak !== null
                          ? String(derivedPeak)
                          : peakRaw[sideKey] !== undefined
                            ? peakRaw[sideKey]
                            : sideRow?.peak !== undefined
                              ? String(sideRow.peak)
                              : '';
                      const parsedPeakNum =
                        displayPeak.trim() === '' ? undefined : Number(displayPeak);
                      const peakImplausible =
                        parsedPeakNum !== undefined && isImplausibleForce(parsedPeakNum, cfg.unit);

                      const painPill = (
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
                          className={`rounded-full border px-1.5 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                            sideRow?.painful
                              ? 'border-[var(--rust)] bg-[var(--rust-light)] text-[var(--rust)]'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--rust)] hover:text-[var(--rust)]'
                          }`}
                        >
                          Pain
                        </Button>
                      );

                      return (
                        <div
                          key={side}
                          data-side={side}
                          className={`min-w-0 space-y-1.5 rounded-md px-1.5 py-1.5 tab:px-2 ${
                            affected ? 'bg-[var(--teal-light)]/40' : 'bg-[var(--paper)]/75'
                          }`}
                        >
                          {/* Manual grade: 0–5 on its own line on phones if tight; −/+ + grade + Pain directly after */}
                          {cfg.showMmt && (
                            <div
                              role="group"
                              aria-label={`${sideLabel} manual grade`}
                              className="flex flex-wrap items-center gap-1"
                            >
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
                                <div className="inline-flex overflow-hidden rounded border border-[var(--border)] bg-[var(--surface)]">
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
                                      className={`font-num h-6 w-[18px] tab:w-[20px] desktop:w-6 text-[11px] font-semibold tabular-nums transition-colors disabled:opacity-50 ${
                                        idx > 0 ? 'border-l border-[var(--border)]' : ''
                                      } ${
                                        num === n
                                          ? 'bg-[var(--teal-mid)] text-white'
                                          : 'text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]'
                                      }`}
                                    >
                                      {n}
                                    </Button>
                                  ))}
                                </div>
                              </div>

                              <div className="flex items-center gap-1">
                                <div className="inline-flex overflow-hidden rounded border border-[var(--border)] bg-[var(--surface)]">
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
                                      className={`h-6 w-5 text-xs font-semibold transition-colors disabled:opacity-35 ${
                                        idx > 0 ? 'border-l border-[var(--border)]' : ''
                                      } ${
                                        mod === val
                                          ? 'bg-[var(--teal-mid)] text-white'
                                          : 'text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]'
                                      }`}
                                    >
                                      {glyph}
                                    </Button>
                                  ))}
                                </div>

                                <span
                                  className={`font-num inline-block w-[28px] text-center text-[11px] tabular-nums ${
                                    sideRow?.grade
                                      ? 'font-semibold text-[var(--ink)]'
                                      : 'text-[var(--muted)]'
                                  }`}
                                >
                                  {sideRow?.grade ? `${sideRow.grade}/5` : '—'}
                                </span>

                                {painPill}
                              </div>
                            </div>
                          )}

                          {/* Dynamometer Peak + boxed Mean (+ Pain pill right after when MMT is hidden) */}
                          {cfg.showHhd && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {!cfg.showMmt && side !== 'Value' && (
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
                                    peak:
                                      n !== undefined && Number.isFinite(n) && n > 0
                                        ? n
                                        : undefined,
                                    unit: cfg.unit,
                                    ...(!cfg.showMmt ? { gradeHidden: true } : {}),
                                  }));
                                }}
                                className={`${noSpinnerCls} font-num w-[56px] tab:w-[64px] rounded border bg-[var(--surface)] px-1.5 py-0.5 text-center text-xs tabular-nums text-[var(--ink)] focus:border-[var(--teal)] focus:outline-none read-only:bg-[var(--paper)] ${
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
                                    className="font-num rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 font-semibold text-[var(--ink)] tabular-nums"
                                  >
                                    {mean} {cfg.unit}
                                  </span>
                                </span>
                              )}

                              {!cfg.showMmt && painPill}
                            </div>
                          )}

                          {/* Faint read-only value from the latest earlier completed assessment */}
                          {prevStrengthText && (
                            <div
                              data-testid={`strength-last-${entry.name}-${side}`}
                              className="font-num text-[10px] leading-tight text-[var(--muted)]/80 tabular-nums"
                            >
                              {prevStrengthText}
                            </div>
                          )}

                          {/* Amendments 2: Trials sit directly under their own side, left-aligned to the side block */}
                          {isDetailOpen && cfg.showHhd && (
                            <div
                              data-testid={`strength-trials-${entry.name}-${side}`}
                              className="space-y-1 border-t border-[var(--border)]/50 pt-1.5"
                            >
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="text-[10px] font-semibold text-[var(--muted)]">
                                  Trials
                                </span>
                                {mean !== null && (
                                  <span className="font-num text-[10px] text-[var(--muted)] tabular-nums">
                                    · mean {mean}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1">
                                {([0, 1, 2] as const).map((slotIdx) => {
                                  const v =
                                    slots[slotIdx].trim() === ''
                                      ? undefined
                                      : Number(slots[slotIdx]);
                                  const bad = v !== undefined && isImplausibleForce(v, cfg.unit);
                                  return (
                                    <input
                                      key={slotIdx}
                                      type="number"
                                      step="0.1"
                                      inputMode="decimal"
                                      disabled={readOnly}
                                      aria-label={`${sideLabel} trial ${slotIdx + 1}`}
                                      data-implausible={bad ? 'true' : undefined}
                                      placeholder={`T${slotIdx + 1}`}
                                      value={slots[slotIdx]}
                                      onChange={(e) =>
                                        handleTrialChange(entry, side, slotIdx, e.target.value)
                                      }
                                      className={`${noSpinnerCls} font-num w-[39px] tab:w-[48px] rounded border bg-[var(--surface)] px-1 py-0.5 text-center text-[11px] tabular-nums text-[var(--ink)] focus:border-[var(--teal)] focus:outline-none ${
                                        bad
                                          ? 'border-[var(--amber)] ring-1 ring-[var(--amber)]/40'
                                          : 'border-[var(--border)]'
                                      }`}
                                    />
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Tablet/desktop: fixed-width difference column (never jumps) + ⋯ ☆ ✕ */}
                  <div className="hidden shrink-0 items-center gap-1 pt-0.5 tab:flex">
                    <div
                      data-testid={`strength-diff-${entry.name}`}
                      className={`font-num w-[88px] shrink-0 text-right text-[11px] leading-tight tabular-nums ${
                        diffFlagged
                          ? 'font-semibold text-[var(--amber-strong)]'
                          : 'text-[var(--muted)]'
                      }`}
                    >
                      {diffParts.length > 0 ? (
                        <>
                          <div>{diffParts[0]}</div>
                          {diffParts[1] && (
                            <div className="text-[10px] opacity-85">{diffParts[1]}</div>
                          )}
                        </>
                      ) : (
                        <span aria-hidden="true">&nbsp;</span>
                      )}
                    </div>
                    {actionButtons}
                  </div>
                </div>

                {/* Phone: difference text directly under the two side columns */}
                {diffParts.length > 0 && (
                  <div
                    data-testid={`strength-diff-phone-${entry.name}`}
                    className={`font-num mt-1 flex items-center gap-1.5 text-[11px] leading-tight tabular-nums tab:hidden ${
                      diffFlagged
                        ? 'font-semibold text-[var(--amber-strong)]'
                        : 'text-[var(--muted)]'
                    }`}
                  >
                    <span>{diffParts[0]}</span>
                    {diffParts[1] && <span className="text-[10px] opacity-85">· {diffParts[1]}</span>}
                  </div>
                )}

                {/* Collapsible row-level options line (only when ⋯ open): MMT/Dynamometer, Unit, Make/Break, Position (capped max-w-64) */}
                {isDetailOpen && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-[var(--border)]/60 pt-2">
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
                              ? 'bg-[var(--teal-mid)] text-white'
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
                              ? 'bg-[var(--teal-mid)] text-white'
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
                                      ? 'bg-[var(--teal-mid)] text-white'
                                      : 'text-[var(--muted)] hover:bg-[var(--paper)]'
                                  }`}
                                >
                                  {m === 'make' ? 'Make' : 'Break'}
                                </Button>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Position input capped at 16rem (max-w-64), wraps cleanly on narrow screens */}
                        <div className="inline-flex w-full max-w-64 items-center gap-1.5">
                          <span className="shrink-0 text-[11px] text-[var(--muted)]">Position</span>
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
                            className={`${assessmentInputCls} min-w-0 !py-0.5 !text-xs`}
                          />
                        </div>
                      </>
                    )}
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
