/**
 * The phase report (sports spec 6.10): what a completed ACL note says, as one clinical page (the athlete, the surgeon, the
 * referrer and the file all read the same report; the physiotherapist walks the athlete through it). Built from completed notes only. Pure: nothing is stored, so
 * the report always agrees with the notes; the page prints it.
 * Not in this version: the small trend charts and the domain board (the trend sheet has the charts on screen).
 */
import type { AssessmentPayloadV14 } from '../assessment/payload';
import { getOutcomeScale, outcomeLine } from '../assessment/outcomes';
import { clearanceLevelLabel, clearanceOutcomeLabel } from './clearance';
import { baselineFrom, compareValue, lsiOf, lsiVsBaseline } from './derive';
import { readingsOf, type EpisodeNote } from './episode';
import { fatigueLabel, landingText, qualityLabel } from './labels';
import { phaseBattery } from './batteryPlan';
import { phasesSeen } from './join';
import { heldElsewhere } from './overrides';
import { buildPathwayStatus } from './pathwayStatus';
import { aclRsiBand, BASE_PHASES, phaseDef } from './aclTemplate';
import { lsiBasisOf, MEASURES } from './measures';
import { limitLine, openLimits } from './limits';
import { reinjuryLine } from './reinjury';
import { pathwayReminders } from './reminders';
import { MILESTONE_LABELS } from './timeline';
import { weeksSinceSurgery } from './time';
import type { ClearanceRecord, PhaseNumber, PathwayMilestone } from './types';
import type { PathwayRecord } from './pathway';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-01-12" -> "12 Jan 2026". Reports leave the app (a surgeon reads them), so the month is a word: 12/01/26 can be read two ways. */
export function reportDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  // A month-only date (an approximate surgery or injury date) prints as "Jan 2026".
  return d ? `${Number(d)} ${MONTHS[Number(m) - 1] ?? m} ${y}` : `${MONTHS[Number(m) - 1] ?? m} ${y}`;
}

export interface ReportGate {
  label: string; status: 'met' | 'not_met' | 'not_tested'; value?: string;
}

export interface ReportTestRow {
  measureId: string;
  name: string;
  unit: string;
  /** 'bilateral' rows carry both legs; 'single' rows one value or grade. */
  sides: 'bilateral' | 'single';
  involved?: number;
  uninvolved?: number;
  /** Single-value measures. */
  value?: number;
  grade?: string;
  /** The number each leg is compared on: the best trial for strength, the mean of the trials otherwise (`basis`). */
  basis?: 'peak' | 'mean';
  /** Tool and position, e.g. "hhd, seated 90". */
  method?: string;
  /** The tool that tired the athlete, for a fatigued row. */
  protocol?: string;
  /** Involved as a percent of the other leg. */
  lsi: number | null;
  /** The symmetry at the reading before this one (same fatigue state). */
  previousLsi?: number | null;
  /** The last four symmetry readings (same fatigue state), oldest first, ending with this one. */
  trend: number[];
  /** Involved as a percent of the healthy baseline. */
  vsBaseline: number | null;
  /** A rating with no number (single-leg squat): the words, injured side then other. */
  ratings?: [string, string];
  /** "operated fair (knee collapse), other good"; left out when nothing was recorded. */
  landing?: string;
  fatigued: boolean;
  date: string;
}

export interface ReportQuestionnaire { name: string; /** How the score is read, e.g. the band limits. */ reference?: string; score: number; max: number; band?: string; last?: number; change?: number }

export interface PhaseReport {
  /** One line at the top: where the athlete is in the pathway and what is decided. */
  summaryLine: string;
  /** The physiotherapist's own impression, from the note's Impression section. */
  impression?: { workingDiagnosis?: string; prognosis?: string; irritability?: string; reasoning?: string };
  title: string;
  /** The phase the report is about (the one just completed when a move was confirmed on this note). */
  phase: PhaseNumber;
  phaseName: string;
  /** Set when the note moved the athlete on. */
  movedTo?: PhaseNumber;
  header: {
    side: 'Right' | 'Left';
    /** No surgery on this pathway: the side is "injured", never "operated". */
    nonOperative?: boolean;
    /** R or L: the operated (or injured) side, for the column headings. */
    sideCode: 'R' | 'L'; surgeryDate?: string; surgeryApproximate: boolean; weeks: number | null; months: number | null; graft?: string; kindLabel: string;
    noteDate: string; surgeon?: string; injuryDate?: string; mechanism?: string; lsiTarget: number;
    /** The rehab phases 1 to 5 with where the athlete is. */
    steps: { phase: PhaseNumber; name: string; /** `unseen`: before the phase the athlete started at here. */ state: 'done' | 'unseen' | 'current' | 'upcoming' }[];
  };
  gates: ReportGate[];
  /** The tests behind this phase's criteria, and anything else tested around this visit. */
  tests: ReportTestRow[];
  /** Older tests, one short line each: "Knee flexion range: 148 / 150 deg, 20 Jul 2026". */
  earlier: string[];
  questionnaires: ReportQuestionnaire[];
  limits: string | null;
  /** "Re-injury on 3 Dec 2026, previously cleared 1 Oct 2026", until the athlete is cleared again. */
  reinjury?: string;
  clearance?: ClearanceRecord;
  milestones: (PathwayMilestone & { week: number | null })[];
  /** What happens next, in words. */
  next: string[];
}

