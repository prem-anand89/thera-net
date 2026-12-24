/**
 * The exercises offered in each phase of the ACL pathway, the cautions that go with a graft, a repair or a limit, and the
 * walk-run levels. Suggestions only: nothing here adds an exercise or stops one. Doses are starting doses, low to medium
 * (owner, 2026-12-25), and are changed freely in the note. Cautions go by the exercise's name, so a therapist's own typed
 * exercise gets them too. Pure.
 */
import { normalizeExerciseName } from '../assessment/exerciseName';
import type { ExerciseDay, SessionExercise } from '../sessionExercises';
import { isEnded, limitLine, openLimits } from './limits';
import { TYPICAL_PHASE_START_WEEKS, type PathwayRecord } from './pathway';
import type { MorningAfter } from './postOp';
import { weeksSinceSurgery } from './time';
import type { PathwayLimit, PhaseNumber } from './types';

export const TREATMENT_SETS_VERSION = 'aclTreatment@1';

export interface SetExercise {
  key: string;
  name: string;
  sets?: number;
  reps?: number;
  /** Seconds: with reps a hold for each rep, without reps the time of a set. */
  hold?: number;
  /** One leg (the injured one) or both; neither is said for the bike or a warm-up. */
  legs?: 'one' | 'both';
  /** A short remark under the name. */
  note?: string;
}

const list: SetExercise[] = [
  { key: 'heelprop', name: 'Heel prop', sets: 3, hold: 180, legs: 'one' },
  { key: 'pronehang', name: 'Prone hang', sets: 3, hold: 180, legs: 'one' },
  { key: 'quadsets', name: 'Quad sets', sets: 3, reps: 10, hold: 5, legs: 'one' },
  { key: 'slr', name: 'Straight leg raise', sets: 2, reps: 10, legs: 'one', note: 'Only if the knee stays straight, no lag' },
  { key: 'tke', name: 'Terminal knee extension', sets: 2, reps: 12, legs: 'one', note: 'Light band' },
  { key: 'heelslides', name: 'Heel slides', sets: 2, reps: 10, legs: 'one' },
  { key: 'bike', name: 'Stationary bike', hold: 300, note: 'Up to 10 min, low resistance. Full turns need more than 90° of knee flexion' },
  { key: 'gait', name: 'Weight shifts and gait practice', sets: 2, hold: 120 },
  { key: 'heelraise', name: 'Heel raises', sets: 2, reps: 12, legs: 'both' },
  { key: 'bridge', name: 'Glute bridge', sets: 2, reps: 10, legs: 'both' },
  { key: 'minisquat', name: 'Mini squats', sets: 2, reps: 10, legs: 'both' },
  { key: 'press', name: 'Single-leg press', sets: 3, reps: 8, legs: 'one', note: 'Up to 10 reps' },
  { key: 'stepdown', name: 'Step-downs', sets: 2, reps: 8, legs: 'one', note: 'Up to 10 reps' },
  { key: 'squat', name: 'Squats', sets: 3, reps: 8, legs: 'both', note: 'Up to 10 reps' },
  { key: 'slbridge', name: 'Single-leg bridge', sets: 2, reps: 8, legs: 'one', note: 'Up to 10 reps' },
  { key: 'slheel', name: 'Single-leg heel raise', sets: 2, reps: 10, legs: 'one', note: 'Up to 12 reps' },
  { key: 'balance', name: 'Single-leg stand', sets: 3, hold: 20, legs: 'one', note: 'Up to 30 s' },
  { key: 'kneeext', name: 'Knee extension', sets: 2, reps: 10, legs: 'one' },
  { key: 'side', name: 'Side bridge', sets: 2, hold: 20, legs: 'one' },
  { key: 'pressh', name: 'Single-leg press', sets: 3, reps: 6, legs: 'one', note: 'Heavier, up to 8 reps' },
  { key: 'split', name: 'Split squat', sets: 2, reps: 8, legs: 'one', note: 'Up to 3 sets' },
  { key: 'rdl', name: 'Single-leg RDL', sets: 2, reps: 8, legs: 'one', note: 'Up to 3 sets' },
  { key: 'stick', name: 'Stick-and-hold landing', sets: 2, reps: 5, legs: 'one' },
  { key: 'hops', name: 'Forward hops', sets: 2, reps: 5, legs: 'one' },
  { key: 'bounds', name: 'Lateral bounds', sets: 2, reps: 5, legs: 'one', note: 'After forward hops land well' },
  { key: 'cod', name: 'Change of direction', sets: 2, reps: 5, note: 'Planned first, then unplanned' },
  { key: 'plyo', name: 'Jumps, lateral then rotational', sets: 2, reps: 5 },
  { key: 'drills', name: 'Sport drills', hold: 600, note: 'Up to 15 min' },
  { key: 'heavy', name: 'Heavy squat', sets: 3, reps: 6, legs: 'both', note: 'Up to 8 reps' },
  { key: 'nordic', name: 'Nordic hamstring', sets: 2, reps: 4, legs: 'both' },
  { key: 'tired', name: 'Landing practice when tired', sets: 2, reps: 5, legs: 'one' },
  { key: 'expo', name: 'Education and graded exposure', note: 'Talk through and practise the feared task' },
  { key: 'warm', name: 'Injury-prevention warm-up', hold: 600, note: 'Or longer, before every session: running drills, balance, squats, lunges, landing and cutting technique' },
  { key: 'nordicp', name: 'Nordic hamstring', sets: 2, reps: 5, legs: 'both', note: 'Two or more days a week' },
  { key: 'keep', name: 'Strength work, both legs', legs: 'both', note: '1 to 2 sessions a week' },
];
const BY_KEY = new Map(list.map((e) => [e.key, e]));

