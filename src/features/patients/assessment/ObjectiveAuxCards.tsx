import type { RetestItem } from '@/domain/assessment/retest';
import { useEffect, useRef, useState } from 'react';
import { isRegionKey } from '@/domain/assessment/upcast';
import { Button } from '@/components/Button';
import { splitExamItems } from '@/domain/assessment/areaExamItems';
import { glideJoint, withGlide } from '@/domain/assessment/glides';
import { inferRegionFromFindingName } from '@/domain/assessment/keyFindings';
import {
  neuroTone,
  UMN_REGIONS,
  UMN_SIGNS,
  type UmnResult,
  type UmnSigns,
} from '@/domain/assessment/neuroScreen';
import type { NamedFindingV14, ObjectiveV14, RegionKey, Side } from '@/domain/assessment/payload';
import { regionPrefix, splitRegionPrefix, storedRowName } from '@/domain/assessment/regionPrefix';
import { regionLabel } from '@/domain/assessment/regions';
import {
  assessmentInputCls,
  assessmentSelectCls,
  Block,
  ChipButton,
  FieldRow,
  InlinePlusToggle,
  REVEAL_HIGHLIGHT_CLS,
  REVEAL_SCROLL_MT,
  ScaleKeyButton,
  useRevealFocus,
} from './AssessmentControls';
import { useUndoRemove } from './AssessmentRefinements';
import { ExamAreaSelect } from './ExamAreaSelect';
import { type Tone } from './assessmentColours';
import { MMT_SCALE_KEY, REFLEX_SCALE_KEY, type ScaleKeyRow } from './scaleKeys';

const GRADE_ACTIVE_TONE: Record<Tone, string> = {
  neutral: 'bg-[var(--teal-mid)] font-semibold text-white',
  clear: 'bg-[var(--moss-light)] font-semibold text-[var(--moss-strong)]',
  caution: 'bg-[var(--amber-light)] font-semibold text-[var(--amber-strong)]',
  concern: 'bg-[var(--rust-light)] font-semibold text-[var(--rust-text)]',
};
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
  gradesForSpecialTest,
  SPECIAL_TESTS_BY_REGION,
  SPECIAL_TESTS_MORE_BY_REGION,
} from './objectiveCatalogs';

type SpecialTestRow = NonNullable<ObjectiveV14['specialTests']>[number];

/* -------------------------------------------------------------------------- */
/* Special tests                                                               */
/* -------------------------------------------------------------------------- */

interface SpecialEntry {
  id: string;
  test: string;
  custom?: boolean;
  entryRegion?: RegionKey;
  /** Non-primary region prefix owned by this entry (set when created under a secondary activeRegion or loaded with a prefix). */
  prefixRegion?: RegionKey;
  regionManual?: boolean;
  /** Spine regions: right and left (true) or one result (false), once the therapist chose. */
  sided?: boolean;
}

