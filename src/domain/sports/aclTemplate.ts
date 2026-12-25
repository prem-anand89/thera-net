/**
 * ACL pathway template as versioned data (spec 6.1 to 6.4). `aclTemplate@1`. Thresholds live here
 * and nowhere else; a change of any threshold means a new version string, because confirmation
 * snapshots record it. **FROZEN 11 Dec 2026** (owner's threshold review signed off): any threshold change from here
 * on is `aclTemplate@2`, never an edit of @1. Criteria decide, never dates (time notes are soft and never block).
 */
import type { FloorDef, GateDef, GateContext, Metric } from './gates';
import { effectiveGate, effusionThreshold, evaluateGate } from './gates';
import { latestReading, readingsOf } from './episode';
import { baselineFrom, lsiOf, lsiVsBaseline } from './derive';
import { measureDef } from './measures';
import { openLimits } from './limits';
import { weeksSinceSurgery } from './time';
import type { LimitKind, PathwayKind, PathwayLimit, PhaseNumber } from './types';

export const ACL_TEMPLATE_V1 = 'aclTemplate@1';

// ---------- psychological readiness rules ----------

export const TSK11_WARN_ABOVE = 18;
export const ACL_RSI = { redBelow: 56, greenAbove: 75, sixMonthFlagBelow: 62, realChange: 12 } as const;

export type RsiBand = 'red' | 'amber' | 'green';
export interface RsiReading {
  band: RsiBand;
  /** Red: warn and pause ("Proceed anyway" with a reason). */
  pause: boolean;
  /** At about 6 months a score below 62 flags "behind on confidence". */
  behindOnConfidence: boolean;
}

/** ACL-RSI never clears alone. `atRts` uses the RTS bands; `monthsSinceSurgery` drives the 6-month flag. */
export function aclRsiBand(score: number, monthsSinceSurgery: number | null): RsiReading {
  const band: RsiBand = score < ACL_RSI.redBelow ? 'red' : score <= ACL_RSI.greenAbove ? 'amber' : 'green';
  const sixMonth = monthsSinceSurgery !== null && monthsSinceSurgery >= 5.5 && monthsSinceSurgery <= 7;
  return { band, pause: band === 'red', behindOnConfidence: sixMonth && score < ACL_RSI.sixMonthFlagBelow };
}
/** A change counts as real at 12 points or more. */
export function aclRsiRealChange(before: number, after: number): boolean {
  return Math.abs(after - before) >= ACL_RSI.realChange;
}
/** TSK-11 above 18 warns and pauses. */
export function tsk11Warns(score: number): boolean {
  return score > TSK11_WARN_ABOVE;
}

// ---------- gate shorthands ----------

const lsi = (ids: string[], fatigued = false): Metric => ({ type: 'lsi', measureIds: ids, ...(fatigued ? { fatigued } : {}) });
const gate = (
  id: string, label: string, metrics: Metric[], comparison: GateDef['comparison'], threshold: number,
  extra: Partial<GateDef> = {},
): GateDef => ({ id, label, role: 'gate', metrics, comparison, threshold, manualTickAllowed: true, ...extra });
const asRole = (g: GateDef, role: GateDef['role']): GateDef => ({ ...g, role });

const ENDURANCE = ['endurance.bridge', 'endurance.calfraise', 'endurance.sidebridge', 'endurance.slrise'];
const HOPS = ['acl.hop.single', 'acl.hop.triple'];
/** Sport fitness tests: the physio records Pass or Fail on each. */
export const SPORT_FITNESS = ['fitness.shuttle', 'speed.sprint20', 'speed.505', 'fitness.ttest', 'fitness.run'];

