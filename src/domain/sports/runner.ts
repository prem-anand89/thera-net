/**
 * Test runner logic (spec section 4, Step 2d): which tests a run covers, in what order, which entry comes next, and how
 * one entry is written into a test row. Pure: no screens, nothing stored here. The runner screen fills the same rows the
 * Battery shows, so every reader (gates, trends, reports) sees them unchanged.
 */
import { SPORT_FITNESS } from './aclTemplate';
import { isStrengthMeasure, measureDef } from './measures';
import { libraryEntry, TEST_LIBRARY, type TestLibraryEntry } from './testLibrary';
import type {
  LandingEntry, Side, TestRow, TestSideEntry, TrialSlot,
} from './types';

/**
 * How the runner treats a test:
 *  - `trials`: right and left numbers, one or more trials each (hops, endurance, balance holds).
 *  - `single`: one number, no sides (sprint, shuttle, T-test, continuous run).
 *  - `card`: a quick knee check (range, swelling, knee exam); typed in the goals list or on its card, never run here.
 *  - `row`: needs its own row layout (star excursion, head-turn stance, single-leg squat); entered on that row.
 * Strength is run here like a hop; in an assessment the result is saved on the Strength card (see goalEntry.ts).
 */
export type RunnerKind = 'trials' | 'single' | 'card' | 'row';

/** Tests whose entry does not fit a number pad. */
const ROW_ONLY = new Set(['balance.sebt', 'balance.vestibular', 'movement.slsquat']);

export function runnerKind(entry: TestLibraryEntry): RunnerKind {
  if (isStrengthMeasure(entry.measureId)) return 'trials';
  if (entry.linkedCard) return 'card';
  if (ROW_ONLY.has(entry.measureId)) return 'row';
  return measureDef(entry.measureId)?.sides === 'single' ? 'single' : 'trials';
}

export interface RunnerTest {
  measureId: string;
  kind: 'trials' | 'single';
  /** Re-test after fatigue (its own row, kept apart from the fresh one). */
  fatigued: boolean;
}

const LIBRARY_ORDER = new Map(TEST_LIBRARY.map((t, i) => [t.measureId, i]));

/** The given tests in station order, the fatigued re-tests last. Quick checks and tests with their own row are left out. */
export function runnerTests(tests: readonly { measureId: string; fatigued: boolean }[]): RunnerTest[] {
  return tests
    .flatMap(({ measureId, fatigued }) => {
      const e = libraryEntry(measureId);
      const kind = e && runnerKind(e);
      return kind === 'trials' || kind === 'single' ? [{ measureId, kind, fatigued }] : [];
    })
    .sort((a, b) => Number(a.fatigued) - Number(b.fatigued) || LIBRARY_ORDER.get(a.measureId)! - LIBRARY_ORDER.get(b.measureId)!);
}

/** Uninvolved leg first (spec 4). With no known involved side the order is right then left. */
export function sideOrder(involved: Side | null): [Side, Side] {
  return involved === 'R' ? ['L', 'R'] : involved === 'L' ? ['R', 'L'] : ['R', 'L'];
}

export type RunnerStep =
  /** Information only: one practice hop, not recorded. */
  | { type: 'practice' }
  | { type: 'trial'; side: Side; index: number }
  | { type: 'value' }
  | { type: 'landing'; side: Side }
  | { type: 'pain' };

/**
 * The entries of one test, in order. Trials alternate by trial (R1, L1, R2, L2 ...) starting with the uninvolved leg;
 * then the landing rating per leg when the test has one; then pain. `card` and `row` tests have no steps.
 */
export function stepsFor(entry: TestLibraryEntry, involved: Side | null): RunnerStep[] {
  const kind = runnerKind(entry);
  if (kind === 'card' || kind === 'row') return [];
  const steps: RunnerStep[] = [];
  if (entry.hop) steps.push({ type: 'practice' });
  if (kind === 'single') {
    steps.push({ type: 'value' });
  } else {
    const order = sideOrder(involved);
    for (let i = 0; i < Math.max(1, entry.trials); i++) {
      for (const side of order) steps.push({ type: 'trial', side, index: i });
    }
    if (entry.landing) for (const side of order) steps.push({ type: 'landing', side });
  }
  // The Strength card has its own painful mark, so pain is not asked for strength.
  if (!isStrengthMeasure(entry.measureId)) steps.push({ type: 'pain' });
  return steps;
}

/** What one entry holds. A trial is a number, or `'nojump'` for a faulted attempt; null clears it. */
export type StepInput = number | 'nojump' | null | LandingEntry;

type Slots = (number | 'nojump' | null)[];

function slotsOf(e: TestSideEntry | undefined, n: number): Slots {
  const raw: Slots = e?.slots && e.slots.length > 0
    ? e.slots.map((x) => (x === 'nojump' ? 'nojump' : typeof x === 'number' ? x : null))
    : (e?.trials ?? (e?.value !== undefined ? [e.value] : []));
  return Array.from({ length: Math.max(n, raw.length) }, (_, i) => raw[i] ?? null);
}

