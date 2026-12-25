/**
 * Where a result typed in the goals list or on a test day is saved. In an assessment it goes to the card that already
 * owns it (range, swelling, strength, functional screening, questionnaires), so the page shows one figure in one place;
 * in a session note, which has no such cards, it goes to a test row (`payload.tests`). Pure: payload in, payload out.
 * A session note is edited through a stand-in assessment payload, see sessionPathway.ts.
 */
import type { AssessmentPayloadV14, RomRowV14, StrengthRowV14, SweepTestGrade } from '../assessment/payload';
import { isExternalRow } from './join';
import { readMeasure } from './readMeasure';
import { libraryEntry } from './testLibrary';
import type { LandingQuality, Side, TestRow } from './types';

export type EntryPlace = 'assessment' | 'session';

/** This note's own reading (nothing from other notes), as typed: a figure that cannot be right is included, to be put right. */
export function noteReading(payload: AssessmentPayloadV14, measureId: string, fatigued = false) {
  return readMeasure({ id: 'live', updatedAt: '2000-01-01', assessmentPayload: payload as unknown as Record<string, unknown> }, measureId, { date: '2000-01-01', fatigued, implausible: true });
}

const isRow = (r: TestRow, measureId: string, fatigued: boolean) =>
  r.measureId === measureId && !!r.fatigued === fatigued && !isExternalRow(r);

/** A row worth keeping: it holds a result, or a before-the-injury figure typed ahead of one. */
function holdsSomething(r: TestRow): boolean {
  const { measureId: _m, unit: _u, tool: _t, position: _p, fatigued: _f, fatigueProtocol: _fp, measuredBy: _b, conditions: _c, pain: _pain, ...result } = r;
  void [_m, _u, _t, _p, _f, _fp, _b, _c, _pain];
  return Object.values(result).some((v) => v !== undefined && !(typeof v === 'object' && Object.keys(v).length === 0));
}

function withTests(p: AssessmentPayloadV14, tests: TestRow[]): AssessmentPayloadV14 {
  const objective = { ...p.objective };
  if (tests.length) objective.tests = tests;
  else delete objective.tests;
  return { ...p, objective };
}

function putRow(p: AssessmentPayloadV14, row: TestRow): AssessmentPayloadV14 {
  const tests = p.objective.tests ?? [];
  const at = tests.findIndex((r) => isRow(r, row.measureId, !!row.fatigued));
  const rest = tests.filter((_, i) => i !== at);
  if (!holdsSomething(row)) return at < 0 ? p : withTests(p, rest);
  return withTests(p, at < 0 ? [...tests, row] : [...tests.slice(0, at), row, ...tests.slice(at + 1)]);
}

/** Removes this note's own fresh test row of a measure a card owns: the reader would prefer the row to the card. */
function dropRow(p: AssessmentPayloadV14, measureId: string): AssessmentPayloadV14 {
  const tests = p.objective.tests ?? [];
  const kept = tests.filter((r) => !isRow(r, measureId, false));
  return kept.length === tests.length ? p : withTests(p, kept);
}

function blankRow(measureId: string): TestRow {
  const unit = libraryEntry(measureId)?.unit;
  return { measureId, ...(unit ? { unit } : {}) };
}

// ---------- quick checks ----------

const ROM: Record<string, { movement: string; match: RegExp; first: 'passive' | 'active' }> = {
  'knee.ext.rom': { movement: 'Extension', match: /^extension$/i, first: 'passive' },
  'knee.flex.rom': { movement: 'Flexion', match: /^flexion$/i, first: 'passive' },
  'knee.quadlag': { movement: 'Extensor lag', match: /^extensor lag$/i, first: 'active' },
};

