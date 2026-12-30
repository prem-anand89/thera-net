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
import { measureDef } from './measures';
import { hasNumber, readMeasure, type SideReading } from './readMeasure';
import { reinjuryLine } from './reinjury';
import { limitLine, limitName, openLimits } from './limits';
import type { Side, TestRow } from './types';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Primary ACL reconstruction, right knee · surgery 12/05/26 · phase 3: Running and landing"; null without a pathway. */
export function pathwayPrintText(p: AssessmentPayloadV14): string | null {
  const w = p.pathway;
  if (!w) return null;
  const date = w.surgeryDate ? (w.surgeryDate.length === 10 ? formatDateDMY(w.surgeryDate) : `${w.surgeryDate.slice(5, 7)}/${w.surgeryDate.slice(0, 4)}`) : null;
  const c = w.clearance;
  return [
    `${CONFIGS[w.kind].label}, ${w.side === 'R' ? 'right' : 'left'} knee`,
    date ? `surgery ${date}` : null,
    `${w.phase === 0 ? '' : `phase ${w.phase}: `}${phaseDef(w.kind, w.phase).name}`,
    reinjuryLine(w),
    c ? `return to sport: ${[clearanceOutcomeLabel(c.outcome).toLowerCase(), c.level ? clearanceLevelLabel(c.level).toLowerCase() : null, c.limits ? `limits: ${c.limits}` : null, clearedWithGoalsOpen(c), clearedEarly(c)].filter(Boolean).join(', ')}` : null,
  ].filter(Boolean).join(' · ');
}

/** One Battery row as a line: "Single hop for distance: R 120 cm, L 150 cm; LSI 80%; landing R fair, L good". */
function testLine(row: TestRow, involved: Side | null): string | null {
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
  const landing = pair(r.right?.landing?.quality, r.left?.landing?.quality);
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
  return `${cap(def.name)}${about.length ? ` (${about.join('; ')})` : ''}: ${parts.join('; ')}`;
}

/** Every Battery test with a result, one line each. */
export function batteryPrintLines(p: AssessmentPayloadV14): string[] {
  const cc = p.chiefComplaint.side;
  const involved: Side | null = p.pathway?.side ?? (cc === 'Right' ? 'R' : cc === 'Left' ? 'L' : (p.objective.testsInvolvedSide ?? null));
  return (p.objective.tests ?? []).map((t) => testLine(t, involved)).filter((x): x is string => x !== null);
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
