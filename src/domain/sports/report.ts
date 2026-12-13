/**
 * The phase report (sports spec 6.10): what a completed ACL note says, as a page for the athlete (plain words) or a
 * clinical one (the surgeon, the referrer and the file). Built from completed notes only. Pure: nothing is stored, so
 * the report always agrees with the notes; the page prints it.
 * Not in this version: the small trend charts and the domain board (the trend sheet has the charts on screen).
 */
import type { AssessmentPayloadV14 } from '../assessment/payload';
import { outcomeLine } from '../assessment/outcomes';
import { clearanceLevelLabel, clearanceOutcomeLabel } from './clearance';
import { baselineFrom, lsiOf, lsiVsBaseline } from './derive';
import { latestReading, readingsOf, type EpisodeNote } from './episode';
import { buildPathwayStatus } from './pathwayStatus';
import { aclRsiBand, phaseDef } from './aclTemplate';
import { MEASURES } from './measures';
import { pathwayReminders } from './reminders';
import { MILESTONE_LABELS } from './timeline';
import { weeksSinceSurgery } from './time';
import { formatDateDMY } from '../fiscalYear';
import type { ClearanceRecord, PhaseNumber, PathwayMilestone } from './types';
import type { PathwayRecord } from './pathway';

export type ReportAudience = 'athlete' | 'clinical';

export interface ReportGate { label: string; status: 'met' | 'not_met' | 'not_tested'; value?: string }

export interface ReportTestRow {
  measureId: string;
  name: string;
  unit: string;
  /** 'bilateral' rows carry both legs; 'single' rows one value or grade. */
  sides: 'bilateral' | 'single';
  involved?: number;
  uninvolved?: number;
  involvedPeak?: number;
  uninvolvedPeak?: number;
  /** Single-value measures. */
  value?: number;
  grade?: string;
  /** Involved as a percent of the other leg. */
  lsi: number | null;
  /** Involved as a percent of the healthy baseline. */
  vsBaseline: number | null;
  fatigued: boolean;
  date: string;
}

export interface ReportQuestionnaire { name: string; score: number; unit: string; band?: string; last?: number; change?: number }

export interface PhaseReport {
  audience: ReportAudience;
  title: string;
  /** The phase the report is about (the one just completed when a move was confirmed on this note). */
  phase: PhaseNumber;
  phaseName: string;
  /** Set when the note moved the athlete on. */
  movedTo?: PhaseNumber;
  header: { side: 'Right' | 'Left'; surgeryDate?: string; surgeryApproximate: boolean; weeks: number | null; graft?: string; kindLabel: string; noteDate: string };
  gates: ReportGate[];
  tests: ReportTestRow[];
  questionnaires: ReportQuestionnaire[];
  limits: string | null;
  clearance?: ClearanceRecord;
  milestones: PathwayMilestone[];
  /** What happens next, in words. */
  next: string[];
}

const GRAFT_LABEL: Record<string, string> = { bptb: 'Patellar tendon', hamstring: 'Hamstring', quad_tendon: 'Quad tendon', allograft: 'Allograft' };
const KIND_LABEL: Record<PathwayRecord['kind'], string> = { aclr: 'ACL reconstruction', revision: 'Revision ACL reconstruction', nonop: 'Non-operative ACL' };
const SCORES: { id: string; name: string }[] = [
  { id: 'acl.rsi', name: 'ACL-RSI' }, { id: 'tsk11', name: 'TSK-11' }, { id: 'koos', name: 'KOOS' }, { id: 'ikdc', name: 'IKDC' },
];

/** The episode as it stood when the note was completed: that note and everything before it. */
export function episodeUpTo(episode: readonly EpisodeNote[], noteId: string): EpisodeNote[] {
  const i = episode.findIndex((e) => e.note.id === noteId);
  return i < 0 ? [...episode] : episode.slice(0, i + 1);
}

function questionnaireRows(episode: readonly EpisodeNote[], monthsSince: number | null): ReportQuestionnaire[] {
  const out: ReportQuestionnaire[] = [];
  for (const q of SCORES) {
    const all = readingsOf(episode, q.id).filter((r) => typeof r.value === 'number');
    const r = all.at(-1);
    if (!r || typeof r.value !== 'number') continue;
    const line = outcomeLine({ id: q.id === 'acl.rsi' ? 'aclrsi' : q.id, score: r.value, entered: 'total' });
    const prev = all.at(-2)?.value;
    let band = line?.tail || undefined;
    if (q.id === 'acl.rsi' && monthsSince !== null && aclRsiBand(r.value, monthsSince).behindOnConfidence) band = `${band ?? ''}${band ? ' · ' : ''}behind on confidence for this stage`;
    out.push({
      name: q.name, score: r.value, unit: '', ...(band ? { band } : {}),
      ...(typeof prev === 'number' ? { last: prev, change: Math.round((r.value - prev) * 10) / 10 } : {}),
    });
  }
  return out;
}

