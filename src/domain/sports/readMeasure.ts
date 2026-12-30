/**
 * The one measure reader (build plan, Architecture). Gates, trends, pins, baseline, the athlete
 * card and reports read results ONLY through here. It understands three places a result can live:
 *   (a) existing assessment cards: HHD strength rows, ROM rows, the effusion sweep test, special
 *       tests, the single-leg squat row in Functional screening, outcome questionnaires;
 *   (b) new battery test rows, an OPTIONAL field read defensively from
 *       `payload.objective.tests` (assessment) or `payload.tests` (session note);
 *   (c) session-note pinned measures (`payload.measures[]`), read defensively for optional
 *       `measureId` / `right` / `left`.
 * It never throws and never mutates; odd or old shapes simply give no reading.
 */
import { clinicTimezone } from '../clinicRegion';
import { conditionsKey, sebtLeg, vestibularLegResult } from './balance';
import type { LandingEntry, LandingFault, LandingQuality, SebtDirections, StanceConditions, VestibularLeg } from './types';
import { measureDef } from './measures';
import { isPlausible } from './plausible';

type Rec = Record<string, unknown>;

/** The narrow slice of ConsultationNote this module needs (so tests and callers can pass a subset). */
export interface NoteLike {
  id: string;
  assessmentPayload: Record<string, unknown> | null;
  noteMode?: 'initial' | 'followup' | 'session' | null;
  status?: 'draft' | 'completed' | 'archived';
  enrollmentId?: string | null;
  visitId?: string | null;
  updatedAt: string;
  reopenedAt?: string | null;
}

/** Everything known about one leg's result. */
export interface SideReading {
  /** The number that counts: mean of trials, or the single typed value / recorded peak. */
  value: number;
  /** Best trial (kept in reports and trends). */
  peak: number;
  trials: number[];
  tool?: string;
  position?: string;
  /** Stance conditions key ("eyes closed, foam"); absent = the default (eyes open, firm). Part of like-with-like. */
  conditions?: string;
  unit?: string;
  landing?: LandingEntry;
}

/** True when the leg holds a measured number (a landing-only leg, or a graded rating, does not). */
export function hasNumber(s: SideReading | undefined): s is SideReading {
  return !!s && s.trials.length > 0;
}

export type ReadingSource = 'card' | 'test_row' | 'session_pin' | 'external';

export interface MeasureReading {
  measureId: string;
  /** YYYY-MM-DD */
  date: string;
  noteId?: string;
  right?: SideReading;
  left?: SideReading;
  /** For measures without sides (scores, grades, times). */
  value?: number;
  /** Text grade (effusion "Trace", special test "Positive"). */
  grade?: string;
  /** Sport fitness tests: the athlete's result before the injury, when known. */
  preInjury?: number;
  /** Per-side text grades (special tests). */
  grades?: { right?: string; left?: string };
  /** Shared tool / position when both legs agree (undefined when they differ). */
  tool?: string;
  position?: string;
  conditions?: string;
  unit?: string;
  bodyWeightKg?: number;
  fatigued?: boolean;
  fatigueProtocol?: string;
  pain?: number;
  measuredBy?: string;
  source: ReadingSource;
}

export interface ReadOptions {
  /** Clinical date of the note (YYYY-MM-DD); default derives from the note. */
  date?: string;
  /** Also return figures that cannot be right (flexion 950), so the screen can show them to be put right. */
  implausible?: boolean;
  /** Pick the fatigued (true) or fresh (false) reading when a note holds both. Default fresh-first. */
  fatigued?: boolean;
}

// ---------- tiny defensive helpers ----------