const PHASE_SETS: Record<PhaseNumber, readonly string[]> = {
  0: ['heelprop', 'quadsets', 'heelslides', 'slr', 'bike', 'bridge', 'minisquat'],
  1: ['heelprop', 'pronehang', 'quadsets', 'tke', 'slr', 'heelslides', 'bike', 'gait', 'heelraise'],
  2: ['press', 'stepdown', 'squat', 'slbridge', 'slheel', 'balance', 'kneeext', 'side', 'bike', 'heelslides'],
  3: ['pressh', 'split', 'rdl', 'stick', 'hops', 'bounds'],
  4: ['cod', 'plyo', 'drills', 'heavy', 'pressh', 'nordic', 'tired'],
  5: ['warm', 'nordicp', 'keep'],
};

/** Exercises that help a goal, by the goal's id. Goals with none (swelling, giving way) are for other treatment. */
function keysForGoal(gateId: string, phase: PhaseNumber): readonly string[] {
  switch (gateId) {
    case 'extension': return ['heelprop', 'pronehang'];
    case 'flexion': return ['heelslides', 'bike'];
    case 'quadlag': return ['quadsets', 'tke', 'slr'];
    case 'squat': return ['stepdown', 'press', 'balance'];
    case 'endurance': return ['slbridge', 'slheel', 'side'];
    case 'endurance_rise': return ['stepdown', 'press'];
    case 'quad': return phase === 0 ? ['quadsets', 'slr', 'minisquat'] : ['pressh', 'split', 'kneeext'];
    case 'hamstring': return phase === 0 ? ['bridge'] : ['rdl', 'nordic'];
    case 'hops': return ['hops', 'bounds', 'pressh'];
    case 'fatigued_hops': return ['tired'];
    case 'landing': return ['stick', 'stepdown'];
    case 'tsk11': case 'rsi_floor': case 'rsi': return ['expo'];
    case 'fitness': return ['drills', 'cod', 'plyo'];
    default: return [];
  }
}

const pick = (keys: readonly string[]) => keys.map((k) => BY_KEY.get(k)!);
export const goalExercises = (gateId: string, phase: PhaseNumber): SetExercise[] => pick(keysForGoal(gateId, phase));
export const phaseExercises = (phase: PhaseNumber): SetExercise[] => pick(PHASE_SETS[phase]);

// ---------- cautions ----------

type Load = 'hamstring' | 'extension' | 'bend' | 'range' | 'weight' | 'landing' | 'cutting' | 'run';

const LOADS: readonly { load: Load; is: RegExp; not?: RegExp }[] = [
  { load: 'hamstring', is: /hamstring|leg curl|nordic|\brdl\b|romanian|deadlift|\b(single|one) leg (glute )?bridge/, not: /stretch|isometric/ },
  { load: 'extension', is: /\b(knee|leg) extensions?\b/, not: /terminal|passive|stretch/ },
  { load: 'bend', is: /squat|leg press|\blunges?\b|\bstep (down|up)s?\b|wall sit|sit to stand|pistol|duck walk/, not: /\bmini\b/ },
  { load: 'range', is: /heel slides?|\bbike\b|cycling/ },
  { load: 'landing', is: /\bhops?\b|hopping|\bjumps?\b|jumping|\bbounds?\b|plyometric|landing/ },
  { load: 'cutting', is: /change of direction|cutting|pivot/ },
  { load: 'run', is: /\b(run|running|jog|jogging|sprints?)\b/ },
  { load: 'weight', is: /squat|\blunges?\b|\bstep (down|up)s?\b|wall sit|sit to stand|(heel|calf) raises?|single leg (stand|balance|rdl)|weight shift|gait|\bhops?\b|\bjumps?\b|\bbounds?\b|landing|\b(run|running|jog|jogging)\b/ },
];

