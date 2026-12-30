/**
 * Gate engine (pure). A gate = metric + comparison + threshold, optionally a hurdle (must pass
 * before the phase's testing), with an optional "or at least the healthy baseline" second route and
 * manual tick. Results are `met | not_met | not_tested`, always derived from the readings and never
 * stored; only a physio confirmation is stored (see `confirmationSnapshot`). The engine suggests,
 * it never decides.
 */
import type { MeasureReading } from './readMeasure';
import { effusionRank } from './readMeasure';
import { latestReading, readingsOf, type EpisodeNote } from './episode';
import { baselineFrom, compareValue, lsiOf, lsiVsBaseline, otherSide, sideOf } from './derive';
import { formatDateDMY } from '../fiscalYear';
import { measureDef } from './measures';
import type {
  ConfirmationGateRecord, ConfirmationKind, ConfirmationSnapshot, LandingQuality, LsiTargetPct, PhaseNumber, Side,
} from './types';

export type Comparison = 'gte' | 'gt' | 'lte' | 'lt' | 'between';
export type GateStatus = 'met' | 'not_met' | 'not_tested';
export type Band = 'green' | 'amber' | 'red';
/** target = shown, never blocks (pre-op); hurdle = pass before testing; gate = decides moving on. */
export type GateRole = 'gate' | 'hurdle' | 'target';

/** An absolute floor: the value must be above `min` (or at least `min` when `inclusive`). */
export interface FloorDef {
  min: number;
  inclusive?: boolean;
}

/** Does the value clear the floor? */
export function floorMet(v: number, f: FloorDef): boolean {
  return f.inclusive ? v >= f.min : v > f.min;
}

/** "> 20" / "≥ 30" with the unit, e.g. "> 20 reps", "≥ 30 s". */
export function floorText(f: FloorDef, unit: string): string {
  return `${f.inclusive ? '≥' : '>'} ${f.min}${unit ? ` ${unit}` : ''}`;
}

export type Metric =
  /** Limb symmetry (%) of one or more measures; the worst tested one counts. */
  | {
      type: 'lsi'; measureIds: string[]; fatigued?: boolean;
      /** Enough when this many of the measures are recorded; the ones skipped are named in a note. */
      minTested?: number;
      /**
       * Practical absolute floors per measure (in the measure's own unit), checked on BOTH legs alongside the LSI. A leg
       * below its floor never changes the status: a pass stays met but carries an amber flag and a note, so two weak
       * legs (10 vs 11 calf raises = 91%) do not look ready. A fail stays not met and gets the note too.
       */
      floors?: Record<string, FloorDef>;
    }
  /** The measure's own number (score, effusion rank, ...). */
  | { type: 'value'; measureId: string }
  /** Involved leg's own number (e.g. quad lag degrees, flexion range). */
  | { type: 'involved'; measureId: string; comparison?: Comparison; threshold?: number }
  /** Difference between legs in the measure's unit. */
  | {
      type: 'deficit'; measureId: string; direction: 'inv_minus_uninv' | 'uninv_minus_inv';
      /** Overrides the gate's threshold for this measure (its own unit). */
      threshold?: number;
      comparison?: Comparison;
      /** A miss up to this value shows amber, not red. */
      amberUpTo?: number;
    }
  /** Landing / squat rating of the involved leg (worst of the measures). */
  | { type: 'landing'; measureIds: string[] }
  /** At least `minCount` sport fitness tests passed. */
  | { type: 'fitness'; measureIds: string[]; minCount: number }
  /** A number asked in the Battery (giving-way episodes since the last visit), or supplied by the caller. */
  | { type: 'context'; key: 'givingWayEpisodes' };

export interface GateDef {
  id: string;
  label: string;
  role: GateRole;
  /**
   * Different ways to test the same thing (prone hang, or knee extension degrees). The one tested most recently decides;
   * on the same day the first listed does.
   */
  metrics: Metric[];
  comparison: Comparison;
  threshold: number;
  /** Upper bound for `between`. */
  thresholdHigh?: number;
  /** Below the threshold but at/above this is amber (not met, manual tick suggested); below is red. */
  amberFrom?: number;
  /** A better target than the minimum (e.g. quad 80 when 70 passes). Shown as a note when not reached. */
  recommended?: number;
  /** A harder optional target (e.g. hops 95 for pivoting / competitive sport). */
  stretch?: number;
  /** Second pass route: involved leg equal to or better than the healthy baseline (LSI metrics). */
  baselineAlternative?: boolean;
  /** Physio may tick it by hand with a reason. */
  manualTickAllowed: boolean;
  /**
   * A return-to-sport LSI gate: its threshold follows the pathway's LSI target (90 by default, 95 for pivoting /
   * competitive sport). Which gates carry this is decided in aclTemplate.ts.
   */
  rtsLsi?: boolean;
}

