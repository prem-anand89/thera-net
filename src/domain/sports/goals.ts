/**
 * The goals list (owner, 2026-12-23): the phase's gates in plain words, each with its result, its date, what was there
 * before, and how a new result is entered. One list serves the assessment, the session note and the end of a test day.
 * Everything here is derived from the gate results; the thresholds stay in aclTemplate.ts. Pure.
 */
import { SPORT_FITNESS } from './aclTemplate';
import { lsiOf, sideOf } from './derive';
import { latestReading, readingsOf } from './episode';
import { effectiveGate, effusionThreshold, evaluateGate, type GateContext, type GateDef, type GateResult, type Metric } from './gates';
import type { PathwayGates } from './pathwayStatus';
import { EFFUSION_ORDER, type MeasureReading } from './readMeasure';
import { runnerTests, type RunnerTest } from './runner';
import { testName } from './testLibrary';
import type { Side } from './types';

export interface TestRef { measureId: string; fatigued: boolean }

/** How a goal's result is typed. `tests` open the test-day screen; the rest are typed in the list. */
export type GoalInput =
  /** Healthy and injured leg, in degrees. */
  | { kind: 'legs'; measureId: 'knee.ext.rom' | 'knee.flex.rom' }
  /** Injured leg only, in degrees. */
  | { kind: 'leg'; measureId: string }
  | { kind: 'number'; measureId: string }
  | { kind: 'grade'; measureId: 'knee.effusion' }
  | { kind: 'rating'; measureId: 'movement.slsquat' }
  | { kind: 'tests'; tests: TestRef[] };

export type GoalState = 'met' | 'not_yet' | 'todo' | 'retest';

export interface GoalRow {
  gateId: string;
  label: string;
  need: string;
  /** Carried over from the phase before: still has to hold. */
  earlier: boolean;
  state: GoalState;
  /** The result that counts, short ("4° difference", "Single hop 94% · Triple hop to do"). */
  value?: string;
  /** Day of that result (YYYY-MM-DD). */
  on?: string;
  /** The latest result from an earlier note, whether or not it still counts. */
  last?: { text: string; on: string };
  /** Why an older result no longer counts, and other remarks. */
  notes: string[];
  input: GoalInput;
  /** The same result is typed on another row of the list. */
  enteredOn?: string;
  /** Counted by hand in an older note. */
  ticked: boolean;
}

const pct = (n: number) => `${n}%`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Plain label and target for a goal. The template's own labels stay as they are: saved confirmations record them. */
export function goalText(def: GateDef): { label: string; need: string } {
  const t = def.threshold;
  const atLeast = `at least ${pct(t)} of the other leg`;
  switch (def.id) {
    case 'extension': return { label: 'Full knee extension', need: 'within 3° of the other knee' };
    case 'flexion': return { label: 'Knee flexion', need: def.metrics[0]?.type === 'deficit' ? `within ${t}° of the other knee` : `at least ${t}°` };
    case 'effusion': return {
      label: 'Swelling',
      need: t <= 0 ? 'none' : t <= effusionThreshold('Trace') ? '0 or trace' : `${EFFUSION_ORDER[t]} or less`,
    };
    case 'quadlag': return { label: 'Quad lag', need: 'none' };
    case 'squat': return { label: 'Single-leg squat', need: 'Good control' };
    case 'endurance': return def.comparison === 'gt'
      ? { label: 'Leg endurance', need: `above ${pct(t)} of the other leg, 3 of 4 tests` }
      : { label: 'Leg endurance', need: `${atLeast}, 2 of 3 tests` };
    case 'endurance_rise': return { label: 'Single-leg rise', need: `above ${pct(t)} of the other leg` };
    case 'quad': return { label: 'Quad strength', need: def.recommended ? `${atLeast} to start running, ${pct(def.recommended)} recommended` : atLeast };
    case 'hamstring': return { label: 'Hamstring strength', need: atLeast };
    case 'hop': return { label: 'Single hop', need: atLeast };
    case 'hops': return { label: 'Hop distance', need: `${atLeast}, both hops` };
    case 'fatigued_hops': return { label: 'Hop distance when fatigued', need: `${atLeast}, both hops` };
    case 'landing': return { label: 'Hop landing', need: 'Good on both hops' };
    case 'tsk11': return { label: 'Fear of movement (TSK-11)', need: `${t} or less` };
    case 'rsi_floor': return { label: 'Confidence (ACL-RSI), before testing', need: `at least ${t}` };
    case 'rsi': return { label: 'Confidence (ACL-RSI)', need: `above ${t}` };
    case 'fitness': return { label: 'Sport fitness tests', need: 'any two passed' };
    case 'giving_way': return { label: 'Giving way', need: 'no episodes since the last visit' };
    default: return { label: def.label, need: '' };
  }
}

