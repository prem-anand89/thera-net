import { useEffect, useRef, useState } from 'react';
import { isRegionKey } from '@/domain/assessment/upcast';
import { Button } from '@/components/Button';
import { inferRegionFromFindingName } from '@/domain/assessment/keyFindings';
import type { NamedFindingV14, ObjectiveV14, RegionKey, Side } from '@/domain/assessment/payload';
import { REGION_OPTIONS } from '@/domain/assessment/regions';
import { assessmentInputCls, assessmentSelectCls, ChipButton } from './AssessmentControls';
import { useUndoRemove } from './AssessmentRefinements';
import {
  ALL_NEURODYNAMIC_TESTS,
  DERMATOME_POOL,
  faultsForTask,
  FUNC_SCREEN_BY_REGION,
  FUNC_SCREEN_GRADES,
  makePinId,
  MYOTOME_POOL,
  ndtManeuversForTest,
  NEURO_SCREEN_CONFIG,
  NEURODYNAMICS_BY_REGION,
  NEURODYNAMICS_RESULTS,
  neuroScreenGroupForRegion,
  REFLEX_POOL,
  sidesForRegion,
  SPECIAL_TEST_RESULTS,
  SPECIAL_TESTS_BY_REGION,
} from './objectiveCatalogs';

type SpecialTestRow = NonNullable<ObjectiveV14['specialTests']>[number];

/* -------------------------------------------------------------------------- */
/* Special tests                                                               */
/* -------------------------------------------------------------------------- */

interface SpecialEntry {
  id: string;
  test: string;
  side?: 'R' | 'L';
  custom?: boolean;
  entryRegion?: RegionKey;
  regionManual?: boolean;
}