/** The default return-to-sport LSI target. */
export const DEFAULT_LSI_TARGET: LsiTargetPct = 90;

/** The gate as it applies to this pathway: an RTS LSI gate takes the pathway's target (threshold and the "90%" in its label). */
export function effectiveGate(def: GateDef, lsiTarget: LsiTargetPct = DEFAULT_LSI_TARGET): GateDef {
  if (!def.rtsLsi || lsiTarget === def.threshold) return def;
  return { ...def, threshold: lsiTarget, label: def.label.replace(`${def.threshold}%`, `${lsiTarget}%`) };
}

export interface GateContext {
  involved: Side;
  /** YYYY-MM or YYYY-MM-DD */
  surgeryDate?: string;
  /** Injury / onset date: anchors the healthy baseline when there is no surgery date. */
  injuryDate?: string;
  /** The pathway's return-to-sport LSI target (90 when absent). */
  lsiTarget?: LsiTargetPct;
  /** Date of the check (YYYY-MM-DD). */
  onDate: string;
  episode: readonly EpisodeNote[];
  /**
   * Gates the physio has ticked by hand (from stored confirmations), as `${phase}:${gateId}`. Gate ids repeat
   * across phases ("effusion", "quad"), so a tick is scoped to the phase it was given in.
   */
  manualTicks?: readonly string[];
  givingWayEpisodes?: number | null;
  /**
   * Results before this date no longer count towards criteria or tiles: the surgery, or the latest re-injury (engine rule,
   * owner 2026-12-22; not a template threshold). They stay in the trends and as the healthy baseline.
   */
  sinceDate?: string;
  /** What happened on `sinceDate`, for the re-test wording. */
  sinceReason?: 'surgery' | 'injury' | 'reinjury';
  /** Return-to-sport criteria only: results before this date are too old and ask for a re-test. Tiles still show them. */
  freshFrom?: string;
}

export interface GateResult {
  gateId: string;
  label: string;
  role: GateRole;
  status: GateStatus;
  /** Not tested in time: there is a result, but from before the surgery / re-injury or too old. */
  retest: boolean;
  band?: Band;
  /** Numeric value used (worst across measures where several). */
  value?: number;
  valueText?: string;
  /** Plain English, e.g. "Single-leg squat not yet rated Good". */
  reason: string;
  notes: string[];
  viaBaseline: boolean;
  /** Amber flag: the status is unchanged but a practical floor was missed (see `notes`). */
  amber: boolean;
  /** Counted because the physio ticked it. */
  manualTick: boolean;
  manualTickAllowed: boolean;
  /** A failed hurdle: testing pauses ("Proceed anyway" with a reason is allowed). */
  pauses: boolean;
  /** Does it count toward moving on? false for targets. */
  blocking: boolean;
}

// ---------- helpers ----------

function name(id: string): string {
  return measureDef(id)?.name ?? id;
}

export function compare(v: number, c: Comparison, t: number, high?: number): boolean {
  switch (c) {
    case 'gte': return v >= t;
    case 'gt': return v > t;
    case 'lte': return v <= t;
    case 'lt': return v < t;
    case 'between': return v >= t && v <= (high ?? t);
  }
}

function needsText(c: Comparison, t: number, unit: string, high?: number): string {
  const u = unit ? (unit === '%' ? '%' : ` ${unit}`) : '';
  switch (c) {
    case 'gte': return `at least ${t}${u}`;
    case 'gt': return `above ${t}${u}`;
    case 'lte': return `${t}${u} or less`;
    case 'lt': return `below ${t}${u}`;
    case 'between': return `${t} to ${high ?? t}${u}`;
  }
}