// Extension: prone hang (cm difference between heels, 1 cm or less), else goniometer: within 3 degrees of the
// other knee (4-5 degrees amber, more red). Confirmed by the owner 10 Dec 2026; physio review still to sign off.
const EXT_METRICS: Metric[] = [
  { type: 'deficit', measureId: 'knee.ext.pronehang', direction: 'inv_minus_uninv', threshold: 1, amberUpTo: 2 },
  { type: 'deficit', measureId: 'knee.ext.rom', direction: 'uninv_minus_inv', threshold: 3, amberUpTo: 5 },
];
const gExtension = gate('extension', 'Full knee extension', EXT_METRICS, 'lte', 1);
const gFlexion1 = gate('flexion', 'Knee flexion', [{ type: 'involved', measureId: 'knee.flex.rom' }], 'gte', 90);
// Within 10 degrees of the other knee; if the other knee was not measured, at least 125 degrees.
const gFullFlexion = gate('flexion', 'Knee flexion near the other leg', [
  { type: 'deficit', measureId: 'knee.flex.rom', direction: 'uninv_minus_inv' },
  { type: 'involved', measureId: 'knee.flex.rom', comparison: 'gte', threshold: 125 },
], 'lte', 10);
const effusion = (id: string, label: string, max: '0' | 'Trace' | '1+'): GateDef =>
  gate(id, label, [{ type: 'value', measureId: 'knee.effusion' }], 'lte', effusionThreshold(max));
const gEffusion1 = effusion('effusion', 'Effusion trace or 1+', '1+');
const gEffusion2 = effusion('effusion', 'Effusion 0 or trace', 'Trace');
const gQuadLag = gate('quadlag', 'No quad lag', [{ type: 'involved', measureId: 'knee.quadlag' }], 'lte', 0);
const gSquat = gate('squat', 'Single-leg squat Good', [{ type: 'landing', measureIds: ['movement.slsquat'] }], 'gte', 1);
// Practical absolute floors beside the LSI (owner decision, 10 Dec 2026): an amber note on BOTH legs, never a block.
// Phase 2 asks a single-leg rise above 10; the phase 3 hurdle asks at least 22.
const enduranceFloors = (slrise: FloorDef): Record<string, FloorDef> => ({
  'endurance.bridge': { min: 20 },
  'endurance.calfraise': { min: 20 },
  'endurance.sidebridge': { min: 30, inclusive: true },
  'endurance.slrise': slrise,
});
const enduranceGate = (slrise: FloorDef): GateDef =>
  gate('endurance', 'Endurance LSI above 85%', [{ type: 'lsi', measureIds: ENDURANCE, minTested: 3, floors: enduranceFloors(slrise) }], 'gt', 85, { amberFrom: 80 });
const gEndurance = enduranceGate({ min: 10 });
// Phase 3 hurdle is stricter (owner decision, 10 Dec 2026): the reference criterion is "no side-to-side difference" for
// the single-leg bridge, calf raise and side bridge. >= 95% is our practical reading of "no side-to-side difference" -
// owner's physio to confirm. A gate has one threshold, so the hurdle is two gates: symmetry (all tested of the three,
// at least 2 tested, amber 90 to 94.9) and the single-leg rise on its own, unchanged rule (above 85, amber from 80).
const SYMMETRY_IDS = ['endurance.bridge', 'endurance.calfraise', 'endurance.sidebridge'];
const symmetryFloors = Object.fromEntries(Object.entries(enduranceFloors({ min: 22, inclusive: true })).filter(([id]) => SYMMETRY_IDS.includes(id)));
const gEnduranceSymmetry3 = gate(
  'endurance', 'Endurance symmetry (bridge, calf, side bridge) at least 95%',
  [{ type: 'lsi', measureIds: SYMMETRY_IDS, minTested: 2, floors: symmetryFloors }], 'gte', 95, { amberFrom: 90 },
);
const gEnduranceRise3 = gate(
  'endurance_rise', 'Single-leg rise LSI above 85%',
  [{ type: 'lsi', measureIds: ['endurance.slrise'], floors: { 'endurance.slrise': { min: 22, inclusive: true } } }], 'gt', 85, { amberFrom: 80 },
);
const gGivingWay = gate('giving_way', 'No giving-way episodes', [{ type: 'context', key: 'givingWayEpisodes' }], 'lte', 0);