export function ObjectiveSpecialTestsCard({
  region,
  rows,
  onChangeRows,
  readOnly,
  namePrefix = '',
  heading = 'Special tests',
}: {
  region: string;
  rows: readonly SpecialTestRow[];
  onChangeRows: (next: SpecialTestRow[]) => void;
  readOnly: boolean;
  namePrefix?: string;
  heading?: string;
}) {
  const notifyRemove = useUndoRemove();
  const nextIdRef = useRef(1);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const [entries, setEntries] = useState<SpecialEntry[]>(() =>
    rows
      .filter((r) => (namePrefix ? r.test.startsWith(namePrefix) : !r.test.includes(' — ')))
      .map((r) => ({
        id: `st-${nextIdRef.current++}`,
        test: namePrefix ? r.test.slice(namePrefix.length) : r.test,
        side: r.side,
        entryRegion:
          r.region ??
          inferRegionFromFindingName(r.test) ??
          (isRegionKey(region) ? region : undefined),
      })),
  );

  useEffect(() => {
    setEntries((prev) => {
      const existing = new Set(prev.map((e) => e.test));
      const additions: SpecialEntry[] = [];
      for (const r of rows) {
        if (namePrefix && !r.test.startsWith(namePrefix)) continue;
        if (!namePrefix && r.test.includes(' — ')) continue;
        const display = namePrefix ? r.test.slice(namePrefix.length) : r.test;
        if (!display || existing.has(display)) continue;
        existing.add(display);
        additions.push({
          id: `st-${nextIdRef.current++}`,
          test: display,
          side: r.side,
          entryRegion:
            r.region ??
            inferRegionFromFindingName(r.test) ??
            (isRegionKey(region) ? region : undefined),
        });
      }
      return additions.length ? [...prev, ...additions] : prev;
    });
  }, [rows, namePrefix, region]);

  function fullTestName(display: string): string {
    const t = display.trim();
    return namePrefix && t ? `${namePrefix}${t}` : t;
  }

  function findRow(display: string): SpecialTestRow | undefined {
    const key = fullTestName(display);
    return rows.find((r) => r.test === key);
  }

  function addTest(name: string, custom = false) {
    if (!custom && entries.some((e) => e.test === name)) return;
    const entryRegion = isRegionKey(region) ? region : undefined;
    setEntries((prev) => [
      ...prev,
      { id: `st-${nextIdRef.current++}`, test: name, custom, entryRegion },
    ]);
  }

  function setResult(entry: SpecialEntry, result: SpecialTestRow['result']) {
    const key = fullTestName(entry.test);
    if (!key) return;
    const existing = findRow(entry.test);
    if (existing && existing.result === result) {
      onChangeRows(rows.filter((r) => r.test !== key));
      return;
    }
    const rowRegion = entry.entryRegion ?? existing?.region ?? (isRegionKey(region) ? region : undefined);
    const nextRow: SpecialTestRow = {
      test: key,
      result,
      ...(rowRegion ? { region: rowRegion } : {}),
      ...(entry.side ? { side: entry.side } : existing?.side ? { side: existing.side } : {}),
      ...(existing?.note ? { note: existing.note } : {}),
    };
    const idx = rows.findIndex((r) => r.test === key);
    if (idx >= 0) {
      const copy = [...rows];
      copy[idx] = nextRow;
      onChangeRows(copy);
    } else {
      onChangeRows([...rows, nextRow]);
    }
  }

  function setSide(entry: SpecialEntry, side: 'R' | 'L') {
    const nextSide = entry.side === side ? undefined : side;
    setEntries((prev) => prev.map((e) => (e.id === entry.id ? { ...e, side: nextSide } : e)));
    const key = fullTestName(entry.test);
    if (!key) return;
    onChangeRows(
      rows.map((r) => {
        if (r.test !== key) return r;
        const copy = { ...r };
        if (nextSide) copy.side = nextSide;
        else delete copy.side;
        return copy;
      }),
    );
  }

  function renameEntry(entry: SpecialEntry, nextName: string) {
    const oldKey = fullTestName(entry.test);
    const newKey = fullTestName(nextName);
    const inferred = !namePrefix && !entry.regionManual ? inferRegionFromFindingName(nextName) : undefined;
    const nextRegion = entry.regionManual
      ? entry.entryRegion
      : (inferred ?? (isRegionKey(region) ? region : undefined));
    setEntries((prev) =>
      prev.map((e) => (e.id === entry.id ? { ...e, test: nextName, entryRegion: nextRegion } : e)),
    );
    if (oldKey && (oldKey !== newKey || nextRegion !== entry.entryRegion)) {
      onChangeRows(
        rows
          .map((r) => {
            if (r.test !== oldKey) return r;
            const copy: SpecialTestRow = { ...r, test: newKey };
            if (nextRegion) copy.region = nextRegion;
            else delete copy.region;
            return copy;
          })
          .filter((r) => Boolean(r.test)),
      );
    }
  }

  function changeCustomRegion(entry: SpecialEntry, nextRegion: RegionKey | undefined) {
    const key = fullTestName(entry.test);
    setEntries((prev) =>
      prev.map((e) =>
        e.id === entry.id ? { ...e, entryRegion: nextRegion, regionManual: true } : e,
      ),
    );
    if (key) {
      onChangeRows(
        rows.map((r) => {
          if (r.test !== key) return r;
          const copy: SpecialTestRow = { ...r };
          if (nextRegion) copy.region = nextRegion;
          else delete copy.region;
          return copy;
        }),
      );
    }
  }

  function removeEntry(entry: SpecialEntry) {
    const entryIdx = entries.findIndex((e) => e.id === entry.id);
    if (entryIdx < 0) return;
    const key = fullTestName(entry.test);
    const removedRowsWithIdx = key
      ? rows.map((row, idx) => ({ row, idx })).filter((item) => item.row.test === key)
      : [];
    setEntries((prev) => prev.filter((e) => e.id !== entry.id));
    if (key) onChangeRows(rows.filter((r) => r.test !== key));
    notifyRemove(entry.test.trim() || 'special test', () => {
      setEntries((prev) => {
        if (prev.some((e) => e.id === entry.id || (entry.test && e.test === entry.test))) {
          return prev;
        }
        const copy = [...prev];
        copy.splice(Math.min(entryIdx, copy.length), 0, entry);
        return copy;
      });
      if (removedRowsWithIdx.length > 0) {
        const next = [...rowsRef.current];
        for (const { row, idx } of removedRowsWithIdx) {
          if (!next.some((r) => r.test === row.test)) {
            next.splice(Math.min(idx, next.length), 0, row);
          }
        }
        onChangeRows(next);
      }
    });
  }

  const suggestions = region ? (SPECIAL_TESTS_BY_REGION[region] ?? []) : [];
  const activeNames = new Set(entries.map((e) => e.test));

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 tab:p-3.5">
      <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
        {heading}
        <span className="ml-2 font-normal normal-case tracking-normal text-[var(--muted)]/80">
          provocative / diagnostic
        </span>
      </h3>

      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        {suggestions.map((name) => {
          const added = activeNames.has(name);
          return (
            <ChipButton
              key={name}
              selected={added}
              disabled={readOnly || added}
              onClick={() => addTest(name)}
            >
              {added ? `✓ ${name}` : `+ ${name}`}
            </ChipButton>
          );
        })}
        <Button
          type="button"
          disabled={readOnly}
          onClick={() => addTest('', true)}
          className="inline-flex min-h-7 items-center rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--teal)] disabled:opacity-50"
        >
          + Other
        </Button>
      </div>

      {entries.length > 0 && (
        <div className="divide-y divide-[var(--border)]/80 border-t border-[var(--border)]/70">
          {entries.map((entry) => {
            const row = findRow(entry.test);
            const label = entry.test || 'Special test';
            return (
              <div
                key={entry.id}
                className="flex flex-wrap items-center gap-2 py-2 first:pt-2.5 last:pb-0.5"
              >
                <div className="min-w-[140px] flex-1">
                  {entry.custom ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        type="text"
                        disabled={readOnly}
                        aria-label="Custom special test name"
                        placeholder="Test name…"
                        value={entry.test}
                        onChange={(e) => renameEntry(entry, e.target.value)}
                        className={`${assessmentInputCls} min-w-[120px] flex-1 !py-1 !text-xs`}
                      />
                      {!namePrefix && (
                        <select
                          disabled={readOnly}
                          aria-label="Custom special test region"
                          value={entry.entryRegion ?? ''}
                          onChange={(e) =>
                            changeCustomRegion(
                              entry,
                              isRegionKey(e.target.value) ? e.target.value : undefined,
                            )
                          }
                          className={`${assessmentSelectCls} w-[132px] shrink-0 !px-1.5 !py-1 !text-[11px]`}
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
                    <span className="text-xs font-semibold text-[var(--ink)]">{entry.test}</span>
                  )}
                </div>

                {/* Optional side */}
                <div
                  role="group"
                  aria-label={`${label} side`}
                  className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--paper)]"
                >
                  {(['R', 'L'] as const).map((s, idx) => (
                    <Button
                      key={s}
                      type="button"
                      disabled={readOnly}
                      aria-pressed={(row?.side ?? entry.side) === s}
                      onClick={() => setSide(entry, s)}
                      className={`px-2 py-1 text-[11px] font-semibold transition-colors ${
                        idx > 0 ? 'border-l border-[var(--border)]' : ''
                      } ${
                        (row?.side ?? entry.side) === s
                          ? 'bg-[var(--teal-mid)] text-white'
                          : 'text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {s}
                    </Button>
                  ))}
                </div>

                {/* Negative / Positive / Equivocal */}
                <div
                  role="group"
                  aria-label={`${label} result`}
                  className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]"
                >
                  {SPECIAL_TEST_RESULTS.map((res, idx) => {
                    const active = row?.result === res;
                    return (
                      <Button
                        key={res}
                        type="button"
                        disabled={readOnly}
                        aria-pressed={active}
                        onClick={() => setResult(entry, res)}
                        className={`px-2.5 py-1 text-xs font-medium transition-colors ${
                          idx > 0 ? 'border-l border-[var(--border)]' : ''
                        } ${
                          active
                            ? res === 'Positive'
                              ? 'bg-[var(--rust-light)] font-semibold text-[var(--rust)]'
                              : res === 'Equivocal'
                                ? 'bg-[var(--amber-light)] font-semibold text-[var(--amber-strong)]'
                                : 'bg-[var(--teal-mid)] font-semibold text-white'
                            : 'text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {res}
                      </Button>
                    );
                  })}
                </div>

                <Button
                  type="button"
                  disabled={readOnly}
                  aria-label={`Remove ${label}`}
                  onClick={() => removeEntry(entry)}
                  className="rounded-md px-1.5 py-1 text-xs text-[var(--muted)] hover:text-[var(--rust)] disabled:opacity-40"
                >
                  ✕
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Side-aware named scale card (Joint mobility I–IV, Muscle length)            */
/* -------------------------------------------------------------------------- */

interface NamedScaleEntry {
  id: string;
  name: string;
  sides: readonly ('R' | 'L' | 'Value')[];
  custom?: boolean;
}

export function ObjectiveSideScaleCard({
  heading,
  hint,
  region,
  complaintSide,
  suggestions,
  grades,
  rows,
  onChangeRows,
  readOnly,
  placeholder,
}: {
  heading: string;
  hint: string;
  region: string;
  complaintSide?: Side;
  suggestions: readonly string[];
  grades: readonly string[];
  rows: readonly NamedFindingV14[];
  onChangeRows: (next: NamedFindingV14[]) => void;
  readOnly: boolean;
  placeholder: string;
}) {
  const notifyRemove = useUndoRemove();
  const nextIdRef = useRef(1);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const [entries, setEntries] = useState<NamedScaleEntry[]>(() => {
    const seen = new Map<string, ('R' | 'L' | 'Value')[]>();
    for (const r of rows) {
      const cur = seen.get(r.name) ?? [];
      const sd = (r.side === 'R' || r.side === 'L' || r.side === 'Value' ? r.side : 'Value') as
        | 'R'
        | 'L'
        | 'Value';
      if (!cur.includes(sd)) cur.push(sd);
      seen.set(r.name, cur);
    }
    return [...seen.entries()].map(([name, sd]) => ({
      id: `ns-${nextIdRef.current++}`,
      name,
      sides: sd.includes('Value') ? (['Value'] as const) : (['R', 'L'] as const),
    }));
  });

  useEffect(() => {
    setEntries((prev) => {
      const existing = new Set(prev.map((e) => e.name));
      const additions: NamedScaleEntry[] = [];
      for (const r of rows) {
        if (!r.name || existing.has(r.name)) continue;
        existing.add(r.name);
        const sameSides = rows.filter((x) => x.name === r.name).map((x) => x.side ?? 'R');
        additions.push({
          id: `ns-${nextIdRef.current++}`,
          name: r.name,
          sides: sameSides.includes('Value') ? (['Value'] as const) : (['R', 'L'] as const),
        });
      }
      return additions.length ? [...prev, ...additions] : prev;
    });
  }, [rows]);

  function addItem(name: string, custom = false) {
    if (!custom && entries.some((e) => e.name === name)) return;
    setEntries((prev) => [
      ...prev,
      { id: `ns-${nextIdRef.current++}`, name, sides: sidesForRegion(region), custom },
    ]);
  }

  function toggleValue(name: string, side: 'R' | 'L' | 'Value', val: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    const match = (r: NamedFindingV14) => r.name === trimmed && (r.side ?? 'Value') === side;
    const existing = rows.find(match);
    if (existing?.value === val) {
      onChangeRows(rows.filter((r) => !match(r)));
      return;
    }
    const nextItem: NamedFindingV14 = { name: trimmed, side, value: val };
    if (existing) {
      onChangeRows(rows.map((r) => (match(r) ? nextItem : r)));
    } else {
      onChangeRows([...rows, nextItem]);
    }
  }

  function removeEntry(entry: NamedScaleEntry) {
    const entryIdx = entries.findIndex((e) => e.id === entry.id);
    if (entryIdx < 0) return;
    const trimmed = entry.name.trim();
    const removedRowsWithIdx = trimmed
      ? rows.map((row, idx) => ({ row, idx })).filter((item) => item.row.name === trimmed)
      : [];
    setEntries((prev) => prev.filter((e) => e.id !== entry.id));
    if (trimmed) {
      onChangeRows(rows.filter((r) => r.name !== trimmed));
    }
    notifyRemove(trimmed || heading.toLowerCase(), () => {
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
            (r) => r.name === row.name && (r.side ?? 'Value') === (row.side ?? 'Value'),
          );
          if (!exists) next.splice(Math.min(idx, next.length), 0, row);
        }
        onChangeRows(next);
      }
    });
  }

  function renameEntry(entry: NamedScaleEntry, nextName: string) {
    const oldName = entry.name.trim();
    const newName = nextName.trim();
    setEntries((prev) => prev.map((e) => (e.id === entry.id ? { ...e, name: nextName } : e)));
    if (oldName && oldName !== newName) {
      onChangeRows(
        rows
          .map((r) => (r.name === oldName ? { ...r, name: newName } : r))
          .filter((r) => Boolean(r.name)),
      );
    }
  }

  const activeNames = new Set(entries.map((e) => e.name));

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 tab:p-3.5">
      <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
        {heading}
        <span className="ml-2 font-normal normal-case tracking-normal text-[var(--muted)]/80">
          {hint}
        </span>
      </h3>

      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        {suggestions.map((name) => {
          const added = activeNames.has(name);
          return (
            <ChipButton
              key={name}
              selected={added}
              disabled={readOnly || added}
              onClick={() => addItem(name)}
            >
              {added ? `✓ ${name}` : `+ ${name}`}
            </ChipButton>
          );
        })}
        <Button
          type="button"
          disabled={readOnly}
          onClick={() => addItem('', true)}
          className="inline-flex min-h-7 items-center rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--teal)] disabled:opacity-50"
        >
          + Other
        </Button>
      </div>

      {entries.length > 0 && (
        <div className="divide-y divide-[var(--border)]/80 border-t border-[var(--border)]/70">
          {entries.map((entry) => (
            <div key={entry.id} className="py-2 first:pt-2.5 last:pb-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-[120px]">
                  {entry.custom ? (
                    <input
                      type="text"
                      disabled={readOnly}
                      aria-label={`Custom ${heading.toLowerCase()} name`}
                      placeholder={placeholder}
                      value={entry.name}
                      onChange={(e) => renameEntry(entry, e.target.value)}
                      className={`${assessmentInputCls} !py-1 !text-xs`}
                    />
                  ) : (
                    <span className="text-xs font-semibold text-[var(--ink)]">{entry.name}</span>
                  )}
                </div>

                <div className="flex flex-1 flex-wrap items-center gap-2.5">
                  {entry.sides.map((side) => {
                    const cur = rows.find(
                      (r) => r.name === entry.name.trim() && (r.side ?? 'Value') === side,
                    );
                    const affected =
                      (complaintSide === 'Right' && side === 'R') ||
                      (complaintSide === 'Left' && side === 'L') ||
                      complaintSide === 'Bilateral';
                    const ariaName = `${heading} ${entry.name || 'item'} ${side}`;
                    return (
                      <div key={side} className="inline-flex items-center gap-1.5">
                        {side !== 'Value' && (
                          <span
                            className={`inline-flex h-5 w-5 items-center justify-center rounded text-[11px] font-bold ${
                              affected
                                ? 'bg-[var(--teal-mid)] text-white'
                                : 'bg-[var(--paper)] text-[var(--muted)]'
                            }`}
                          >
                            {side}
                          </span>
                        )}
                        <div
                          role="group"
                          aria-label={ariaName}
                          className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]"
                        >
                          {grades.map((g, idx) => (
                            <Button
                              key={g}
                              type="button"
                              disabled={readOnly}
                              aria-pressed={cur?.value === g}
                              onClick={() => toggleValue(entry.name, side, g)}
                              className={`px-2 py-1 text-xs font-medium transition-colors ${
                                idx > 0 ? 'border-l border-[var(--border)]' : ''
                              } ${
                                cur?.value === g
                                  ? 'bg-[var(--teal-mid)] font-semibold text-white'
                                  : 'text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]'
                              }`}
                            >
                              {g}
                            </Button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <Button
                  type="button"
                  disabled={readOnly}
                  aria-label={`Remove ${entry.name || heading}`}
                  onClick={() => removeEntry(entry)}
                  className="ml-auto rounded-md px-1.5 py-1 text-xs text-[var(--muted)] hover:text-[var(--rust)] disabled:opacity-40"
                >
                  ✕
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Functional screening (Good / Fair / Poor + ⭐ Pin)                          */
/* -------------------------------------------------------------------------- */

interface FuncEntry {
  id: string;
  name: string;
  custom?: boolean;
}

type FuncFault = NonNullable<NamedFindingV14['faults']>[number];
type FaultSide = NonNullable<FuncFault['side']>;

const FAULT_SIDE_OPTIONS: readonly { value: FaultSide; label: string }[] = [
  { value: 'R', label: 'R' },
  { value: 'L', label: 'L' },
  { value: 'Bilateral', label: 'Both' },
];

export function ObjectiveFuncScreenCard({
  region,
  rows,
  onChangeRows,
  pinnedIds,
  onTogglePin,
  readOnly,
}: {
  region: string;
  rows: readonly NamedFindingV14[];
  onChangeRows: (next: NamedFindingV14[]) => void;
  pinnedIds: readonly string[];
  onTogglePin: (pinId: string, hasName: boolean) => void;
  readOnly: boolean;
}) {
  const notifyRemove = useUndoRemove();
  const nextIdRef = useRef(1);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const [customFaultDrafts, setCustomFaultDrafts] = useState<Record<string, string>>({});
  const [entries, setEntries] = useState<FuncEntry[]>(() =>
    rows.map((r) => ({ id: `fn-${nextIdRef.current++}`, name: r.name })),
  );

  useEffect(() => {
    setEntries((prev) => {
      const existing = new Set(prev.map((e) => e.name));
      const additions: FuncEntry[] = [];
      for (const r of rows) {
        if (!r.name || existing.has(r.name)) continue;
        existing.add(r.name);
        additions.push({ id: `fn-${nextIdRef.current++}`, name: r.name });
      }
      return additions.length ? [...prev, ...additions] : prev;
    });
  }, [rows]);

  function addItem(name: string, custom = false) {
    if (!custom && entries.some((e) => e.name === name)) return;
    setEntries((prev) => [...prev, { id: `fn-${nextIdRef.current++}`, name, custom }]);
  }

  function cleanRow(row: NamedFindingV14): NamedFindingV14 | null {
    const copy: NamedFindingV14 = { ...row };
    if (!copy.value?.trim()) delete copy.value;
    if (!copy.faults?.length) delete copy.faults;
    if (!copy.value && !copy.faults?.length) return null;
    return copy;
  }

  function toggleValue(name: string, val: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    const existing = rows.find((r) => r.name === trimmed);
    if (existing?.value === val) {
      const updated = cleanRow({ ...existing, value: undefined });
      onChangeRows(
        updated ? rows.map((r) => (r.name === trimmed ? updated : r)) : rows.filter((r) => r.name !== trimmed),
      );
      return;
    }
    const nextItem: NamedFindingV14 = existing ? { ...existing, value: val } : { name: trimmed, value: val };
    if (existing) onChangeRows(rows.map((r) => (r.name === trimmed ? nextItem : r)));
    else onChangeRows([...rows, nextItem]);
  }

  function addFault(taskName: string, faultText: string) {
    const trimmedTask = taskName.trim();
    const trimmedFault = faultText.trim();
    if (!trimmedTask || !trimmedFault) return;
    const existing = rows.find((r) => r.name === trimmedTask);
    const curFaults = existing?.faults ?? [];
    if (curFaults.some((f) => f.fault.toLowerCase() === trimmedFault.toLowerCase())) return;
    const nextFaults: FuncFault[] = [...curFaults, { fault: trimmedFault }];
    const nextRow: NamedFindingV14 = existing
      ? { ...existing, faults: nextFaults }
      : { name: trimmedTask, faults: nextFaults };
    if (existing) onChangeRows(rows.map((r) => (r.name === trimmedTask ? nextRow : r)));
    else onChangeRows([...rows, nextRow]);
  }

  function setFaultSide(taskName: string, faultText: string, side: FaultSide) {
    const trimmedTask = taskName.trim();
    if (!trimmedTask) return;
    onChangeRows(
      rows.map((r) => {
        if (r.name !== trimmedTask || !r.faults?.length) return r;
        const nextFaults = r.faults.map((f) => {
          if (f.fault.toLowerCase() !== faultText.toLowerCase()) return f;
          if (f.side === side) return { fault: f.fault };
          return { fault: f.fault, side };
        });
        return { ...r, faults: nextFaults };
      }),
    );
  }

  function removeFault(taskName: string, faultText: string) {
    const trimmedTask = taskName.trim();
    if (!trimmedTask) return;
    const rowIdx = rows.findIndex((r) => r.name === trimmedTask);
    if (rowIdx < 0) return;
    const existing = rows[rowIdx];
    const curFaults = existing.faults ?? [];
    const faultIdx = curFaults.findIndex((f) => f.fault.toLowerCase() === faultText.toLowerCase());
    if (faultIdx < 0) return;
    const removedFault = curFaults[faultIdx];

    const remainingFaults = curFaults.filter((_, i) => i !== faultIdx);
    const updatedRow = cleanRow({
      ...existing,
      faults: remainingFaults.length ? remainingFaults : undefined,
    });
    if (updatedRow) {
      onChangeRows(rows.map((r, i) => (i === rowIdx ? updatedRow : r)));
    } else {
      onChangeRows(rows.filter((_, i) => i !== rowIdx));
    }

    notifyRemove(`${removedFault.fault} fault`, () => {
      const latest = [...rowsRef.current];
      const idx = latest.findIndex((r) => r.name === trimmedTask);
      if (idx >= 0) {
        const target = latest[idx];
        const existingFaults = [...(target.faults ?? [])];
        if (!existingFaults.some((f) => f.fault.toLowerCase() === removedFault.fault.toLowerCase())) {
          existingFaults.splice(Math.min(faultIdx, existingFaults.length), 0, removedFault);
          latest[idx] = { ...target, faults: existingFaults };
          onChangeRows(latest);
        }
      } else {
        latest.splice(Math.min(rowIdx, latest.length), 0, {
          name: trimmedTask,
          faults: [removedFault],
        });
        onChangeRows(latest);
      }
    });
  }

  function removeEntry(entry: FuncEntry) {
    const entryIdx = entries.findIndex((e) => e.id === entry.id);
    if (entryIdx < 0) return;
    const trimmed = entry.name.trim();
    const removedRowsWithIdx = trimmed
      ? rows.map((row, idx) => ({ row, idx })).filter((item) => item.row.name === trimmed)
      : [];
    setEntries((prev) => prev.filter((e) => e.id !== entry.id));
    if (trimmed) onChangeRows(rows.filter((r) => r.name !== trimmed));
    notifyRemove(trimmed || 'functional screen', () => {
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
          if (!next.some((r) => r.name === row.name)) {
            next.splice(Math.min(idx, next.length), 0, row);
          }
        }
        onChangeRows(next);
      }
    });
  }

  function renameEntry(entry: FuncEntry, nextName: string) {
    const oldName = entry.name.trim();
    const newName = nextName.trim();
    setEntries((prev) => prev.map((e) => (e.id === entry.id ? { ...e, name: nextName } : e)));
    if (oldName && oldName !== newName) {
      onChangeRows(
        rows
          .map((r) => (r.name === oldName ? { ...r, name: newName } : r))
          .filter((r) => Boolean(r.name)),
      );
    }
  }

  const regionalSuggestions = region ? (FUNC_SCREEN_BY_REGION[region] ?? []) : [];
  const suggestions = regionalSuggestions.includes('Gait')
    ? regionalSuggestions
    : [...regionalSuggestions, 'Gait'];
  const activeNames = new Set(entries.map((e) => e.name));

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 tab:p-3.5">
      <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
        Functional screening
        <span className="ml-2 font-normal normal-case tracking-normal text-[var(--muted)]/80">
          loaded / compound movement quality &amp; faults
        </span>
      </h3>

      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        {suggestions.map((name) => {
          const added = activeNames.has(name);
          return (
            <ChipButton
              key={name}
              selected={added}
              disabled={readOnly || added}
              onClick={() => addItem(name)}
            >
              {added ? `✓ ${name}` : `+ ${name}`}
            </ChipButton>
          );
        })}
        <Button
          type="button"
          disabled={readOnly}
          onClick={() => addItem('', true)}
          className="inline-flex min-h-7 items-center rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--teal)] disabled:opacity-50"
        >
          + Other
        </Button>
      </div>

      {entries.length > 0 && (
        <div className="divide-y divide-[var(--border)]/80 border-t border-[var(--border)]/70">
          {entries.map((entry) => {
            const trimmedName = entry.name.trim();
            const cur = rows.find((r) => r.name === trimmedName);
            const pinId = makePinId('func', region, entry.name);
            const isPinned = pinnedIds.includes(pinId);
            const label = entry.name || 'Functional screen';
            const suggestedFaults = faultsForTask(trimmedName);
            const activeFaults = cur?.faults ?? [];
            const activeFaultSet = new Set(activeFaults.map((f) => f.fault.toLowerCase()));
            const unselectedSuggestions = suggestedFaults.filter(
              (f) => !activeFaultSet.has(f.toLowerCase()),
            );
            const customDraft = customFaultDrafts[entry.id] ?? '';

            const submitCustomFault = () => {
              const trimmedFault = customDraft.trim();
              if (!trimmedFault || !trimmedName) return;
              addFault(trimmedName, trimmedFault);
              setCustomFaultDrafts((prev) => ({ ...prev, [entry.id]: '' }));
            };

            return (
              <div key={entry.id} className="space-y-2 py-2.5 first:pt-2.5 last:pb-1">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-[140px] flex-1">
                    {entry.custom ? (
                      <input
                        type="text"
                        disabled={readOnly}
                        aria-label="Custom functional screen name"
                        placeholder="Test / activity name…"
                        value={entry.name}
                        onChange={(e) => renameEntry(entry, e.target.value)}
                        className={`${assessmentInputCls} !py-1 !text-xs`}
                      />
                    ) : (
                      <span className="text-xs font-semibold text-[var(--ink)]">{entry.name}</span>
                    )}
                  </div>

                  <div
                    role="group"
                    aria-label={`${label} quality`}
                    className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]"
                  >
                    {FUNC_SCREEN_GRADES.map((g, idx) => (
                      <Button
                        key={g}
                        type="button"
                        disabled={readOnly}
                        aria-pressed={cur?.value === g}
                        onClick={() => toggleValue(entry.name, g)}
                        className={`px-2.5 py-1 text-xs font-medium transition-colors ${
                          idx > 0 ? 'border-l border-[var(--border)]' : ''
                        } ${
                          cur?.value === g
                            ? 'bg-[var(--teal-mid)] font-semibold text-white'
                            : 'text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {g}
                      </Button>
                    ))}
                  </div>

                  <Button
                    type="button"
                    disabled={readOnly}
                    aria-label={`Pin ${label} for follow-up`}
                    aria-pressed={isPinned}
                    title="Pin to re-measure at every visit"
                    onClick={() => onTogglePin(pinId, Boolean(trimmedName))}
                    className={`rounded-md px-1.5 py-1 text-sm leading-none transition-colors disabled:opacity-40 ${
                      isPinned
                        ? 'text-[var(--amber-strong)]'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {isPinned ? '★' : '☆'}
                  </Button>

                  <Button
                    type="button"
                    disabled={readOnly}
                    aria-label={`Remove ${label}`}
                    onClick={() => removeEntry(entry)}
                    className="rounded-md px-1.5 py-1 text-xs text-[var(--muted)] hover:text-[var(--rust)] disabled:opacity-40"
                  >
                    ✕
                  </Button>
                </div>

                {/* Movement faults under this task (each with optional R / L / Both side) */}
                {trimmedName && (activeFaults.length > 0 || !readOnly) && (
                  <div
                    data-testid={`func-faults-${trimmedName}`}
                    className="space-y-1.5 rounded-lg bg-[var(--paper)]/70 px-2.5 py-2"
                  >
                    {activeFaults.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {activeFaults.map((f) => (
                          <div
                            key={f.fault}
                            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--teal)]/40 bg-[var(--teal-light)]/55 py-0.5 pl-2.5 pr-1 text-[11px] font-medium text-[var(--ink)]"
                          >
                            <span>{f.fault}</span>
                            <div
                              role="group"
                              aria-label={`${label} ${f.fault} side`}
                              className="inline-flex overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface)]"
                            >
                              {FAULT_SIDE_OPTIONS.map((opt, idx) => {
                                const active = f.side === opt.value;
                                return (
                                  <Button
                                    key={opt.value}
                                    type="button"
                                    disabled={readOnly}
                                    aria-pressed={active}
                                    onClick={() => setFaultSide(trimmedName, f.fault, opt.value)}
                                    className={`px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                                      idx > 0 ? 'border-l border-[var(--border)]' : ''
                                    } ${
                                      active
                                        ? 'bg-[var(--teal-mid)] text-white'
                                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                                    }`}
                                  >
                                    {opt.label}
                                  </Button>
                                );
                              })}
                            </div>
                            {!readOnly && (
                              <Button
                                type="button"
                                aria-label={`Remove ${f.fault} fault`}
                                onClick={() => removeFault(trimmedName, f.fault)}
                                className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] text-[var(--muted)] hover:text-[var(--rust)]"
                              >
                                ✕
                              </Button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {!readOnly && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {unselectedSuggestions.map((fault) => (
                          <Button
                            key={fault}
                            type="button"
                            onClick={() => addFault(trimmedName, fault)}
                            className="inline-flex min-h-6 items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)] transition-colors hover:border-[var(--teal)] hover:text-[var(--ink)]"
                          >
                            + {fault}
                          </Button>
                        ))}

                        <span className="inline-flex items-center gap-1">
                          <input
                            type="text"
                            aria-label={`Add custom fault for ${label}`}
                            placeholder="+ fault…"
                            value={customDraft}
                            onChange={(e) =>
                              setCustomFaultDrafts((prev) => ({
                                ...prev,
                                [entry.id]: e.target.value,
                              }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                submitCustomFault();
                              }
                            }}
                            className={`${assessmentInputCls} w-[132px] !px-2 !py-0.5 !text-[11px]`}
                          />
                          {customDraft.trim() && (
                            <Button
                              type="button"
                              onClick={submitCustomFault}
                              className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--teal)] hover:text-[var(--teal-strong)]"
                            >
                              Add
                            </Button>
                          )}
                        </span>
                      </div>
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

/* -------------------------------------------------------------------------- */
/* Neurodynamics (writes objective.neurodynamics: NamedFindingV14[])           */
/* -------------------------------------------------------------------------- */

interface NdtDraft {
  id: string;
  name: string;
  side?: 'R' | 'L';
  value?: string;
  repro?: string;
  maneuver?: string;
  diffResult?: string;
  extraNote?: string;
}

function buildNdtNote(d: NdtDraft): string | undefined {
  const parts: string[] = [];
  if (d.repro && d.repro !== 'None') parts.push(d.repro);
  if (d.repro && d.repro !== 'None' && d.maneuver && d.diffResult) {
    const interp =
      d.diffResult === 'No change'
        ? 'neural origin less likely'
        : 'neural origin supported';
    parts.push(`${d.maneuver}: ${d.diffResult} (${interp})`);
  }
  if (d.extraNote?.trim()) parts.push(d.extraNote.trim());
  return parts.length ? parts.join(' · ') : undefined;
}

export function ObjectiveNeurodynamicsCard({
  region,
  rows,
  onChangeRows,
  readOnly,
}: {
  region: string;
  rows: readonly NamedFindingV14[];
  onChangeRows: (next: NamedFindingV14[]) => void;
  readOnly: boolean;
}) {
  const notifyRemove = useUndoRemove();
  const nextIdRef = useRef(1);
  const options = (region && NEURODYNAMICS_BY_REGION[region]) || ALL_NEURODYNAMIC_TESTS;
  const [drafts, setDrafts] = useState<NdtDraft[]>(() =>
    rows.map((r) => ({
      id: `ndt-${nextIdRef.current++}`,
      name: r.name,
      side: r.side === 'R' || r.side === 'L' ? r.side : undefined,
      value: r.value,
      extraNote: r.note,
    })),
  );
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;

  function commit(nextDrafts: NdtDraft[]) {
    setDrafts(nextDrafts);
    const out: NamedFindingV14[] = [];
    for (const d of nextDrafts) {
      if (!d.name.trim() || !d.value) continue;
      const note = buildNdtNote(d);
      out.push({
        name: d.name.trim(),
        ...(d.side ? { side: d.side } : {}),
        value: d.value,
        ...(note ? { note } : {}),
      });
    }
    onChangeRows(out);
  }

  function addRow() {
    const defaultTest = options[0] ?? ALL_NEURODYNAMIC_TESTS[0];
    setDrafts((prev) => [
      ...prev,
      { id: `ndt-${nextIdRef.current++}`, name: defaultTest },
    ]);
  }

  function updateDraft(id: string, patch: Partial<NdtDraft>) {
    commit(drafts.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  }

  function removeDraft(id: string) {
    const removedIdx = drafts.findIndex((d) => d.id === id);
    if (removedIdx < 0) return;
    const removed = drafts[removedIdx];
    commit(drafts.filter((d) => d.id !== id));
    notifyRemove(removed.name.trim() || 'neurodynamic test', () => {
      const cur = [...draftsRef.current];
      if (cur.some((d) => d.id === removed.id)) return;
      cur.splice(Math.min(removedIdx, cur.length), 0, removed);
      commit(cur);
    });
  }

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 tab:p-3.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
          Neurodynamics
          <span className="ml-2 font-normal normal-case tracking-normal text-[var(--muted)]/80">
            NDT &amp; structural differentiation
          </span>
        </h3>
        <Button
          type="button"
          disabled={readOnly}
          onClick={addRow}
          className="rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--teal)] disabled:opacity-50"
        >
          + Add neurodynamic test
        </Button>
      </div>

      {drafts.length > 0 && (
        <div className="divide-y divide-[var(--border)]/80 border-t border-[var(--border)]/70">
          {drafts.map((d, idx) => {
            const maneuvers = ndtManeuversForTest(d.name);
            const showDiff = d.repro === 'Concordant' || d.repro === 'Discordant';
            return (
              <div key={d.id} className="space-y-2 py-2.5 first:pt-2.5 last:pb-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    disabled={readOnly}
                    aria-label={`Neurodynamic test ${idx + 1}`}
                    value={d.name}
                    onChange={(e) => updateDraft(d.id, { name: e.target.value })}
                    className={`${assessmentSelectCls} !py-1 !text-xs`}
                  >
                    {Array.from(new Set([...options, ...ALL_NEURODYNAMIC_TESTS])).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>

                  <div
                    role="group"
                    aria-label={`Neurodynamic test ${idx + 1} side`}
                    className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--paper)]"
                  >
                    {(['R', 'L'] as const).map((s, sIdx) => (
                      <Button
                        key={s}
                        type="button"
                        disabled={readOnly}
                        aria-pressed={d.side === s}
                        onClick={() => updateDraft(d.id, { side: d.side === s ? undefined : s })}
                        className={`px-2 py-1 text-[11px] font-semibold ${
                          sIdx > 0 ? 'border-l border-[var(--border)]' : ''
                        } ${
                          d.side === s
                            ? 'bg-[var(--teal-mid)] text-white'
                            : 'text-[var(--muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {s}
                      </Button>
                    ))}
                  </div>

                  <div
                    role="group"
                    aria-label={`Neurodynamic test ${idx + 1} result`}
                    className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]"
                  >
                    {NEURODYNAMICS_RESULTS.map((res, rIdx) => (
                      <Button
                        key={res}
                        type="button"
                        disabled={readOnly}
                        aria-pressed={d.value === res}
                        onClick={() =>
                          updateDraft(d.id, { value: d.value === res ? undefined : res })
                        }
                        className={`px-2.5 py-1 text-xs font-medium ${
                          rIdx > 0 ? 'border-l border-[var(--border)]' : ''
                        } ${
                          d.value === res
                            ? res === 'Positive'
                              ? 'bg-[var(--rust-light)] font-semibold text-[var(--rust)]'
                              : res === 'Equivocal'
                                ? 'bg-[var(--amber-light)] font-semibold text-[var(--amber-strong)]'
                                : 'bg-[var(--teal-mid)] font-semibold text-white'
                            : 'text-[var(--muted)] hover:bg-[var(--paper)]'
                        }`}
                      >
                        {res}
                      </Button>
                    ))}
                  </div>

                  <Button
                    type="button"
                    disabled={readOnly}
                    aria-label={`Remove neurodynamic test ${idx + 1}`}
                    onClick={() => removeDraft(d.id)}
                    className="ml-auto rounded-md px-1.5 py-1 text-xs text-[var(--muted)] hover:text-[var(--rust)] disabled:opacity-40"
                  >
                    ✕
                  </Button>
                </div>

                {/* Structural differentiation + notes */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    disabled={readOnly}
                    aria-label={`Neurodynamic test ${idx + 1} symptom reproduction`}
                    value={d.repro ?? ''}
                    onChange={(e) =>
                      updateDraft(d.id, {
                        repro: e.target.value || undefined,
                        maneuver:
                          e.target.value === 'Concordant' || e.target.value === 'Discordant'
                            ? (d.maneuver ?? maneuvers[0])
                            : undefined,
                      })
                    }
                    className={`${assessmentSelectCls} !py-1 !text-xs`}
                  >
                    <option value="">Symptom reproduction…</option>
                    <option value="None">None</option>
                    <option value="Concordant">Concordant</option>
                    <option value="Discordant">Discordant</option>
                  </select>

                  {showDiff && (
                    <>
                      <select
                        disabled={readOnly}
                        aria-label={`Neurodynamic test ${idx + 1} distant maneuver`}
                        value={d.maneuver ?? maneuvers[0]}
                        onChange={(e) => updateDraft(d.id, { maneuver: e.target.value })}
                        className={`${assessmentSelectCls} !py-1 !text-xs`}
                      >
                        {maneuvers.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>

                      <div
                        role="group"
                        aria-label={`Neurodynamic test ${idx + 1} differentiation response`}
                        className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]"
                      >
                        {(['Symptoms increased', 'Symptoms decreased', 'No change'] as const).map(
                          (opt, oIdx) => {
                            const short =
                              opt === 'Symptoms increased'
                                ? 'Increased'
                                : opt === 'Symptoms decreased'
                                  ? 'Decreased'
                                  : 'No change';
                            return (
                              <Button
                                key={opt}
                                type="button"
                                disabled={readOnly}
                                aria-pressed={d.diffResult === opt}
                                onClick={() =>
                                  updateDraft(d.id, {
                                    diffResult: d.diffResult === opt ? undefined : opt,
                                  })
                                }
                                className={`px-2 py-1 text-[11px] font-medium ${
                                  oIdx > 0 ? 'border-l border-[var(--border)]' : ''
                                } ${
                                  d.diffResult === opt
                                    ? 'bg-[var(--teal-mid)] font-semibold text-white'
                                    : 'text-[var(--muted)] hover:bg-[var(--paper)]'
                                }`}
                              >
                                {short}
                              </Button>
                            );
                          },
                        )}
                      </div>
                    </>
                  )}

                  <input
                    type="text"
                    disabled={readOnly}
                    aria-label={`Neurodynamic test ${idx + 1} notes`}
                    placeholder="Provoking range / notes (optional)"
                    value={d.extraNote ?? ''}
                    onChange={(e) => updateDraft(d.id, { extraNote: e.target.value })}
                    className={`${assessmentInputCls} min-w-[180px] flex-1 !py-1 !text-xs`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Neuro screen (dermatomes / myotomes / reflexes, region-filtered)            */
/* -------------------------------------------------------------------------- */

type NeuroLevelMap = Record<string, { R?: string; L?: string }>;

function asLevelMap(raw: unknown): NeuroLevelMap {
  if (!raw || typeof raw !== 'object') return {};
  return raw as NeuroLevelMap;
}

export function ObjectiveNeuroScreenCard({
  region,
  neuroScreen,
  onChangeNeuroScreen,
  readOnly,
}: {
  region: string;
  neuroScreen: ObjectiveV14['neuroScreen'];
  onChangeNeuroScreen: (next: ObjectiveV14['neuroScreen']) => void;
  readOnly: boolean;
}) {
  const notifyRemove = useUndoRemove();
  const neuroScreenRef = useRef(neuroScreen);
  neuroScreenRef.current = neuroScreen;
  const dermMap = asLevelMap(neuroScreen?.dermatomes);
  const myoMap = asLevelMap(neuroScreen?.myotomes);
  const reflexMap = asLevelMap(neuroScreen?.reflexes);

  const [dermRows, setDermRows] = useState<string[]>(() => {
    const grp = neuroScreenGroupForRegion(region);
    const seed = new Set<string>(Object.keys(dermMap));
    if (grp) NEURO_SCREEN_CONFIG[grp].dermatomes.forEach((d) => seed.add(d));
    return [...seed];
  });
  const [myoRows, setMyoRows] = useState<string[]>(() => {
    const grp = neuroScreenGroupForRegion(region);
    const seed = new Set<string>(Object.keys(myoMap));
    if (grp) NEURO_SCREEN_CONFIG[grp].myotomes.forEach((m) => seed.add(m));
    return [...seed];
  });
  const [reflexRows, setReflexRows] = useState<string[]>(() => {
    const grp = neuroScreenGroupForRegion(region);
    const seed = new Set<string>(Object.keys(reflexMap));
    if (grp) NEURO_SCREEN_CONFIG[grp].reflexes.forEach((r) => seed.add(r));
    return [...seed];
  });

  // Additive region refresh (never removes existing rows)
  useEffect(() => {
    const grp = neuroScreenGroupForRegion(region);
    if (!grp) return;
    const cfg = NEURO_SCREEN_CONFIG[grp];
    setDermRows((prev) => Array.from(new Set([...prev, ...cfg.dermatomes])));
    setMyoRows((prev) => Array.from(new Set([...prev, ...cfg.myotomes])));
    setReflexRows((prev) => Array.from(new Set([...prev, ...cfg.reflexes])));
  }, [region]);

  function setGrade(
    group: 'dermatomes' | 'myotomes' | 'reflexes',
    level: string,
    side: 'R' | 'L',
    val: string,
  ) {
    const curMap = asLevelMap(neuroScreen?.[group]);
    const prevSides = curMap[level] ?? {};
    const nextSides = { ...prevSides };
    if (nextSides[side] === val) delete nextSides[side];
    else nextSides[side] = val;

    const nextGroupMap: NeuroLevelMap = { ...curMap };
    if (nextSides.R || nextSides.L) nextGroupMap[level] = nextSides;
    else delete nextGroupMap[level];

    const nextNs: NonNullable<ObjectiveV14['neuroScreen']> = { ...(neuroScreen ?? {}) };
    if (Object.keys(nextGroupMap).length > 0) nextNs[group] = nextGroupMap;
    else delete nextNs[group];

    const hasAny =
      Object.keys(asLevelMap(nextNs.dermatomes)).length > 0 ||
      Object.keys(asLevelMap(nextNs.myotomes)).length > 0 ||
      Object.keys(asLevelMap(nextNs.reflexes)).length > 0;
    onChangeNeuroScreen(hasAny ? nextNs : undefined);
  }

  function removeLevel(group: 'dermatomes' | 'myotomes' | 'reflexes', level: string) {
    const currentList =
      group === 'dermatomes' ? dermRows : group === 'myotomes' ? myoRows : reflexRows;
    const removedIdx = currentList.indexOf(level);
    if (group === 'dermatomes') setDermRows((p) => p.filter((x) => x !== level));
    if (group === 'myotomes') setMyoRows((p) => p.filter((x) => x !== level));
    if (group === 'reflexes') setReflexRows((p) => p.filter((x) => x !== level));

    const curMap = asLevelMap(neuroScreen?.[group]);
    const removedVal = curMap[level];
    if (removedVal) {
      const nextGroupMap = { ...curMap };
      delete nextGroupMap[level];
      const nextNs: NonNullable<ObjectiveV14['neuroScreen']> = { ...(neuroScreen ?? {}) };
      if (Object.keys(nextGroupMap).length > 0) nextNs[group] = nextGroupMap;
      else delete nextNs[group];
      const hasAny =
        Object.keys(asLevelMap(nextNs.dermatomes)).length > 0 ||
        Object.keys(asLevelMap(nextNs.myotomes)).length > 0 ||
        Object.keys(asLevelMap(nextNs.reflexes)).length > 0;
      onChangeNeuroScreen(hasAny ? nextNs : undefined);
    }

    notifyRemove(level, () => {
      const restoreInto = (p: string[]) => {
        if (p.includes(level)) return p;
        const copy = [...p];
        copy.splice(removedIdx >= 0 ? Math.min(removedIdx, copy.length) : copy.length, 0, level);
        return copy;
      };
      if (group === 'dermatomes') setDermRows(restoreInto);
      if (group === 'myotomes') setMyoRows(restoreInto);
      if (group === 'reflexes') setReflexRows(restoreInto);

      if (removedVal) {
        const latestNs = neuroScreenRef.current ?? {};
        const latestMap = asLevelMap(latestNs[group]);
        onChangeNeuroScreen({
          ...latestNs,
          [group]: { ...latestMap, [level]: removedVal },
        });
      }
    });
  }

  function applyPreset(preset: 'ul' | 'll' | 'reflex') {
    if (preset === 'ul') {
      setDermRows((p) => Array.from(new Set([...p, ...NEURO_SCREEN_CONFIG.cervical.dermatomes])));
      setMyoRows((p) => Array.from(new Set([...p, ...NEURO_SCREEN_CONFIG.cervical.myotomes])));
    } else if (preset === 'll') {
      setDermRows((p) => Array.from(new Set([...p, ...NEURO_SCREEN_CONFIG.lumbar.dermatomes])));
      setMyoRows((p) => Array.from(new Set([...p, ...NEURO_SCREEN_CONFIG.lumbar.myotomes])));
    } else {
      setReflexRows((p) => Array.from(new Set([...p, ...REFLEX_POOL])));
    }
  }

  function renderGroup(
    title: string,
    group: 'dermatomes' | 'myotomes' | 'reflexes',
    levels: readonly string[],
    pool: readonly string[],
    options: readonly string[],
    map: NeuroLevelMap,
    onAddLevel: (lvl: string) => void,
  ) {
    const unused = pool.filter((p) => !levels.includes(p));
    return (
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
            {title}
          </span>
          {unused.length > 0 && (
            <select
              disabled={readOnly}
              aria-label={`Add ${title.toLowerCase()} level`}
              value=""
              onChange={(e) => {
                if (e.target.value) onAddLevel(e.target.value);
              }}
              className={`${assessmentSelectCls} !py-0.5 !text-xs`}
            >
              <option value="">+ Add level…</option>
              {unused.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="divide-y divide-[var(--border)]/70 border-t border-[var(--border)]/60">
        {levels.map((lvl) => {
          const vals = map[lvl] ?? {};
          return (
            <div
              key={lvl}
              className="flex flex-wrap items-center gap-2 py-1.5"
            >
              <span className="min-w-[140px] text-xs font-semibold text-[var(--ink)]">{lvl}</span>
              <div className="flex flex-1 flex-wrap items-center gap-2.5">
                {(['R', 'L'] as const).map((side) => (
                  <div key={side} className="inline-flex items-center gap-1">
                    <span className="text-[11px] font-bold text-[var(--muted)]">{side}</span>
                    <div
                      role="group"
                      aria-label={`${title} ${lvl} ${side}`}
                      className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]"
                    >
                      {options.map((opt, oIdx) => (
                        <Button
                          key={opt}
                          type="button"
                          disabled={readOnly}
                          aria-pressed={vals[side] === opt}
                          onClick={() => setGrade(group, lvl, side, opt)}
                          className={`font-num px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                            oIdx > 0 ? 'border-l border-[var(--border)]' : ''
                          } ${
                            vals[side] === opt
                              ? 'bg-[var(--teal-mid)] font-semibold text-white'
                              : 'text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]'
                          }`}
                        >
                          {opt}
                        </Button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <Button
                type="button"
                disabled={readOnly}
                aria-label={`Remove ${lvl}`}
                onClick={() => removeLevel(group, lvl)}
                className="rounded px-1 text-xs text-[var(--muted)] hover:text-[var(--rust)]"
              >
                ✕
              </Button>
            </div>
          );
        })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 tab:p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
          Neurological screen
          <span className="ml-2 font-normal normal-case tracking-normal text-[var(--muted)]/80">
            dermatomes, myotomes &amp; reflexes (untouched rows stay absent)
          </span>
        </h3>
      </div>

      {/* Additive presets — never auto-mark normal */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-[var(--muted)]">Add rows:</span>
        <Button
          type="button"
          disabled={readOnly}
          onClick={() => applyPreset('ul')}
          className="rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--teal)]"
        >
          + Upper limb (C5–T1)
        </Button>
        <Button
          type="button"
          disabled={readOnly}
          onClick={() => applyPreset('ll')}
          className="rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--teal)]"
        >
          + Lower limb (L2–S2)
        </Button>
        <Button
          type="button"
          disabled={readOnly}
          onClick={() => applyPreset('reflex')}
          className="rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--teal)]"
        >
          + Standard reflexes
        </Button>
      </div>

      {renderGroup(
        'Dermatomes',
        'dermatomes',
        dermRows,
        DERMATOME_POOL,
        ['Normal', 'Reduced', 'Absent'],
        dermMap,
        (lvl) => setDermRows((p) => (p.includes(lvl) ? p : [...p, lvl])),
      )}
      {renderGroup(
        'Myotomes',
        'myotomes',
        myoRows,
        MYOTOME_POOL,
        ['0', '1', '2', '3', '4', '5'],
        myoMap,
        (lvl) => setMyoRows((p) => (p.includes(lvl) ? p : [...p, lvl])),
      )}
      {renderGroup(
        'Reflexes',
        'reflexes',
        reflexRows,
        REFLEX_POOL,
        ['0', '1+', '2+', '3+', '4+'],
        reflexMap,
        (lvl) => setReflexRows((p) => (p.includes(lvl) ? p : [...p, lvl])),
      )}
    </div>
  );
}
