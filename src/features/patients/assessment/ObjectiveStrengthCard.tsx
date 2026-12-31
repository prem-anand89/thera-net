import { useContext, useEffect, useRef, useState } from 'react';
import { isRegionKey } from '@/domain/assessment/upcast';
import { Button } from '@/components/Button';
import type { RetestItem } from '@/domain/assessment/retest';
import { inferRegionFromFindingName } from '@/domain/assessment/keyFindings';
import type { MmtGrade, RegionKey, Side, StrengthRowV14, StrengthToolV14 } from '@/domain/assessment/payload';
import { regionPrefix, splitRegionPrefix, storedRowName } from '@/domain/assessment/regionPrefix';
import { regionLabel } from '@/domain/assessment/regions';
import { peakOf, strengthLsi, trialMean } from '@/domain/assessment/symmetry';
import {
  assessmentInputCls,
  assessmentSelectCls,
  Block,
  ChipButton,
  FieldRow,
  noSpinnerCls,
  ScaleKeyButton,
} from './AssessmentControls';
import { handleNumberEnterNav, useUndoRemove } from './AssessmentRefinements';
import { perKgFigures } from '@/domain/sports/derive';
import { formatDateDM } from '@/domain/fiscalYear';
import { ShankLengthField } from './ShankLengthField';
import { QuickViewContext } from './QuickView';
import { NormalLine, RestNormal } from './RestNormal';
import { ExamAreaSelect } from './ExamAreaSelect';
import {
  isImplausibleForce,
  makePinId,
  MMT_BY_REGION,
  MMT_MORE_BY_REGION,
  sidesForRegion,
  STRENGTH_TOOLS,
} from './objectiveCatalogs';
import { MMT_SCALE_KEY } from './scaleKeys';

interface StrengthEntry {
  id: string;
  name: string;
  sides: readonly ('R' | 'L' | 'Value')[];
  custom?: boolean;
  /** True for Grip strength: always dynamometer-only in kg, no make/break. */
  fixedHhd?: boolean;
  entryRegion?: RegionKey;
  /** Non-primary region prefix owned by this entry (set when created under a secondary activeRegion or loaded with a prefix). */
  prefixRegion?: RegionKey;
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
    row.trials?.some((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)
  );
  return Boolean(hasGrade || hasPeak || hasTrials || row.painful);
}