export interface TileDef {
  label: string;
  measureId: string;
  kind: 'lsi' | 'value' | 'grade' | 'involved' | 'landing';
  /** Read instead when it is the only one recorded, or the newer one (extension: goniometer beside prone hang). */
  orMeasureId?: string;
  fatigued?: boolean;
}

export interface PhaseDef {
  phase: PhaseNumber;
  name: string;
  /** Typical timing only (never a rule). */
  typical: string;
  gates: GateDef[];
  /** Optional tests offered in this phase. */
  optionalMeasures: string[];
  /** Four key tiles for the athlete card. */
  tiles: TileDef[];
  /** Pre-op results are saved as the healthy baseline. */
  savesBaseline?: boolean;
}

const T = {
  extension: { label: 'Extension', measureId: 'knee.ext.pronehang', orMeasureId: 'knee.ext.rom', kind: 'involved' } as TileDef,
  effusion: { label: 'Effusion', measureId: 'knee.effusion', kind: 'grade' } as TileDef,
  quadLag: { label: 'Quad lag', measureId: 'knee.quadlag', kind: 'involved' } as TileDef,
  pain: { label: 'Pain', measureId: 'knee.pain', kind: 'value' } as TileDef,
  squat: { label: 'Single-leg squat', measureId: 'movement.slsquat', kind: 'landing' } as TileDef,
  endurance: { label: 'Bridge', measureId: 'endurance.bridge', kind: 'lsi' } as TileDef,
  quad: { label: 'Quad', measureId: 'strength.quad', kind: 'lsi' } as TileDef,
  ham: { label: 'Hamstring', measureId: 'strength.hamstring', kind: 'lsi' } as TileDef,
  hop: { label: 'Single hop', measureId: 'acl.hop.single', kind: 'lsi' } as TileDef,
  rsi: { label: 'ACL-RSI', measureId: 'acl.rsi', kind: 'value' } as TileDef,
};

const PRE_OP: PhaseDef = {
  phase: 0, name: 'Pre-op', typical: 'before surgery', savesBaseline: true,
  // Targets only: shown, never block. The uninvolved leg's values become the healthy baseline.
  gates: [
    asRole(effusion('effusion', 'No effusion', '0'), 'target'),
    asRole(gExtension, 'target'),
    asRole(gate('quad', 'Quad LSI about 90%', [lsi(['strength.quad'])], 'gte', 90, { amberFrom: 80 }), 'target'),
    asRole(gate('hamstring', 'Hamstring LSI about 90%', [lsi(['strength.hamstring'])], 'gte', 90, { amberFrom: 80 }), 'target'),
    asRole(gate('hop', 'Single hop LSI about 90%', [lsi(['acl.hop.single'])], 'gte', 90, { amberFrom: 80 }), 'target'),
  ],
  optionalMeasures: ['acl.hop.triple', 'movement.slsquat', 'tsk11', 'acl.rsi', 'koos'],
  tiles: [T.extension, T.effusion, T.quad, T.hop],
};

const PHASE_1: PhaseDef = {
  phase: 1, name: 'Recovery', typical: 'week 0 to 2 and on',
  gates: [gExtension, gFlexion1, gEffusion1, gQuadLag],
  optionalMeasures: ['knee.lachman', 'knee.pain'],
  tiles: [T.extension, T.effusion, T.quadLag, T.pain],
};

const PHASE_2: PhaseDef = {
  phase: 2, name: 'Strength and control', typical: 'about week 3 to 12',
  gates: [
    // Quad lag is asked here too (owner, 2026-12-25): an athlete often joins at week 3, past the phase that first asks it.
    gExtension, gFullFlexion, gEffusion2, gQuadLag, gSquat, gEndurance,
  ],
  optionalMeasures: ['balance.unipedal', 'strength.quad'],
  tiles: [T.extension, T.effusion, T.squat, T.endurance],
};