function loadsOf(name: string): Set<Load> {
  const n = normalizeExerciseName(name);
  return new Set(LOADS.filter((l) => l.is.test(n) && !l.not?.test(n)).map((l) => l.load));
}

const COMMON_WORDS = new Set([
  'avoid', 'exercise', 'exercises', 'work', 'loaded', 'resisted', 'heavy', 'light', 'deep', 'only', 'from', 'past', 'with', 'until', 'knee', 'single', 'both', 'week', 'weeks', 'training',
]);
const stem = (w: string) => w.replace(/(es|s)$/, '');
const words = (s: string) => normalizeExerciseName(s).split(' ').filter((w) => w.length > 3 && !COMMON_WORDS.has(w)).map(stem);

function affects(l: PathwayLimit, name: string, loads: ReadonlySet<Load>): boolean {
  const text = l.text.toLowerCase();
  switch (l.kind) {
    case 'flexion': return loads.has('bend') || loads.has('range');
    case 'weight_bearing': return loads.has('weight');
    case 'brace': return false;
    default:
      if (/hamstring/.test(text)) return loads.has('hamstring');
      if (/(knee|leg) extension|open.chain/.test(text)) return loads.has('extension');
      if (/bending|past 90|beyond 90|deep flexion/.test(text)) return loads.has('bend');
      if (/running|\bruns?\b/.test(text)) return loads.has('run');
      if (/deep/.test(text) && /\bmini\b/i.test(name)) return false;
      return words(name).some((w) => words(text).includes(w));
  }
}

/** The limits in force today that this exercise runs into. A limit past its date waits for a decision and does not count. */
export function limitsOn(name: string, p: Pick<PathwayRecord, 'limits'> | null | undefined, today: string): PathwayLimit[] {
  const open = openLimits(p).filter((l) => !isEnded(l, today));
  if (!open.length) return [];
  const loads = loadsOf(name);
  return open.filter((l) => affects(l, name, loads));
}

/** About four months: hamstring-graft donor site ready for heavy and fast hamstring work. */
const MONTH_4 = 17;
const MONTH_5 = 22;

/** Weeks after surgery; without a date, the typical first week of the phase. Null when there is no surgery behind it. */
function weeksNow(p: PathwayRecord, today: string): number | null {
  if (p.kind === 'nonop') return null;
  const weeks = weeksSinceSurgery(p.surgeryDate, today)?.weeks;
  if (weeks !== undefined) return weeks >= 0 ? weeks : null;
  return p.phase === 0 ? null : [...TYPICAL_PHASE_START_WEEKS].reverse().find((x) => x.phase <= p.phase)?.fromWeek ?? null;
}

/** What to mind with this exercise today: limits set for this patient first, then the usual timing for the graft or repair. */
export function exerciseCues(name: string, p: PathwayRecord | null | undefined, today: string): string[] {
  if (!p) return [];
  const loads = loadsOf(name);
  const limits = limitsOn(name, p, today);
  const out = limits.map((l) => `Limit: ${limitLine(l, today)}`);
  const w = weeksNow(p, today);
  if (w === null) return out;
  /** A limit set for this patient replaces our usual timing for the same thing. */
  const limited = (re: RegExp) => limits.some((l) => re.test(l.text));
  const repair = Boolean(p.procedures?.includes('meniscus_repair'));

  if (loads.has('hamstring') && !limited(/hamstring/i)) {
    if (p.graft === 'hamstring') {
      if (w < 6) out.push('Hamstring graft: no resisted hamstring work before week 6');
      else if (w < MONTH_4) out.push(/nordic/i.test(name) ? 'Hamstring graft: Nordics from about month 4' : 'Hamstring graft: keep it light until about month 4');
    } else if (repair && w < 6) out.push('Meniscus repair: no resisted hamstring work before week 6');
  }
  if (loads.has('extension') && w < 12) {
    if (!limited(/extension|open.chain/i)) out.push(w < 4 ? 'Loaded knee extension usually starts from about week 4, 90 to 45°' : '90 to 45° until about week 12, or the surgeon’s date');
    if (p.graft === 'quad_tendon') out.push('Quad tendon graft: build the load slowly');
    if (p.graft === 'bptb') out.push('Patellar tendon graft: watch for pain at the front of the knee');
  }
  if (repair && loads.has('bend') && w < 12 && !limited(/bending|90/i)) out.push('Meniscus repair: no loaded bending past 90° before week 12');
  if (loads.has('landing') && w < 12) out.push('Landing work usually starts from about week 12');
  if (loads.has('cutting') && w < MONTH_5) out.push('Cutting usually starts from about month 5');
  if (loads.has('run') && w < 12) out.push('Running usually starts from about week 12');
  return out;
}