/** A row that says "5/5" and nothing else. */
const onlyFive = (row: StrengthRowV14): boolean =>
  row.grade === '5' && !row.gradeHidden && !row.painful && row.peak === undefined && !row.trials?.length && !row.method && !row.position && !row.tool;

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
  primaryRegion,
  activeRegion,
  secondaryRegions,
  complaintSide,
  sideFor,
  rows,
  previousStrength,
  retest,
  onChangeRows,
  pinnedIds,
  onTogglePin,
  readOnly,
  heading = 'Strength / MMT',
  bodyWeightKg,
  bodyWeightFrom,
  shank,
}: {
  region: string;
  primaryRegion?: RegionKey | '';
  activeRegion?: RegionKey | '';
  /** Secondary regions currently examined; when provided, removing one prunes its entries from local state. */
  secondaryRegions?: readonly RegionKey[];
  complaintSide?: Side;
  /** The involved side for a row's region (each complaint has its own); falls back to `complaintSide`. */
  sideFor?: (region: string | undefined) => Side | undefined;
  rows: readonly StrengthRowV14[];
  /** Read-only strength rows from the latest earlier completed assessment. */
  previousStrength?: readonly StrengthRowV14[];
  /** "Re-test from last assessment" requests: empty entries are added (local only, nothing is stored until a value is entered). */
  retest?: readonly RetestItem[];
  onChangeRows: (next: StrengthRowV14[]) => void;
  pinnedIds?: readonly string[];
  onTogglePin?: (pinId: string, hasName: boolean) => void;
  readOnly: boolean;
  heading?: string;
  /** Body weight at this assessment (kg), for N/kg and Nm/kg on the knee Quadriceps / Hamstrings dynamometer rows. */
  bodyWeightKg?: number;
  /** Date the weight was borrowed from (an earlier note within 30 days); shown subtly. Omitted when it is this note's own weight. */
  bodyWeightFrom?: string;
  /** The patient's shank length (cm) and how to save it to the athlete profile. Omitted when the patient has no athlete profile. */
  shank?: { cm?: number; onSave: (cm: number | undefined) => void; error?: string | null };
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

  // Measure strip defaults
  const [stripMmt, setStripMmt] = useState(true);
  const [stripHhd, setStripHhd] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [stripUnit, setStripUnit] = useState<'N' | 'kg' | 'lb'>('N');
  const [stripMethod, setStripMethod] = useState<'make' | 'break' | undefined>(undefined);

  // Per-row measure configs, meta, & detail open state (once touched, stays as left)
  const [rowConfigs, setRowConfigs] = useState<Record<string, RowMeasureConfig>>({});
  const [rowMeta, setRowMeta] = useState<
    Record<string, { method?: 'make' | 'break'; position?: string; tool?: StrengthToolV14 }>
  >({});
  const [detailOpen, setDetailOpen] = useState<Record<string, boolean>>({});
  const [trialDrafts, setTrialDrafts] = useState<Record<string, [string, string, string]>>({});
  const [peakRaw, setPeakRaw] = useState<Record<string, string>>({});

  const [entries, setEntries] = useState<StrengthEntry[]>(() => {
    const seen = new Map<string, { sides: ('R' | 'L' | 'Value')[]; region?: RegionKey }>();
    for (const r of rows) {
      const stored = r.muscle;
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
      id: `mmt-${nextIdRef.current++}`,
      name,
      sides: info.sides.includes('Value') ? (['Value'] as const) : (['R', 'L'] as const),
      fixedHhd: /grip/i.test(splitRegionPrefix(name).display),
      entryRegion: info.region ?? (resolvedPrimary || undefined),
    }));
  });

  useEffect(() => {
    setEntries((prev) => {
      const existing = new Set(prev.map((e) => e.name));
      const additions: StrengthEntry[] = [];
      for (const r of rows) {
        const stored = r.muscle;
        if (!stored || existing.has(stored)) continue;
        existing.add(stored);
        const sameRows = rows.filter((x) => x.muscle === stored);
        const sameSides = sameRows.map((x) => x.side ?? 'R');
        const rowRegion =
          splitRegionPrefix(stored).region ??
          sameRows.find((x) => x.region)?.region ??
          inferRegionFromFindingName(stored) ??
          (resolvedPrimary || undefined);
        additions.push({
          id: `mmt-${nextIdRef.current++}`,
          name: stored,
          sides: sameSides.includes('Value') ? (['Value'] as const) : (['R', 'L'] as const),
          fixedHhd: /grip/i.test(splitRegionPrefix(stored).display),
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
      const additions: StrengthEntry[] = fresh
        .filter((i) => !existing.has(i.name))
        .map((i) => ({
          id: `mmt-${nextIdRef.current++}`,
          name: i.name,
          sides: i.single ? (['Value'] as const) : (['R', 'L'] as const),
          fixedHhd: /grip/i.test(splitRegionPrefix(i.name).display),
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

  function storedMuscleName(storedName: string): string {
    return storedName.trim();
  }

  function rowsForEntry(storedName: string): StrengthRowV14[] {
    const muscle = storedMuscleName(storedName);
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
        (r) => r.peak !== undefined || (r.trials && r.trials.length > 0) || Boolean(r.gradeHidden)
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
        .map((e) => storedMuscleName(e.name))
    );
    if (nonOverriddenMuscles.size > 0 && rows.length > 0) {
      onChangeRows(
        rows.map((r) => {
          if (!nonOverriddenMuscles.has(r.muscle)) return r;
          const copy = { ...r };
          if (!nextMmt) copy.gradeHidden = true;
          else delete copy.gradeHidden;
          return copy;
        })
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
        .map((e) => storedMuscleName(e.name))
    );
    if (nonOverridden.size > 0 && rows.length > 0) {
      onChangeRows(
        rows.map((r) => (nonOverridden.has(r.muscle) && r.unit ? { ...r, unit: nextUnit } : r))
      );
    }
  }

  function changeStripMethod(nextMethod: 'make' | 'break' | undefined) {
    setStripMethod(nextMethod);
    const nonOverridden = new Set(
      entries
        .filter((e) => !e.fixedHhd && !rowConfigs[e.id]?.overridden)
        .map((e) => storedMuscleName(e.name))
    );
    if (nonOverridden.size > 0 && rows.length > 0) {
      onChangeRows(
        rows.map((r) => {
          if (!nonOverridden.has(r.muscle)) return r;
          const copy = { ...r };
          if (nextMethod) copy.method = nextMethod;
          else delete copy.method;
          return copy;
        })
      );
    }
  }

  function findSideRow(storedName: string, side: 'R' | 'L' | 'Value'): StrengthRowV14 | undefined {
    const muscle = storedMuscleName(storedName);
    return rows.find((r) => r.muscle === muscle && (r.side ?? 'Value') === side);
  }

  function findPreviousSideRow(
    storedName: string,
    side: 'R' | 'L' | 'Value'
  ): StrengthRowV14 | undefined {
    if (!previousStrength?.length) return undefined;
    const muscle = storedMuscleName(storedName).toLowerCase();
    if (!muscle) return undefined;
    return previousStrength.find(
      (r) => r.muscle.trim().toLowerCase() === muscle && (r.side ?? 'Value') === side
    );
  }

  const quick = useContext(QuickViewContext);
  // A row touched by hand stays open, so it never folds away while it is being filled.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const keepOpen = (names: readonly string[]) => setOpened((cur) => new Set([...cur, ...names]));

  function upsertSideRow(
    entry: StrengthEntry,
    side: 'R' | 'L' | 'Value',
    updater: (cur: StrengthRowV14) => StrengthRowV14
  ) {
    const muscle = storedMuscleName(entry.name);
    if (!muscle) return;
    if (!opened.has(muscle)) keepOpen([muscle]);
    const cfg = getRowConfig(entry);
    const siblings = rowsForEntry(entry.name);
    const meta = rowMeta[entry.id];
    const sharedMethod = entry.fixedHhd
      ? undefined
      : (meta?.method ??
        siblings.find((r) => r.method)?.method ??
        (cfg.showHhd ? stripMethod : undefined));
    const sharedPosition = meta?.position ?? siblings.find((r) => r.position)?.position;
    const sharedTool = meta && 'tool' in meta ? meta.tool : siblings.find((r) => r.tool)?.tool;

    const rowRegion =
      splitRegionPrefix(muscle).region ?? entry.entryRegion ?? (resolvedPrimary || undefined);
    const base: StrengthRowV14 = findSideRow(entry.name, side) ?? {
      muscle,
      side,
      ...(rowRegion ? { region: rowRegion } : {}),
      ...(cfg.showHhd ? { unit: cfg.unit } : {}),
      ...(!cfg.showMmt ? { gradeHidden: true } : {}),
      ...(sharedMethod ? { method: sharedMethod } : {}),
      ...(sharedPosition ? { position: sharedPosition } : {}),
      ...(sharedTool ? { tool: sharedTool } : {}),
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
    if (!updated.tool) delete updated.tool;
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
    patch: Partial<Pick<StrengthRowV14, 'unit' | 'method' | 'position' | 'tool' | 'gradeHidden'>>
  ) {
    if ('method' in patch || 'position' in patch || 'tool' in patch) {
      setRowMeta((prev) => ({
        ...prev,
        [entry.id]: {
          ...prev[entry.id],
          ...('method' in patch ? { method: patch.method } : {}),
          ...('position' in patch ? { position: patch.position } : {}),
          ...('tool' in patch ? { tool: patch.tool } : {}),
        },
      }));
    }
    const muscle = storedMuscleName(entry.name);
    if (!muscle) return;
    onChangeRows(
      rows.map((r) => {
        if (r.muscle !== muscle) return r;
        const copy = { ...r, ...patch };
        if (!copy.method) delete copy.method;
        if (!copy.position?.trim()) delete copy.position;
        if (!copy.tool) delete copy.tool;
        if (!copy.gradeHidden) delete copy.gradeHidden;
        return copy;
      })
    );
  }

  function addMuscle(name: string, custom = false) {
    const stored = custom ? '' : storedRowName(name, resolvedActive, resolvedPrimary);
    if (!custom && entries.some((e) => e.name === stored)) return;
    const isGrip = /grip/i.test(name);
    const id = `mmt-${nextIdRef.current++}`;
    const entryRegion = resolvedActive || (isRegionKey(region) ? region : undefined);
    const prefixRegion =
      resolvedActive && resolvedPrimary && resolvedActive !== resolvedPrimary
        ? resolvedActive
        : undefined;
    setEntries((prev) => [
      ...prev,
      {
        id,
        name: stored,
        sides: sidesForRegion(suggestionRegion),
        custom,
        fixedHhd: isGrip,
        entryRegion,
        prefixRegion,
      },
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
    const muscle = storedMuscleName(entry.name);
    const display = splitRegionPrefix(entry.name).display;
    const removedRowsWithIdx = muscle
      ? rows.map((row, idx) => ({ row, idx })).filter((item) => item.row.muscle === muscle)
      : [];
    setEntries((prev) => prev.filter((e) => e.id !== entry.id));
    if (muscle) {
      onChangeRows(rows.filter((r) => r.muscle !== muscle));
    }
    notifyRemove(display.trim() || 'strength row', () => {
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
            (r) => r.muscle === row.muscle && (r.side ?? 'Value') === (row.side ?? 'Value')
          );
          if (!exists) next.splice(Math.min(idx, next.length), 0, row);
        }
        onChangeRows(next);
      }
    });
  }

  function renameCustomEntry(entry: StrengthEntry, nextDisplay: string) {
    const oldMuscle = storedMuscleName(entry.name);
    const entryPrefixReg = entry.prefixRegion ?? splitRegionPrefix(entry.name).region;
    const isGrip = /grip/i.test(nextDisplay);
    const inferred =
      !entryPrefixReg && !entry.regionManual ? inferRegionFromFindingName(nextDisplay) : undefined;
    const nextRegion = entry.regionManual
      ? entry.entryRegion
      : (inferred ?? entryPrefixReg ?? (resolvedActive || undefined));
    const nextStoredRaw =
      nextDisplay && entryPrefixReg && !splitRegionPrefix(nextDisplay).region
        ? `${regionPrefix(entryPrefixReg)}${nextDisplay}`
        : nextDisplay;
    const newMuscle = storedRowName(nextDisplay, entryPrefixReg, resolvedPrimary);
    const hasSavedRows = Boolean(oldMuscle && rows.some((r) => r.muscle === oldMuscle));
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
              name: nextStoredRaw,
              fixedHhd: isGrip,
              entryRegion: nextRegion,
              sides: nextSides,
            }
          : e
      )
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
          .filter((r) => Boolean(r.muscle))
      );
    }
  }

  function changeCustomRegion(entry: StrengthEntry, nextRegion: RegionKey | undefined) {
    const muscle = storedMuscleName(entry.name);
    const hasSavedRows = Boolean(muscle && rows.some((r) => r.muscle === muscle));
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
    if (muscle) {
      onChangeRows(
        rows.map((r) => {
          if (r.muscle !== muscle) return r;
          const copy: StrengthRowV14 = { ...r };
          if (nextRegion) copy.region = nextRegion;
          else delete copy.region;
          return copy;
        })
      );
    }
  }

  function getTrialSlotStrings(
    entry: StrengthEntry,
    side: 'R' | 'L' | 'Value'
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
    raw: string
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

  const moreItems = MMT_MORE_BY_REGION[suggestionRegion] ?? [];
  const suggestions = [...(MMT_BY_REGION[suggestionRegion] ?? []), ...(showMore ? moreItems : [])];
  const activeEntryNames = new Set(entries.map((e) => e.name));
  // "Rest normal": the region's usual muscles that hold nothing yet, offered once one of them has a result.
  const usual = (MMT_BY_REGION[suggestionRegion] ?? []).map((name) => ({ name, muscle: storedRowName(name, resolvedActive, resolvedPrimary) }));
  const held = (muscle: string) => rows.some((r) => r.muscle === muscle && strengthRowHasValue(r));
  const rest = readOnly || !stripMmt || !usual.some((u) => held(u.muscle)) ? [] : usual.filter((u) => !held(u.muscle) && !/grip/i.test(u.name));

  function markRest(names: string[]) {
    const entryRegion = resolvedActive || (isRegionKey(region) ? region : undefined);
    const added = rest.filter((u) => names.includes(u.name)).flatMap((u) =>
      (entries.find((e) => e.name === u.muscle)?.sides ?? sidesForRegion(suggestionRegion)).map(
        (side): StrengthRowV14 => ({ muscle: u.muscle, side, ...(entryRegion ? { region: entryRegion } : {}), grade: '5' })
      )
    );
    onChangeRows([...rows, ...added]);
  }

  const foldable = quick && !readOnly
    ? entries.filter((e) => {
        const own = rows.filter((r) => r.muscle === e.name);
        return own.length === e.sides.length && own.every(onlyFive) && !opened.has(e.name) &&
          !pinnedIds?.includes(makePinId('mmt', splitRegionPrefix(e.name).region ?? e.entryRegion ?? region, splitRegionPrefix(e.name).display));
      })
    : [];
  const folded = foldable.length > 1 ? foldable : [];
  const shortName = (e: StrengthEntry) => {
    const { display, region: reg } = splitRegionPrefix(e.name);
    return reg ? `${regionLabel(reg)} ${display.toLowerCase()}` : display;
  };

  function clearFolded() {
    const names = new Set(folded.map((e) => e.name));
    const gone = rows.filter((r) => names.has(r.muscle));
    setEntries((prev) => prev.filter((e) => !names.has(e.name)));
    onChangeRows(rows.filter((r) => !names.has(r.muscle)));
    notifyRemove(`${names.size} muscles at 5/5`, () => onChangeRows([...rowsRef.current, ...gone.filter((g) => !rowsRef.current.some((r) => r.muscle === g.muscle))]));
  }

  const hasSidedRows = entries.some((e) => e.sides.length === 2);

  return (
    <Block title={heading} testId="objective-block-strength">
      <p className="pb-1 text-hint text-[var(--muted)]">standard 0–5 grading or dynamometer</p>

      <div onKeyDown={handleNumberEnterNav}>
        {/* Suggestion chips + "+ Other" as the first row of the block */}
        <FieldRow label="Add a muscle">
          <div className="flex flex-wrap items-center gap-1.5">
            {suggestions.map((name) => {
              const stored = storedRowName(name, resolvedActive, resolvedPrimary);
              const added = activeEntryNames.has(stored);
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
            {!readOnly && moreItems.length > 0 && (
              <ChipButton selected={false} dashed onClick={() => setShowMore((v) => !v)}>
                {showMore ? 'Less' : `+ ${moreItems.length} more`}
              </ChipButton>
            )}
            <Button
              type="button"
              disabled={readOnly}
              onClick={() => addMuscle('', true)}
              className="inline-flex min-h-7 items-center rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--teal)] disabled:opacity-50"
            >
              + Other
            </Button>
            <RestNormal names={rest.map((u) => u.name)} normal="5/5" onMark={markRest} />
          </div>
        </FieldRow>

        {/* Measure strip */}
        <FieldRow label="Measure">
          <div
            role="group"
            aria-label="Strength measure strip"
            className="flex flex-wrap items-center gap-1.5"
          >
            <div className="inline-flex overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
              <Button
                type="button"
                disabled={readOnly}
                aria-pressed={stripMmt}
                onClick={() => toggleStrip('mmt')}
                className={`px-2.5 py-1 text-hint font-medium transition-colors disabled:opacity-50 ${
                  stripMmt
                    ? 'bg-[var(--teal-mid)] text-white'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                Manual grade
              </Button>
              <Button
                type="button"
                disabled={readOnly}
                aria-pressed={stripHhd}
                onClick={() => toggleStrip('hhd')}
                className={`border-l border-[var(--border)] px-2.5 py-1 text-hint font-medium transition-colors disabled:opacity-50 ${
                  stripHhd
                    ? 'bg-[var(--teal-mid)] text-white'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                Dynamometer
              </Button>
            </div>

            {stripMmt && (
              <ScaleKeyButton title="MRC manual muscle testing (0–5)" rows={MMT_SCALE_KEY} />
            )}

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
                      className={`px-2 py-1 text-hint font-medium transition-colors disabled:opacity-50 ${
                        idx > 0 ? 'border-l border-[var(--border)]' : ''
                      } ${
                        stripUnit === u
                          ? 'bg-[var(--teal-mid)] text-white'
                          : 'text-[var(--muted)] hover:text-[var(--ink)]'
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
                      className={`px-2 py-1 text-hint font-medium transition-colors disabled:opacity-50 ${
                        idx > 0 ? 'border-l border-[var(--border)]' : ''
                      } ${
                        stripMethod === m
                          ? 'bg-[var(--teal-mid)] text-white'
                          : 'text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {m === 'make' ? 'Make' : 'Break'}
                    </Button>
                  ))}
                </div>
              </>
            )}
          </div>
        </FieldRow>

        {/* Strength measurement rows */}
        {folded.length > 0 && (
          <NormalLine label="5/5" names={folded.map(shortName)} onEdit={() => keepOpen(folded.map((e) => e.name))} onClear={clearFolded} />
        )}
        {entries.filter((e) => !folded.includes(e)).map((entry) => {
          const cfg = getRowConfig(entry);
          const entryRows = rowsForEntry(entry.name);
          const entrySideRegion = splitRegionPrefix(entry.name).region ?? entry.entryRegion ?? (resolvedPrimary || undefined);
          const involvedSide = sideFor ? sideFor(entrySideRegion) : complaintSide;
          const meta = rowMeta[entry.id];
          const rowMethod =
            meta && 'method' in meta ? meta.method : entryRows.find((r) => r.method)?.method;
          const rowPosition =
            meta && 'position' in meta
              ? (meta.position ?? '')
              : (entryRows.find((r) => r.position)?.position ?? '');
          const rowTool =
            meta && 'tool' in meta ? meta.tool : entryRows.find((r) => r.tool)?.tool;
          const hasMoreData = Boolean(
            rowPosition ||
            rowTool ||
            (rowMethod && rowMethod !== stripMethod) ||
            entryRows.some((r) => r.trials && r.trials.length > 0)
          );
          const isDetailOpen =
            detailOpen[entry.id] !== undefined ? detailOpen[entry.id] : cfg.showHhd && hasMoreData;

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
              const lsi = strengthLsi(entryRows, involvedSide);
              if (lsi) {
                diffParts.push(`${lsi.label} ${lsi.pct}%`);
                if (lsi.flagged) diffFlagged = true;
              }
            }
          }

          const { display, region: prefixRegion } = splitRegionPrefix(entry.name);
          const effectiveEntryRegion =
            prefixRegion ?? entry.entryRegion ?? (resolvedPrimary || undefined);
          const showRegionPill = Boolean(
            effectiveEntryRegion && resolvedPrimary && effectiveEntryRegion !== resolvedPrimary
          );
          const pinId = makePinId('mmt', effectiveEntryRegion ?? region, display);
          const isPinned = Boolean(pinnedIds?.includes(pinId));

          const actionButtons = (
            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                disabled={readOnly}
                aria-expanded={isDetailOpen}
                aria-label={`More options for ${display || 'muscle'}`}
                title="Trials, make / break, position, measures"
                onClick={() => setDetailOpen((prev) => ({ ...prev, [entry.id]: !isDetailOpen }))}
                className={`inline-flex h-6 items-center justify-center rounded border px-1.5 text-xs font-bold leading-none transition-colors disabled:opacity-40 ${
                  isDetailOpen
                    ? 'border-[var(--teal)] bg-[var(--teal-mid)] text-white'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
                }`}
              >
                ⋯
              </Button>

              {onTogglePin && (
                <Button
                  type="button"
                  disabled={readOnly}
                  aria-label={`Pin ${display || 'muscle'} for follow-up`}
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
                aria-label={`Remove ${display || 'muscle'}`}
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
                aria-label="Custom muscle group name"
                placeholder="Muscle group…"
                value={display}
                onChange={(e) => renameCustomEntry(entry, e.target.value)}
                className={`${assessmentInputCls} !py-1 !text-xs`}
              />
              <ExamAreaSelect
                ariaLabel="Custom muscle region"
                disabled={readOnly}
                region={effectiveEntryRegion ?? ''}
                onPick={(pick) => changeCustomRegion(entry, pick?.region)}
              />
            </div>
          ) : (
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span title={display} className="min-w-0 break-words font-semibold text-[var(--ink)]">
                {display}
              </span>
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
              testId={`strength-row-${entry.name || entry.id}`}
              label={rowLabel}
              action={<div className="tab:hidden">{actionButtons}</div>}
            >
              <div className="flex flex-col gap-2">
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
                      const prevStrengthText = formatPreviousStrength(
                        findPreviousSideRow(entry.name, side)
                      );
                      const { num, mod } = parseGrade(sideRow?.grade);
                      const modDisabled = !num || !MODIFIABLE_MRC.has(num);
                      const affected = isAffectedSide(involvedSide, side);
                      const sideLabel =
                        side === 'Value'
                          ? display || 'Strength'
                          : `${display || 'Strength'} ${side}`;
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
                          className={`rounded-full border px-1.5 py-0.5 text-hint font-medium transition-colors disabled:opacity-50 ${
                            sideRow?.painful
                              ? 'border-[var(--rust)] bg-[var(--rust-light)] text-[var(--rust-text)]'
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
                          className={`flex min-w-0 flex-col gap-1.5 ${
                            entry.sides.length === 2
                              ? sideIdx === 0
                                ? 'pb-2 tab:pb-0 tab:pr-2.5'
                                : 'pt-2 tab:pt-0 tab:pl-2.5'
                              : ''
                          }`}
                        >
                          {/* Manual grade: 0–5 + −/+ + grade + Pain */}
                          {cfg.showMmt && (
                            <div
                              role="group"
                              aria-label={`${sideLabel} manual grade`}
                              className="flex flex-wrap items-center gap-1"
                            >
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
                                {/* A single-value row (e.g. spine) takes the width of the R / L badge the other rows have, so every
                                    row's grade buttons start at the same x. */}
                                {side === 'Value' && hasSidedRows && (
                                  <span
                                    aria-hidden="true"
                                    data-testid="row-side-spacer"
                                    className="inline-block h-4.5 w-4.5 shrink-0"
                                  />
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
                                      className={`font-num h-8 w-7 tab:h-6 tab:w-[20px] desktop:w-6 text-hint font-semibold tabular-nums transition-colors disabled:opacity-50 ${
                                        idx > 0 ? 'border-l border-[var(--border)]' : ''
                                      } ${
                                        num === n
                                          ? 'bg-[var(--teal-mid)] text-white'
                                          : 'text-[var(--muted)] hover:text-[var(--ink)]'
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
                                      className={`h-8 w-7 tab:h-6 tab:w-5 text-xs font-semibold transition-colors disabled:opacity-35 ${
                                        idx > 0 ? 'border-l border-[var(--border)]' : ''
                                      } ${
                                        mod === val
                                          ? 'bg-[var(--teal-mid)] text-white'
                                          : 'text-[var(--muted)] hover:text-[var(--ink)]'
                                      }`}
                                    >
                                      {glyph}
                                    </Button>
                                  ))}
                                </div>

                                <span
                                  className={`font-num inline-block w-[28px] text-center text-hint tabular-nums ${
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
                                  className={`inline-flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded text-hint font-bold ${
                                    affected
                                      ? 'bg-[var(--teal-mid)] text-white'
                                      : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]'
                                  }`}
                                >
                                  {side}
                                </span>
                              )}
                              <span className="text-hint font-medium text-[var(--muted)]">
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
                                className={`${noSpinnerCls} font-num w-[56px] tab:w-[64px] rounded border bg-[var(--surface)] px-1.5 py-0.5 text-center text-xs tabular-nums text-[var(--ink)] focus:border-[var(--teal)] focus:outline-none read-only:opacity-75 ${
                                  peakImplausible
                                    ? 'border-[var(--amber)] ring-1 ring-[var(--amber)]/40'
                                    : 'border-[var(--border)]'
                                }`}
                              />
                              <span className="text-hint font-medium text-[var(--muted)]">
                                {cfg.unit}
                              </span>

                              {mean !== null && (
                                <span className="inline-flex items-center gap-1 text-hint text-[var(--muted)]">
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
                              className="font-num text-hint leading-tight text-[var(--muted)]/80 tabular-nums"
                            >
                              {prevStrengthText}
                            </div>
                          )}

                          {/* Trials sit directly under their own side */}
                          {isDetailOpen && cfg.showHhd && (
                            <div
                              data-testid={`strength-trials-${entry.name}-${side}`}
                              className="flex flex-col gap-1 border-t border-[var(--border)]/50 pt-1.5"
                            >
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="text-hint font-semibold text-[var(--muted)]">
                                  Trials
                                </span>
                                {mean !== null && (
                                  <span className="font-num text-hint text-[var(--muted)] tabular-nums">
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
                                      className={`${noSpinnerCls} font-num w-[39px] tab:w-[48px] rounded border bg-[var(--surface)] px-1 py-0.5 text-center text-hint tabular-nums text-[var(--ink)] focus:border-[var(--teal)] focus:outline-none ${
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

                  {/* Desktop (>= 1000px): fixed-width difference column + ⋯ ☆ ✕; iPad portrait: ⋯ ☆ ✕ only */}
                  <div className="hidden shrink-0 items-center gap-1 pt-0.5 tab:flex">
                    <div
                      data-testid={`strength-diff-${entry.name}`}
                      className={`font-num hidden w-[88px] shrink-0 text-right text-hint leading-tight tabular-nums desktop:block ${
                        diffFlagged
                          ? 'font-semibold text-[var(--amber-strong)]'
                          : 'text-[var(--muted)]'
                      }`}
                    >
                      {diffParts.length > 0 ? (
                        <>
                          <div>{diffParts[0]}</div>
                          {diffParts[1] && (
                            <div className="text-hint opacity-85">{diffParts[1]}</div>
                          )}
                        </>
                      ) : (
                        <span aria-hidden="true">&nbsp;</span>
                      )}
                    </div>
                    {actionButtons}
                  </div>
                </div>

                {/* Phone & iPad portrait (< 1000px): difference text sits on its own line below R & L */}
                {diffParts.length > 0 && (
                  <div
                    data-testid={`strength-diff-phone-${entry.name}`}
                    className={`font-num flex items-center gap-1.5 text-hint leading-tight tabular-nums desktop:hidden ${
                      diffFlagged
                        ? 'font-semibold text-[var(--amber-strong)]'
                        : 'text-[var(--muted)]'
                    }`}
                  >
                    <span>{diffParts[0]}</span>
                    {diffParts[1] && <span className="text-hint opacity-85">· {diffParts[1]}</span>}
                  </div>
                )}

                {/* Knee Quadriceps / Hamstrings on the dynamometer: shank length (patient's athlete profile) and per-kg figures. Display only. */}
                {cfg.showHhd &&
                  effectiveEntryRegion === 'Knee' &&
                  /^(quadriceps|hamstrings)$/i.test(display.trim()) &&
                  (shank || bodyWeightKg !== undefined) && (
                    <div data-testid={`strength-perkg-${entry.name}`} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      {shank && (!rowTool || rowTool === 'hhd') && <ShankLengthField cm={shank.cm} onSave={shank.onSave} readOnly={readOnly} saveError={shank.error} />}
                      {entry.sides.map((side) => {
                        const r = findSideRow(entry.name, side);
                        const peak = r ? peakOf(r.trials, r.peak) : null;
                        if (peak === null || peak === undefined) return null;
                        const unit = r?.unit ?? cfg.unit;
                        const fig = perKgFigures(rowTool, peak, unit, bodyWeightKg ?? null, shank?.cm);
                        if (!fig) return null;
                        return (
                          <span key={side} className="font-num text-hint tabular-nums text-[var(--muted)]">
                            {side === 'Value' ? '' : `${side} `}
                            {fig}
                            {bodyWeightFrom && (
                              <span className="ml-1 opacity-80" data-testid={`strength-perkg-wt-${entry.name}`}>
                                (wt from {formatDateDM(bodyWeightFrom)})
                              </span>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  )}

                {/* Collapsible row-level options line (only when ⋯ open): MMT/Dynamometer, Unit, Make/Break, Position (capped max-w-64) */}
                {isDetailOpen && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)]/60 pt-2">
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
                          className={`px-2 py-0.5 text-hint font-medium transition-colors ${
                            cfg.showMmt
                              ? 'bg-[var(--teal-mid)] text-white'
                              : 'text-[var(--muted)] hover:text-[var(--ink)]'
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
                          className={`border-l border-[var(--border)] px-2 py-0.5 text-hint font-medium transition-colors ${
                            cfg.showHhd
                              ? 'bg-[var(--teal-mid)] text-white'
                              : 'text-[var(--muted)] hover:text-[var(--ink)]'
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
                            <span className="text-hint text-[var(--muted)]">Test</span>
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
                                  className={`px-2 py-0.5 text-hint font-medium transition-colors ${
                                    idx > 0 ? 'border-l border-[var(--border)]' : ''
                                  } ${
                                    rowMethod === m
                                      ? 'bg-[var(--teal-mid)] text-white'
                                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                                  }`}
                                >
                                  {m === 'make' ? 'Make' : 'Break'}
                                </Button>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Tool (sports spec 6.3): LSI only compares rows with the same tool and position */}
                        <div className="inline-flex items-center gap-1">
                          <span className="text-hint text-[var(--muted)]">Tool</span>
                          <div
                            role="group"
                            aria-label={`${entry.name || 'Muscle'} tool`}
                            className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]"
                          >
                            {STRENGTH_TOOLS.map((t, idx) => (
                              <Button
                                key={t.key}
                                type="button"
                                disabled={readOnly}
                                aria-pressed={rowTool === t.key}
                                onClick={() =>
                                  updateMuscleShared(entry, {
                                    tool: rowTool === t.key ? undefined : t.key,
                                  })
                                }
                                className={`px-2 py-0.5 text-hint font-medium transition-colors ${
                                  idx > 0 ? 'border-l border-[var(--border)]' : ''
                                } ${
                                  rowTool === t.key
                                    ? 'bg-[var(--teal-mid)] text-white'
                                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                                }`}
                              >
                                {t.label}
                              </Button>
                            ))}
                          </div>
                        </div>

                        {/* Position input capped at 16rem (max-w-64), wraps cleanly on narrow screens */}
                        <div className="inline-flex w-full max-w-64 items-center gap-1.5">
                          <span className="shrink-0 text-hint text-[var(--muted)]">Position</span>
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
            </FieldRow>
          );
        })}
      </div>
    </Block>
  );
}