// Phase 3 hurdles are phase 2's criteria; the gates are the return-to-running milestone and hops.
const PHASE_3: PhaseDef = {
  phase: 3, name: 'Running and landing', typical: 'about month 3 to 6',
  gates: [
    asRole(gExtension, 'hurdle'), asRole(gFullFlexion, 'hurdle'), asRole(gEffusion2, 'hurdle'), asRole(gSquat, 'hurdle'), asRole(gEnduranceSymmetry3, 'hurdle'), asRole(gEnduranceRise3, 'hurdle'),
    // Return-to-running milestone: 70 passes, 80 is recommended.
    gate('quad', 'Quad LSI 70 to 80% (return to running)', [lsi(['strength.quad'])], 'gte', 70, { recommended: 80, amberFrom: 60 }),
    // Phase 3 exit stays at 90% even when the pathway's RTS target is 95 (owner, 11 Dec 2026): the athlete enters phase 4
    // sport-specific training at 90% and pushes to 95% for the final RTS clearance. So no rtsLsi and no stretch note here.
    gate('hops', 'Hop LSI at least 90%', [lsi(HOPS)], 'gte', 90, { amberFrom: 80, baselineAlternative: true }),
    gate('landing', 'Hop landing Good', [{ type: 'landing', measureIds: HOPS }], 'gte', 1),
  ],
  // Pivot shift is a phase 4 (return to sport) exam, not offered here.
  optionalMeasures: ['acl.hop.crossover', 'acl.hop.side', 'balance.sebt', 'balance.vestibular'],
  tiles: [T.quad, T.hop, T.rsi, T.effusion],
};

const PHASE_4: PhaseDef = {
  phase: 4, name: 'Return to sport', typical: 'about month 9 and on',
  gates: [
    // Hurdles first: testing pauses if either fails (proceed anyway with a reason).
    asRole(gExtension, 'hurdle'), asRole(gEffusion2, 'hurdle'),
    { ...gate('tsk11', 'TSK-11 at most 18', [{ type: 'value', measureId: 'tsk11' }], 'lte', TSK11_WARN_ABOVE), role: 'hurdle' },
    { ...gate('rsi_floor', 'ACL-RSI at least 56', [{ type: 'value', measureId: 'acl.rsi' }], 'gte', ACL_RSI.redBelow), role: 'hurdle' },
    gate('quad', 'Quad LSI at least 90%', [lsi(['strength.quad'])], 'gte', 90, { amberFrom: 80, rtsLsi: true }),
    gate('hamstring', 'Hamstring LSI at least 90%', [lsi(['strength.hamstring'])], 'gte', 90, { amberFrom: 80, rtsLsi: true }),
    gate('hops', 'Hop LSI at least 90%', [lsi(HOPS)], 'gte', 90, { amberFrom: 80, stretch: 95, baselineAlternative: true, rtsLsi: true }),
    gate('landing', 'Hop landing Good', [{ type: 'landing', measureIds: HOPS }], 'gte', 1),
    gate('rsi', 'ACL-RSI above 75', [{ type: 'value', measureId: 'acl.rsi' }], 'gt', ACL_RSI.greenAbove, { amberFrom: ACL_RSI.redBelow }),
    gate('fitness', 'Two sport fitness tests passed', [{ type: 'fitness', measureIds: SPORT_FITNESS, minCount: 2 }], 'gte', 2),
    gate('fatigued_hops', 'Fatigued hop LSI at least 90%', [lsi(HOPS, true)], 'gte', 90, { amberFrom: 80, rtsLsi: true }),
  ],
  optionalMeasures: ['knee.pivotshift', 'speed.sprint20', 'speed.505', 'ikdc', 'koos'],
  tiles: [T.quad, T.ham, T.hop, T.rsi],
};

