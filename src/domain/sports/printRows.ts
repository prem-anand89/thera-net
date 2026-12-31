/**
 * The ACL pathway and the Battery on the ordinary assessment print, in clinical wording. Every figure is read through
 * `readMeasure` / `lsiOf`, so the print agrees with the Battery and the phase report. Pure.
 */
import type { AssessmentPayloadV14 } from '../assessment/payload';
import type { SessionNotePayload } from '../sessionNote';
import { formatDateDMY } from '../fiscalYear';
import { CONFIGS, phaseDef } from './aclTemplate';
import { conditionsKey } from './balance';
import { clearanceLevelLabel, clearanceOutcomeLabel, clearedEarly, clearedWithGoalsOpen } from './clearance';
import { compareValue, lsiOf } from './derive';
import { landingText } from './labels';
import { measureDef } from './measures';
import { hasNumber, readMeasure, type SideReading } from './readMeasure';
import { reinjuryLine } from './reinjury';
import { sideDifference } from './sideDifference';
import { limitLine, limitName, openLimits } from './limits';
import type { Side, TestRow } from './types';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The pathway in short lines, one subject each: the surgery and phase, the return-to-sport decision, its limits, and what was
 * open when it was made. Empty without a pathway.
 */
export function pathwayPrintLines(p: AssessmentPayloadV14): string[] {
  const w = p.pathway;
  if (!w) return [];
  const date = w.surgeryDate ? (w.surgeryDate.length === 10 ? formatDateDMY(w.surgeryDate) : `${w.surgeryDate.slice(5, 7)}/${w.surgeryDate.slice(0, 4)}`) : null;
  const c = w.clearance;
  const open = c ? [clearedWithGoalsOpen(c), clearedEarly(c)].filter(Boolean).join(', ') : '';
  return [
    [`${CONFIGS[w.kind].label}, ${w.side === 'R' ? 'right' : 'left'} knee`, date ? `surgery ${date}` : null, `${w.phase === 0 ? '' : `phase ${w.phase}: `}${phaseDef(w.kind, w.phase).name}`].filter(Boolean).join(' · '),
    reinjuryLine(w),
    c ? `Return to sport: ${[clearanceOutcomeLabel(c.outcome).toLowerCase(), c.level ? clearanceLevelLabel(c.level).toLowerCase() : null].filter(Boolean).join(', ')}` : null,
    c?.limits ? `Limits: ${c.limits}` : null,
    open ? cap(open) : null,
  ].filter((x): x is string => Boolean(x));
}

/** One Battery test as a row of the printed table. */
export interface TestPrintRow {
  measureId: string;
  /** With its conditions: "Unipedal stance (eyes closed)". */
  test: string;
  right?: string;
  left?: string;
  /** A test without sides, or a grade: one value across the two columns. */
  single?: string;
  /** ACL: "88%" of the other leg. With an injured side only: "LSI 80%". Else "R 20% less". */
  difference?: string;
  /** Below the target, or more than 10% apart. */
  wide?: boolean;
  /** ACL only: "90% or more". */
  target?: string;
  /** ACL only: "Meets target", "Below target", or the test's own grade. */
  result?: string;
  poor?: boolean;
  note?: string;
}