interface Partial_ {
  status: GateStatus;
  value?: number;
  valueText?: string;
  reason: string;
  band?: Band;
  notes?: string[];
  viaBaseline?: boolean;
  amber?: boolean;
  retest?: boolean;
}

function notTested(reason: string, retest = false): Partial_ {
  return { status: 'not_tested', reason, ...(retest ? { retest } : {}) };
}

function judge(def: GateDef, value: number, unit: string, valueText: string, label: string): Partial_ {
  const ok = compare(value, def.comparison, def.threshold, def.thresholdHigh);
  const notes: string[] = [];
  let band: Band = ok ? 'green' : 'red';
  if (!ok && def.amberFrom !== undefined && value >= def.amberFrom) band = 'amber';
  if (ok && def.recommended !== undefined && !compare(value, def.comparison, def.recommended)) {
    notes.push(`Meets the minimum; ${def.recommended}${unit === '%' ? '%' : ''} is recommended.`);
  }
  if (ok && def.stretch !== undefined && !compare(value, def.comparison, def.stretch)) {
    notes.push(`${def.stretch}${unit === '%' ? '%' : ''} is the optional competitive target.`);
  }
  return {
    status: ok ? 'met' : 'not_met',
    value,
    valueText,
    band,
    notes,
    reason: ok
      ? `${label} ${valueText}`
      : `${label} ${valueText}; needs ${needsText(def.comparison, def.threshold, unit, def.thresholdHigh)}`,
  };
}

function latest(ctx: GateContext, id: string, fatigued = false): MeasureReading | null {
  return latestReading(ctx.episode, id, countsFrom(ctx), fatigued);
}

/** The later of the two cut-offs a criterion's results must clear. */
function countsFrom(ctx: GateContext): string | undefined {
  const { sinceDate, freshFrom } = ctx;
  return sinceDate && freshFrom ? (sinceDate > freshFrom ? sinceDate : freshFrom) : (freshFrom ?? sinceDate);
}

const SINCE_TEXT = { surgery: 'before the surgery', injury: 'before the injury', reinjury: 'before the re-injury' } as const;

/** "<label>: re-test (last result 12/03/26, before the surgery)" when only an outdated result exists, else null. */
function retestText(ctx: GateContext, id: string, label: string, fatigued = false): string | null {
  const from = countsFrom(ctx);
  const old = from ? latestReading(ctx.episode, id, undefined, fatigued) : null;
  if (!old || !from || old.date >= from) return null;
  const why = ctx.sinceDate && old.date < ctx.sinceDate ? SINCE_TEXT[ctx.sinceReason ?? 'surgery'] : 'more than 6 weeks old';
  return `${label}: re-test (last result ${formatDateDMY(old.date)}, ${why})`;
}

/** No usable result: says "re-test" when an outdated one exists, else the plain reason. */
function untested(ctx: GateContext, id: string, reason: string): Partial_ {
  const again = retestText(ctx, id, name(id));
  return notTested(again ?? reason, again !== null);
}

// ---------- per-metric evaluation ----------

/** Notes for each tested leg below its absolute floor ("LSI 91% but calf raise 10 / 11 reps (aim > 20)"). */
function floorNotes(m: Extract<Metric, { type: 'lsi' }>, ctx: GateContext, lsiText: string): string[] {
  if (!m.floors) return [];
  const out: string[] = [];
  for (const [id, f] of Object.entries(m.floors)) {
    const r = latest(ctx, id, m.fatigued === true);
    if (!r) continue;
    const si = sideOf(r, ctx.involved);
    const so = sideOf(r, otherSide(ctx.involved));
    const inv = si ? compareValue(si, id) : undefined;
    const oth = so ? compareValue(so, id) : undefined;
    const vals = [inv, oth].filter((v): v is number => v !== undefined);
    if (vals.length === 0 || vals.every((v) => floorMet(v, f))) continue;
    const unit = measureDef(id)?.unit ?? '';
    const shown = [inv, oth].map((v) => (v === undefined ? '-' : String(v))).join(' / ');
    const nm = name(id).replace(/^./, (c) => c.toLowerCase());
    out.push(`${lsiText}but ${nm} ${shown}${unit ? ` ${unit}` : ''} (aim ${floorText(f, '')})`);
  }
  return out;
}

/** Below this share of the leg's own pre-surgery baseline, a criterion that looks at near-full recovery says so. */
const BASELINE_NOTE_BELOW = 90;