const PHASE_5: PhaseDef = {
  phase: 5, name: 'Prevention', typical: 'ongoing',
  gates: [],
  optionalMeasures: [],
  tiles: [T.quad, T.ham, T.hop, T.rsi],
};

export const BASE_PHASES: readonly PhaseDef[] = [PRE_OP, PHASE_1, PHASE_2, PHASE_3, PHASE_4, PHASE_5];

// ---------- configs ----------

export interface ConfigDef {
  kind: PathwayKind;
  label: string;
  /** Months-after-surgery note before RTS testing; null = no floor. */
  floorMonths: number | null;
  /** Post-op safety checklist in phases 1 and 2. */
  postOpProtection: boolean;
  /** Extra gate in phases 3 and 4. */
  extraGates: GateDef[];
}

export const CONFIGS: Record<PathwayKind, ConfigDef> = {
  aclr: { kind: 'aclr', label: 'Primary ACL reconstruction', floorMonths: 9, postOpProtection: true, extraGates: [] },
  revision: { kind: 'revision', label: 'Revision ACL reconstruction', floorMonths: 12, postOpProtection: true, extraGates: [] },
  nonop: { kind: 'nonop', label: 'Non-operative ACL', floorMonths: null, postOpProtection: false, extraGates: [gGivingWay] },
};

export interface ResolvedTemplate {
  version: string;
  config: ConfigDef;
  phases: PhaseDef[];
}

/** The template for a pathway kind: base phases plus the config's extra gates. */
export function resolveTemplate(kind: PathwayKind): ResolvedTemplate {
  const config = CONFIGS[kind];
  const phases = BASE_PHASES.map((p) =>
    (p.phase === 3 || p.phase === 4) && config.extraGates.length > 0
      ? { ...p, gates: [...p.gates, ...config.extraGates] }
      : p,
  );
  return { version: ACL_TEMPLATE_V1, config, phases };
}

export function phaseDef(kind: PathwayKind, phase: PhaseNumber): PhaseDef {
  return resolveTemplate(kind).phases.find((p) => p.phase === phase)!;
}

// ---------- RTS targets track (spec 6.4) ----------

export interface RtsTargetDef {
  id: string;
  label: string;
  measureId: string;
  /** The phase 4 criterion that sets the target. */
  gateId: string;
  fatigued?: boolean;
  /** Joins once safe: from this many weeks after surgery... */
  joinsWeek?: number;
  /** ...or from this phase, whichever comes first (the only rule without a surgery date). */
  joinsPhase: PhaseNumber;
  /** Shown while not yet safe. */
  joinsLabel?: string;
  /** Jumping and landing: not ready while one of these limits is in force or waiting for a decision (owner, 2026-12-25). */
  hop?: boolean;
}

const HOP_LIMITS: readonly { kind: LimitKind; name: string }[] = [
  { kind: 'weight_bearing', name: 'weight-bearing' }, { kind: 'flexion', name: 'knee flexion' },
];

export const RTS_TARGETS: readonly RtsTargetDef[] = [
  { id: 'quad', label: 'Quad strength', measureId: 'strength.quad', gateId: 'quad', joinsWeek: 6, joinsPhase: 3, joinsLabel: 'from about week 6' },
  { id: 'hamstring', label: 'Hamstring strength', measureId: 'strength.hamstring', gateId: 'hamstring', joinsWeek: 6, joinsPhase: 3, joinsLabel: 'from about week 6' },
  { id: 'hop_single', label: 'Single hop', measureId: 'acl.hop.single', gateId: 'hops', joinsPhase: 3, hop: true },
  { id: 'hop_triple', label: 'Triple hop', measureId: 'acl.hop.triple', gateId: 'hops', joinsPhase: 3, hop: true },
  { id: 'rsi', label: 'Confidence (ACL-RSI)', measureId: 'acl.rsi', gateId: 'rsi', joinsWeek: 17, joinsPhase: 4, joinsLabel: 'from about 4 months' },
  { id: 'tsk11', label: 'Fear of movement (TSK-11)', measureId: 'tsk11', gateId: 'tsk11', joinsWeek: 17, joinsPhase: 4, joinsLabel: 'from about 4 months' },
  { id: 'fitness', label: 'Sport fitness tests', measureId: 'fitness.shuttle', gateId: 'fitness', joinsPhase: 4 },
  { id: 'fatigued_hops', label: 'Hops when fatigued', measureId: 'acl.hop.single', gateId: 'fatigued_hops', fatigued: true, joinsPhase: 4, hop: true },
];