export function goalInput(def: GateDef): GoalInput {
  const deficits = def.metrics.filter((m): m is Extract<Metric, { type: 'deficit' }> => m.type === 'deficit');
  const rom = deficits.find((m) => m.measureId === 'knee.ext.rom' || m.measureId === 'knee.flex.rom');
  if (rom) return { kind: 'legs', measureId: rom.measureId as 'knee.ext.rom' };
  const m = def.metrics[0]!;
  switch (m.type) {
    case 'deficit': case 'involved': return { kind: 'leg', measureId: m.measureId };
    case 'value': return m.measureId === 'knee.effusion' ? { kind: 'grade', measureId: 'knee.effusion' } : { kind: 'number', measureId: m.measureId };
    case 'context': return { kind: 'number', measureId: 'knee.givingway' };
    case 'landing':
      if (m.measureIds[0] === 'movement.slsquat') return { kind: 'rating', measureId: 'movement.slsquat' };
      return { kind: 'tests', tests: m.measureIds.map((measureId) => ({ measureId, fatigued: false })) };
    case 'lsi': return { kind: 'tests', tests: m.measureIds.map((measureId) => ({ measureId, fatigued: m.fatigued === true })) };
    case 'fitness': return { kind: 'tests', tests: m.measureIds.map((measureId) => ({ measureId, fatigued: false })) };
  }
}

const QUALITY = { good: 'Good', fair: 'Fair', poor: 'Poor' } as const;
const other = (s: Side): Side => (s === 'R' ? 'L' : 'R');
const deg = (n: number) => `${Math.round(n * 10) / 10}°`;
const short = (id: string) => testName(id).replace(/ for distance$/, '');

/** One reading in a few words, the way the goal asks for it; null when the reading does not answer the goal. */
function readingText(def: GateDef, id: string, r: MeasureReading, involved: Side): string | null {
  const inv = sideOf(r, involved);
  const oth = sideOf(r, other(involved));
  if (id === 'knee.ext.pronehang') return inv && oth ? `${Math.round((inv.value - oth.value) * 10) / 10} cm heel height difference` : null;
  if (id === 'knee.ext.rom') return inv && oth ? `${deg(oth.value - inv.value)} difference` : null;
  if (id === 'knee.flex.rom') return !inv ? null : oth && def.metrics[0]?.type === 'deficit' ? `${deg(inv.value)}, ${deg(oth.value - inv.value)} difference` : deg(inv.value);
  if (id === 'knee.quadlag') return inv ? deg(inv.value) : null;
  if (id === 'knee.effusion') return r.grade ?? (r.value !== undefined ? EFFUSION_ORDER[r.value] ?? null : null);
  if (SPORT_FITNESS.includes(id)) return r.grade ?? null;
  const landing = def.metrics.some((m) => m.type === 'landing');
  if (landing) { const q = inv?.landing?.quality; return q ? QUALITY[q] : null; }
  if (def.metrics.some((m) => m.type === 'lsi')) { const l = lsiOf(r, involved).lsi; return l === null ? null : pct(l); }
  return r.value !== undefined ? String(r.value) : null;
}

const measuresOf = (def: GateDef): TestRef[] => {
  const input = goalInput(def);
  if (input.kind === 'tests') return input.tests;
  const ids = def.metrics.flatMap((m) => ('measureId' in m ? [m.measureId] : 'measureIds' in m ? m.measureIds : []));
  return [...new Set(ids.length ? ids : [input.measureId])].map((measureId) => ({ measureId, fatigued: false }));
};

/** The gate asked of one of its tests alone: is that test good enough already? */
function testPasses(def: GateDef, t: TestRef, ctx: GateContext): boolean {
  const metrics = def.metrics.map((m): Metric =>
    m.type === 'lsi' ? { ...m, measureIds: [t.measureId], minTested: undefined }
    : m.type === 'landing' ? { ...m, measureIds: [t.measureId] }
    : m.type === 'fitness' ? { ...m, measureIds: [t.measureId], minCount: 1 } : m);
  return evaluateGate({ ...def, metrics }, { ...ctx, manualTicks: [] }).status === 'met';
}

const usableFrom = (ctx: GateContext) => [ctx.sinceDate, ctx.freshFrom].filter((d): d is string => !!d).sort().at(-1);

const LIVE = 'live';