function evalLsi(def: GateDef, m: Extract<Metric, { type: 'lsi' }>, ctx: GateContext): Partial_ {
  const fatigued = m.fatigued === true;
  let worst: { id: string; lsi: number } | null = null;
  let failing: { id: string; lsi: number } | null = null;
  const missing: string[] = [];
  const notes: string[] = [];
  let viaBaseline = false;
  let upper = false;
  let retest = false;
  const belowBaseline: string[] = [];

  for (const id of m.measureIds) {
    const r = latest(ctx, id, fatigued);
    const label = fatigued ? `${name(id)} (fatigued)` : name(id);
    if (!r) {
      const again = retestText(ctx, id, label, fatigued);
      if (again) retest = true;
      missing.push(again ?? `${label} not yet tested`);
      continue;
    }
    const l = lsiOf(r, ctx.involved);
    const base = baselineFrom(readingsOf(ctx.episode, id), ctx.involved, ctx.surgeryDate, ctx.injuryDate);
    const vsBase = lsiVsBaseline(r, ctx.involved, base);
    // The other leg gets weaker too while the athlete is off, so two equal legs can both be short of where they were.
    // Early criteria (60%, 80%) expect that; only those asking for 90% or more say it. A note, never a block.
    if (vsBase !== null && vsBase < BASELINE_NOTE_BELOW && def.threshold !== undefined && def.threshold >= BASELINE_NOTE_BELOW) {
      belowBaseline.push(`${label}: the injured leg is at ${vsBase}% of its healthy baseline from before the ${ctx.surgeryDate ? 'surgery' : 'injury'} (aim 90% or more).`);
    }
    if (l.lsi === null) {
      // No like-with-like LSI. The baseline route can still pass.
      if (def.baselineAlternative && vsBase !== null && vsBase >= 100) { viaBaseline = true; worst = worst && worst.lsi < vsBase ? worst : { id, lsi: vsBase }; continue; }
      const why =
        l.status === 'one_leg_missing' ? 'one leg not recorded'
        : l.status === 'tool_mismatch' ? 'tool differs between the legs, so no limb comparison'
        : l.status === 'position_mismatch' ? 'position differs between the legs, so no limb comparison'
        : l.status === 'conditions_mismatch' ? 'test conditions differ between the legs, so no limb comparison'
        : l.status === 'unit_mismatch' ? 'unit differs between the legs, so no limb comparison'
        : 'other leg reads zero';
      missing.push(`${label}: ${why}`);
      continue;
    }
    let value = l.lsi;
    if (l.upperFlag) upper = true;
    if (!compare(value, def.comparison, def.threshold, def.thresholdHigh) &&
        def.baselineAlternative && vsBase !== null && vsBase >= 100) {
      viaBaseline = true;
      value = vsBase;
      notes.push(`${label}: counted because it equals or beats the healthy baseline (${vsBase}%).`);
    }
    if (!worst || value < worst.lsi) worst = { id, lsi: value };
    if (!compare(value, def.comparison, def.threshold, def.thresholdHigh) && (!failing || value < failing.lsi)) {
      failing = { id, lsi: value };
    }
  }
  if (upper) notes.push('Uninvolved leg may also be weak (above 110%): read with care.');
  if (failing) {
    const j = judge(def, failing.lsi, '%', `${failing.lsi}%`, name(failing.id));
    const fl = floorNotes(m, ctx, `LSI ${failing.lsi}% `);
    return { ...j, notes: [...(j.notes ?? []), ...notes, ...belowBaseline, ...fl], ...(fl.length ? { amber: true } : {}) };
  }
  const tested = m.measureIds.length - missing.length;
  if (missing.length > 0 && !(m.minTested !== undefined && tested >= m.minTested && worst)) return notTested(missing.join('; '), retest);
  if (!worst) return notTested('Not yet tested');
  if (missing.length > 0) notes.push(`Counted on ${tested} of ${m.measureIds.length} tests; not recorded: ${missing.map((x) => x.split(' not yet')[0].split(':')[0]).join(', ')}.`);
  const j = judge(def, worst.lsi, '%', `${worst.lsi}%`, m.measureIds.length > 1 ? 'Lowest limb symmetry' : name(worst.id));
  const fl = floorNotes(m, ctx, `LSI ${worst.lsi}% `);
  return {
    ...j, viaBaseline, notes: [...(j.notes ?? []), ...notes, ...belowBaseline, ...fl],
    ...(fl.length || belowBaseline.length ? { amber: true, ...(j.status === 'met' ? { band: 'amber' as Band } : {}) } : {}),
  };
}