export interface RtsTargetStatus {
  id: string;
  label: string;
  joined: boolean;
  /** At the target the return-to-sport phase asks for. */
  met: boolean;
  /** What it waits for while not yet safe: "from about week 6", "in Running and landing", "after the knee flexion limit". */
  waitingText?: string;
  latest?: number;
  previous?: number;
  /** The number to reach, how it reads ("of 90%", "above 75 needed"), and whether a bar out of 100 makes sense. */
  target: number;
  need: string;
  unit: '%' | '';
  bar: boolean;
}

/** The value of a reading for the track: LSI for bilateral measures, else the score. */
function trackValue(measureId: string, involved: GateContext['involved'], r: ReturnType<typeof latestReading>): number | undefined {
  if (!r) return undefined;
  if (measureDef(measureId)?.sides === 'bilateral') return lsiOf(r, involved).lsi ?? undefined;
  return r.value;
}

/** A criterion asked of one of its tests alone. */
export function gateForTest(def: GateDef, measureId: string): GateDef {
  return {
    ...def,
    metrics: def.metrics.map((m): Metric =>
      m.type === 'lsi' ? { ...m, measureIds: [measureId], minTested: undefined }
      : m.type === 'landing' ? { ...m, measureIds: [measureId] }
      : m.type === 'fitness' ? { ...m, measureIds: [measureId], minCount: 1 } : m),
  };
}

/**
 * Where the athlete stands against the phase 4 criteria at any earlier phase; the targets and the judging are phase 4's own.
 * Hops wait for phase 3 and for open weight-bearing and flexion limits: weeks since surgery alone never make them ready.
 */
export function rtsTargetsTrack(ctx: GateContext, phase: PhaseNumber, limits?: readonly PathwayLimit[]): RtsTargetStatus[] {
  const inForce = openLimits({ limits: limits ? [...limits] : [] });
  const blocking = HOP_LIMITS.filter((h) => inForce.some((l) => l.kind === h.kind)).map((h) => h.name);
  const weeks = weeksSinceSurgery(ctx.surgeryDate, ctx.onDate)?.weeks ?? null;
  return RTS_TARGETS.map((t) => {
    const fatigued = t.fatigued === true;
    const raw = PHASE_4.gates.find((g) => g.id === t.gateId)!;
    const fitness = t.id === 'fitness';
    const gate = evaluateGate(fitness ? raw : gateForTest(raw, t.measureId), { ...ctx, manualTicks: [] });
    const target = effectiveGate(raw, ctx.lsiTarget).threshold;
    const lsiMeasure = raw.metrics[0]!.type === 'lsi';
    const values = fitness
      // Any two of the five: the count passed, once one has been judged Pass or Fail.
      ? (SPORT_FITNESS.some((id) => latestReading(ctx.episode, id, ctx.sinceDate)?.grade)
        ? [SPORT_FITNESS.filter((id) => latestReading(ctx.episode, id, ctx.sinceDate)?.grade?.toLowerCase() === 'pass').length] : [])
      : readingsOf(ctx.episode, t.measureId, ctx.sinceDate).filter((r) => !!r.fatigued === fatigued)
        .map((r) => trackValue(t.measureId, ctx.involved, r)).filter((v): v is number => v !== undefined);
    const timely = (t.joinsWeek !== undefined && weeks !== null && weeks >= t.joinsWeek) || phase >= t.joinsPhase;
    const held = t.hop === true && blocking.length > 0;
    const safe = timely && !held;
    const waitingText = timely ? `after the ${blocking.join(' and ')} limit${blocking.length > 1 ? 's' : ''}` : weeks !== null && t.joinsLabel ? t.joinsLabel : `in ${BASE_PHASES[t.joinsPhase]!.name}`;
    return {
      id: t.id, label: t.label, joined: safe, met: gate.status === 'met', target,
      need: lsiMeasure ? `of ${target}%` : fitness ? `of ${target} passed` : raw.comparison === 'lte' ? `needs ${target} or less` : `needs above ${target}`,
      unit: lsiMeasure ? '%' : '', bar: lsiMeasure || t.id === 'rsi',
      ...(safe ? {} : { waitingText }),
      ...(values.length ? { latest: values[values.length - 1]! } : {}),
      ...(values.length > 1 ? { previous: values[values.length - 2]! } : {}),
    };
  });
}