function putRom(p: AssessmentPayloadV14, measureId: string, side: Side, value: number | null): AssessmentPayloadV14 {
  const spec = ROM[measureId]!;
  const rows = p.objective.rom ?? [];
  const at = rows.findIndex((r) => (r.region ?? 'Knee') === 'Knee' && r.side === side && spec.match.test(r.movement));
  const second = spec.first === 'passive' ? 'active' : 'passive';
  const row: RomRowV14 = at >= 0 ? { ...rows[at]! } : { region: 'Knee', movement: spec.movement, side, unit: 'deg' };
  // Write the figure the readers use: the preferred one, unless only the other was recorded on the card.
  const key = row[spec.first] === undefined && row[second] !== undefined ? second : spec.first;
  if (value === null) delete row[key];
  else { row[key] = value; delete row.full; }
  const empty = row.active === undefined && row.passive === undefined && !row.full && !row.endFeel && !row.painful && !row.painNote;
  const next = at < 0 ? (empty ? rows : [...rows, row]) : empty ? rows.filter((_, i) => i !== at) : rows.map((r, i) => (i === at ? row : r));
  return dropRow({ ...p, objective: { ...p.objective, rom: next } }, measureId);
}

/** One leg of a range or lag check, in degrees as stored (extension short of straight is negative). Null clears it. */
export function writeLeg(p: AssessmentPayloadV14, place: EntryPlace, measureId: string, side: Side, value: number | null): AssessmentPayloadV14 {
  if (place === 'assessment') return putRom(p, measureId, side, value);
  const row = (p.objective.tests ?? []).find((r) => isRow(r, measureId, false)) ?? blankRow(measureId);
  const key = side === 'R' ? 'right' : 'left';
  const { [key]: _old, ...rest } = row;
  void _old;
  return putRow(p, value === null ? (rest as TestRow) : { ...(rest as TestRow), [key]: { value } });
}

export function writeEffusion(p: AssessmentPayloadV14, place: EntryPlace, grade: SweepTestGrade | null): AssessmentPayloadV14 {
  if (place === 'session') return putRow(p, { ...blankRow('knee.effusion'), ...(grade ? { grade } : {}) });
  const { sweepTest: _old, ...rest } = p.objective.swellingIncision ?? {};
  void _old;
  const next = grade ? { ...rest, sweepTest: grade } : rest;
  const objective = { ...p.objective };
  if (Object.keys(next).length) objective.swellingIncision = next;
  else delete objective.swellingIncision;
  return dropRow({ ...p, objective }, 'knee.effusion');
}

const isSquat = (name: string) => /single.?leg squat/i.test(name);

/** The single-leg squat rating of one leg. A rating already on Functional screening is changed there. */
export function writeSquat(p: AssessmentPayloadV14, side: Side, quality: LandingQuality | null): AssessmentPayloadV14 {
  const screen = p.objective.functionalScreen ?? [];
  const row = (p.objective.tests ?? []).find((r) => isRow(r, 'movement.slsquat', false));
  if (!row && screen.some((f) => isSquat(f.name) && f.side === side && f.value)) {
    const label = quality && quality[0]!.toUpperCase() + quality.slice(1);
    return {
      ...p,
      objective: {
        ...p.objective,
        functionalScreen: screen.map((f) => {
          if (!isSquat(f.name) || f.side !== side) return f;
          const { value: _old, ...rest } = f;
          void _old;
          return label ? { ...rest, value: label } : rest;
        }),
      },
    };
  }
  const base = row ?? blankRow('movement.slsquat');
  const landing = { ...(base.landing ?? {}) };
  if (quality) landing[side] = { ...(landing[side] ?? {}), quality };
  else delete landing[side];
  return putRow(p, { ...base, landing });
}

const SCALE: Record<string, string> = { 'acl.rsi': 'aclrsi', tsk11: 'tsk11' };

/** A score or a count. Questionnaire totals go to Outcome measures (in a session only when the review already has the scale). */
export function writeNumber(p: AssessmentPayloadV14, place: EntryPlace, measureId: string, value: number | null): AssessmentPayloadV14 {
  const scale = SCALE[measureId];
  const outcomes = p.outcomes ?? [];
  const at = outcomes.findIndex((o) => o.id === scale);
  if (scale && (place === 'assessment' || at >= 0)) {
    const { last, note } = outcomes[at] ?? {};
    const keep = { id: scale, ...(last ? { last } : {}), ...(note ? { note } : {}) };
    const entry = value === null ? keep : { ...keep, score: value, entered: 'total' as const };
    const bare = value === null && !last && !note;
    const next = at < 0 ? (bare ? outcomes : [...outcomes, entry]) : bare ? outcomes.filter((_, i) => i !== at) : outcomes.map((o, i) => (i === at ? entry : o));
    const q = { ...p };
    if (next.length) q.outcomes = next;
    else delete q.outcomes;
    return dropRow(q, measureId);
  }
  const row = (p.objective.tests ?? []).find((r) => isRow(r, measureId, false)) ?? blankRow(measureId);
  const { value: _old, ...rest } = row;
  void _old;
  return putRow(p, value === null ? rest : { ...rest, value });
}