function evalValue(def: GateDef, id: string, ctx: GateContext): Partial_ {
  const r = latest(ctx, id);
  if (!r) return untested(ctx, id, `${name(id)} not yet tested`);
  const v = r.value;
  if (v === undefined) return notTested(`${name(id)} has no value yet`);
  const unit = measureDef(id)?.unit ?? '';
  const isEff = id === 'knee.effusion';
  const text = isEff ? (r.grade ?? String(v)) : String(v);
  const j = judge(def, v, isEff ? '' : unit, text, name(id));
  if (isEff && j.status === 'not_met') {
    const grade = ['0', 'Trace', '1+', '2+', '3+'][def.threshold] ?? String(def.threshold);
    return { ...j, reason: `${name(id)} ${text}; needs ${grade} or less` };
  }
  return j;
}

function evalInvolved(def0: GateDef, m: Extract<Metric, { type: 'involved' }>, ctx: GateContext): Partial_ {
  const id = m.measureId;
  const def: GateDef = { ...def0, ...(m.comparison ? { comparison: m.comparison } : {}), ...(m.threshold !== undefined ? { threshold: m.threshold } : {}) };
  const r = latest(ctx, id);
  const s = r ? sideOf(r, ctx.involved) : undefined;
  if (!r) return untested(ctx, id, `${name(id)} not yet recorded on the injured leg`);
  if (!s) return notTested(`${name(id)} not yet recorded on the injured leg`);
  return judge(def, s.value, measureDef(id)?.unit ?? '', String(s.value), name(id));
}

function evalDeficit(def: GateDef, m: Extract<Metric, { type: 'deficit' }>, ctx: GateContext): Partial_ {
  const r = latest(ctx, m.measureId);
  const inv = r ? sideOf(r, ctx.involved) : undefined;
  const un = r ? sideOf(r, otherSide(ctx.involved)) : undefined;
  if (!r) return untested(ctx, m.measureId, `${name(m.measureId)} not yet measured on both legs`);
  if (!inv || !un) return notTested(`${name(m.measureId)} not yet measured on both legs`);
  if ((inv.unit ?? null) !== (un.unit ?? null)) return notTested(`${name(m.measureId)}: units differ between the legs`);
  const d = Math.round((m.direction === 'inv_minus_uninv' ? inv.value - un.value : un.value - inv.value) * 10) / 10;
  const unit = inv.unit ?? measureDef(m.measureId)?.unit ?? '';
  const res = judge({ ...def, ...(m.threshold !== undefined ? { threshold: m.threshold } : {}), ...(m.comparison ? { comparison: m.comparison } : {}) }, d, unit, `${d} ${unit} difference`.trim(), `${name(m.measureId)}`);
  if (res.status === 'not_met' && m.amberUpTo !== undefined && d <= m.amberUpTo) res.band = 'amber';
  return res;
}

const Q_RANK: Record<LandingQuality, number> = { good: 2, fair: 1, poor: 0 };
const Q_TEXT: Record<LandingQuality, string> = { good: 'Good', fair: 'Fair', poor: 'Poor' };