function isRec(x: unknown): x is Rec {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}
function arr(x: unknown): unknown[] {
  return Array.isArray(x) ? x : [];
}
function num(x: unknown): number | undefined {
  if (typeof x === 'number' && Number.isFinite(x)) return x;
  if (typeof x === 'string' && x.trim() !== '') {
    const n = Number(x);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}
/**
 * A typed figure with an optional unit ("151 cm", "3.2s", "12,5", "1,430"): the WHOLE field must read as one
 * number plus an optional unit, else it is unreadable (never a leading digit of something else, so "1:45" or
 * "4/5" give nothing). One comma between digits with 1 to 2 digits after it is a decimal ("12,5" is 12.5);
 * a comma followed by exactly three digits is a thousands separator ("1,430" is 1430). Session-note entries only.
 */
export function numLoose(x: unknown): number | undefined {
  if (typeof x !== 'string') return undefined;
  const m = /^\s*(-?[\d.,]+)\s*[a-z°%/]*\s*$/i.exec(x);
  if (!m) return undefined;
  const t = m[1]!;
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (/^-?\d+,\d{1,2}$/.test(t)) return Number(t.replace(',', '.'));
  if (/^-?\d{1,3}(,\d{3})+$/.test(t)) return Number(t.replace(/,/g, ''));
  return undefined;
}
function str(x: unknown): string | undefined {
  return typeof x === 'string' && x.trim() !== '' ? x.trim() : undefined;
}
function normSide(x: unknown): 'R' | 'L' | undefined {
  const s = typeof x === 'string' ? x.trim().toLowerCase() : '';
  if (s === 'r' || s === 'right') return 'R';
  if (s === 'l' || s === 'left') return 'L';
  return undefined;
}
function normText(x: unknown): string | undefined {
  const s = str(x);
  return s ? s.toLowerCase().replace(/\s+/g, ' ') : undefined;
}
function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * The clinic-zone calendar day of a saved-at instant. A date-only string is already a day and is used as is; an
 * unreadable value falls back to its first ten characters.
 */
export function clinicDayOf(iso: string, timezone?: string | null): string {
  if (!iso.includes('T')) return iso.slice(0, 10);
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: clinicTimezone({ timezone }), year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(at);
}

/**
 * Clinical date of a note, the same order as `clinicalDateFor`: the visit's date, else the date stamped in the payload, else the CLINIC day it was
 * last saved (not the UTC day: a note saved 00:30 in India belongs to that day, not the day before). `timezone` is the
 * clinic's; the clinic default applies when it is not passed.
 */
export function noteClinicalDate(note: NoteLike, visitDates?: ReadonlyMap<string, string>, timezone?: string | null): string {
  if (note.visitId && visitDates?.has(note.visitId)) return visitDates.get(note.visitId)!.slice(0, 10);
  const p = note.assessmentPayload;
  if (isRec(p)) {
    const d = str(p.clinicalDate) ?? str(p.assessedOn) ?? str(p.date);
    if (d && /^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10);
  }
  return clinicDayOf(note.updatedAt, timezone);
}

function sideFromTrials(
  trials: number[] | undefined, single: number | undefined, peakRec: number | undefined,
  extra: Partial<SideReading>,
): SideReading | undefined {
  const t = (trials ?? []).filter((n) => Number.isFinite(n));
  if (t.length > 0) {
    return { value: round2(mean(t)), peak: Math.max(...t), trials: t, ...extra };
  }
  const v = single ?? peakRec;
  if (v === undefined) return undefined;
  return { value: v, peak: peakRec ?? v, trials: [v], ...extra };
}

function cleanTrials(x: unknown): number[] {
  return arr(x).map(num).filter((n): n is number => n !== undefined);
}

function landingFrom(x: unknown): LandingEntry | undefined {
  if (!isRec(x)) return undefined;
  const q = normText(x.quality);
  const quality: LandingQuality | undefined = q === 'good' || q === 'fair' || q === 'poor' ? q : undefined;
  const faults = arr(x.faults).filter(
    (f): f is LandingFault => f === 'knee_collapse' || f === 'stiff_landing' || f === 'trunk_lean',
  );
  if (!quality && faults.length === 0) return undefined;
  return { ...(quality ? { quality } : {}), ...(faults.length ? { faults } : {}) };
}

function sharedOrUndefined(a: string | undefined, b: string | undefined): string | undefined {
  return a !== undefined && a === b ? a : undefined;
}

function finish(r: MeasureReading): MeasureReading {
  // Fill the reading-level tool / position / unit when the two legs agree.
  const sides = [r.right, r.left].filter((s): s is SideReading => !!s);
  if (sides.length > 0) {
    const tool = sides.length === 2 ? sharedOrUndefined(sides[0]!.tool, sides[1]!.tool) : sides[0]!.tool;
    const position = sides.length === 2 ? sharedOrUndefined(sides[0]!.position, sides[1]!.position) : sides[0]!.position;
    const conditions = sides.length === 2 ? sharedOrUndefined(sides[0]!.conditions, sides[1]!.conditions) : sides[0]!.conditions;
    const unit = sides.length === 2 ? sharedOrUndefined(sides[0]!.unit, sides[1]!.unit) : sides[0]!.unit;
    if (tool !== undefined) r.tool = tool;
    if (position !== undefined) r.position = position;
    if (conditions !== undefined) r.conditions = conditions;
    if (unit !== undefined) r.unit = unit;
  }
  return r;
}

// ---------- (a) existing assessment cards ----------

/** Effusion sweep-test grades in order; the reading's `value` is the index. */
export const EFFUSION_ORDER = ['0', 'Trace', '1+', '2+', '3+'] as const;
export function effusionRank(grade: string | undefined): number | undefined {
  if (!grade) return undefined;
  const i = EFFUSION_ORDER.findIndex((g) => g.toLowerCase() === grade.trim().toLowerCase());
  return i >= 0 ? i : undefined;
}

// Knee muscles only: "Quadriceps" / "Knee extensors", "Hamstrings" / "Knee flexors". Never "Quadratus lumborum".
const STRENGTH_MATCH: Record<string, RegExp> = {
  'strength.quad': /^(quadriceps|knee extensors?)\b/i,
  'strength.hamstring': /^(hamstrings?|knee flexors?)\b/i,
};

function readStrengthCard(obj: Rec, measureId: string, date: string): MeasureReading | null {
  const re = STRENGTH_MATCH[measureId];
  if (!re) return null;
  const sides: { R?: SideReading; L?: SideReading } = {};
  for (const raw of arr(obj.strength)) {
    if (!isRec(raw)) continue;
    const muscle = str(raw.muscle);
    const side = normSide(raw.side);
    if (!muscle || !side || !re.test(muscle)) continue;
    const region = str(raw.region);
    if (region && region !== 'Knee') continue;
    const trials = cleanTrials(raw.trials);
    const peak = num(raw.peak);
    const unit = str(raw.unit);
    // `tool` is the new field; older HHD rows only have a unit, which means a dynamometer.
    const tool = normText(raw.tool) ?? (unit || trials.length || peak !== undefined ? 'hhd' : undefined);
    const sr = sideFromTrials(trials, undefined, peak, {
      ...(tool ? { tool } : {}),
      ...(normText(raw.position) ? { position: normText(raw.position)! } : {}),
      ...(unit ? { unit } : {}),
    });
    if (sr) sides[side] = sr;
  }
  if (!sides.R && !sides.L) return null;
  return finish({ measureId, date, right: sides.R, left: sides.L, source: 'card' });
}

function readRomCard(obj: Rec, measureId: string, date: string): MeasureReading | null {
  const spec: Record<string, { re: RegExp; not?: RegExp; unit: string }> = {
    'knee.ext.pronehang': { re: /prone hang/i, unit: 'cm' },
    'knee.ext.rom': { re: /extension/i, not: /prone hang/i, unit: 'deg' },
    'knee.flex.rom': { re: /flexion/i, unit: 'deg' },
    // The Knee ROM card's "Extensor lag" row is the quad lag (degrees).
    'knee.quadlag': { re: /extensor lag|quad(riceps)? lag/i, unit: 'deg' },
  };
  const s = spec[measureId];
  if (!s) return null;
  const sides: { R?: SideReading; L?: SideReading } = {};
  for (const raw of arr(obj.rom)) {
    if (!isRec(raw)) continue;
    const movement = str(raw.movement);
    const side = normSide(raw.side);
    if (!movement || !side || !s.re.test(movement) || (s.not && s.not.test(movement))) continue;
    if (measureId !== 'knee.ext.pronehang') {
      const region = str(raw.region);
      if (region ? region !== 'Knee' : !/knee/i.test(movement)) continue;
    }
    // A lag is an active measure; range rows prefer the passive value.
    const v = measureId === 'knee.quadlag' ? (num(raw.active) ?? num(raw.passive)) : (num(raw.passive) ?? num(raw.active));
    if (v === undefined) continue;
    sides[side] = { value: v, peak: v, trials: [v], unit: str(raw.unit) ?? s.unit };
  }
  if (!sides.R && !sides.L) return null;
  return finish({ measureId, date, right: sides.R, left: sides.L, source: 'card' });
}

function readSweepCard(obj: Rec, date: string): MeasureReading | null {
  const sw = isRec(obj.swellingIncision) ? obj.swellingIncision.sweepTest : undefined;
  const grade = str(sw);
  const rank = effusionRank(grade);
  if (!grade || rank === undefined) return null;
  return { measureId: 'knee.effusion', date, value: rank, grade, unit: 'grade', source: 'card' };
}

const SPECIAL_MATCH: Record<string, RegExp> = {
  'knee.lachman': /lachman/i,
  'knee.pivotshift': /pivot/i,
};

function readSpecialTests(obj: Rec, measureId: string, date: string): MeasureReading | null {
  const re = SPECIAL_MATCH[measureId];
  if (!re) return null;
  const grades: { right?: string; left?: string } = {};
  for (const raw of arr(obj.specialTests)) {
    if (!isRec(raw)) continue;
    const name = str(raw.test);
    const side = normSide(raw.side);
    if (!name || !re.test(name) || !side) continue;
    // A graded result (Lachman's 2+, pivot shift Clunk) wins over the binary result it implies.
    const g = str(raw.grade) ?? str(raw.result);
    if (g) grades[side === 'R' ? 'right' : 'left'] = g;
  }
  if (!grades.right && !grades.left) return null;
  return { measureId, date, grades, source: 'card' };
}

function readSquatFromFunctionalScreen(obj: Rec, date: string): MeasureReading | null {
  const out: { R?: SideReading; L?: SideReading } = {};
  for (const raw of arr(obj.functionalScreen)) {
    if (!isRec(raw)) continue;
    const name = str(raw.name);
    if (!name || !/single.?leg squat/i.test(name)) continue;
    const q = normText(raw.value);
    const quality: LandingQuality | undefined = q === 'good' || q === 'fair' || q === 'poor' ? q : undefined;
    const side = normSide(raw.side);
    if (!quality || !side) continue;
    const faultTags: LandingFault[] = [];
    for (const f of arr(raw.faults)) {
      if (!isRec(f)) continue;
      const text = normText(f.fault) ?? '';
      if (normSide(f.side) && normSide(f.side) !== side) continue;
      if (/valgus|collapse/.test(text)) faultTags.push('knee_collapse');
      else if (/trunk/.test(text)) faultTags.push('trunk_lean');
    }
    out[side] = {
      value: quality === 'good' ? 2 : quality === 'fair' ? 1 : 0,
      peak: quality === 'good' ? 2 : quality === 'fair' ? 1 : 0,
      trials: [],
      landing: { quality, ...(faultTags.length ? { faults: [...new Set(faultTags)] } : {}) },
    };
  }
  if (!out.R && !out.L) return null;
  return { measureId: 'movement.slsquat', date, right: out.R, left: out.L, source: 'card' };
}

const OUTCOME_IDS: Record<string, string[]> = {
  'acl.rsi': ['aclrsi'],
  tsk11: ['tsk11', 'tsk'],
  koos: ['koos'],
  ikdc: ['ikdc', 'ikdcsubjective'],
};
function readOutcome(payload: Rec, measureId: string, date: string): MeasureReading | null {
  const ids = OUTCOME_IDS[measureId];
  if (!ids) return null;
  for (const raw of arr(payload.outcomes)) {
    if (!isRec(raw)) continue;
    const id = (str(raw.id) ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
    // `score` is always the one the form shows: computed from the answers, or a typed total that cleared them.
    const score = num(raw.score);
    if (ids.includes(id) && score !== undefined) {
      return { measureId, date, value: score, unit: 'points', source: 'card' };
    }
  }
  return null;
}

// ---------- (b) new battery test rows ----------

function cleanDirections(x: unknown): SebtDirections | undefined {
  if (!isRec(x)) return undefined;
  return { ant: cleanTrials(x.ant), pm: cleanTrials(x.pm), pl: cleanTrials(x.pl) };
}

/** Stance conditions read defensively from a row: the canonical key, or undefined for the default. */
function rowConditions(row: Rec): string | undefined {
  const c = isRec(row.conditions) ? row.conditions : undefined;
  if (!c) return undefined;
  const cond: StanceConditions = {
    ...(c.eyes === 'closed' || c.eyes === 'open' ? { eyes: c.eyes } : {}),
    ...(c.surface === 'foam' || c.surface === 'firm' ? { surface: c.surface } : {}),
  };
  return conditionsKey(cond);
}

function readSideEntry(raw: unknown, row: Rec, landingRaw: unknown): SideReading | undefined {
  // A leg can hold a rating alone (single-leg squat): then the row has no `right` / `left` at all, only its landing.
  if (!isRec(raw)) {
    if (landingRaw === undefined) return undefined;
    raw = {};
  }
  if (!isRec(raw)) return undefined;
  const unit = str(row.unit);
  const tool = normText(row.tool);
  const position = normText(row.position);
  const conditions = rowConditions(row);
  const extra: Partial<SideReading> = {
    ...(tool ? { tool } : {}),
    ...(position ? { position } : {}),
    ...(conditions ? { conditions } : {}),
    ...(unit ? { unit } : {}),
  };
  // Star excursion: the leg's number is the composite of its three reach directions (each the mean of its trials).
  const composite = row.measureId === 'balance.sebt' ? sebtLeg(cleanDirections(raw.directions)).composite : null;
  const sr = composite !== null
    ? { value: composite, peak: composite, trials: [composite], ...extra }
    : sideFromTrials(cleanTrials(raw.trials), num(raw.value), undefined, extra);
  const landing = landingFrom(landingRaw);
  // A landing rating alone is not a number: `trials` stays empty, and the LSI / baseline code treats such a leg as missing.
  if (!sr) return landing ? { value: 0, peak: 0, trials: [], landing, ...(tool ? { tool } : {}) } : undefined;
  return landing ? { ...sr, landing } : sr;
}

function passFailText(r: 'pass' | 'fail' | undefined): string | undefined {
  return r === 'pass' ? 'Pass' : r === 'fail' ? 'Fail' : undefined;
}

/** Head-turn stance: per-leg Pass / Fail (a leg passes only when both items pass), carried as per-side grades. */
function vestibularGrades(row: Rec): { right?: string; left?: string } | undefined {
  const v = isRec(row.vestibular) ? row.vestibular : undefined;
  if (!v) return undefined;
  const leg = (x: unknown): VestibularLeg | undefined => {
    if (!isRec(x)) return undefined;
    const pf = (y: unknown) => (y === 'pass' || y === 'fail' ? y : undefined);
    return { sideToSide: pf(x.sideToSide), upDown: pf(x.upDown) };
  };
  const right = passFailText(vestibularLegResult(leg(v.R)));
  const left = passFailText(vestibularLegResult(leg(v.L)));
  return right || left ? { ...(right ? { right } : {}), ...(left ? { left } : {}) } : undefined;
}

/** The optional test-row list: `objective.tests` on an assessment, `tests` on a session note. */
function testRows(payload: Rec): Rec[] {
  const obj = isRec(payload.objective) ? payload.objective : undefined;
  return [...arr(obj?.tests), ...arr(payload.tests)].filter(isRec);
}

function readTestRows(payload: Rec, measureId: string, date: string, noteWeight: number | undefined): MeasureReading[] {
  const out: MeasureReading[] = [];
  for (const row of testRows(payload)) {
    if (str(row.measureId) !== measureId) continue;
    const landing = isRec(row.landing) ? row.landing : {};
    const right = readSideEntry(row.right, row, landing.R);
    const left = readSideEntry(row.left, row, landing.L);
    const value = num(row.value);
    const grade = str(row.grade);
    const grades = measureId === 'balance.vestibular' ? vestibularGrades(row) : undefined;
    if (!right && !left && value === undefined && !grade && !grades) continue;
    const external = row.source === 'external';
    const rowDate = str(row.date);
    const reading: MeasureReading = {
      measureId,
      date: external && rowDate ? rowDate.slice(0, 10) : date,
      ...(right ? { right } : {}),
      ...(left ? { left } : {}),
      ...(value !== undefined ? { value } : {}),
      ...(grade ? { grade } : {}),
      ...(grades ? { grades } : {}),
      ...(num(row.preInjury) !== undefined ? { preInjury: num(row.preInjury)! } : {}),
      ...(str(row.unit) ? { unit: str(row.unit)! } : {}),
      ...(row.fatigued === true ? { fatigued: true } : {}),
      ...(str(row.fatigueProtocol) ? { fatigueProtocol: str(row.fatigueProtocol)! } : {}),
      ...(num(row.pain) !== undefined ? { pain: num(row.pain)! } : {}),
      ...(str(row.measuredBy) ? { measuredBy: str(row.measuredBy)! } : {}),
      ...((num(row.bodyWeightKg) ?? noteWeight) !== undefined ? { bodyWeightKg: (num(row.bodyWeightKg) ?? noteWeight)! } : {}),
      source: external ? 'external' : 'test_row',
    };
    if (grade && measureId === 'knee.effusion' && value === undefined) {
      const rank = effusionRank(grade);
      if (rank !== undefined) reading.value = rank;
    }
    out.push(finish(reading));
  }
  return out;
}

// ---------- (c) session-note pinned measures ----------

function readSessionPins(payload: Rec, measureId: string, date: string): MeasureReading | null {
  for (const raw of arr(payload.measures)) {
    if (!isRec(raw)) continue;
    const id = str(raw.measureId) ?? str(raw.findingId);
    if (id !== measureId) continue;
    // A repeated value is an earlier visit's figure, not a new measurement: the note that measured it holds the reading.
    if (raw.carried === true || str(raw.measuredOn)) continue;
    const unit = str(raw.unit);
    const mk = (x: unknown): SideReading | undefined => {
      const v = num(x) ?? numLoose(x);
      return v === undefined ? undefined : { value: v, peak: v, trials: [v], ...(unit ? { unit } : {}) };
    };
    const right = mk(raw.right);
    const left = mk(raw.left);
    const value = num(raw.value) ?? numLoose(raw.value);
    if (!right && !left && value === undefined) continue;
    return finish({
      measureId, date,
      ...(right ? { right } : {}),
      ...(left ? { left } : {}),
      ...(!right && !left && value !== undefined ? { value } : {}),
      ...(unit ? { unit } : {}),
      source: 'session_pin',
    });
  }
  return null;
}

/** Knee pain now, 0 to 10, from the assessment's own pain score when the complaint is the knee (asked once, there). */
function readComplaintPain(payload: Rec, date: string): MeasureReading | null {
  const cc = isRec(payload.chiefComplaint) ? payload.chiefComplaint : undefined;
  const nrs = isRec(cc?.painProfile) && isRec(cc.painProfile.nrs) ? cc.painProfile.nrs : undefined;
  const value = cc?.anatomicalRegion === 'Knee' ? num(nrs?.current) : undefined;
  return value === undefined ? null : { measureId: 'knee.pain', date, value, unit: '/10', source: 'card' };
}

// ---------- public API ----------

/** Body weight typed in this note (assessment `generalHealth.weightKg`, or `weightKg` on a session note; `vitals.weightKg` kept for older readers). */
export function readBodyWeight(note: NoteLike): number | undefined {
  const p = note.assessmentPayload;
  if (!isRec(p)) return undefined;
  const gh = isRec(p.generalHealth) ? p.generalHealth : undefined;
  const vit = isRec(p.vitals) ? p.vitals : undefined;
  const w = num(gh?.weightKg) ?? num(p.weightKg) ?? num(vit?.weightKg);
  return w !== undefined && w > 0 ? w : undefined;
}

/** The reading without figures that cannot exist (see plausible.ts); null when nothing is left of it. */
function withoutImpossible(r: MeasureReading): MeasureReading | null {
  const ok = (n: number) => isPlausible(r.measureId, n);
  const leg = (s: SideReading | undefined) => !s || s.trials.length === 0 || ok(s.value);
  if (leg(r.right) && leg(r.left) && (r.value === undefined || ok(r.value))) return r;
  const { right, left, value, ...rest } = r;
  const kept: MeasureReading = {
    ...rest,
    ...(right && leg(right) ? { right } : {}),
    ...(left && leg(left) ? { left } : {}),
    ...(value !== undefined && ok(value) ? { value } : {}),
  };
  return kept.right || kept.left || kept.value !== undefined || kept.grade || kept.grades ? kept : null;
}

/** Every reading of the measure in this note (a note can hold a fresh and a fatigued row). */
export function readMeasures(note: NoteLike, measureId: string, opts: ReadOptions = {}): MeasureReading[] {
  try {
    const payload = note.assessmentPayload;
    if (!isRec(payload) || !measureDef(measureId)) return [];
    const date = opts.date ?? noteClinicalDate(note);
    const out: MeasureReading[] = [];
    const weight = readBodyWeight(note);

    out.push(...readTestRows(payload, measureId, date, weight));

    const obj = isRec(payload.objective) ? payload.objective : undefined;
    if (obj) {
      const card =
        readStrengthCard(obj, measureId, date) ??
        readRomCard(obj, measureId, date) ??
        (measureId === 'knee.effusion' ? readSweepCard(obj, date) : null) ??
        readSpecialTests(obj, measureId, date) ??
        (measureId === 'movement.slsquat' ? readSquatFromFunctionalScreen(obj, date) : null);
      // A battery row of the same id wins over the card it was linked from.
      if (card && !out.some((r) => !r.fatigued)) {
        out.push(weight !== undefined ? { ...card, bodyWeightKg: weight } : card);
      }
    }
    if (!out.some((r) => !r.fatigued)) {
      const q = readOutcome(payload, measureId, date) ?? (measureId === 'knee.pain' ? readComplaintPain(payload, date) : null);
      if (q) out.push(q);
    }
    if (out.length === 0) {
      const pin = readSessionPins(payload, measureId, date);
      if (pin) out.push(weight !== undefined ? { ...pin, bodyWeightKg: weight } : pin);
    }
    return opts.implausible ? out : out.flatMap((r) => withoutImpossible(r) ?? []);
  } catch {
    return [];
  }
}

/** The normalised reading for one measure in one note, or null. Fresh (not fatigued) first unless asked. */
export function readMeasure(note: NoteLike, measureId: string, opts: ReadOptions = {}): MeasureReading | null {
  const all = readMeasures(note, measureId, opts);
  if (all.length === 0) return null;
  if (opts.fatigued === true) return all.find((r) => r.fatigued) ?? null;
  return all.find((r) => !r.fatigued) ?? (opts.fatigued === false ? null : all[0]!);
}