/**
 * What a leg stores from its slots, the same shape the row's own inputs write: `trials` holds the valid numbers in
 * order (what every reader uses); `slots` is stored only when a slot is not a plain number, so a faulted trial 2 never
 * moves trial 3 into slot 2.
 */
function entryFromSlots(slots: Slots): TestSideEntry | undefined {
  const all: TrialSlot[] = [...slots];
  while (all.length > 0 && all[all.length - 1] === null) all.pop();
  const trials = all.filter((x): x is number => typeof x === 'number');
  if (trials.length === 0 && all.length === 0) return undefined;
  const plain = all.every((x) => typeof x === 'number');
  return { trials, ...(plain ? {} : { slots: all }) };
}

function dropUndefined(row: TestRow): TestRow {
  return Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined)) as TestRow;
}

/** The row with one entry written (or cleared). Going back and re-entering overwrites the same trial, never adds one. */
export function applyStep(row: TestRow, entry: TestLibraryEntry, step: RunnerStep, input: StepInput): TestRow {
  switch (step.type) {
    case 'practice':
      return row;
    case 'trial': {
      const key = step.side === 'R' ? 'right' : 'left';
      const slots = slotsOf(row[key], entry.trials);
      slots[step.index] = typeof input === 'number' || input === 'nojump' ? input : null;
      const leg = entryFromSlots(slots);
      return dropUndefined({ ...row, [key]: leg });
    }
    case 'value':
      return dropUndefined({ ...row, value: typeof input === 'number' ? input : undefined });
    case 'landing': {
      const land = { ...(row.landing ?? {}) };
      const v = input !== null && typeof input === 'object' ? input : null;
      if (!v || (!v.quality && !(v.faults?.length))) delete land[step.side];
      else land[step.side] = v;
      return dropUndefined({ ...row, landing: land.R || land.L ? land : undefined });
    }
    case 'pain':
      return dropUndefined({ ...row, pain: typeof input === 'number' ? input : undefined });
  }
}

/** What the row holds for a step now (for showing it again on Back), or undefined. */
export function stepValue(row: TestRow, entry: TestLibraryEntry, step: RunnerStep): StepInput | undefined {
  switch (step.type) {
    case 'practice':
      return undefined;
    case 'trial': {
      const slots = slotsOf(row[step.side === 'R' ? 'right' : 'left'], entry.trials);
      return slots[step.index] ?? undefined;
    }
    case 'value':
      return row.value;
    case 'landing':
      return row.landing?.[step.side];
    case 'pain':
      return row.pain;
  }
}

/**
 * Where a run of this test resumes: step 0 when nothing is entered yet (so the practice hop is shown), else the first
 * step with no entry. Returns `steps.length` when every step is filled.
 */
export function firstOpenStep(row: TestRow, entry: TestLibraryEntry, steps: readonly RunnerStep[]): number {
  const anyEntered = steps.some((s) => s.type !== 'practice' && stepValue(row, entry, s) !== undefined);
  if (!anyEntered) return 0;
  const i = steps.findIndex((s) => s.type !== 'practice' && stepValue(row, entry, s) === undefined);
  return i < 0 ? steps.length : i;
}

/** Every number and landing is in (pain and the practice are extras). */
export function testComplete(row: TestRow, entry: TestLibraryEntry, involved: Side | null): boolean {
  if (SPORT_FITNESS.includes(entry.measureId)) return row.grade === 'Pass' || row.grade === 'Fail';
  return stepsFor(entry, involved).every((s) => s.type === 'practice' || s.type === 'pain' || stepValue(row, entry, s) !== undefined);
}

/** How many of a test's trials are in, for "2 of 6 trials are saved". */
export function trialsDone(row: TestRow, entry: TestLibraryEntry, involved: Side | null): { done: number; total: number } {
  const trials = stepsFor(entry, involved).filter((s) => s.type === 'trial');
  return { done: trials.filter((s) => stepValue(row, entry, s) !== undefined).length, total: trials.length };
}

export type RunnerTimer = { mode: 'countdown'; seconds: number } | { mode: 'stopwatch' };

/** The built-in timer a test uses: the 30 s side hop counts down; held and timed tests run a stopwatch. */
export function timerFor(entry: TestLibraryEntry): RunnerTimer | null {
  if (entry.measureId === 'acl.hop.side') return { mode: 'countdown', seconds: 30 };
  const unitSeconds = measureDef(entry.measureId)?.unit === 's';
  if (unitSeconds && entry.equipment.includes('stopwatch')) return { mode: 'stopwatch' };
  return null;
}

/** A stopwatch reading in milliseconds as the number a test row stores (seconds, one decimal). */
export function secondsFromMs(ms: number): number {
  return Math.round(Math.max(0, ms) / 100) / 10;
}