function evalLanding(m: Extract<Metric, { type: 'landing' }>, ctx: GateContext): Partial_ {
  let worst: { id: string; q: LandingQuality } | null = null;
  let retest = false;
  const missing: string[] = [];
  for (const id of m.measureIds) {
    const r = latest(ctx, id);
    const q = r ? sideOf(r, ctx.involved)?.landing?.quality : undefined;
    if (!q) {
      const again = r ? null : retestText(ctx, id, name(id));
      if (again) retest = true;
      missing.push(again ?? `${name(id)} not yet rated`);
      continue;
    }
    if (!worst || Q_RANK[q] < Q_RANK[worst.q]) worst = { id, q };
  }
  // The other leg's own risk, whatever the injured leg scored: a knee that falls in counts however the landing was rated.
  const notes: string[] = [];
  for (const id of m.measureIds) {
    const r = latest(ctx, id);
    const other = r ? sideOf(r, otherSide(ctx.involved))?.landing : undefined;
    const poor = other?.quality === 'poor';
    if (other?.faults?.includes('knee_collapse')) {
      notes.push(`${name(id)}: the other knee fell inward${poor ? ' and landed Poor' : ''} (a second-ACL risk). Worth working on.`);
    } else if (poor) {
      notes.push(`${name(id)}: the other leg landed Poor too (a second-ACL risk). Worth working on.`);
    }
  }
  if (worst && worst.q !== 'good') {
    const band: Band = worst.q === 'fair' ? 'amber' : 'red';
    return {
      status: 'not_met', band, valueText: Q_TEXT[worst.q],
      reason: `${name(worst.id)} rated ${Q_TEXT[worst.q]}; needs Good` +
        (worst.q === 'fair' ? ' (amber: a manual tick with a reason is allowed)' : ''),
      notes,
    };
  }
  if (missing.length > 0) return notTested(missing.join('; '), retest);
  return { status: 'met', band: 'green', valueText: 'Good', reason: 'Landing rated Good', notes };
}

/** Pass or fail is the physio's call on the row; a pre-injury value beside it helps the decision but never makes it. */
function fitnessPassed(r: MeasureReading): boolean | null {
  const g = r.grade?.toLowerCase();
  return g === 'pass' ? true : g === 'fail' ? false : null;
}

function evalFitness(m: Extract<Metric, { type: 'fitness' }>, ctx: GateContext): Partial_ {
  let passed = 0;
  let tested = 0;
  const open: string[] = [];
  let retest = false;
  for (const id of m.measureIds) {
    const r = latest(ctx, id);
    if (!r) {
      const again = retestText(ctx, id, name(id));
      if (again) { retest = true; open.push(again); }
      continue;
    }
    const p = fitnessPassed(r);
    if (p === null) { open.push(`${name(id)}: choose Pass or Fail`); continue; }
    tested += 1;
    if (p) passed += 1;
  }
  const text = `${passed} of ${m.minCount} sport fitness tests passed`;
  if (passed >= m.minCount) return { status: 'met', value: passed, valueText: text, band: 'green', reason: text };
  if (tested >= m.minCount) return { status: 'not_met', value: passed, valueText: text, band: 'red', reason: text };
  return notTested([`${tested} of ${m.minCount} sport fitness tests recorded`, ...open].join('; '), retest);
}

function evalContext(def: GateDef, ctx: GateContext): Partial_ {
  const n = ctx.givingWayEpisodes ?? latest(ctx, 'knee.givingway')?.value;
  if (n === undefined || n === null) return untested(ctx, 'knee.givingway', 'Giving-way episodes not yet asked');
  return judge(def, n, '', String(n), 'Giving-way episodes');
}

function evalOne(def: GateDef, m: Metric, ctx: GateContext): Partial_ {
  switch (m.type) {
    case 'lsi': return evalLsi(def, m, ctx);
    case 'value': return evalValue(def, m.measureId, ctx);
    case 'involved': return evalInvolved(def, m, ctx);
    case 'deficit': return evalDeficit(def, m, ctx);
    case 'landing': return evalLanding(m, ctx);
    case 'fitness': return evalFitness(m, ctx);
    case 'context': return evalContext(def, ctx);
  }
}

/** The day the metric was last tested (two-route gates only). */
function testedOn(m: Metric, ctx: GateContext): string {
  const ids = 'measureIds' in m ? m.measureIds : 'measureId' in m ? [m.measureId] : [];
  return ids.map((id) => latest(ctx, id, m.type === 'lsi' && m.fatigued === true)?.date ?? '').sort().at(-1) ?? '';
}

