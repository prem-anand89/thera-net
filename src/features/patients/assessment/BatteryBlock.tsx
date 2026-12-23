import { useCallback, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/Button';
import { clinicToday } from '@/domain/clinicRegion';
import type { AssessmentPayloadV14, TestRowV14 } from '@/domain/assessment/payload';
import { phaseDef } from '@/domain/sports/aclTemplate';
import { isAclPathwayEnabled } from '@/domain/sports/aclSwitch';
import { lsiTargetFor, phaseBattery } from '@/domain/sports/batteryPlan';
import { summariseReading } from '@/domain/sports/derive';
import { weightsOf, type EpisodeNote } from '@/domain/sports/episode';
import { phaseSummaryLine } from '@/domain/sports/pathwayStatus';
import { unlockedPacks, type PacksPatient } from '@/domain/sports/packs';
import { measureDef } from '@/domain/sports/measures';
import { readMeasure } from '@/domain/sports/readMeasure';
import {
  BATTERY_GROUPS, libraryEntry, searchLibrary, testName, TEST_LIBRARY, type TestLibraryEntry,
} from '@/domain/sports/testLibrary';
import { isExternalRow } from '@/domain/sports/join';
import { runnerQueue, type RunnerTest } from '@/domain/sports/runner';
import type { Side } from '@/domain/sports/types';
import { assessmentInputCls, Block, revealChipCls } from './AssessmentControls';
import { useUndoRemove } from './AssessmentRefinements';
import { rowHasData, rowHasResult, TestRow } from './TestRow';
import { TestRunner } from './TestRunner';
import { usePathwayStatus } from './usePathwayStatus';

const MEASURED_BY_KEY = 'theranet:battery-measured-by';
function rememberedMeasuredBy(): string | undefined {
  try {
    return window.localStorage.getItem(MEASURED_BY_KEY) || undefined;
  } catch {
    return undefined;
  }
}
function remember(name: string | undefined): void {
  try {
    if (name) window.localStorage.setItem(MEASURED_BY_KEY, name);
  } catch {
    // Storage blocked: nothing is remembered.
  }
}

function without<T>(rec: Record<string, T>, ...keys: string[]): Record<string, T> {
  return Object.fromEntries(Object.entries(rec).filter(([k]) => !keys.includes(k)));
}

const rowKey = (measureId: string, fatigued?: boolean) => `${measureId}|${fatigued ? 'f' : 'r'}`;
const keyOf = (r: TestRowV14) => rowKey(r.measureId, r.fatigued);

function noteWeight(payload: AssessmentPayloadV14): number | undefined {
  const gh = payload.generalHealth as { weightKg?: unknown } | undefined;
  const w = typeof gh?.weightKg === 'number' ? gh.weightKg : Number(gh?.weightKg);
  return Number.isFinite(w) && w > 0 ? w : undefined;
}

/** The block is for the ACL pathway (beta switch on) or a sport pack; otherwise it does not exist on the page. */
export function batteryVisible(payload: AssessmentPayloadV14, patient?: PacksPatient | null): boolean {
  if (!isAclPathwayEnabled()) return false;
  if (payload.pathway) return true;
  return unlockedPacks(payload, patient ?? null).some((p) => p.id === 'sport');
}

export interface BatteryBlockProps {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  patient?: PacksPatient | null;
  /** Other completed notes of this episode (not the one open in the editor), oldest first. */
  episode?: readonly EpisodeNote[];
  /** This note's clinical date (YYYY-MM-DD). */
  today?: string;
  /** Scrolls to and opens an Objective card (the page owns that state). Without it the block just scrolls to the card if it is on screen. */
  onJumpToCard?: (cardTestId: string) => void;
}

/** The Objective card each linked test lives on (testId of its Block). */
const CARD_TEST_ID: Record<NonNullable<TestLibraryEntry['linkedCard']>, string> = {
  Strength: 'objective-block-strength',
  'Range of motion': 'objective-block-rom',
  Swelling: 'objective-block-swelling',
  'Special tests': 'objective-block-special-tests',
};

const toneDot = { green: 'bg-[var(--green-mid,#16a34a)]', amber: 'bg-[var(--amber-strong,#b45309)]', grey: 'bg-[var(--muted)]' } as const;

export function BatteryBlock(props: BatteryBlockProps) {
  if (!batteryVisible(props.payload, props.patient)) return null;
  return <BatteryBlockInner {...props} />;
}

function BatteryBlockInner({ payload, onChange, readOnly, episode = [], today, onJumpToCard }: BatteryBlockProps) {
  // The page always passes the clinic's today; the fallback is still the clinic's day, never the device's UTC day.
  const date = today ?? clinicToday({});
  const notifyRemove = useUndoRemove();
  // Outside results (join mid-rehab) stay in the list for the gates but are never rows of this note's battery.
  const stored = useMemo(() => (payload.objective.tests ?? []).filter((r) => !isExternalRow(r)), [payload.objective.tests]);
  const pathway = payload.pathway;

  // One source for the side, the injury date, the row's pathway slice and the gate results (never rebuilt here).
  const status = usePathwayStatus(payload, episode, date);
  const { involved, injuryDate, rowPathway, gates } = status;
  const chosenSide: Side | null = payload.objective.testsInvolvedSide ?? null;
  const summaryLine = gates ? phaseSummaryLine(gates) : null;

  function chooseSide(s: Side) {
    onChange((prev) => {
      const objective = { ...prev.objective };
      if (objective.testsInvolvedSide === s) delete objective.testsInvolvedSide;
      else objective.testsInvolvedSide = s;
      return { ...prev, objective };
    });
  }

  function jumpTo(card: NonNullable<TestLibraryEntry['linkedCard']>) {
    const id = CARD_TEST_ID[card];
    if (onJumpToCard) onJumpToCard(id);
    else document.querySelector<HTMLElement>(`[data-testid="${id}"]`)?.scrollIntoView?.({ block: 'center' });
  }

  const [opened, setOpened] = useState<string[]>([]);
  const [linkedOpened, setLinkedOpened] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Record<string, TestRowV14>>({});
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  /** The full-screen Test runner: null when closed, else which run (normal or fatigued re-tests). */
  const [runner, setRunner] = useState<{ fatigued: boolean } | null>(null);
  const closeRunner = useCallback(() => setRunner(null), []);

  const weights = useMemo(() => weightsOf([...episode]), [episode]);
  const weightKg = noteWeight(payload);

  const battery = useMemo(() => (pathway ? phaseBattery(pathway.kind, pathway.phase) : []), [pathway]);
  const phase = pathway ? phaseDef(pathway.kind, pathway.phase) : null;

  function mutateTests(fn: (tests: TestRowV14[]) => TestRowV14[]) {
    onChange((prev) => {
      const all = prev.objective.tests ?? [];
      const outside = all.filter(isExternalRow);
      const next = [...fn(all.filter((r) => !isExternalRow(r))), ...outside];
      const objective = { ...prev.objective };
      if (next.length) objective.tests = next;
      else delete objective.tests;
      return { ...prev, objective };
    });
  }

  function blank(entry: TestLibraryEntry): TestRowV14 {
    const by = rememberedMeasuredBy();
    return { measureId: entry.measureId, unit: entry.unit, ...(by ? { measuredBy: by } : {}) };
  }

  function openRow(measureId: string, fatigued = false) {
    const entry = libraryEntry(measureId);
    if (!entry) return;
    if (entry.linkedCard) {
      setLinkedOpened((l) => (l.includes(measureId) ? l : [...l, measureId]));
      return;
    }
    const k = rowKey(measureId, fatigued);
    setOpened((o) => (o.includes(k) ? o : [...o, k]));
    if (fatigued) setDrafts((d) => (d[k] ? d : { ...d, [k]: { ...blank(entry), fatigued: true } }));
  }

  function getRow(k: string, entry: TestLibraryEntry): TestRowV14 {
    return stored.find((r) => keyOf(r) === k) ?? drafts[k] ?? blank(entry);
  }

  function changeRow(oldKey: string, next: TestRowV14) {
    const newKey = keyOf(next);
    remember(next.measuredBy);
    setOpened((o) => {
      const out = o.filter((x) => x !== oldKey && x !== newKey);
      return [...out, newKey];
    });
    if (rowHasData(next)) {
      setDrafts((d) => {
        return without(d, oldKey, newKey);
      });
      mutateTests((tests) => {
        const idx = tests.findIndex((r) => keyOf(r) === oldKey);
        const without = tests.filter((r) => keyOf(r) !== oldKey && keyOf(r) !== newKey);
        if (idx < 0) return [...without, next];
        const at = Math.min(idx, without.length);
        return [...without.slice(0, at), next, ...without.slice(at)];
      });
    } else {
      setDrafts((d) => {
        return { ...without(d, oldKey), [newKey]: next };
      });
      mutateTests((tests) => tests.filter((r) => keyOf(r) !== oldKey && keyOf(r) !== newKey));
    }
  }

  function removeRow(k: string) {
    const storedIdx = stored.findIndex((r) => keyOf(r) === k);
    const removedStored = storedIdx >= 0 ? stored[storedIdx] : undefined;
    const removedDraft = drafts[k];
    const wasOpened = opened.includes(k);
    setOpened((o) => o.filter((x) => x !== k));
    setDrafts((d) => {
      return without(d, k);
    });
    mutateTests((tests) => tests.filter((r) => keyOf(r) !== k));
    const [measureId] = k.split('|') as [string];
    notifyRemove(testName(measureId), () => {
      if (removedStored) {
        mutateTests((tests) => {
          if (tests.some((r) => keyOf(r) === k)) return tests;
          const copy = [...tests];
          copy.splice(Math.min(storedIdx, copy.length), 0, removedStored);
          return copy;
        });
      }
      if (removedDraft) setDrafts((d) => ({ ...d, [k]: removedDraft }));
      if (wasOpened || removedDraft) setOpened((o) => (o.includes(k) ? o : [...o, k]));
    });
  }

  // Rows on screen: everything stored plus everything opened this session.
  const shownKeys = useMemo(() => {
    const ks = new Set<string>([...stored.map(keyOf), ...opened]);
    return [...ks];
  }, [stored, opened]);

  const rowEntries = shownKeys
    .map((k) => {
      const [measureId, f] = k.split('|') as [string, string];
      const entry = libraryEntry(measureId);
      return entry ? { k, entry, fatigued: f === 'f' } : null;
    })
    .filter((x): x is { k: string; entry: TestLibraryEntry; fatigued: boolean } => !!x);

  const linkedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const b of battery) if (libraryEntry(b.measureId)?.linkedCard) ids.add(b.measureId);
    for (const id of linkedOpened) ids.add(id);
    return [...ids];
  }, [battery, linkedOpened]);

  const order = useMemo(() => new Map(TEST_LIBRARY.map((t, i) => [t.measureId, i])), []);
  const suggested = battery.filter((b) => {
    const e = libraryEntry(b.measureId);
    return e && !e.linkedCard && !shownKeys.includes(rowKey(b.measureId));
  });

  /** Opens every suggested phase test that is not open yet, in library (station) order. Stores nothing. */
  function openAllPhaseTests() {
    const ids = [...suggested].sort((a, b) => order.get(a.measureId)! - order.get(b.measureId)!).map((b) => b.measureId);
    setOpened((o) => [...o, ...ids.map((id) => rowKey(id)).filter((k) => !o.includes(k))]);
  }

  const runQueue = useMemo(
    () => (pathway ? runnerQueue(pathway.kind, pathway.phase, { fatigued: runner?.fatigued === true }) : []),
    [pathway, runner?.fatigued],
  );
  const hasPhaseRun = useMemo(() => (pathway ? runnerQueue(pathway.kind, pathway.phase).length > 0 : false), [pathway]);
  const hasFatiguedRun = useMemo(() => (pathway ? runnerQueue(pathway.kind, pathway.phase, { fatigued: true }).length > 0 : false), [pathway]);

  function runnerRow(t: RunnerTest): TestRowV14 {
    const k = rowKey(t.measureId, t.fatigued);
    const e = libraryEntry(t.measureId)!;
    return stored.find((r) => keyOf(r) === k) ?? drafts[k] ?? { ...blank(e), ...(t.fatigued ? { fatigued: true } : {}) };
  }

  /** A linked test is done when its card holds a reading; an own-row test when its row has a result. */
  function runnerDoneElsewhere(t: RunnerTest): boolean {
    if (t.kind === 'row') return rowHasResult(runnerRow(t));
    const note = { id: 'live', updatedAt: date, assessmentPayload: payload as unknown as Record<string, unknown> };
    return !!readMeasure(note, t.measureId, { date });
  }

  function runnerOpenElsewhere(t: RunnerTest) {
    setRunner(null);
    const e = libraryEntry(t.measureId);
    if (!e) return;
    if (e.linkedCard) jumpTo(e.linkedCard);
    openRow(t.measureId, t.fatigued);
  }

  const results = searching ? searchLibrary(query) : [];

  function linkedLine(measureId: string) {
    const entry = libraryEntry(measureId)!;
    const note = { id: 'live', updatedAt: date, assessmentPayload: payload as unknown as Record<string, unknown> };
    const reading = readMeasure(note, measureId, { date });
    // LSI only for measures scored by LSI; a deficit or range measure (prone hang, ROM, quad lag) shows its R and L figures.
    const isLsi = measureDef(measureId)?.scoring === 'lsi';
    const sum = isLsi && reading && involved ? summariseReading(reading, involved, null, weights) : null;
    const diff =
      !isLsi && reading?.right && reading.left && measureDef(measureId)?.sides === 'bilateral'
        ? `R ${reading.right.value} · L ${reading.left.value} ${reading.right.unit ?? ''}`.trim()
        : null;
    return (
      <li key={measureId} data-testid={`linked-${measureId}`} className="flex flex-wrap items-center gap-x-2 text-sm">
        <span className="font-medium text-[var(--ink)]">{testName(measureId)}</span>
        <Button
          type="button"
          data-testid={`jump-${measureId}`}
          onClick={() => jumpTo(entry.linkedCard!)}
          className="inline-flex min-h-11 items-center text-xs text-[var(--teal-mid)] underline"
        >
          from the {entry.linkedCard} card
        </Button>
        {sum?.lsi.lsi != null && <span className="text-xs tabular-nums">LSI {sum.lsi.lsi}%</span>}
        {diff && <span className="text-xs tabular-nums">{diff}</span>}
        {!reading && <span className="text-xs text-[var(--muted)]">Not tested</span>}
      </li>
    );
  }

  const usedGroups = BATTERY_GROUPS.filter((g) => rowEntries.some((r) => r.entry.group === g));

  return (
    <Block
      title="Battery"
      subtitle={phase ? `Phase ${phase.phase}: ${phase.name}` : 'Tests you open here are saved with this note'}
      testId="objective-block-battery"
    >
      {summaryLine && (
        <p data-testid="battery-phase-summary" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--ink)]">
          <span
            aria-hidden="true"
            className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
              summaryLine.hurdles.length > 0 || summaryLine.amberCount > 0
                ? toneDot.amber
                : summaryLine.allMet ? toneDot.green : toneDot.grey
            }`}
          />
          <span className="text-xs font-semibold">
            {summaryLine.hurdles.length > 0
              ? 'Check first'
              : summaryLine.allMet
                ? summaryLine.amberCount > 0 ? 'Met, see note' : summaryLine.kind === 'targets' ? 'All targets met' : 'All gates met'
                : 'In progress'}
          </span>
          <span>{summaryLine.text}</span>
        </p>
      )}

      {status.sideSource !== 'pathway' && status.sideSource !== 'complaint' && (
        <div role="group" aria-label="Involved side" className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-xs font-semibold text-[var(--muted)]">Involved side</span>
          {(['R', 'L'] as const).map((s) => (
            <Button
              key={s}
              type="button"
              aria-pressed={chosenSide === s}
              disabled={readOnly}
              onClick={() => chooseSide(s)}
              className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-3 text-label font-medium ${
                chosenSide === s ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white' : 'border-[var(--border)] bg-[var(--surface)]'
              }`}
            >
              {s === 'R' ? 'Right' : 'Left'}
            </Button>
          ))}
        </div>
      )}

      {phase && !readOnly && suggested.length > 0 && (
        <div data-testid="battery-phase-list" className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-semibold text-[var(--muted)]">Phase {phase.phase} battery</span>
          {suggested.map((b) => (
            <Button
              key={b.measureId}
              type="button"
              onClick={() => openRow(b.measureId)}
              className={`${revealChipCls} !min-h-11`}
            >
              + {testName(b.measureId)}{b.required ? '' : ' (optional)'}
            </Button>
          ))}
          <Button
            type="button"
            data-testid="battery-open-all"
            onClick={openAllPhaseTests}
            className="inline-flex min-h-11 items-center rounded-lg border border-[var(--teal-mid)] px-3 text-label font-medium text-[var(--teal-mid)]"
          >
            Open all phase tests
          </Button>
        </div>
      )}

      {pathway && !readOnly && (hasPhaseRun || hasFatiguedRun) && (
        <div className="flex flex-wrap items-center gap-2">
          {hasPhaseRun && (
            <Button
              type="button"
              data-testid="battery-run-tests"
              onClick={() => setRunner({ fatigued: false })}
              className="inline-flex min-h-11 items-center rounded-lg bg-[var(--teal-mid)] px-4 text-label font-semibold text-white"
            >
              Run phase tests
            </Button>
          )}
          {hasFatiguedRun && (
            <Button
              type="button"
              data-testid="battery-run-fatigued"
              onClick={() => setRunner({ fatigued: true })}
              className="inline-flex min-h-11 items-center rounded-lg border border-[var(--teal-mid)] px-4 text-label font-medium text-[var(--teal-mid)]"
            >
              Run fatigued re-tests
            </Button>
          )}
        </div>
      )}

      {linkedIds.length > 0 && <ul className="space-y-1">{linkedIds.map(linkedLine)}</ul>}

      {usedGroups.map((g) => (
        <section key={g} aria-label={g} className="space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{g}</h4>
          {rowEntries
            .filter((r) => r.entry.group === g)
            .sort((a, b) => (order.get(a.entry.measureId)! - order.get(b.entry.measureId)!) || Number(a.fatigued) - Number(b.fatigued))
            .map(({ k, entry }) => {
              const row = getRow(k, entry);
              const otherKey = rowKey(entry.measureId, !row.fatigued);
              return (
                <TestRow
                  key={k}
                  entry={entry}
                  row={row}
                  involved={involved}
                  episode={episode}
                  weights={weights}
                  noteWeightKg={weightKg}
                  surgeryDate={pathway?.surgeryDate ?? null}
                  injuryDate={injuryDate}
                  today={date}
                  pathway={rowPathway}
                  readOnly={readOnly}
                  fatiguedLocked={shownKeys.includes(otherKey)}
                  onChange={(next) => changeRow(k, next)}
                  onRemove={() => removeRow(k)}
                  onAddFatiguedRepeat={() => openRow(entry.measureId, true)}
                />
              );
            })}
        </section>
      ))}

      {!readOnly && (
        <div>
          {!searching ? (
            <Button type="button" onClick={() => setSearching(true)} className={`${revealChipCls} !min-h-11`}>
              + Add test
            </Button>
          ) : (
            <div className="space-y-1.5">
              <input
                type="search"
                autoFocus
                aria-label="Search tests"
                placeholder="Search tests, e.g. hop, calf, sprint"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className={`${assessmentInputCls} !min-h-11`}
              />
              <ul className="flex flex-wrap gap-1.5">
                {results.map((t) => (
                  <li key={t.measureId}>
                    <Button
                      type="button"
                      onClick={() => { openRow(t.measureId); setSearching(false); setQuery(''); }}
                      className="inline-flex min-h-11 items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-label"
                    >
                      {testName(t.measureId)} <span className="ml-1.5 text-xs text-[var(--muted)]">{t.group}</span>
                    </Button>
                  </li>
                ))}
                {results.length === 0 && <li className="text-xs text-[var(--muted)]">No test matches.</li>}
              </ul>
              <Button type="button" onClick={() => { setSearching(false); setQuery(''); }} className="min-h-11 px-2 text-xs text-[var(--muted)]">
                Close search
              </Button>
            </div>
          )}
        </div>
      )}
      {runner && pathway && createPortal(
        <TestRunner
          queue={runQueue}
          involved={involved}
          onChooseSide={chooseSide}
          rowFor={runnerRow}
          onChangeRow={(t, next) => changeRow(rowKey(t.measureId, t.fatigued), next)}
          targetText={(t) => lsiTargetFor(pathway.kind, pathway.phase, t.measureId, t.fatigued, pathway.lsiTarget)?.text ?? null}
          doneElsewhere={runnerDoneElsewhere}
          onOpenElsewhere={runnerOpenElsewhere}
          onClose={closeRunner}
          title={runner.fatigued ? 'Fatigued re-tests' : `Phase ${pathway.phase} battery`}
        />,
        document.body,
      )}
    </Block>
  );
}