export function goalRows(g: PathwayGates): GoalRow[] {
  const { ctx } = g;
  const from = usableFrom(ctx);
  const rows = g.phaseDef.gates.map((raw, i): GoalRow => {
    const def = effectiveGate(raw, ctx.lsiTarget);
    const r: GateResult = g.results[i]!;
    const refs = measuresOf(def);
    const input = goalInput(def);
    const used = refs.flatMap((t) => {
      const x = latestReading(ctx.episode, t.measureId, from, t.fatigued);
      const text = x && readingText(def, t.measureId, x, ctx.involved);
      return x ? [{ t, x, text }] : [];
    });
    // Extension has two routes: show the one tested last (the one that decides).
    const shown = input.kind === 'legs' && used.length > 1
      ? [used.reduce((a, b) => (b.text !== null && (a.text === null || b.x.date > a.x.date) ? b : a))] : used;
    let value: string | undefined;
    if (input.kind === 'tests') {
      const has = shown.filter((u) => u.text !== null);
      if (SPORT_FITNESS.includes(input.tests[0]!.measureId)) {
        value = has.length ? has.map((u) => `${short(u.t.measureId)} ${u.text!.toLowerCase()}`).join(' · ') : undefined;
      } else if (has.length || shown.length) {
        value = input.tests.length === 1
          ? has[0]?.text ?? undefined
          : input.tests.map((t) => `${short(t.measureId)} ${has.find((u) => u.t.measureId === t.measureId)?.text ?? 'to do'}`).join(' · ');
      }
    } else value = shown[0]?.text ?? undefined;
    const earlierNotes = refs
      .flatMap((t) => readingsOf(ctx.episode, t.measureId).filter((x) => x.noteId !== LIVE && !!x.fatigued === t.fatigued).map((x) => ({ x, t })))
      .map(({ x, t }) => ({ on: x.date, id: t.measureId, text: readingText(def, t.measureId, x, ctx.involved) }))
      .filter((x): x is { on: string; id: string; text: string } => x.text !== null)
      .sort((a, b) => a.on.localeCompare(b.on));
    const last = earlierNotes.at(-1);
    const on = shown.filter((u) => u.text !== null).map((u) => u.x.date).sort().at(-1);
    return {
      gateId: def.id,
      ...goalText(def),
      earlier: def.role === 'hurdle',
      state: r.status === 'met' ? 'met' : r.status === 'not_met' ? 'not_yet' : r.retest ? 'retest' : 'todo',
      ...(value ? { value } : {}),
      ...(on ? { on } : {}),
      ...(last ? { last: { on: last.on, text: input.kind === 'tests' && input.tests.length > 1 ? `${short(last.id)} ${last.text}` : last.text } } : {}),
      notes: [
        ...(r.retest || (input.kind === 'tests' && r.status === 'not_tested' && value) ? [cap(r.reason)] : []),
        ...r.notes,
      ],
      input,
      ticked: r.manualTick,
    };
  });
  // Phase 4 asks the ACL-RSI twice (56 to start testing, 75 to return): it is typed once, on the later row.
  return rows.map((row, i) => {
    if (row.input.kind === 'tests') return row;
    const id = row.input.measureId;
    const later = rows.slice(i + 1).find((x) => x.input.kind !== 'tests' && x.input.measureId === id);
    return later ? { ...row, enteredOn: later.label } : row;
  });
}

/** Goals met, of those that decide moving on; pre-op has targets instead, counted the same way. */
export function goalCount(g: PathwayGates): { met: number; total: number; all: boolean } {
  const items = g.results.some((r) => r.blocking) ? g.results.filter((r) => r.blocking) : g.results;
  const met = items.filter((r) => r.status === 'met').length;
  return { met, total: items.length, all: items.length > 0 && met === items.length };
}

/** "Goals: 3 of 5 met. To work on: Quad strength (84%). To do: Hop distance."; null in a phase with nothing to check. */
export function goalSummary(g: PathwayGates): { met: number; total: number; noun: 'goals' | 'targets'; text: string } | null {
  const { met, total } = goalCount(g);
  if (total === 0) return null;
  const noun = g.results.some((r) => r.blocking) ? 'goals' : 'targets';
  const rows = goalRows(g);
  const work = rows.filter((r) => r.state === 'not_yet').map((r) => (r.value ? `${r.label} (${r.value})` : r.label));
  const todo = rows.filter((r) => r.state === 'todo' || r.state === 'retest').map((r) => (r.state === 'retest' ? `${r.label} (test again)` : r.label));
  return {
    met, total, noun,
    text: [`${met} of ${total} ${noun} met.`, work.length ? `To work on: ${work.join(', ')}.` : '', todo.length ? `To do: ${todo.join(', ')}.` : ''].filter(Boolean).join(' '),
  };
}

/**
 * What a test day still has to cover: the tests of goals not met that are not good enough on their own yet, and that
 * were not finished today, and any test left halfway. `left` counts the sport fitness tests as the number still needed, not all those offered.
 */
export function testsLeft(g: PathwayGates, today: (t: TestRef) => 'done' | 'begun' | 'none'): { queue: RunnerTest[]; left: number } {
  const want = new Map<string, TestRef>();
  let fitnessNeeded = 0;
  g.phaseDef.gates.forEach((raw, i) => {
    const def = effectiveGate(raw, g.ctx.lsiTarget);
    const input = goalInput(def);
    if (input.kind !== 'tests') return;
    for (const t of input.tests) if (today(t) === 'begun') want.set(`${t.measureId}|${t.fatigued}`, t);
    if (g.results[i]!.status === 'met') return;
    const open = input.tests.filter((t) => today(t) !== 'done' && !testPasses(def, t, g.ctx));
    const fitness = def.metrics.find((m) => m.type === 'fitness');
    if (fitness) {
      const passed = input.tests.filter((t) => testPasses(def, t, g.ctx)).length;
      fitnessNeeded = Math.min(open.length, Math.max(0, fitness.minCount - passed));
    }
    for (const t of open) want.set(`${t.measureId}|${t.fatigued}`, t);
  });
  const queue = runnerTests([...want.values()]);
  return { queue, left: queue.filter((t) => !SPORT_FITNESS.includes(t.measureId)).length + fitnessNeeded };
}