const GRAFT_LABEL: Record<string, string> = { bptb: 'Patellar tendon', hamstring: 'Hamstring', quad_tendon: 'Quad tendon', allograft: 'Allograft' };
const KIND_LABEL: Record<PathwayRecord['kind'], string> = { aclr: 'ACL reconstruction', revision: 'Revision ACL reconstruction', nonop: 'Non-operative ACL' };
const SCORES: { id: string; name: string; reference?: string }[] = [
  { id: 'acl.rsi', name: 'ACL-RSI', reference: 'low below 56 · moderate 56–75 · good above 75' }, { id: 'tsk11', name: 'TSK-11', reference: 'high fear of movement above 18' }, { id: 'koos', name: 'KOOS' }, { id: 'ikdc', name: 'IKDC' },
];

/** The episode as it stood when the note was completed: that note and everything before it. */
export function episodeUpTo(episode: readonly EpisodeNote[], noteId: string): EpisodeNote[] {
  const i = episode.findIndex((e) => e.note.id === noteId);
  return i < 0 ? [...episode] : episode.slice(0, i + 1);
}

export function questionnaireRows(episode: readonly EpisodeNote[], monthsSince: number | null): ReportQuestionnaire[] {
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
      name: q.name, ...(q.reference ? { reference: q.reference } : {}), score: r.value, max: getOutcomeScale(q.id === 'acl.rsi' ? 'aclrsi' : q.id)?.max ?? 100, ...(band ? { band } : {}),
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
      const all = readingsOf(episode, def.id).filter((x) => !!x.fatigued === fatigued);
      const r = all.at(-1);
      if (!r) continue;
      const prev = all.at(-2);
      const inv = involved === 'R' ? r.right : r.left;
      const oth = involved === 'R' ? r.left : r.right;
      const base = baselineFrom(readingsOf(episode, def.id), involved, p.surgeryDate, p.injuryDate ?? null);
      const method = [r.tool, r.position].filter(Boolean).join(', ');
      const row: ReportTestRow = {
        measureId: def.id, name: def.name, unit: def.unit, sides: def.sides === 'bilateral' && (inv || oth) ? 'bilateral' : 'single',
        lsi: inv && oth ? lsiOf(r, involved).lsi : null,
        ...(prev && prev.right && prev.left ? { previousLsi: lsiOf(prev, involved).lsi } : {}),
        vsBaseline: inv ? lsiVsBaseline(r, involved, base) : null,
        trend: all.filter((x) => x.right && x.left).map((x) => lsiOf(x, involved).lsi).filter((n): n is number => typeof n === 'number').slice(-4),
        fatigued, date: r.date,
        ...(method ? { method } : {}),
        ...(fatigued && r.fatigueProtocol ? { protocol: fatigueLabel(r.fatigueProtocol) } : {}),
      };
      if (row.sides === 'bilateral') {
        row.basis = lsiBasisOf(def.id);
        if (inv) row.involved = compareValue(inv, def.id);
        if (oth) row.uninvolved = compareValue(oth, def.id);
        const rated = [inv, oth].map((s) => (s && !s.trials.length && s.landing?.quality ? qualityLabel(s.landing.quality) : null));
        if (rated.some(Boolean)) row.ratings = [rated[0] ?? '—', rated[1] ?? '—'];
        const [a, b] = [landingText(inv?.landing), landingText(oth?.landing)];
        const word = p.kind === 'nonop' ? 'injured' : 'operated';
        if ((a || b) && !(row.ratings && !inv?.landing?.faults?.length && !oth?.landing?.faults?.length)) {
          row.landing = a === b ? `${a} on both` : [a ? `${word} ${a}` : null, b ? `other ${b}` : null].filter(Boolean).join(', ');
        }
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

/** Testing is often spread over two visits: tests from the last four weeks belong to this one. */
const SAME_ROUND_DAYS = 28;
const n1 = (n: number) => String(Math.round(n * 10) / 10);

/** A row in a few words, for the line of older tests. */
export function testInWords(r: ReportTestRow): string {
  const v = r.ratings ? r.ratings.join(' / ')
    : r.sides === 'bilateral' ? (r.involved === undefined && r.uninvolved === undefined ? r.grade ?? '' : `${[r.involved, r.uninvolved].map((n) => (n === undefined ? '—' : n1(n))).join(' / ')} ${r.unit}`)
    : [r.value !== undefined && r.unit !== 'grade' ? `${n1(r.value)} ${r.unit}` : null, r.grade ?? null].filter(Boolean).join(', ');
  return `${r.name}${r.fatigued ? ' (fatigued)' : ''}: ${v}, ${reportDate(r.date)}`;
}

/** The tests this report rests on, and the older ones it only mentions. */
export function splitTests(rows: ReportTestRow[], asked: ReadonlySet<string>, noteDate: string): { tests: ReportTestRow[]; earlier: string[] } {
  const from = new Date(Date.parse(`${noteDate}T00:00:00Z`) - SAME_ROUND_DAYS * 86_400_000).toISOString().slice(0, 10);
  const now = rows.filter((r) => r.date >= from || asked.has(r.measureId));
  return now.length ? { tests: now, earlier: rows.filter((r) => !now.includes(r)).map(testInWords) } : { tests: rows, earlier: [] };
}

/** "9 of 11 criteria met, 2 not tested", for the note's own print. */
export function criteriaLine(r: Pick<PhaseReport, 'gates' | 'phase' | 'phaseName'>): string | undefined {
  if (!r.gates.length) return undefined;
  const met = r.gates.filter((g) => g.status === 'met').length;
  const untested = r.gates.filter((g) => g.status === 'not_tested').length;
  return `Criteria for phase ${r.phase}, ${r.phaseName.toLowerCase()}: ${met} of ${r.gates.length} met${untested ? `, ${untested} not tested` : ''}.`;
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
}): PhaseReport | null {
  const p = i.payload.pathway;
  if (!p) return null;
  const involved = p.side;
  const prior = i.episode.filter((e) => e.note.id !== i.noteId);
  const status = buildPathwayStatus({ payload: i.payload, episode: prior, onDate: i.noteDate });
  // Only a move forward made in this note completes a phase; a step back or a re-injury reports the phase the athlete is
  // in now. Notes from before 2026-12-23 say it with their phase check; since then the confirmation itself does.
  const check = i.payload.phaseCheck;
  const forward = [...(p.confirmations ?? [])].reverse().find((c) => (c.kind === 'phase_change' || c.kind === 'clearance') && c.toPhase === p.phase);
  const snap = forward && (check ? p.phase > check.phase : !heldElsewhere(forward.at, prior.map((e) => e.note))) ? forward : undefined;
  const moved = Boolean(snap);
  const phase = snap ? snap.phase : p.phase;
  // Every goal of the phase, counted as the condition card counts them (the earlier must-pass ones included).
  const gates: ReportGate[] = snap
    ? snap.gates.map((g) => ({
        label: g.label, status: g.status, ...(g.value ? { value: g.value } : {}),
      }))
    : (status.gates?.results ?? []).map((r) => ({
        label: r.label, status: r.status, ...(r.valueText ?? (r.value !== undefined ? String(r.value) : undefined) ? { value: r.valueText ?? String(r.value) } : {}),
      }));
  const weeks = weeksSinceSurgery(p.surgeryDate, i.noteDate);
  const months = weeks ? Math.round((weeks.weeks * 7 / 30.44) * 10) / 10 : null;
  const def = phaseDef(p.kind, phase);
  const open = openLimits(p).map((l) => limitLine(l, i.noteDate, reportDate));
  const limits = [...open, i.payload.treatment?.loadManagement?.restrictions?.trim() || (open.length ? '' : p.clearance?.limits)].filter(Boolean).join('; ') || null;

  const again = reinjuryLine(p, reportDate);
  const seen = phasesSeen(p, prior.flatMap((e) => (e.note.assessmentPayload as { pathway?: PathwayRecord } | null | undefined)?.pathway ?? []));

  const next: string[] = [];
  if (p.clearance?.outcome === 'not_yet' && p.clearance.note) next.push(p.clearance.note);
  if (p.clearance?.reviewOn) next.push(p.clearance.outcome === 'not_yet' ? `Test again on ${reportDate(p.clearance.reviewOn)}` : `Review the limits on ${reportDate(p.clearance.reviewOn)}`);
  const unmet = gates.filter((g) => g.status !== 'met');
  if (!moved && unmet.length) next.push(`Still to meet: ${unmet.map((g) => g.label).join('; ')}`);
  if (moved) next.push(`Moved on to phase ${p.phase}: ${phaseDef(p.kind, p.phase).name}`);
  if (p.status === 'active') {
    const due = pathwayReminders({ pathway: p, episode: i.episode, today: i.noteDate }).find((r) => r.kind === 'phase_check');
    // The date picked with "not yet" is already printed above.
    if (due && due.dueOn !== p.clearance?.reviewOn) next.push(`Testing due around ${reportDate(due.dueOn)}`);
  }

  const metCount = gates.filter((g) => g.status === 'met').length;
  const untested = gates.filter((g) => g.status === 'not_tested').length;
  const summaryLine = [
    `Phase ${phase} of ${BASE_PHASES.filter((b) => b.phase >= 1).length}${moved ? ' completed' : ''}`,
    gates.length ? `${metCount} of ${gates.length} criteria met${untested ? ` (${untested} not tested)` : ''}` : null,
    `Return to sport: ${p.clearance ? clearanceOutcomeLabel(p.clearance.outcome).toLowerCase() : 'not yet decided'}`,
  ].filter(Boolean).join(' · ');
  const imp = i.payload.impression;
  const impression = imp && (imp.workingDiagnosis || imp.prognosis || imp.irritability || imp.reasoning?.trim())
    ? { ...(imp.workingDiagnosis ? { workingDiagnosis: imp.workingDiagnosis } : {}), ...(imp.prognosis ? { prognosis: imp.prognosis } : {}), ...(imp.irritability ? { irritability: imp.irritability } : {}), ...(imp.reasoning?.trim() ? { reasoning: imp.reasoning.trim().slice(0, 600) } : {}) }
    : undefined;
  const injuryDate = p.injuryDate ?? i.payload.chiefComplaint.injuryDate;
  const mechanism = i.payload.chiefComplaint.mechanism?.trim();

  return {
    summaryLine,
    ...(impression ? { impression } : {}),
    title: `Phase ${phase} report${p.clearance && p.status === 'cleared' ? ' and return-to-sport decision' : ''}`,
    phase,
    phaseName: def.name,
    ...(moved ? { movedTo: p.phase } : {}),
    header: {
      side: involved === 'R' ? 'Right' : 'Left',
      sideCode: involved,
      ...(p.kind === 'nonop' ? { nonOperative: true } : {}),
      ...(p.surgeryDate ? { surgeryDate: p.surgeryDate } : {}),
      surgeryApproximate: Boolean(weeks?.approximate),
      weeks: weeks ? weeks.weeks : null,
      months: weeks ? weeks.months : null,
      ...(p.graft ? { graft: GRAFT_LABEL[p.graft] ?? p.graft } : {}),
      kindLabel: KIND_LABEL[p.kind],
      noteDate: i.noteDate,
      ...(p.surgeon ? { surgeon: p.surgeon } : {}),
      ...(injuryDate ? { injuryDate } : {}),
      ...(mechanism ? { mechanism } : {}),
      lsiTarget: p.lsiTarget ?? 90,
      steps: BASE_PHASES.filter((b) => b.phase >= 1).map((b) => ({ phase: b.phase, name: b.name, state: (b.phase < p.phase ? (seen.has(b.phase) ? 'done' : 'unseen') : b.phase === p.phase ? 'current' : 'upcoming') as 'done' | 'unseen' | 'current' | 'upcoming' })),
    },
    gates,
    ...splitTests(testRows(i.episode, involved, p), new Set(phaseBattery(p.kind, phase).filter((b) => b.required).map((b) => b.measureId)), i.noteDate),
    questionnaires: questionnaireRows(i.episode, months),
    limits,
    ...(again ? { reinjury: again } : {}),
    ...(p.clearance ? { clearance: p.clearance } : {}),
    milestones: [...(p.milestones ?? [])].sort((a, b) => a.date.localeCompare(b.date)).map((m) => ({ ...m, week: weeksSinceSurgery(p.surgeryDate, m.date)?.weeks ?? null })),
    next,
  };
}

export { clearanceLevelLabel, clearanceOutcomeLabel, MILESTONE_LABELS };