// ---------- return to running ----------

/** Each level is five rounds of 5 minutes, then running without stopping. */
export const RUN_LEVELS: readonly { level: number; exercise: SessionExercise }[] = [
  ...[1, 2, 3, 4].map((n) => ({ level: n, exercise: { name: `Walk-run level ${n} (run ${n} min, walk ${5 - n} min)`, sets: 5, hold: 300 } })),
  { level: 5, exercise: { name: 'Run level 5 (no stops)', sets: 1, hold: 1200 } },
  { level: 6, exercise: { name: 'Run level 6 (no stops)', sets: 1, hold: 1800 } },
];
export const RUN_START_LSI = 70;
export const RUN_FULL_LSI = 80;

export function runLevelOf(name: string): number | null {
  const m = /^(?:walk )?run level ([1-6])\b/.exec(normalizeExerciseName(name));
  return m ? Number(m[1]) : null;
}

export interface RunPlan {
  /** Quad strength is enough to start; otherwise only `notes` says what is missing. */
  open: boolean;
  level: number;
  why: string;
  notes: string[];
}

/**
 * The walk-run level to suggest: up one when the last run hurt 2 or less and the knee was fine the morning after, back one
 * when it was still sore. Running without stopping (levels 5 and 6) waits for 80% quad strength. Null outside phases 3 and 4.
 */
export function runPlan({ pathway, quad, unmet, untested, history, morningAfter }: {
  pathway: PathwayRecord;
  /** Quad strength of the injured leg, % of the other; null when not tested. */
  quad: number | null;
  /** Earlier goals with a result that does not hold, and those still to be checked, by label. */
  unmet: readonly string[];
  untested: readonly string[];
  history: readonly ExerciseDay[];
  morningAfter: MorningAfter | undefined;
}): RunPlan | null {
  if (pathway.phase !== 3 && pathway.phase !== 4) return null;
  const now = quad === null ? 'not tested yet' : `${Math.round(quad)}% now`;
  if (quad === null || quad < RUN_START_LSI) {
    return { open: false, level: 1, why: '', notes: [`Quad strength first: at least ${RUN_START_LSI}% of the other leg (${now})`] };
  }
  const day = history.findIndex((d) => d.exercises.some((e) => runLevelOf(e.name) !== null));
  const last = day < 0 ? undefined : history[day]!.exercises.filter((e) => runLevelOf(e.name) !== null).at(-1)!;
  const at = last ? runLevelOf(last.name)! : 0;
  // The morning after is about the last visit, so it says nothing about a run further back.
  const morning = day === 0 ? morningAfter : undefined;
  let level = 1;
  let why = 'First level';
  if (last) {
    if (morning === 'sore') { level = Math.max(1, at - 1); why = `Level ${at} last time, knee still sore: one level back`; }
    else if ((last.pain ?? 0) > 2) { level = at; why = `Level ${at} last time with pain ${last.pain}: same level`; }
    else if (morning === 'fine') { level = Math.min(6, at + 1); why = `Level ${at} last time went well`; }
    else { level = at; why = `Level ${at} last time`; }
  }
  const notes: string[] = [];
  if (quad < RUN_FULL_LSI) {
    const reason = pathway.kind === 'revision' || pathway.previousPathways?.some((x) => x.side === pathway.side && x.kind !== 'nonop' && x.surgeryDate)
      ? 'Revision' : pathway.procedures?.includes('meniscus_repair') ? 'Meniscus repair' : '';
    if (reason) notes.push(`${reason}: aim for ${RUN_FULL_LSI}% quad strength before running (${now})`);
    if (level > 4) { level = 4; why = `Levels 5 and 6 from ${RUN_FULL_LSI}% quad strength (${now})`; }
  }
  if (unmet.length) notes.push(`Not met: ${unmet.join(', ')}`);
  if (untested.length) notes.push(`Check first: ${untested.join(', ')}`);
  return { open: true, level, why, notes };
}