// ---------- key tiles ----------

export interface TileValue {
  label: string;
  measureId: string;
  /** Number shown, or null when not tested. */
  value: number | null;
  /** Text for grades and ratings (effusion "Trace", landing "Good"). */
  text?: string;
  previous?: number | null;
  /** Involved leg vs the healthy baseline, %, for LSI tiles. */
  vsBaseline?: number | null;
}

export function keyTiles(kind: PathwayKind, phase: PhaseNumber, ctx: GateContext): TileValue[] {
  return phaseDef(kind, phase).tiles.map((def) => {
    const main = latestReading(ctx.episode, def.measureId, ctx.sinceDate, def.fatigued === true);
    const other = def.orMeasureId ? latestReading(ctx.episode, def.orMeasureId, ctx.sinceDate, def.fatigued === true) : null;
    const t: TileDef = other && (!main || other.date > main.date) ? { ...def, measureId: def.orMeasureId! } : def;
    const fatigued = t.fatigued === true;
    const all = readingsOf(ctx.episode, t.measureId, ctx.sinceDate).filter((r) => !!r.fatigued === fatigued);
    const r = all[all.length - 1] ?? null;
    const prev = all.length > 1 ? all[all.length - 2]! : null;
    if (!r) return { label: t.label, measureId: t.measureId, value: null };
    if (t.kind === 'lsi') {
      const base = baselineFrom(readingsOf(ctx.episode, t.measureId), ctx.involved, ctx.surgeryDate, ctx.injuryDate);
      return {
        label: t.label, measureId: t.measureId,
        value: lsiOf(r, ctx.involved).lsi,
        previous: prev ? lsiOf(prev, ctx.involved).lsi : null,
        vsBaseline: lsiVsBaseline(r, ctx.involved, base),
      };
    }
    if (t.kind === 'landing') {
      const q = (ctx.involved === 'R' ? r.right : r.left)?.landing?.quality;
      return { label: t.label, measureId: t.measureId, value: null, ...(q ? { text: q === 'good' ? 'Good' : q === 'fair' ? 'Fair' : 'Poor' } : {}) };
    }
    if (t.kind === 'grade') return { label: t.label, measureId: t.measureId, value: r.value ?? null, ...(r.grade ? { text: r.grade } : {}) };
    if (t.kind === 'involved') {
      const s = ctx.involved === 'R' ? r.right : r.left;
      return { label: t.label, measureId: t.measureId, value: s?.value ?? null };
    }
    const v = r.value ?? (ctx.involved === 'R' ? r.right?.value : r.left?.value) ?? null;
    return { label: t.label, measureId: t.measureId, value: v, previous: prev?.value ?? null };
  });
}

// Soft early-milestone notes live in ./time (earlyMilestoneNote); age / floor note is rtsTimeNote.