function readTest(row: TestRow, involved: Side | null, lsiTarget?: number): { cells: TestPrintRow; line: string } | null {
  const def = measureDef(row.measureId);
  const r = readMeasure({ id: 'print', updatedAt: '', assessmentPayload: { objective: { tests: [row] } } }, row.measureId, { date: row.date ?? '' });
  if (!def || !r) return null;
  const unit = def.unit === 'rating' || def.unit === 'grade' || def.unit === 'pass/fail' ? '' : ` ${r.unit ?? def.unit}`;
  const leg = (s: SideReading | undefined, l: Side) => {
    if (!hasNumber(s)) return null;
    const n = Math.round(compareValue(s, row.measureId) * 10) / 10;
    // Extension is stored as the joint angle: below zero is short of straight, above is hyperextension.
    if (row.measureId === 'knee.ext.rom') return n < 0 ? `${l} lacks ${-n}°` : n > 0 ? `${l} hyperextension ${n}°` : `${l} 0°`;
    return `${l} ${n}${unit}`;
  };
  const pair = (rt: string | null | undefined, lt: string | null | undefined) => [rt ? `R ${rt}` : null, lt ? `L ${lt}` : null].filter(Boolean).join(', ');
  const legs = [leg(r.right, 'R'), leg(r.left, 'L')].filter(Boolean).join(', ');
  const lsi = involved && def.scoring === 'lsi' ? lsiOf(r, involved).lsi : null;
  const landing = pair(landingText(r.right?.landing), landingText(r.left?.landing));
  const parts = [
    legs || (r.value !== undefined ? `${r.value}${unit}` : null),
    r.grade ?? null,
    row.preInjury !== undefined ? `before injury ${row.preInjury}${unit}` : null,
    r.grades ? pair(r.grades.right, r.grades.left) : null,
    lsi !== null ? `LSI ${lsi}%` : null,
    landing ? `${row.measureId === 'movement.slsquat' ? 'control' : 'landing'} ${landing}` : null,
    r.pain !== undefined ? `pain ${r.pain}/10` : null,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  const about = [conditionsKey(row.conditions) ?? null, r.fatigued ? 'fatigued' : null, row.source === 'external' ? `external${row.date ? `, ${formatDateDMY(row.date)}` : ''}` : null].filter(Boolean);
  const test = `${cap(def.name)}${about.length ? ` (${about.join('; ')})` : ''}`;
  const plain = (s: string | null, l: Side) => (s ? s.slice(l.length + 1) : undefined);
  const right = plain(leg(r.right, 'R'), 'R') ?? r.grades?.right;
  const left = plain(leg(r.left, 'L'), 'L') ?? r.grades?.left;
  const judged = lsiTarget !== undefined;
  const single = legs ? null : [r.value !== undefined ? `${r.value}${unit}` : null, judged && r.value !== undefined ? null : r.grade ?? null].filter(Boolean).join(', ');
  const below = lsi !== null && lsi < (lsiTarget ?? 90);
  const diff = lsi === null ? sideDifference(r) : null;
  const note = [
    row.preInjury !== undefined ? `before injury ${row.preInjury}${unit}` : null,
    landing ? `${row.measureId === 'movement.slsquat' ? 'control' : 'landing'} ${landing}` : null,
    r.pain !== undefined ? `pain ${r.pain}/10` : null,
  ].filter(Boolean).join('; ');
  return {
    line: `${test}: ${parts.join('; ')}`,
    cells: {
      measureId: row.measureId, test,
      ...(right ? { right } : {}), ...(left ? { left } : {}), ...(single ? { single } : {}),
      ...(lsi !== null && judged ? { difference: `${lsi}%`, wide: below, target: `${lsiTarget}% or more`, result: below ? 'Below target' : 'Meets target', poor: below }
        : judged && !legs && r.value !== undefined && r.grade ? { result: r.grade, poor: /^fail/i.test(r.grade) } : {}),
      ...(judged ? {} : lsi !== null ? { difference: `LSI ${lsi}%`, wide: below } : diff ? { difference: diff.text, wide: diff.wide } : {}),
      ...(note ? { note } : {}),
    },
  };
}

/** One Battery row as a line: "Single hop for distance: R 120 cm, L 150 cm; LSI 80%; landing R fair, L good". */
const testLine = (row: TestRow, involved: Side | null): string | null => readTest(row, involved)?.line ?? null;

function injuredSide(p: AssessmentPayloadV14): Side | null {
  const cc = p.chiefComplaint.side;
  return p.pathway?.side ?? (cc === 'Right' ? 'R' : cc === 'Left' ? 'L' : (p.objective.testsInvolvedSide ?? null));
}

/** Every Battery test with a result, as rows of the printed table. */
export function batteryPrintRows(p: AssessmentPayloadV14): TestPrintRow[] {
  return (p.objective.tests ?? []).map((t) => readTest(t, injuredSide(p), p.pathway ? (p.pathway.lsiTarget ?? 90) : undefined)?.cells ?? null).filter((x): x is TestPrintRow => x !== null);
}

/** Every Battery test with a result, one line each. */
export function batteryPrintLines(p: AssessmentPayloadV14): string[] {
  const involved = injuredSide(p);
  return (p.objective.tests ?? []).map((t) => testLine(t, involved)).filter((x): x is string => x !== null);
}

const GROUPS: { title: string; domains: string[] }[] = [
  { title: 'Range and knee', domains: ['mobility', 'knee_exam'] },
  { title: 'Strength', domains: ['strength'] },
  { title: 'Strength endurance', domains: ['endurance'] },
  { title: 'Hop tests', domains: ['power'] },
  { title: 'Balance and control', domains: ['balance', 'movement'] },
  { title: 'Speed and fitness', domains: ['speed', 'fitness'] },
  { title: 'Questionnaires', domains: ['readiness'] },
];
/** Tests under their kind, in the order a therapist examines; a kind not listed prints last, never dropped. */
export function groupTests<T extends { measureId: string }>(rows: readonly T[]): { title: string; rows: T[] }[] {
  const domain = (r: T) => measureDef(r.measureId)?.domain ?? '';
  const known = new Set(GROUPS.flatMap((g) => g.domains));
  return [
    ...GROUPS.map((g) => ({ title: g.title, rows: rows.filter((r) => g.domains.includes(domain(r))) })),
    { title: 'Other tests', rows: rows.filter((r) => !known.has(domain(r))) },
  ].filter((g) => g.rows.length);
}

/** What a session note adds to the session log: its tests, and a change of phase or a decision made at that visit. */
export function sessionSportsLines(s: Pick<SessionNotePayload, 'tests' | 'testsInvolvedSide' | 'pathway'>, side: Side | null, onDate?: string): string[] {
  const tests = (s.tests ?? []).map((t) => testLine(t, s.pathway?.side ?? s.testsInvolvedSide ?? side)).filter((x): x is string => x !== null);
  // A session holds the pathway only when that visit changed it.
  const w = s.pathway;
  const c = w?.confirmations?.at(-1);
  const now = w ? `${w.phase === 0 ? '' : `phase ${w.phase}: `}${phaseDef(w.kind, w.phase).name}` : '';
  const change = !w ? null
    : w.clearance && c?.kind === 'clearance' ? `Return to sport: ${clearanceOutcomeLabel(w.clearance.outcome).toLowerCase()}${w.clearance.level ? `, ${clearanceLevelLabel(w.clearance.level).toLowerCase()}` : ''}${w.clearance.limits ? `, limits: ${w.clearance.limits}` : ''}`
    : `Rehabilitation pathway: ${now}`;
  // Seen on the visits that changed the pathway: what the patient was told to keep to that day.
  const limits = openLimits(w).map((l) => limitLine(l, onDate));
  const lifted = (w?.limits ?? []).filter((l) => l.liftedOn && l.liftedOn === onDate).map(limitName);
  return [...(tests.length ? [`Tests: ${tests.join('; ')}`] : []), ...(change ? [change] : []), ...(limits.length ? [`Limits: ${limits.join('; ')}`] : []), ...(lifted.length ? [`Limits lifted: ${lifted.join('; ')}`] : [])];
}