// ---------- tests run on a test day ----------

const STRENGTH: Record<string, { muscle: string; match: RegExp }> = {
  'strength.quad': { muscle: 'Quadriceps', match: /^(quadriceps|knee extensors?)\b/i },
  'strength.hamstring': { muscle: 'Hamstrings', match: /^(hamstrings?|knee flexors?)\b/i },
};

const strengthAt = (p: AssessmentPayloadV14, measureId: string, side: Side): number =>
  (p.objective.strength ?? []).findIndex((r) => (r.region ?? 'Knee') === 'Knee' && r.side === side && STRENGTH[measureId]!.match.test(r.muscle));

/** The row a test day continues: this note's own test row, or the Strength card read as one. */
export function testRowOf(p: AssessmentPayloadV14, place: EntryPlace, measureId: string, fatigued: boolean): TestRow {
  const own = (p.objective.tests ?? []).find((r) => isRow(r, measureId, fatigued));
  if (own) return own;
  const blank: TestRow = { ...blankRow(measureId), ...(fatigued ? { fatigued: true } : {}) };
  if (place !== 'assessment' || !STRENGTH[measureId] || fatigued) return blank;
  const rows = p.objective.strength ?? [];
  const leg = (s: Side) => rows[strengthAt(p, measureId, s)];
  const [R, L] = [leg('R'), leg('L')];
  const trials = (r: StrengthRowV14 | undefined) => (r?.trials?.length ? r.trials : r?.peak !== undefined ? [r.peak] : undefined);
  const about = [L, R].find((r) => r && trials(r));
  return {
    ...blank,
    ...(trials(R) ? { right: { trials: trials(R)! } } : {}),
    ...(trials(L) ? { left: { trials: trials(L)! } } : {}),
    ...(about?.unit ? { unit: about.unit } : {}),
    ...(about?.tool ? { tool: about.tool } : {}),
    ...(about?.position ? { position: about.position } : {}),
  };
}

const UNITS = ['N', 'kg', 'lb'] as const;
const TOOLS = ['hhd', '1rm', 'isokinetic', 'none'] as const;

/** Saves a test-day row. Strength in an assessment lands on the Strength card, both legs with the same tool and unit. */
export function writeTestRow(p: AssessmentPayloadV14, place: EntryPlace, row: TestRow): AssessmentPayloadV14 {
  const spec = STRENGTH[row.measureId];
  if (place !== 'assessment' || !spec || row.fatigued) return putRow(p, row);
  let strength = [...(p.objective.strength ?? [])];
  for (const side of ['R', 'L'] as const) {
    const at = strengthAt({ ...p, objective: { ...p.objective, strength } }, row.measureId, side);
    const trials = (side === 'R' ? row.right : row.left)?.trials ?? [];
    const { trials: _t, peak: _p, unit: _u, tool: _tool, ...keep } = strength[at] ?? { region: 'Knee' as const, muscle: spec.muscle, side, gradeHidden: true };
    void [_t, _p, _u, _tool];
    if (!trials.length) {
      if (at < 0) continue;
      strength = keep.grade || keep.painful ? strength.map((r, i) => (i === at ? keep : r)) : strength.filter((_, i) => i !== at);
      continue;
    }
    const tool = TOOLS.find((t) => t === row.tool);
    const next: StrengthRowV14 = {
      ...keep, trials, peak: Math.max(...trials), unit: UNITS.find((u) => u === row.unit) ?? 'N',
      ...(tool ? { tool } : {}), ...(row.position ? { position: row.position } : {}),
    };
    strength = at < 0 ? [...strength, next] : strength.map((r, i) => (i === at ? next : r));
  }
  return dropRow({ ...p, objective: { ...p.objective, strength } }, row.measureId);
}