function testRows(episode: readonly EpisodeNote[], involved: 'R' | 'L', p: PathwayRecord): ReportTestRow[] {
  const rows: ReportTestRow[] = [];
  const questionnaireIds = new Set(SCORES.map((s) => s.id));
  for (const def of MEASURES) {
    if (questionnaireIds.has(def.id)) continue;
    for (const fatigued of [false, true]) {
      const r = latestReading(episode, def.id, undefined, fatigued);
      if (!r) continue;
      const inv = involved === 'R' ? r.right : r.left;
      const oth = involved === 'R' ? r.left : r.right;
      const base = baselineFrom(readingsOf(episode, def.id), involved, p.surgeryDate, p.injuryDate ?? null);
      const row: ReportTestRow = {
        measureId: def.id, name: def.name, unit: def.unit, sides: def.sides === 'bilateral' && (inv || oth) ? 'bilateral' : 'single',
        lsi: inv && oth ? lsiOf(r, involved).lsi : null,
        vsBaseline: inv ? lsiVsBaseline(r, involved, base) : null,
        fatigued, date: r.date,
      };
      if (row.sides === 'bilateral') {
        if (inv) { row.involved = inv.value; row.involvedPeak = inv.peak; }
        if (oth) { row.uninvolved = oth.value; row.uninvolvedPeak = oth.peak; }
        if (r.grades) row.grade = [r.grades.right, r.grades.left].filter(Boolean).join(' / ');
      } else {
        if (typeof r.value === 'number') row.value = r.value;
        if (r.grade) row.grade = r.grade;
        if (row.value === undefined && !row.grade) continue;
      }
      rows.push(row);
    }
  }
  return rows;
}

/**
 * Builds the report for one completed note. `payload` is that note's payload, `episode` the completed notes up to and
 * including it (`episodeUpTo`), `noteDate` its clinic date.
 */
export function buildPhaseReport(i: {
  payload: AssessmentPayloadV14;
  episode: readonly EpisodeNote[];
  noteId: string;
  noteDate: string;
  audience: ReportAudience;
}): PhaseReport | null {
  const p = i.payload.pathway;
  if (!p) return null;
  const involved = p.side;
  const prior = i.episode.filter((e) => e.note.id !== i.noteId);
  const status = buildPathwayStatus({ payload: i.payload, episode: prior, onDate: i.noteDate });
  const check = i.payload.phaseCheck;
  const moved = check && p.phase !== check.phase;
  const phase = moved ? check!.phase : p.phase;
  const snap = moved ? [...(p.confirmations ?? [])].reverse().find((c) => c.kind === 'phase_change' || c.kind === 'clearance') : undefined;
  const gates: ReportGate[] = snap
    ? snap.gates.map((g) => ({ label: g.label, status: g.status, ...(g.value ? { value: g.value } : {}) }))
    : (status.gates?.results ?? []).filter((r) => r.role !== 'hurdle' || r.status !== 'met').map((r) => ({
        label: r.label, status: r.status, ...(r.valueText ?? (r.value !== undefined ? String(r.value) : undefined) ? { value: r.valueText ?? String(r.value) } : {}),
      }));
  const weeks = weeksSinceSurgery(p.surgeryDate, i.noteDate);
  const months = weeks ? Math.round((weeks.weeks * 7 / 30.44) * 10) / 10 : null;
  const def = phaseDef(p.kind, phase);
  const limits = i.payload.treatment?.loadManagement?.restrictions?.trim() || p.clearance?.limits || null;

  const next: string[] = [];
  if (p.clearance?.outcome === 'not_yet' && p.clearance.note) next.push(p.clearance.note);
  const open = gates.filter((g) => g.status !== 'met');
  if (!moved && open.length) next.push(`Still to meet: ${open.map((g) => g.label).join('; ')}`);
  if (moved) next.push(`Moved on to phase ${p.phase}: ${phaseDef(p.kind, p.phase).name}`);
  if (p.status === 'active') {
    const due = pathwayReminders({ pathway: p, episode: i.episode, today: i.noteDate }).find((r) => r.kind === 'phase_check');
    if (due) next.push(`Next phase check around ${formatDateDMY(due.dueOn)}`);
  }

  return {
    audience: i.audience,
    title: `Phase ${phase} report${p.clearance && p.status === 'cleared' ? ' and return-to-sport decision' : ''}`,
    phase,
    phaseName: def.name,
    ...(moved ? { movedTo: p.phase } : {}),
    header: {
      side: involved === 'R' ? 'Right' : 'Left',
      ...(p.surgeryDate ? { surgeryDate: p.surgeryDate } : {}),
      surgeryApproximate: Boolean(weeks?.approximate),
      weeks: weeks ? weeks.weeks : null,
      ...(p.graft ? { graft: GRAFT_LABEL[p.graft] ?? p.graft } : {}),
      kindLabel: KIND_LABEL[p.kind],
      noteDate: i.noteDate,
    },
    gates,
    tests: testRows(i.episode, involved, p),
    questionnaires: questionnaireRows(i.episode, months),
    limits,
    ...(p.clearance ? { clearance: p.clearance } : {}),
    milestones: [...(p.milestones ?? [])].sort((a, b) => a.date.localeCompare(b.date)),
    next,
  };
}

/** One test as a plain sentence for the athlete. */
export function plainTestLine(r: ReportTestRow): string {
  const label = r.fatigued ? `${r.name} (when tired)` : r.name;
  if (r.lsi !== null) return `${label}: your operated leg is at ${r.lsi}% of the other leg`;
  if (r.sides === 'bilateral' && r.involved !== undefined) return `${label}: ${r.involved} ${r.unit} on the operated leg`;
  if (r.grade) return `${label}: ${r.grade}`;
  if (r.value !== undefined) return `${label}: ${r.value} ${r.unit}`;
  return label;
}

export { clearanceLevelLabel, clearanceOutcomeLabel, MILESTONE_LABELS };