/** Evaluate one gate. */
export function evaluateGate(def0: GateDef, ctx: GateContext, phase?: PhaseNumber): GateResult {
  const def = effectiveGate(def0, ctx.lsiTarget);
  let r: Partial_ | null = null;
  let on = '';
  let missed: Partial_ | null = null;
  for (const m of def.metrics) {
    const x = evalOne(def, m, ctx);
    if (x.status !== 'not_tested') {
      const day = def.metrics.length > 1 ? testedOn(m, ctx) : '';
      if (!r || day > on) { r = x; on = day; }
      continue;
    }
    // The first route's reason is shown, unless another one only needs a re-test.
    if (!missed || (x.retest && !missed.retest)) missed = x;
  }
  const base: Partial_ = r ?? missed ?? notTested('Not yet tested');
  const tickKey = phase === undefined ? def.id : `${phase}:${def.id}`;
  const ticked = base.status !== 'met' && !!ctx.manualTicks?.includes(tickKey) && def.manualTickAllowed;
  const status: GateStatus = ticked ? 'met' : base.status;
  const blocking = def.role !== 'target';
  return {
    gateId: def.id,
    label: def.label,
    role: def.role,
    status,
    retest: status === 'not_tested' && base.retest === true,
    ...(base.band ? { band: base.band } : {}),
    ...(base.value !== undefined ? { value: base.value } : {}),
    ...(base.valueText !== undefined ? { valueText: base.valueText } : {}),
    reason: ticked ? `${base.reason} (ticked by the physio)` : base.reason,
    notes: base.notes ?? [],
    viaBaseline: base.viaBaseline === true,
    amber: base.amber === true,
    manualTick: ticked,
    manualTickAllowed: def.manualTickAllowed,
    pauses: def.role === 'hurdle' && status !== 'met',
    blocking,
  };
}

export interface PhaseLike {
  phase: PhaseNumber;
  gates: readonly GateDef[];
}

/** Evaluate every gate of a phase (template phase in, results out). */
export function evaluateGates(phase: PhaseLike, ctx: GateContext): GateResult[] {
  return phase.gates.map((g) => evaluateGate(g, ctx, phase.phase));
}

export interface PhaseSummary {
  /** Hurdles not met: testing pauses ("Proceed anyway" with a reason is allowed). */
  paused: boolean;
  pauseReasons: string[];
  metCount: number;
  blockingCount: number;
  notTestedCount: number;
  /** All blocking gates met and no hurdle paused: the next phase is SUGGESTED, never applied. */
  suggestAdvance: boolean;
}

export function summarisePhase(results: readonly GateResult[]): PhaseSummary {
  const blocking = results.filter((r) => r.blocking && r.role === 'gate');
  const hurdles = results.filter((r) => r.role === 'hurdle');
  const pauseReasons = hurdles.filter((r) => r.status !== 'met').map((r) => r.reason);
  const metCount = blocking.filter((r) => r.status === 'met').length;
  return {
    paused: pauseReasons.length > 0,
    pauseReasons,
    metCount,
    blockingCount: blocking.length,
    notTestedCount: results.filter((r) => r.status === 'not_tested').length,
    suggestAdvance: blocking.length > 0 && metCount === blocking.length && pauseReasons.length === 0,
  };
}

// ---------- confirmation snapshot ----------

export interface ConfirmationInput {
  kind: ConfirmationKind;
  phase: PhaseNumber;
  toPhase?: PhaseNumber;
  results: readonly GateResult[];
  thresholdVersion: string;
  /** The pathway's return-to-sport LSI target at the time (recorded so a later change never rewrites history). */
  lsiTarget?: LsiTargetPct;
  by: string;
  /** ISO timestamp. */
  at: string;
  reason?: string;
}

/** Built only when the physio confirms (phase change, step-back, clearance, tick, proceed anyway). */
export function confirmationSnapshot(i: ConfirmationInput): ConfirmationSnapshot {
  const gates: ConfirmationGateRecord[] = i.results.map((r) => ({
    gateId: r.gateId,
    label: r.label,
    status: r.status,
    ...(r.valueText !== undefined ? { value: r.valueText } : r.value !== undefined ? { value: String(r.value) } : {}),
  }));
  return {
    kind: i.kind,
    phase: i.phase,
    ...(i.toPhase !== undefined ? { toPhase: i.toPhase } : {}),
    gates,
    thresholdVersion: i.thresholdVersion,
    lsiTarget: i.lsiTarget ?? DEFAULT_LSI_TARGET,
    by: i.by,
    at: i.at,
    ...(i.reason ? { reason: i.reason } : {}),
  };
}

/** Effusion grade helper for templates: threshold rank from a grade name. */
export function effusionThreshold(grade: '0' | 'Trace' | '1+' | '2+' | '3+'): number {
  return effusionRank(grade) ?? 0;
}