export function ObjectiveSpecialTestsCard({
  region,
  primaryRegion,
  activeRegion,
  secondaryRegions,
  complaintSide,
  sideFor,
  rows,
  onChangeRows,
  readOnly,
  heading = 'Special tests',
  retest,
  complaintAreas,
  problems,
  heldTests,
}: {
  region: string;
  primaryRegion?: RegionKey | '';
  activeRegion?: RegionKey | '';
  secondaryRegions?: readonly RegionKey[];
  complaintSide?: Side;
  /** The involved side for a row's region (each complaint has its own); falls back to `complaintSide`. */
  sideFor?: (region: string | undefined) => Side | undefined;
  rows: readonly SpecialTestRow[];
  onChangeRows: (next: SpecialTestRow[]) => void;
  readOnly: boolean;
  heading?: string;
  /** "Re-test from last assessment" requests: empty entries are added (local only, nothing is stored until a result is chosen). */
  retest?: readonly RetestItem[];
  /** The chief complaint's areas: tests for them come first, the rest behind "+ More tests". */
  complaintAreas?: readonly string[];
  /** Problem tags (e.g. headFaceProblems): matching tests come first, the rest behind "+ More tests". */
  problems?: readonly string[];
  /** Knee tests not to suggest now (a fresh meniscus repair). */
  heldTests?: (tests: readonly string[]) => string[];
}) {
  const notifyRemove = useUndoRemove();
  const [showMoreTests, setShowMoreTests] = useState(false);
  const { reveal, isHighlighted } = useRevealFocus();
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

  const [entries, setEntries] = useState<SpecialEntry[]>(() => {
    const seen = new Set<string>();
    const list: SpecialEntry[] = [];
    for (const r of rows) {
      const stored = r.test;
      if (!stored || seen.has(stored)) continue;
      seen.add(stored);
      list.push({
        id: `st-${nextIdRef.current++}`,
        test: stored,
        entryRegion:
          splitRegionPrefix(stored).region ??
          r.region ??
          inferRegionFromFindingName(stored) ??
          (resolvedPrimary || undefined),
      });
    }
    return list;
  });

  useEffect(() => {
    setEntries((prev) => {
      const existing = new Set(prev.map((e) => e.test));
      const additions: SpecialEntry[] = [];
      for (const r of rows) {
        const stored = r.test;
        if (!stored || existing.has(stored)) continue;
        existing.add(stored);
        additions.push({
          id: `st-${nextIdRef.current++}`,
          test: stored,
          entryRegion:
            splitRegionPrefix(stored).region ??
            r.region ??
            inferRegionFromFindingName(stored) ??
            (resolvedPrimary || undefined),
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
      const existing = new Set(prev.map((e) => e.test));
      const additions: SpecialEntry[] = fresh
        .filter((i) => !existing.has(i.name))
        .map((i) => ({
          id: `st-${nextIdRef.current++}`,
          test: i.name,
          entryRegion: i.region ?? (resolvedPrimary || undefined),
        }));
      return additions.length ? [...prev, ...additions] : prev;
    });
  }, [retest, resolvedPrimary]);

  useEffect(() => {
    if (!secondaryRegions) return;
    setEntries((prev) => {
      const next = prev.filter((e) => {
        const prefixReg = splitRegionPrefix(e.test).region;
        if (!prefixReg) return true;
        return prefixReg === resolvedPrimary || secondaryRegions.includes(prefixReg);
      });
      return next.length === prev.length ? prev : next;
    });
  }, [secondaryRegions, resolvedPrimary]);

  function storedTestName(storedName: string): string {
    return storedName.trim();
  }

  function findSideRow(storedName: string, side: 'R' | 'L' | 'Value'): SpecialTestRow | undefined {
    const key = storedTestName(storedName);
    return rows.find((r) => r.test === key && (side === 'Value' ? !r.side : r.side === side));
  }

  function addTest(name: string, custom = false) {
    const stored = custom ? '' : storedRowName(name, resolvedActive, resolvedPrimary);
    if (!custom && entries.some((e) => e.test === stored)) return;
    const prefixRegion =
      resolvedActive && resolvedPrimary && resolvedActive !== resolvedPrimary
        ? resolvedActive
        : undefined;
    const inferred = !custom && !prefixRegion ? inferRegionFromFindingName(name) : undefined;
    const entryRegion = inferred ?? (resolvedActive || (isRegionKey(region) ? region : undefined));
    const id = `st-${nextIdRef.current++}`;
    setEntries((prev) => [...prev, { id, test: stored, custom, entryRegion, prefixRegion }]);
    if (custom) reveal(`special-test-row-${id}`, { focusFirst: true });
  }

  function moveLegacyUnsidedToSide(entry: SpecialEntry, side: 'R' | 'L') {
    const key = storedTestName(entry.test);
    if (!key) return;
    const unsidedIdx = rows.findIndex((r) => r.test === key && !r.side);
    if (unsidedIdx < 0) return;
    const unsidedRow = rows[unsidedIdx];
    const targetIdx = rows.findIndex((r) => r.test === key && r.side === side);
    const prevTargetRow = targetIdx >= 0 ? rows[targetIdx] : undefined;
    const rowRegion =
      splitRegionPrefix(key).region ??
      entry.entryRegion ??
      unsidedRow.region ??
      (resolvedPrimary || undefined);
    const movedRow: SpecialTestRow = {
      test: key,
      result: unsidedRow.result,
      ...(unsidedRow.grade ? { grade: unsidedRow.grade } : {}),
      side,
      ...(rowRegion ? { region: rowRegion } : {}),
      ...(unsidedRow.note ? { note: unsidedRow.note } : {}),
    };
    const withoutUnsided = rows.filter((r) => !(r.test === key && !r.side));
    const existingSideIdx = withoutUnsided.findIndex((r) => r.test === key && r.side === side);
    const nextRows =
      existingSideIdx >= 0
        ? withoutUnsided.map((r, i) => (i === existingSideIdx ? movedRow : r))
        : [...withoutUnsided, movedRow];
    onChangeRows(nextRows);
    const display = splitRegionPrefix(entry.test).display;
    notifyRemove(
      `${display.trim() || 'special test'} (${unsidedRow.result} → ${side})`,
      () => {
        let restored = [...rowsRef.current];
        if (prevTargetRow) {
          const curIdx = restored.findIndex((r) => r.test === key && r.side === side);
          if (curIdx >= 0) restored[curIdx] = prevTargetRow;
          else restored.splice(Math.min(targetIdx, restored.length), 0, prevTargetRow);
        } else {
          restored = restored.filter((r) => !(r.test === key && r.side === side));
        }
        if (!restored.some((r) => r.test === key && !r.side)) {
          restored.splice(Math.min(unsidedIdx, restored.length), 0, unsidedRow);
        }
        onChangeRows(restored);
      },
      'Moved'
    );
  }

  function removeLegacyUnsided(entry: SpecialEntry) {
    const key = storedTestName(entry.test);
    if (!key) return;
    const unsidedIdx = rows.findIndex((r) => r.test === key && !r.side);
    if (unsidedIdx < 0) return;
    const unsidedRow = rows[unsidedIdx];
    const display = splitRegionPrefix(entry.test).display;
    onChangeRows(rows.filter((r) => !(r.test === key && !r.side)));
    notifyRemove(`unassigned ${display.trim() || 'special test'}`, () => {
      const restored = [...rowsRef.current];
      if (!restored.some((r) => r.test === key && !r.side)) {
        restored.splice(Math.min(unsidedIdx, restored.length), 0, unsidedRow);
      }
      onChangeRows(restored);
    });
  }

  function setSideResult(
    entry: SpecialEntry,
    side: 'R' | 'L' | 'Value',
    result: SpecialTestRow['result']
  ) {
    const key = storedTestName(entry.test);
    if (!key) return;
    const matches = (r: SpecialTestRow) =>
      r.test === key && (side === 'Value' ? !r.side : r.side === side);
    const existing = rows.find(matches);
    if (existing && existing.result === result) {
      onChangeRows(rows.filter((r) => !matches(r)));
      return;
    }
    const rowRegion =
      splitRegionPrefix(key).region ??
      entry.entryRegion ??
      existing?.region ??
      (resolvedPrimary || undefined);
    const nextRow: SpecialTestRow = {
      test: key,
      result,
      ...(side !== 'Value' ? { side } : {}),
      ...(rowRegion ? { region: rowRegion } : {}),
      ...(existing?.note ? { note: existing.note } : {}),
    };
    const idx = rows.findIndex(matches);
    if (idx >= 0) {
      const copy = [...rows];
      copy[idx] = nextRow;
      onChangeRows(copy);
    } else {
      onChangeRows([...rows, nextRow]);
    }
  }

  /** Graded result (Lachman's, pivot shift): a grade also sets the binary result (0 = Negative, else Positive). */
  function setSideGrade(entry: SpecialEntry, side: 'R' | 'L' | 'Value', grade: string) {
    const key = storedTestName(entry.test);
    if (!key) return;
    const matches = (r: SpecialTestRow) =>
      r.test === key && (side === 'Value' ? !r.side : r.side === side);
    const existing = rows.find(matches);
    if (existing && existing.grade === grade) {
      // Same grade again clears the grade but keeps the binary result.
      onChangeRows(
        rows.map((r) => {
          if (!matches(r)) return r;
          const copy = { ...r };
          delete copy.grade;
          return copy;
        })
      );
      return;
    }
    const rowRegion =
      splitRegionPrefix(key).region ??
      entry.entryRegion ??
      existing?.region ??
      (resolvedPrimary || undefined);
    const nextRow: SpecialTestRow = {
      test: key,
      result: grade === '0' ? 'Negative' : 'Positive',
      grade,
      ...(side !== 'Value' ? { side } : {}),
      ...(rowRegion ? { region: rowRegion } : {}),
      ...(existing?.note ? { note: existing.note } : {}),
    };
    const idx = rows.findIndex(matches);
    if (idx >= 0) {
      const copy = [...rows];
      copy[idx] = nextRow;
      onChangeRows(copy);
    } else {
      onChangeRows([...rows, nextRow]);
    }
  }

  function renameEntry(entry: SpecialEntry, nextDisplay: string) {
    const oldKey = storedTestName(entry.test);
    const entryPrefixReg = entry.prefixRegion ?? splitRegionPrefix(entry.test).region;
    const inferred =
      !entryPrefixReg && !entry.regionManual ? inferRegionFromFindingName(nextDisplay) : undefined;
    const nextRegion = entry.regionManual
      ? entry.entryRegion
      : (inferred ?? entryPrefixReg ?? (resolvedActive || undefined));
    const nextStoredRaw =
      nextDisplay && entryPrefixReg && !splitRegionPrefix(nextDisplay).region
        ? `${regionPrefix(entryPrefixReg)}${nextDisplay}`
        : nextDisplay;
    const newKey = storedRowName(nextDisplay, entryPrefixReg, resolvedPrimary);
    setEntries((prev) =>
      prev.map((e) =>
        e.id === entry.id ? { ...e, test: nextStoredRaw, entryRegion: nextRegion } : e
      )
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
          .filter((r) => Boolean(r.test))
      );
    }
  }

  function changeCustomRegion(entry: SpecialEntry, nextRegion: RegionKey | undefined) {
    const key = storedTestName(entry.test);
    setEntries((prev) =>
      prev.map((e) =>
        e.id === entry.id ? { ...e, entryRegion: nextRegion, regionManual: true } : e
      )
    );
    if (key) {
      onChangeRows(
        rows.map((r) => {
          if (r.test !== key) return r;
          const copy: SpecialTestRow = { ...r };
          if (nextRegion) copy.region = nextRegion;
          else delete copy.region;
          return copy;
        })
      );
    }
  }

  function removeEntry(entry: SpecialEntry) {
    const entryIdx = entries.findIndex((e) => e.id === entry.id);
    if (entryIdx < 0) return;
    const key = storedTestName(entry.test);
    const display = splitRegionPrefix(entry.test).display;
    const removedRowsWithIdx = key
      ? rows.map((row, idx) => ({ row, idx })).filter((item) => item.row.test === key)
      : [];
    setEntries((prev) => prev.filter((e) => e.id !== entry.id));
    if (key) onChangeRows(rows.filter((r) => r.test !== key));
    notifyRemove(display.trim() || 'special test', () => {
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
          if (!next.some((r) => r.test === row.test && r.side === row.side)) {
            next.splice(Math.min(idx, next.length), 0, row);
          }
        }
        onChangeRows(next);
      }
    });
  }

  const extraTests = SPECIAL_TESTS_MORE_BY_REGION[suggestionRegion] ?? [];
  const regionTests = [...(SPECIAL_TESTS_BY_REGION[suggestionRegion] ?? []), ...extraTests];
  const recordedNames = rows.map((r) => splitRegionPrefix(r.test).display);
  // One already on the list stays; the rest are only not suggested, and can be added with + Other.
  const held = suggestionRegion === 'Knee' ? (heldTests?.(regionTests) ?? []).filter((t) => !recordedNames.includes(t)) : [];
  const allSuggestions = held.length ? regionTests.filter((t) => !held.includes(t)) : regionTests;
  const byComplaint = splitExamItems(allSuggestions, {
    region: suggestionRegion,
    areas: complaintAreas,
    problems,
    recorded: recordedNames,
  });
  const isExtra = (t: string) => extraTests.includes(t) && !recordedNames.includes(t);
  const split = { first: byComplaint.first.filter((t) => !isExtra(t)), more: [...byComplaint.more, ...byComplaint.first.filter(isExtra)] };
  const suggestions = showMoreTests ? [...split.first, ...split.more] : split.first;
  const activeNames = new Set(entries.map((e) => e.test));

  return (
    <Block title={heading} testId="objective-block-special-tests">
      <p className="pb-1 text-hint text-[var(--muted)]">provocative / diagnostic</p>
      {held.length > 0 && !readOnly && (
        <p data-testid="held-tests" className="pb-1 text-sm text-[var(--muted)]">Not suggested in the first 12 weeks after a meniscus repair: {held.join(', ')}.</p>
      )}

      <div>
        <FieldRow label="Add a test">
          <div className="flex flex-wrap items-center gap-1.5">
            {suggestions.map((name) => {
              const stored = storedRowName(name, resolvedActive, resolvedPrimary);
              const added = activeNames.has(stored);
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
            {split.more.length > 0 && !readOnly && (
              <InlinePlusToggle
                open={showMoreTests}
                label="More tests"
                count={showMoreTests ? undefined : split.more.length}
                onToggle={() => setShowMoreTests((v) => !v)}
              />
            )}
            <Button
              type="button"
              disabled={readOnly}
              onClick={() => addTest('', true)}
              className="inline-flex min-h-7 items-center rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--teal)] disabled:opacity-50"
            >
              + Other
            </Button>
          </div>
        </FieldRow>

        {entries.map((entry) => {
          const { display, region: prefixRegion } = splitRegionPrefix(entry.test);
          const label = display || 'Special test';
          const effectiveEntryRegion =
            prefixRegion ?? entry.entryRegion ?? (resolvedPrimary || undefined);
          const showRegionPill = Boolean(
            effectiveEntryRegion && resolvedPrimary && effectiveEntryRegion !== resolvedPrimary
          );
          const spine = isSpineRegion(effectiveEntryRegion ?? region);
          const hasSided = Boolean(findSideRow(entry.test, 'R') || findSideRow(entry.test, 'L'));
          const hasOne = Boolean(findSideRow(entry.test, 'Value'));
          // A spine test follows what is recorded (older notes hold one result), else the switch, else its usual form.
          const baseSides: readonly ('R' | 'L')[] | readonly ['Value'] =
            !spine || hasSided || (!hasOne && (entry.sided ?? (!entry.custom && startsSided(display)))) ? RIGHT_LEFT : ONE_RESULT;
          const legacyUnsidedRow =
            baseSides[0] !== 'Value' ? findSideRow(entry.test, 'Value') : undefined;
          const entrySides: readonly ('R' | 'L' | 'Value')[] = baseSides;
          const entryGrades =
            (effectiveEntryRegion ?? region) === 'Knee' ? gradesForSpecialTest(display) : undefined;

          const removeBtn = (
            <Button
              type="button"
              disabled={readOnly}
              aria-label={`Remove ${label}`}
              onClick={() => removeEntry(entry)}
              className="rounded-md px-1.5 py-1 text-xs text-[var(--muted)] hover:text-[var(--rust)] disabled:opacity-40"
            >
              ✕
            </Button>
          );

          const rowLabel = entry.custom ? (
            <div className="flex flex-col gap-1">
              <input
                type="text"
                disabled={readOnly}
                aria-label="Custom special test name"
                placeholder="Test name…"
                value={display}
                onChange={(e) => renameEntry(entry, e.target.value)}
                className={`${assessmentInputCls} !py-1 !text-xs`}
              />
              <ExamAreaSelect
                ariaLabel="Custom special test region"
                disabled={readOnly}
                region={effectiveEntryRegion ?? ''}
                onPick={(pick) => changeCustomRegion(entry, pick?.region)}
              />
            </div>
          ) : (
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="font-semibold text-[var(--ink)]">{display}</span>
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
              label={rowLabel}
              trailing={removeBtn}
              testId={`special-test-row-${entry.id}`}
              highlighted={isHighlighted(`special-test-row-${entry.id}`)}
            >
              <div className="flex flex-wrap items-center gap-2.5">
                {entrySides.map((side) => {
                  const row = findSideRow(entry.test, side);
                  const involvedSide = sideFor ? sideFor(effectiveEntryRegion) : complaintSide;
                  const affected =
                    (involvedSide === 'Right' && side === 'R') ||
                    (involvedSide === 'Left' && side === 'L') ||
                    involvedSide === 'Bilateral';
                  const ariaLabel =
                    side === 'Value' ? `${label} result` : `${label} ${side} result`;
                  return (
                    <div key={side} className="inline-flex items-center gap-1.5">
                      {side !== 'Value' && (
                        <span
                          className={`inline-flex h-5 w-5 items-center justify-center rounded text-hint font-bold ${
                            affected
                              ? 'bg-[var(--teal-mid)] text-white'
                              : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]'
                          }`}
                        >
                          {side}
                        </span>
                      )}
                      <div
                        role="group"
                        aria-label={ariaLabel}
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
                              onClick={() => setSideResult(entry, side, res)}
                              className={`px-2.5 py-1 text-xs font-medium transition-colors ${
                                idx > 0 ? 'border-l border-[var(--border)]' : ''
                              } ${
                                active
                                  ? res === 'Positive'
                                    ? 'bg-[var(--rust-light)] font-semibold text-[var(--rust-text)]'
                                    : res === 'Equivocal'
                                      ? 'bg-[var(--amber-light)] font-semibold text-[var(--amber-strong)]'
                                      : 'bg-[var(--teal-mid)] font-semibold text-white'
                                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
                              }`}
                            >
                              {res}
                            </Button>
                          );
                        })}
                      </div>
                      {entryGrades && (
                        <div
                          role="group"
                          aria-label={
                            side === 'Value' ? `${label} grade` : `${label} ${side} grade`
                          }
                          className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]"
                        >
                          {entryGrades.map((g, gIdx) => {
                            const gActive = row?.grade === g;
                            return (
                              <Button
                                key={g}
                                type="button"
                                disabled={readOnly}
                                aria-pressed={gActive}
                                onClick={() => setSideGrade(entry, side, g)}
                                className={`px-2 py-1 text-hint font-medium transition-colors ${
                                  gIdx > 0 ? 'border-l border-[var(--border)]' : ''
                                } ${
                                  gActive
                                    ? 'bg-[var(--teal-mid)] font-semibold text-white'
                                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                                }`}
                              >
                                {g}
                              </Button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
                {spine && !readOnly && !hasSided && !hasOne && (
                  <SidesSwitch
                    sided={baseSides[0] !== 'Value'}
                    label={label}
                    onChange={(sided) => setEntries((prev) => prev.map((e) => (e.id === entry.id ? { ...e, sided } : e)))}
                  />
                )}
                {legacyUnsidedRow && (
                  <span
                    data-testid={`unassigned-special-test-${entry.test}`}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--amber)]/45 bg-[var(--amber-light)]/60 px-2.5 py-0.5 text-xs font-medium text-[var(--amber-strong)]"
                  >
                    <span>Unassigned: {legacyUnsidedRow.result}</span>
                    {!readOnly && (
                      <>
                        <span aria-hidden="true" className="opacity-60">
                          ·
                        </span>
                        <Button
                          type="button"
                          aria-label={`Move ${label} to R`}
                          onClick={() => moveLegacyUnsidedToSide(entry, 'R')}
                          className="rounded px-1 font-semibold hover:bg-[var(--amber)]/20"
                        >
                          R
                        </Button>
                        <span aria-hidden="true" className="opacity-60">
                          ·
                        </span>
                        <Button
                          type="button"
                          aria-label={`Move ${label} to L`}
                          onClick={() => moveLegacyUnsidedToSide(entry, 'L')}
                          className="rounded px-1 font-semibold hover:bg-[var(--amber)]/20"
                        >
                          L
                        </Button>
                        <span aria-hidden="true" className="opacity-60">
                          ·
                        </span>
                        <Button
                          type="button"
                          aria-label={`Delete unassigned ${label}`}
                          onClick={() => removeLegacyUnsided(entry)}
                          className="rounded px-1 font-semibold hover:bg-[var(--rust-light)] hover:text-[var(--rust)]"
                        >
                          ×
                        </Button>
                      </>
                    )}
                  </span>
                )}
              </div>
            </FieldRow>
          );
        })}
      </div>
    </Block>
  );
}

/* -------------------------------------------------------------------------- */
/* Right and left in a spine region                                            */
/* -------------------------------------------------------------------------- */

const RIGHT_LEFT = ['R', 'L'] as const;
const ONE_RESULT = ['Value'] as const;

/** Range and strength keep one value per spine row (their names carry the side), so `sidesForRegion` stays as it is. */
const isSpineRegion = (region: string) => sidesForRegion(region)[0] === 'Value';

/** Spine items that open as one result: they test the midline or both sides at once. The rest open with right and left. */
const STARTS_AS_ONE = new Set([
  'Cervical distraction',
  'Cervical artery screen (history, BP, cranial nerves)',
  "Adam's forward bend",
  'Atlanto-occipital',
  'C1-C2',
  'Cervicothoracic junction',
]);
const startsSided = (name: string) => Boolean(name) && !STARTS_AS_ONE.has(name);

/** Switches a spine row between one result and right / left. Shown only while the row is empty: nothing is moved or guessed. */
function SidesSwitch({ sided, label, onChange }: { sided: boolean; label: string; onChange: (sided: boolean) => void }) {
  return (
    <Button
      type="button"
      aria-label={sided ? `${label}: one result` : `${label}: right and left`}
      onClick={() => onChange(!sided)}
      className="inline-flex min-h-7 items-center px-1.5 text-xs font-medium text-[var(--teal-strong)] hover:underline"
    >
      {sided ? 'One result' : 'Right / Left'}
    </Button>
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
  addLabel = 'Add an item',
  region,
  complaintSide,
  sideFor,
  suggestions,
  grades,
  rows,
  onChangeRows,
  readOnly,
  placeholder,
  removedNames,
  highlighted = false,
  scaleKey,
  legacyGradeCheck,
  gradeTone,
  notePlaceholder,
  glides,
}: {
  /** Joint mobility: the glide directions offered per joint. */
  glides?: Readonly<Record<string, readonly string[]>>;
  /** Shows a small box per side for a measure or a note. */
  notePlaceholder?: string;
  heading: string;
  hint: string;
  addLabel?: string;
  region: string;
  complaintSide?: Side;
  /** The involved side for a row's region (each complaint has its own); falls back to `complaintSide`. */
  sideFor?: (region: string | undefined) => Side | undefined;
  suggestions: readonly string[];
  grades: readonly string[];
  rows: readonly NamedFindingV14[];
  onChangeRows: (next: NamedFindingV14[]) => void;
  readOnly: boolean;
  placeholder: string;
  highlighted?: boolean;
  /** Names taken out from outside the card (their region was removed): their rows leave the screen too. */
  removedNames?: readonly string[];
  scaleKey?: { title: string; rows: readonly ScaleKeyRow[] };
  /** When true for a stored value (e.g. legacy I–IV joint mobility), show read-only "Grade X (old scale)" + "Change" without rewriting. */
  legacyGradeCheck?: (value: string | undefined) => boolean;
  /** Optional tone rule for the selected grade button (e.g. `mobilityTone` for Kaltenborn 0–6). */
  gradeTone?: (value: string) => Tone;
}) {
  const notifyRemove = useUndoRemove();
  const { reveal, isHighlighted } = useRevealFocus();
  const nextIdRef = useRef(1);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const [changingLegacy, setChangingLegacy] = useState<Set<string>>(() => new Set());
  const [entries, setEntries] = useState<NamedScaleEntry[]>(() => {
    const seen = new Map<string, ('R' | 'L' | 'Value')[]>();
    for (const r of rows) {
      const cur = seen.get(r.name) ?? [];
      const sd = (r.side === 'R' || r.side === 'L' || r.side === 'Value' ? r.side : 'Value') as
        'R' | 'L' | 'Value';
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

  useEffect(() => {
    if (!removedNames?.length) return;
    setEntries((prev) => prev.filter((e) => !removedNames.includes(e.name.trim())));
  }, [removedNames]);

  const spine = isSpineRegion(region);
  function setEntrySided(id: string, sided: boolean) {
    setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, sides: sided ? RIGHT_LEFT : ONE_RESULT } : e)));
  }

  function addItem(name: string, custom = false) {
    if (!custom && entries.some((e) => e.name === name)) return;
    const id = `ns-${nextIdRef.current++}`;
    setEntries((prev) => [...prev, { id, name, sides: spine && !startsSided(name) ? ONE_RESULT : RIGHT_LEFT, custom }]);
    if (custom) reveal(`side-scale-row-${id}`, { focusFirst: true });
  }

  function toggleValue(name: string, side: 'R' | 'L' | 'Value', val: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    const match = (r: NamedFindingV14) => r.name === trimmed && (r.side ?? 'Value') === side;
    const existing = rows.find(match);
    if (existing?.value === val) {
      const { value: _old, ...rest } = existing;
      void _old;
      onChangeRows(existing.note?.trim() ? rows.map((r) => (match(r) ? rest : r)) : rows.filter((r) => !match(r)));
      return;
    }
    const nextItem: NamedFindingV14 = { ...existing, name: trimmed, side, value: val };
    if (existing) {
      onChangeRows(rows.map((r) => (match(r) ? nextItem : r)));
    } else {
      onChangeRows([...rows, nextItem]);
    }
  }

  function setNote(name: string, side: 'R' | 'L' | 'Value', text: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    const match = (r: NamedFindingV14) => r.name === trimmed && (r.side ?? 'Value') === side;
    const { note: _old, ...rest } = rows.find(match) ?? { name: trimmed, side };
    void _old;
    const next: NamedFindingV14 = text.trim() ? { ...rest, note: text } : rest;
    if (!rows.some(match)) { if (next.note) onChangeRows([...rows, next]); return; }
    onChangeRows(next.note || next.value ? rows.map((r) => (match(r) ? next : r)) : rows.filter((r) => !match(r)));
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
            (r) => r.name === row.name && (r.side ?? 'Value') === (row.side ?? 'Value')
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
          .filter((r) => Boolean(r.name))
      );
    }
  }

  /** A direction names the row that is still empty, else adds a row under the joint: each direction has its own grade. */
  function pickGlide(entry: NamedScaleEntry, direction: string) {
    const name = withGlide(glideJoint(entry.name), direction);
    if (entry.name === glideJoint(entry.name) && !rows.some((r) => r.name === entry.name)) {
      setEntries((prev) => prev.map((e) => (e.id === entry.id ? { ...e, name } : e)));
      return;
    }
    setEntries((prev) => {
      const at = prev.findIndex((e) => e.id === entry.id);
      const next = [...prev];
      next.splice(at + 1, 0, { id: `ns-${nextIdRef.current++}`, name, sides: entry.sides });
      return next;
    });
  }

  const activeNames = new Set(entries.flatMap((e) => (glides ? [e.name, glideJoint(e.name)] : [e.name])));

  const blockTestId = `objective-block-${heading.toLowerCase().replace(/\s+/g, '-')}`;

  return (
    <Block title={heading} testId={blockTestId} highlighted={highlighted}>
      <div className="flex items-center gap-1 pb-1">
        <p className="text-hint text-[var(--muted)]">{hint}</p>
        {scaleKey && <ScaleKeyButton title={scaleKey.title} rows={scaleKey.rows} />}
      </div>

      <div>
        <FieldRow label={addLabel}>
          <div className="flex flex-wrap items-center gap-1.5">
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
        </FieldRow>

        {entries.map((entry, entryAt) => {
          const joint = glideJoint(entry.name);
          // Offered once per joint, under its last row.
          const directions = glides?.[joint] && !readOnly && !entries.slice(entryAt + 1).some((e) => glideJoint(e.name) === joint)
            ? glides[joint].filter((d) => !activeNames.has(withGlide(joint, d)))
            : [];
          const removeBtn = (
            <Button
              type="button"
              disabled={readOnly}
              aria-label={`Remove ${entry.name || heading}`}
              onClick={() => removeEntry(entry)}
              className="rounded-md px-1.5 py-1 text-xs text-[var(--muted)] hover:text-[var(--rust)] disabled:opacity-40"
            >
              ✕
            </Button>
          );

          const rowLabel = entry.custom ? (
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
            <span className="font-semibold text-[var(--ink)]">{entry.name}</span>
          );

          return (
            <FieldRow
              key={entry.id}
              label={rowLabel}
              trailing={removeBtn}
              testId={`side-scale-row-${entry.id}`}
              highlighted={isHighlighted(`side-scale-row-${entry.id}`)}
            >
              <div className="flex flex-wrap items-center gap-2.5">
                {entry.sides.map((side) => {
                  const cur = rows.find(
                    (r) => r.name === entry.name.trim() && (r.side ?? 'Value') === side
                  );
                  const involvedSide = sideFor ? sideFor(inferRegionFromFindingName(entry.name)) : complaintSide;
                  const affected =
                    (involvedSide === 'Right' && side === 'R') ||
                    (involvedSide === 'Left' && side === 'L') ||
                    involvedSide === 'Bilateral';
                  const ariaName = `${heading} ${entry.name || 'item'} ${side}`;
                  const legacyKey = `${entry.id}:${side}`;
                  const showLegacyChip =
                    Boolean(legacyGradeCheck?.(cur?.value)) && !changingLegacy.has(legacyKey);
                  return (
                    <div key={side} className="inline-flex items-center gap-1.5">
                      {side !== 'Value' && (
                        <span
                          className={`inline-flex h-5 w-5 items-center justify-center rounded text-hint font-bold ${
                            affected
                              ? 'bg-[var(--teal-mid)] text-white'
                              : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]'
                          }`}
                        >
                          {side}
                        </span>
                      )}
                      {showLegacyChip ? (
                        <div className="inline-flex items-center gap-1.5">
                          <span
                            data-testid={`legacy-grade-${entry.name}-${side}`}
                            className="inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs font-medium text-[var(--ink)]"
                          >
                            Grade {cur?.value} (old scale)
                          </span>
                          {!readOnly && (
                            <Button
                              type="button"
                              aria-label={`Change ${entry.name || 'item'} ${side} grade`}
                              onClick={() =>
                                setChangingLegacy((prev) => new Set(prev).add(legacyKey))
                              }
                              className="px-1.5 py-1 text-xs font-medium text-[var(--teal-strong)] hover:underline"
                            >
                              Change
                            </Button>
                          )}
                        </div>
                      ) : (
                        <div
                          role="group"
                          aria-label={ariaName}
                          className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]"
                        >
                          {grades.map((g, idx) => {
                            const selected = cur?.value === g;
                            const activeTone = selected ? (gradeTone?.(g) ?? 'neutral') : undefined;
                            return (
                              <Button
                                key={g}
                                type="button"
                                disabled={readOnly}
                                aria-pressed={selected}
                                data-tone={activeTone}
                                onClick={() => toggleValue(entry.name, side, g)}
                                className={`px-2 py-1 text-xs font-medium transition-colors ${
                                  idx > 0 ? 'border-l border-[var(--border)]' : ''
                                } ${
                                  activeTone
                                    ? GRADE_ACTIVE_TONE[activeTone]
                                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                                }`}
                              >
                                {g}
                              </Button>
                            );
                          })}
                        </div>
                      )}
                      {notePlaceholder && (!readOnly || cur?.note) && (
                        <input
                          type="text"
                          disabled={readOnly}
                          aria-label={`${ariaName} measure or note`}
                          placeholder={notePlaceholder}
                          maxLength={60}
                          value={cur?.note ?? ''}
                          onChange={(e) => setNote(entry.name, side, e.target.value)}
                          className={`${assessmentInputCls} !w-36 !px-2 !py-1 !text-xs`}
                        />
                      )}
                    </div>
                  );
                })}
                {spine && !readOnly && !rows.some((r) => r.name === entry.name.trim()) && (
                  <SidesSwitch
                    sided={entry.sides[0] !== 'Value'}
                    label={entry.name || heading}
                    onChange={(sided) => setEntrySided(entry.id, sided)}
                  />
                )}
                {directions.length > 0 && (
                  <div role="group" aria-label={`${joint} glide direction`} className="flex w-full flex-wrap items-center gap-1">
                    <span className="text-hint font-medium text-[var(--muted)]">{entries.some((e) => e.name !== joint && glideJoint(e.name) === joint) ? 'Another direction' : 'Direction, if you want it'}</span>
                    {directions.map((d) => (
                      <ChipButton key={d} selected={false} ariaLabel={withGlide(joint, d)} onClick={() => pickGlide(entry, d)}>
                        {d.replace(/ glide$/, '')}
                      </ChipButton>
                    ))}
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
  highlighted = false,
}: {
  region: string;
  rows: readonly NamedFindingV14[];
  onChangeRows: (next: NamedFindingV14[]) => void;
  pinnedIds: readonly string[];
  onTogglePin: (pinId: string, hasName: boolean) => void;
  readOnly: boolean;
  highlighted?: boolean;
}) {
  const notifyRemove = useUndoRemove();
  const { reveal, isHighlighted } = useRevealFocus();
  const nextIdRef = useRef(1);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const [customFaultDrafts, setCustomFaultDrafts] = useState<Record<string, string>>({});
  const [entries, setEntries] = useState<FuncEntry[]>(() =>
    rows.map((r) => ({ id: `fn-${nextIdRef.current++}`, name: r.name }))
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
    const id = `fn-${nextIdRef.current++}`;
    setEntries((prev) => [...prev, { id, name, custom }]);
    if (custom) reveal(`func-screen-row-${id}`, { focusFirst: true });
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
        updated
          ? rows.map((r) => (r.name === trimmed ? updated : r))
          : rows.filter((r) => r.name !== trimmed)
      );
      return;
    }
    const nextItem: NamedFindingV14 = existing
      ? { ...existing, value: val }
      : { name: trimmed, value: val };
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
      })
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
        if (
          !existingFaults.some((f) => f.fault.toLowerCase() === removedFault.fault.toLowerCase())
        ) {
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
          .filter((r) => Boolean(r.name))
      );
    }
  }

  const regionalSuggestions = region ? (FUNC_SCREEN_BY_REGION[region] ?? []) : [];
  const suggestions = regionalSuggestions.includes('Gait')
    ? regionalSuggestions
    : [...regionalSuggestions, 'Gait'];
  const activeNames = new Set(entries.map((e) => e.name));

  return (
    <Block
      title="Functional screening"
      testId="objective-block-functional-screening"
      highlighted={highlighted}
    >
      <p className="pb-1 text-hint text-[var(--muted)]">
        loaded / compound movement quality &amp; faults
      </p>

      <div>
        <FieldRow label="Add a test">
          <div className="flex flex-wrap items-center gap-1.5">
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
        </FieldRow>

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
            (f) => !activeFaultSet.has(f.toLowerCase())
          );
          const customDraft = customFaultDrafts[entry.id] ?? '';

          const submitCustomFault = () => {
            const trimmedFault = customDraft.trim();
            if (!trimmedFault || !trimmedName) return;
            addFault(trimmedName, trimmedFault);
            setCustomFaultDrafts((prev) => ({ ...prev, [entry.id]: '' }));
          };

          const actionButtons = (
            <div className="flex shrink-0 items-center gap-1">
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
          );

          const rowLabel = entry.custom ? (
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
            <span className="font-semibold text-[var(--ink)]">{entry.name}</span>
          );

          return (
            <FieldRow
              key={entry.id}
              label={rowLabel}
              trailing={actionButtons}
              testId={`func-screen-row-${entry.id}`}
              highlighted={isHighlighted(`func-screen-row-${entry.id}`)}
            >
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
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
                            : 'text-[var(--muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {g}
                      </Button>
                    ))}
                  </div>
                </div>

                {/* Movement faults under this task (each with optional R / L / Both side) */}
                {trimmedName && (activeFaults.length > 0 || !readOnly) && (
                  <div
                    data-testid={`func-faults-${trimmedName}`}
                    className="flex flex-col gap-1.5 border-l-2 border-[var(--border)] pl-2.5 py-0.5"
                  >
                    {activeFaults.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {activeFaults.map((f) => (
                          <div
                            key={f.fault}
                            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--teal)]/40 bg-[var(--teal-light)]/55 py-0.5 pl-2.5 pr-1 text-hint font-medium text-[var(--ink)]"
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
                                    className={`px-1.5 py-0.5 text-hint font-semibold transition-colors ${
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
                                className="inline-flex h-4 w-4 items-center justify-center rounded-full text-hint text-[var(--muted)] hover:text-[var(--rust)]"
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
                            className="inline-flex min-h-6 pointer-coarse:min-h-7 items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-hint font-medium text-[var(--muted)] transition-colors hover:border-[var(--teal)] hover:text-[var(--ink)]"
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
                            className={`${assessmentInputCls} w-[132px] !px-2 !py-0.5 !text-hint`}
                          />
                          {customDraft.trim() && (
                            <Button
                              type="button"
                              onClick={submitCustomFault}
                              className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-hint font-medium text-[var(--ink)] hover:border-[var(--teal)] hover:text-[var(--teal-strong)]"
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
            </FieldRow>
          );
        })}
      </div>
    </Block>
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
      d.diffResult === 'No change' ? 'neural origin less likely' : 'neural origin supported';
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
  highlighted = false,
}: {
  region: string;
  rows: readonly NamedFindingV14[];
  onChangeRows: (next: NamedFindingV14[]) => void;
  readOnly: boolean;
  highlighted?: boolean;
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
    }))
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
    setDrafts((prev) => [...prev, { id: `ndt-${nextIdRef.current++}`, name: defaultTest }]);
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
    <Block title="Neurodynamics" testId="objective-block-neurodynamics" highlighted={highlighted}>
      <p className="pb-1 text-hint text-[var(--muted)]">NDT &amp; structural differentiation</p>

      <div>
        <FieldRow label="Add a test">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              disabled={readOnly}
              onClick={addRow}
              className="rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--teal)] disabled:opacity-50"
            >
              + Add neurodynamic test
            </Button>
          </div>
        </FieldRow>

        {drafts.map((d, idx) => {
          const maneuvers = ndtManeuversForTest(d.name);
          const showDiff = d.repro === 'Concordant' || d.repro === 'Discordant';
          const removeBtn = (
            <Button
              type="button"
              disabled={readOnly}
              aria-label={`Remove neurodynamic test ${idx + 1}`}
              onClick={() => removeDraft(d.id)}
              className="rounded-md px-1.5 py-1 text-xs text-[var(--muted)] hover:text-[var(--rust)] disabled:opacity-40"
            >
              ✕
            </Button>
          );

          return (
            <FieldRow key={d.id} label={`Test ${idx + 1}`} trailing={removeBtn}>
              <div className="flex flex-col gap-2">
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
                    className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]"
                  >
                    {(['R', 'L'] as const).map((s, sIdx) => (
                      <Button
                        key={s}
                        type="button"
                        disabled={readOnly}
                        aria-pressed={d.side === s}
                        onClick={() => updateDraft(d.id, { side: d.side === s ? undefined : s })}
                        className={`px-2 py-1 text-hint font-semibold ${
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
                              ? 'bg-[var(--rust-light)] font-semibold text-[var(--rust-text)]'
                              : res === 'Equivocal'
                                ? 'bg-[var(--amber-light)] font-semibold text-[var(--amber-strong)]'
                                : 'bg-[var(--teal-mid)] font-semibold text-white'
                            : 'text-[var(--muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {res}
                      </Button>
                    ))}
                  </div>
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
                    className={`${assessmentSelectCls} max-w-full !py-1 !text-xs`}
                  >
                    <option value="">Symptom reproduction…</option>
                    <option value="None">None</option>
                    <option value="Concordant">Concordant (patient&apos;s pain)</option>
                    <option value="Discordant">Discordant (other stretch)</option>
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
                                className={`px-2 py-1 text-hint font-medium ${
                                  oIdx > 0 ? 'border-l border-[var(--border)]' : ''
                                } ${
                                  d.diffResult === opt
                                    ? 'bg-[var(--teal-mid)] font-semibold text-white'
                                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                                }`}
                              >
                                {short}
                              </Button>
                            );
                          }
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
            </FieldRow>
          );
        })}
      </div>
    </Block>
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
  highlighted = false,
}: {
  region: string;
  neuroScreen: ObjectiveV14['neuroScreen'];
  onChangeNeuroScreen: (next: ObjectiveV14['neuroScreen']) => void;
  readOnly: boolean;
  highlighted?: boolean;
}) {
  const notifyRemove = useUndoRemove();
  const { reveal, isHighlighted } = useRevealFocus();
  const neuroScreenRef = useRef(neuroScreen);
  neuroScreenRef.current = neuroScreen;
  const dermMap = asLevelMap(neuroScreen?.dermatomes);
  const myoMap = asLevelMap(neuroScreen?.myotomes);
  const reflexMap = asLevelMap(neuroScreen?.reflexes);
  const umnMap: UmnSigns = neuroScreen?.umn ?? {};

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
  const [umnRows, setUmnRows] = useState<string[]>(() => Object.keys(umnMap));
  const visibleUmnRows = Array.from(new Set([...umnRows, ...Object.keys(umnMap)]));
  const showUmnPreset =
    UMN_REGIONS.has(region) || Object.keys(umnMap).length > 0 || visibleUmnRows.length > 0;

  function hasAnyNeuro(ns: NonNullable<ObjectiveV14['neuroScreen']>): boolean {
    return (
      Object.keys(asLevelMap(ns.dermatomes)).length > 0 ||
      Object.keys(asLevelMap(ns.myotomes)).length > 0 ||
      Object.keys(asLevelMap(ns.reflexes)).length > 0 ||
      Object.keys(ns.umn ?? {}).length > 0
    );
  }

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
    val: string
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

    onChangeNeuroScreen(hasAnyNeuro(nextNs) ? nextNs : undefined);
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
      onChangeNeuroScreen(hasAnyNeuro(nextNs) ? nextNs : undefined);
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

  function setUmnResult(sign: string, side: 'R' | 'L', val: UmnResult) {
    const curUmn: UmnSigns = neuroScreen?.umn ?? {};
    const prevSides = curUmn[sign] ?? {};
    const nextSides = { ...prevSides };
    if (nextSides[side] === val) delete nextSides[side];
    else nextSides[side] = val;

    const nextUmn: UmnSigns = { ...curUmn };
    if (nextSides.R || nextSides.L) nextUmn[sign] = nextSides;
    else delete nextUmn[sign];

    const nextNs: NonNullable<ObjectiveV14['neuroScreen']> = { ...(neuroScreen ?? {}) };
    if (Object.keys(nextUmn).length > 0) nextNs.umn = nextUmn;
    else delete nextNs.umn;

    onChangeNeuroScreen(hasAnyNeuro(nextNs) ? nextNs : undefined);
  }

  function removeUmnSign(sign: string) {
    const removedIdx = visibleUmnRows.indexOf(sign);
    setUmnRows((p) => p.filter((x) => x !== sign));
    const curUmn: UmnSigns = neuroScreen?.umn ?? {};
    const removedVal = curUmn[sign];
    if (removedVal) {
      const nextUmn: UmnSigns = { ...curUmn };
      delete nextUmn[sign];
      const nextNs: NonNullable<ObjectiveV14['neuroScreen']> = { ...(neuroScreen ?? {}) };
      if (Object.keys(nextUmn).length > 0) nextNs.umn = nextUmn;
      else delete nextNs.umn;
      onChangeNeuroScreen(hasAnyNeuro(nextNs) ? nextNs : undefined);
    }

    notifyRemove(sign, () => {
      setUmnRows((p) => {
        if (p.includes(sign)) return p;
        const copy = [...p];
        copy.splice(removedIdx >= 0 ? Math.min(removedIdx, copy.length) : copy.length, 0, sign);
        return copy;
      });
      if (removedVal) {
        const latestNs = neuroScreenRef.current ?? {};
        onChangeNeuroScreen({
          ...latestNs,
          umn: { ...(latestNs.umn ?? {}), [sign]: removedVal },
        });
      }
    });
  }

  function applyPreset(preset: 'ul' | 'll' | 'reflex' | 'umn') {
    if (preset === 'ul') {
      setDermRows((p) => Array.from(new Set([...p, ...NEURO_SCREEN_CONFIG.cervical.dermatomes])));
      setMyoRows((p) => Array.from(new Set([...p, ...NEURO_SCREEN_CONFIG.cervical.myotomes])));
    } else if (preset === 'll') {
      setDermRows((p) => Array.from(new Set([...p, ...NEURO_SCREEN_CONFIG.lumbar.dermatomes])));
      setMyoRows((p) => Array.from(new Set([...p, ...NEURO_SCREEN_CONFIG.lumbar.myotomes])));
    } else if (preset === 'reflex') {
      setReflexRows((p) => Array.from(new Set([...p, ...REFLEX_POOL])));
    } else {
      setUmnRows((p) => Array.from(new Set([...p, ...UMN_SIGNS])));
    }
  }

  function renderGroup(
    title: string,
    group: 'dermatomes' | 'myotomes' | 'reflexes',
    levels: readonly string[],
    pool: readonly string[],
    options: readonly string[],
    map: NeuroLevelMap,
    onAddLevel: (lvl: string) => void
  ) {
    const unused = pool.filter((p) => !levels.includes(p));
    return (
      <FieldRow
        label={
          group === 'reflexes' ? (
            <span className="inline-flex items-center gap-0.5">
              <span>{title}</span>
              <ScaleKeyButton title="Deep tendon reflexes (0–4+)" rows={REFLEX_SCALE_KEY} />
            </span>
          ) : group === 'myotomes' ? (
            <span className="inline-flex items-center gap-0.5">
              <span>{title}</span>
              <ScaleKeyButton title="MRC manual muscle testing (0–5)" rows={MMT_SCALE_KEY} />
            </span>
          ) : (
            title
          )
        }
      >
        <div className="flex flex-col gap-1.5">
          {unused.length > 0 && (
            <div>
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
            </div>
          )}

          {levels.length > 0 && (
            <div className="divide-y divide-[var(--border)]/55">
              {levels.map((lvl) => {
                const vals = map[lvl] ?? {};
                return (
                  <div
                    key={lvl}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1.5 py-2 first:pt-0 last:pb-0 tab:grid-cols-[116px_minmax(0,1fr)_auto] tab:items-center tab:gap-2"
                  >
                    <span className="col-start-1 row-start-1 text-xs font-semibold text-[var(--ink)]">
                      {lvl}
                    </span>
                    <div className="col-span-2 flex flex-col gap-1.5 tab:col-span-1 tab:col-start-2 tab:row-start-1 tab:flex-row tab:flex-wrap tab:items-center tab:gap-2.5">
                      {(['R', 'L'] as const).map((side) => (
                        <div key={side} className="inline-flex items-center gap-1.5">
                          <span className="w-3 text-hint font-bold text-[var(--muted)]">
                            {side}
                          </span>
                          <div
                            role="group"
                            aria-label={`${title} ${lvl} ${side}`}
                            className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]"
                          >
                            {options.map((opt, oIdx) => {
                              const isSelected = vals[side] === opt;
                              const activeTone = isSelected ? neuroTone(group, opt) : undefined;
                              return (
                                <Button
                                  key={opt}
                                  type="button"
                                  disabled={readOnly}
                                  aria-pressed={isSelected}
                                  data-tone={activeTone}
                                  onClick={() => setGrade(group, lvl, side, opt)}
                                  className={`font-num min-h-8 px-2.5 py-1 text-hint font-medium tabular-nums tab:min-h-0 tab:px-2 tab:py-0.5 ${
                                    oIdx > 0 ? 'border-l border-[var(--border)]' : ''
                                  } ${
                                    activeTone
                                      ? GRADE_ACTIVE_TONE[activeTone]
                                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                                  }`}
                                >
                                  {opt}
                                </Button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                    <Button
                      type="button"
                      disabled={readOnly}
                      aria-label={`Remove ${lvl}`}
                      onClick={() => removeLevel(group, lvl)}
                      className="col-start-2 row-start-1 inline-flex min-h-7 min-w-7 items-center justify-center rounded px-1 text-xs text-[var(--muted)] hover:text-[var(--rust)] tab:col-start-3 tab:min-h-0 tab:min-w-0"
                    >
                      ✕
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </FieldRow>
    );
  }

  const unusedUmnSigns = UMN_SIGNS.filter((s) => !visibleUmnRows.includes(s));

  return (
    <Block
      title="Neurological screen"
      testId="objective-block-neuro-screen"
      highlighted={highlighted}
    >
      <p className="pb-1 text-hint text-[var(--muted)]">
        dermatomes, myotomes &amp; reflexes (untouched rows stay absent)
      </p>

      <div>
        {/* Additive presets — never auto-mark normal */}
        <FieldRow label="Add rows">
          <div className="flex flex-wrap items-center gap-1.5">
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
            {showUmnPreset && (
              <Button
                type="button"
                disabled={readOnly}
                onClick={() => {
                  applyPreset('umn');
                  reveal('neuro-umn-group');
                }}
                className="rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--teal)]"
              >
                + UMN signs
              </Button>
            )}
          </div>
        </FieldRow>

        {renderGroup(
          'Dermatomes',
          'dermatomes',
          dermRows,
          DERMATOME_POOL,
          ['Normal', 'Reduced', 'Absent'],
          dermMap,
          (lvl) => setDermRows((p) => (p.includes(lvl) ? p : [...p, lvl]))
        )}
        {renderGroup(
          'Myotomes',
          'myotomes',
          myoRows,
          MYOTOME_POOL,
          ['0', '1', '2', '3', '4', '5'],
          myoMap,
          (lvl) => setMyoRows((p) => (p.includes(lvl) ? p : [...p, lvl]))
        )}
        {renderGroup(
          'Reflexes',
          'reflexes',
          reflexRows,
          REFLEX_POOL,
          ['0', '1+', '2+', '3+', '4+'],
          reflexMap,
          (lvl) => setReflexRows((p) => (p.includes(lvl) ? p : [...p, lvl]))
        )}

        {visibleUmnRows.length > 0 && (
          <FieldRow label="UMN signs">
            <div
              data-testid="neuro-umn-group"
              data-highlighted={isHighlighted('neuro-umn-group') ? 'true' : undefined}
              className={`${REVEAL_SCROLL_MT} flex flex-col gap-1.5 transition-colors duration-700 motion-reduce:transition-none ${isHighlighted('neuro-umn-group') ? REVEAL_HIGHLIGHT_CLS : ''}`}
            >
              {unusedUmnSigns.length > 0 && (
                <div>
                  <select
                    disabled={readOnly}
                    aria-label="Add UMN sign"
                    value=""
                    onChange={(e) => {
                      if (e.target.value) {
                        setUmnRows((p) =>
                          p.includes(e.target.value) ? p : [...p, e.target.value]
                        );
                      }
                    }}
                    className={`${assessmentSelectCls} !py-0.5 !text-xs`}
                  >
                    <option value="">+ Add sign…</option>
                    {unusedUmnSigns.map((sign) => (
                      <option key={sign} value={sign}>
                        {sign}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="divide-y divide-[var(--border)]/55">
                {visibleUmnRows.map((sign) => {
                  const vals = umnMap[sign] ?? {};
                  return (
                    <div
                      key={sign}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1.5 py-2 first:pt-0 last:pb-0 tab:grid-cols-[116px_minmax(0,1fr)_auto] tab:items-center tab:gap-2"
                    >
                      <span className="col-start-1 row-start-1 text-xs font-semibold text-[var(--ink)]">
                        {sign}
                      </span>
                      <div className="col-span-2 flex flex-col gap-1.5 tab:col-span-1 tab:col-start-2 tab:row-start-1 tab:flex-row tab:flex-wrap tab:items-center tab:gap-2.5">
                        {(['R', 'L'] as const).map((side) => (
                          <div key={side} className="inline-flex items-center gap-1.5">
                            <span className="w-3 text-hint font-bold text-[var(--muted)]">
                              {side}
                            </span>
                            <div
                              role="group"
                              aria-label={`UMN signs ${sign} ${side}`}
                              className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]"
                            >
                              {(['Negative', 'Positive'] as const).map((opt, oIdx) => {
                                const isSelected = vals[side] === opt;
                                const activeTone: Tone | undefined = isSelected
                                  ? opt === 'Positive'
                                    ? 'concern'
                                    : 'neutral'
                                  : undefined;
                                return (
                                  <Button
                                    key={opt}
                                    type="button"
                                    disabled={readOnly}
                                    aria-pressed={isSelected}
                                    data-tone={activeTone}
                                    onClick={() => setUmnResult(sign, side, opt)}
                                    className={`min-h-8 px-2.5 py-1 text-hint font-medium tab:min-h-0 tab:px-2 tab:py-0.5 ${
                                      oIdx > 0 ? 'border-l border-[var(--border)]' : ''
                                    } ${
                                      activeTone
                                        ? GRADE_ACTIVE_TONE[activeTone]
                                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                                    }`}
                                  >
                                    {opt}
                                  </Button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                      <Button
                        type="button"
                        disabled={readOnly}
                        aria-label={`Remove ${sign}`}
                        onClick={() => removeUmnSign(sign)}
                        className="col-start-2 row-start-1 inline-flex min-h-7 min-w-7 items-center justify-center rounded px-1 text-xs text-[var(--muted)] hover:text-[var(--rust)] tab:col-start-3 tab:min-h-0 tab:min-w-0"
                      >
                        ✕
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          </FieldRow>
        )}
      </div>
    </Block>
  );
}
