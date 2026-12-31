/**
 * The printed Assessment, as data (P5, owner-approved design 2026-11-25: `Clinical-Note/mockups/assessment-print.html`).
 *
 * The one place that decides what prints, in what order, with which label and which flag. Print components only lay
 * this out; they never compute clinical text, a difference or a flag. Phrases come from the same sentence writers the
 * editor folds into (`sentences/*` parts), so the printed rows and the folded sentences cannot drift apart.
 *
 * A therapist's edited wording (`narrativeOverrides`) wins: the section prints that text as its lead and drops the
 * generated rows it replaces.
 */
import { activitiesOf, emptyPayloadV14 } from './catalogs';
import { homeExercises } from './homeExercises';
import { outcomeLine } from './outcomes';
import { jointMobilityText, mobilityTone, type FindingTone } from './jointMobilityScale';
import { neuroTone, isBeightonScore, UMN_SIGNS } from './neuroScreen';
import { collectKeyFindings, inferRegionFromFindingName } from './keyFindings';
import type {
  AssessmentPayloadV14,
  HepLineV14,
  InterventionDoseV14,
  NamedFindingV14,
  RegionKey,
  RomRowV14,
  StrengthRowV14,
} from './payload';
import { REGION_PROSE, regionLabel } from './regions';
import { splitRegionPrefix } from './regionPrefix';
import { safetyAlerts, type SafetyAlert } from './safetyAlerts';
import { chiefComplaintParts } from './sentences/chiefComplaint';
import { historyParts } from './sentences/history';
import { TEMPLATE_LABEL } from './sentences/impression';
import {
  locatedObservationPrint,
  locatedPalpationPrint,
  posturePrintSentences,
} from './sentences/located';
import { findingsParts } from './sentences/objective';
import { batteryPrintLines, batteryPrintRows, pathwayPrintLines, type TestPrintRow } from '../sports/printRows';
import { vitalsLine } from '../sports/vitals';
import { formatDateDMY } from '../fiscalYear';
import { CONSENT_STATEMENT } from './consent';
import { safetyParts } from './sentences/safety';
import { andList, dmy, lowerFirst, secondaryItems, sentence } from './sentences/secondary';
import {
  exerciseDoseText,
  exerciseLines,
  isPickedPlace,
  placeText,
  resolvedPlace,
  treatmentRegionsDiffer,
} from './treatmentDose';
import { fmPrintBlock, moVeLine } from '../fm/fmPrint';
import { moVeRows } from '../fm/fmMoVe';
import { readFm } from '../fm/fmPayload';
import { complaintSideFor } from './complaintSide';
import { HHD_LSI_FLAG, peakOf, romDifference, strengthLsi } from './symmetry';

/* ---------------------------------------------------------------- types */

/** A run of text. `flag` colours it (rust / moss) AND the renderer keeps it bold, so it survives black-and-white print. */
export interface Span {
  text: string;
  strong?: boolean;
  /** concern = rust, clear = moss, caution = amber, muted = grey (print review, 2026-11-27). */
  flag?: 'concern' | 'clear' | 'caution' | 'muted';
}
/** A label / value row. Each inner array is one line (several = bullets or numbered goals, per `list`). */
export interface PrintRow {
  label: string;
  lines: Span[][];
  list?: 'bullet' | 'number';
  /** The Battery as a small table; `lines` say the same in words. */
  tests?: TestPrintRow[];
}
export interface PrintCell {
  text: string;
  /** Printed with a small raised "*" (key: "* painful"). */
  painful?: boolean;
  /** The side that is worse, in rust and bold. */
  flagged?: boolean;
  /** Pain recorded with no value: the cell reads "Painful" (rust, no asterisk). */
  painOnly?: boolean;
}
export interface ExamRow {
  test: string;
  /** Range-of-motion or strength row; the table groups and labels them within a region. */
  kind: 'rom' | 'strength';
  /** Strength only: printed muted after the muscle name. */
  method?: 'dynamometer' | 'manual grade' | 'passive';
  /** The second row of one muscle measured both ways: print only the muted method, no line between the pair. */
  pairedWithPrevious?: boolean;
  r?: PrintCell;
  l?: PrintCell;
  /** Midline / single-value test (spine ROM): one value spanning the R and L columns. */
  single?: PrintCell;
  difference?: Span[];
  /** Passive range, end-feel, dynamometer method and position. */
  note?: string;
}
export interface ExamGroup {
  region: string;
  rows: ExamRow[];
  /** Normal findings folded into one line per kind ("Full range: Flexion, Extension, …"); see `condenseNormalExam`. */
  normal?: Partial<Record<'rom' | 'strength', string>>;
}
export interface RedFlagCallout {
  /** The flag as screened ("Night pain unrelated to movement"). */
  text: string;
  /** What was done and the advice given, one line. */
  action: string;
  /** Several positive flags share one callout ("Red flags: …"). */
  plural?: boolean;
}
export type PrintSectionId =
  'chief-complaint' | 'history-safety' | 'objective' | 'fm' | 'treatment' | 'plan';
export interface PrintSection {
  id: PrintSectionId;
  title: string;
  /** Opening prose; or the therapist's own edited text. */
  lead?: Span[];
  rows: PrintRow[];
  /** Objective only. */
  examTable?: ExamGroup[];
  /** History & safety only: positive red flags (rust callout). */
  redFlags?: RedFlagCallout[];
  /** History & safety only: every flag answered No. `reviewed` adds "— reviewed with the patient". */
  noRedFlags?: { reviewed: boolean };
  /** A quiet closing line under the section (Objective: "✓ Screened — no other deficits"). */
  closing?: Span[];
}
/** The printed summary's safety pills — the shared rule in `safetyAlerts.ts`. */
export type SafetyPill = SafetyAlert;
export interface AssessmentPrintModel {
  /** Title line ("INITIAL ASSESSMENT"). */
  kind: 'Initial Assessment' | 'Re-assessment' | 'Discharge Summary' | 'Check-up';
  /** "A-3F9A2C" — from the note id; notes have no stored number. */
  ref: string;
  /** Side of the main complaint, for the dot in the exam table header. */
  complaintSide?: 'R' | 'L';
  summary: {
    diagnosis?: string;
    /** "moderate irritability", "favourable prognosis". */
    qualifiers: string[];
    reasoning?: string;
    /** The condition template the note was started from ("Post-op Total Knee Replacement (TKR)"). */
    template?: string;
    safety: SafetyPill[];
    keyFindings: { text: string; flagged: boolean }[];
  };
  /** In print order; sections with nothing to print are left out. */
  sections: PrintSection[];
}

export interface PrintContext {
  noteId: string;
  /**
   * Who the print is for (owner, 2026-11-27). `insurer` (the insurer packet) leaves out psychosocial notes, lifestyle,
   * family history and systemic notes / associated symptoms, which invite pre-existing-condition queries on a claim.
   */
  audience?: 'clinical' | 'insurer';
  /** Clinical print only: the therapist chooses to include psychosocial (yellow-flag) notes; off by default. */
  includePsychosocial?: boolean;
  /** ACL: how many criteria are met, from every test day (the page counts them; this note alone cannot). */
  criteriaLine?: string;
  /** Fold runs of normal range-of-motion and 5/5 strength rows into one line each. On unless explicitly false. */
  condenseNormal?: boolean;
}

/* ---------------------------------------------------------------- helpers */

const t = (text: string, extra: Omit<Span, 'text'> = {}): Span => ({ text, ...extra });
const one = (...spans: Span[]): Span[][] => [spans];
const trimmed = (s: string | null | undefined): string => (s ?? '').trim();
const upperFirst = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
/** A phrase as a printed value: first letter up, no trailing full stop. */
const asValue = (s: string): string => upperFirst(s.trim().replace(/[.;,\s]+$/, ''));

const PROGNOSIS_WORD: Readonly<Record<string, string>> = {
  Favorable: 'favourable',
  Guarded: 'guarded',
  Poor: 'poor',
};

export function printRef(noteId: string): string {
  return `A-${noteId
    .replace(/[^0-9a-z]/gi, '')
    .slice(0, 6)
    .toUpperCase()}`;
}

function override(
  p: AssessmentPayloadV14,
  id: keyof NonNullable<AssessmentPayloadV14['narrativeOverrides']>
): string {
  return trimmed(p.narrativeOverrides?.[id]?.text);
}

/* ---------------------------------------------------------------- summary */

function summaryOf(p: AssessmentPayloadV14, full: AssessmentPayloadV14): AssessmentPrintModel['summary'] {
  const imp = p.impression;
  const qualifiers = [
    imp?.irritability ? `${imp.irritability.toLowerCase()} irritability` : '',
    imp?.prognosis
      ? `${PROGNOSIS_WORD[imp.prognosis] ?? imp.prognosis.toLowerCase()} prognosis`
      : '',
  ].filter(Boolean);

  const safety: SafetyPill[] = safetyAlerts(full);

  // Examination findings only; the subjective pill repeats the Chief complaint (owner: movement faults stay out too).
  const keyFindings = collectKeyFindings(p)
    .filter((k) => k.kind === 'rom' || k.kind === 'mmt' || k.kind === 'test')
    // The plain-words phrase ("flexion R 110° painful, L 135° (25° difference)"), not the editor's chip shorthand
    // ("⚡", "Δ25°"), which reads poorly on paper.
    // Rust only for positive tests (and red flags, above); the other findings print neutral so nothing is drowned out.
    .map((k) => ({ text: upperFirst(k.phrase ?? k.text), flagged: k.kind === 'test' }));

  return {
    diagnosis: trimmed(imp?.workingDiagnosis) || undefined,
    qualifiers,
    reasoning: trimmed(imp?.reasoning) || undefined,
    ...(p.template?.id ? { template: TEMPLATE_LABEL[p.template.id] } : {}),
    safety,
    keyFindings,
  };
}

/* ---------------------------------------------------------------- chief complaint */

function chiefComplaintSection(p: AssessmentPayloadV14, ctx: PrintContext): PrintSection | null {
  const insurer = ctx.audience === 'insurer';
  const edited = override(p, 'sec-chief-complaint');
  if (edited)
    return { id: 'chief-complaint', title: 'Chief complaint', lead: [t(edited)], rows: [] };

  const x = chiefComplaintParts(p, 'print');
  // On paper the lead starts with the problem itself, not "Presenting problem:".
  const leadText = sentence([
    x.presenting.replace(/^presenting problem:\s*/i, ''),
    x.hpi,
    x.course,
    x.headFace,
    x.mechanism,
    x.surgery,
  ]);
  const rows: PrintRow[] = [];

  const ppf = p.chiefComplaint.painProfile;
  if (x.pain) {
    // "5/10 now · 7/10 worst · worse in the evening": scores bold, the rest of the pain phrase after them.
    const nrs = ppf?.nrs ?? {};
    const scores: Span[] = [];
    const push = (v: number | undefined, word: string) => {
      if (v === undefined) return;
      if (scores.length) scores.push(t(' · '));
      scores.push(t(`${v}/10`, { strong: true }), t(` ${word}`));
    };
    push(nrs.current, 'now');
    push(nrs.best, 'best');
    push(nrs.worst, 'worst');
    const rest = x.pain
      .replace(/^pain is \d+\/10(?: \([^)]*\))?/, '')
      .replace(/^pain \d+\/10 \(NRS[^)]*\)/, '')
      .replace(/^pain: (?:best \d+)?(?:, )?(?:worst \d+)?/, '')
      .replace(/^,\s*/, '');
    const tail = rest ? [t(`${scores.length ? ' · ' : ''}${rest}`)] : [];
    rows.push({ label: 'Pain', lines: one(...(scores.length ? scores : []), ...tail) });
  }
  if (x.modifiers) {
    const [agg, ease] = [
      /aggravated by ([^;]+)/.exec(x.modifiers)?.[1],
      /eased by (.+)$/.exec(x.modifiers)?.[1],
    ];
    // Label says what the factors do (print review, 2026-11-27): "Aggravating", "Easing", or both spelled out.
    if (agg && ease) {
      rows.push({
        label: 'Aggravating / easing',
        lines: one(t(`Aggravated by ${agg} · eased by ${ease}`)),
      });
    } else if (agg || ease) {
      rows.push({
        label: agg ? 'Aggravating' : 'Easing',
        lines: one(t(upperFirst((agg ?? ease)!))),
      });
    }
  }
  // Outcome measures: one line per scale, "LEFS 52/80 (last 38, +14 · meaningful improvement)"; no item answers.
  const outcomeLines = (p.outcomes ?? [])
    .map(outcomeLine)
    .filter((l): l is NonNullable<ReturnType<typeof outcomeLine>> => l !== null);
  if (outcomeLines.length)
    rows.push({
      label: 'Outcome measures',
      lines: outcomeLines.map((l) => [
        t(l.head, { strong: true }),
        ...(l.tail
          ? [
              t(' ('),
              l.tone === 'neutral'
                ? t(l.tail)
                : t(l.tail, { flag: l.tone === 'clear' ? 'clear' : 'concern', strong: true }),
              t(')'),
            ]
          : []),
        ...(l.detail ? [t(` — ${l.detail}`)] : []),
      ]),
    });
  if (x.limitedActivities.length) {
    rows.push({
      label: x.limitedActivities.length > 1 ? 'Most limited activities' : 'Most limited activity',
      lines: one(t(asValue(andList(x.limitedActivities)))),
    });
  }
  const trackedLines = (p.chiefComplaint.trackedSymptoms ?? [])
    .filter((s) => trimmed(s.label))
    .map((s) => {
      const label = trimmed(s.label);
      if (typeof s.value !== 'number') return label;
      return s.measure === 'per-week' ? `${label} ${s.value}/wk` : `${label} ${s.value} (0–10)`;
    });
  if (trackedLines.length) {
    rows.push({
      label: 'Tracked symptoms',
      lines: trackedLines.map((line) => [t(line)]),
      ...(trackedLines.length > 1 ? { list: 'bullet' as const } : {}),
    });
  }
  const sysNotes = trimmed(p.chiefComplaint.systemicNotes);
  if (!insurer && (x.associated || sysNotes))
    rows.push({
      label: 'Associated symptoms',
      lines: one(
        t([x.associated ? asValue(x.associated) : '', sysNotes].filter(Boolean).join(' · '))
      ),
    });
  const secondaryEdited = override(p, 'cc-secondary');
  const secondaryList = secondaryItems(p, 'print');
  if (secondaryEdited) {
    rows.push({
      label: 'Secondary complaint',
      lines: one(t(asValue(secondaryEdited.replace(/^secondary complaint:\s*/i, '')))),
    });
  } else if (secondaryList.length) {
    // One line per complaint, plural label (print review, 2026-11-27).
    rows.push({
      label: secondaryList.length > 1 ? 'Secondary complaints' : 'Secondary complaint',
      lines: secondaryList.map((x) => [t(asValue(x.body))]),
    });
  }
  const acts = activitiesOf(p.chiefComplaint);
  const actText = acts.length
    ? p.chiefComplaint.sportLevel
      ? `${acts.join(', ')} (${p.chiefComplaint.sportLevel})`
      : acts.join(', ')
    : '';
  const work = [
    trimmed(p.chiefComplaint.occupation),
    actText,
    trimmed(p.chiefComplaint.specificDemands),
  ].filter(Boolean);
  if (work.length) rows.push({ label: 'Work & sport', lines: one(t(asValue(work.join(' · ')))) });
  // Psychosocial notes print only when the therapist ticks "Include psychosocial notes", never for an insurer.
  if (x.psychosocial && ctx.includePsychosocial && !insurer) {
    rows.push({
      label: 'Psychosocial',
      lines: one(t(asValue(x.psychosocial.replace(/^psychosocial:\s*/, '')))),
    });
  }
  const subj = trimmed(p.notes?.subjective);
  if (subj) rows.push({ label: 'Subjective notes', lines: one(t(subj)) });

  if (!leadText && !rows.length) return null;
  return {
    id: 'chief-complaint',
    title: 'Chief complaint',
    ...(leadText ? { lead: [t(leadText)] } : {}),
    rows,
  };
}

/* ---------------------------------------------------------------- history & safety */

const HISTORY_PLURAL = {
  'Past surgery': 'Past surgeries',
  'Past injury': 'Past injuries',
  'Past pain episode': 'Past pain episodes',
} as const;

function historySafetySection(p: AssessmentPayloadV14, ctx: PrintContext): PrintSection | null {
  const insurer = ctx.audience === 'insurer';
  const sp = safetyParts(p, 'print');
  const histEdited = override(p, 'sec-history');
  const safetyEdited = override(p, 'sec-safety-checkpoint');
  const rows: PrintRow[] = [];
  const lead: Span[] = [];

  if (histEdited) {
    lead.push(t(histEdited));
  } else {
    // Labelled rows (owner, 2026-11-26), one line per surgery / injury / episode, newest first within each.
    const hx = historyParts(p, 'print');
    for (const kind of ['Past surgery', 'Past injury', 'Past pain episode'] as const) {
      const items = hx.timeline.filter((e) => e.kind === kind);
      if (items.length) {
        rows.push({
          label: items.length > 1 ? HISTORY_PLURAL[kind] : kind,
          lines: items.map((e) => [t(asValue(e.text))]),
        });
      }
    }
    if (hx.conditions.length)
      rows.push({ label: 'Medical conditions', lines: one(t(hx.conditions.join(', '))) });
    else if (hx.conditionsUnremarkable && !hx.pastConditions.length)
      rows.push({ label: 'Medical conditions', lines: one(t('None relevant')) });
    if (hx.pastConditions.length)
      rows.push({ label: 'Past medical history', lines: one(t(hx.pastConditions.join('; '))) });
    if (hx.medications) rows.push({ label: 'Medications', lines: one(t(hx.medications)) });
    if (hx.pastMedications)
      rows.push({ label: 'Past medications', lines: one(t(hx.pastMedications)) });
    if (hx.treatmentElsewhere.length)
      rows.push({ label: 'Ongoing treatment', lines: one(t(hx.treatmentElsewhere.join(', '))) });
    if (hx.allergies)
      rows.push({ label: 'Allergies', lines: one(t(hx.allergies, { strong: true })) });
    if (hx.family.length)
      if (!insurer)
        rows.push({ label: 'Family history', lines: one(t(asValue(hx.family.join('; ')))) });
    if (hx.lifestyle && !insurer)
      rows.push({ label: 'Lifestyle', lines: one(t(asValue(hx.lifestyle))) });
    if (!rows.length && hx.noRelevantHistory) lead.push(t('No relevant history.'));
  }

  // Safety without the red-flag phrase (red flags print as their own line or callout), unless the red-flag screening
  // is incomplete or not recorded — that phrase stays.
  const redInProse = !sp.positives.length && !sp.allClear ? sp.red : '';
  const safetyText =
    safetyEdited ||
    sentence([redInProse, sp.unableToAssess, sp.bloodThinner, sp.implants, sp.pregnancy]);
  if (safetyText) rows.push({ label: 'Safety', lines: one(t(safetyText.replace(/\.$/, ''))) });

  if (p.consent?.on) {
    rows.push({
      label: 'Consent',
      lines: [
        [t(CONSENT_STATEMENT)],
        [t(`Agreed on ${formatDateDMY(p.consent.on)}${p.consent.by ? `, recorded by ${p.consent.by}` : ''}.`)],
      ],
    });
  }

  // One callout for every positive flag, with the disposition once (print review, 2026-11-27).
  const redFlags: RedFlagCallout[] = sp.positives.length
    ? [
        {
          text: sp.positives.join('; '),
          action: sentence([
            sp.action ? `${sp.action}` : '',
            sp.rationale ? `rationale: ${sp.rationale}` : '',
            sp.advice ? `advice given: ${sp.advice}` : '',
          ]),
          ...(sp.positives.length > 1 ? { plural: true } : {}),
        },
      ]
    : [];

  if (!lead.length && !rows.length && !redFlags.length && !sp.allClear) return null;
  return {
    id: 'history-safety',
    title: 'History & safety',
    ...(lead.length ? { lead } : {}),
    rows,
    ...(redFlags.length ? { redFlags } : {}),
    ...(sp.allClear ? { noRedFlags: { reviewed: sp.reviewed } } : {}),
  };
}

/* ---------------------------------------------------------------- objective */

const SIDE_FIRST = (row: { side?: string }) => (row.side === 'R' ? 0 : row.side === 'L' ? 1 : 2);

function romValue(row: RomRowV14 | undefined): string {
  if (!row) return '';
  if (row.full) return 'Full';
  if (row.level) return row.level;
  if (typeof row.active !== 'number' || !Number.isFinite(row.active)) return '';
  return row.unit === 'cm' ? `${row.active} cm` : `${row.active}°`;
}

/** A movement's rows: active (as before) and, when passive range was recorded, a paired "passive" row below. */
function romExamRows(movement: string, rows: RomRowV14[]): ExamRow[] {
  const out: ExamRow[] = [];
  const active = romExamRow(movement, rows);
  const hasActive = Boolean(active && (active.r || active.l || active.single));
  const passiveVal = (row: RomRowV14 | undefined): PrintCell | undefined =>
    row && typeof row.passive === 'number' && Number.isFinite(row.passive)
      ? { text: row.unit === 'cm' ? `${row.passive} cm` : `${row.passive}°` }
      : undefined;
  const pr = passiveVal(rows.find((x) => x.side === 'R'));
  const pl = passiveVal(rows.find((x) => x.side === 'L'));
  const pv = passiveVal(rows.find((x) => x.side === 'Value' || !x.side));
  const passive: ExamRow | null =
    pr || pl || pv
      ? {
          test: movement,
          kind: 'rom',
          method: 'passive',
          ...(pr ? { r: pr } : {}),
          ...(pl ? { l: pl } : {}),
          ...(pv && !pr && !pl ? { single: pv } : {}),
        }
      : null;
  if (active && hasActive) out.push(active);
  if (passive) {
    if (out.length) passive.pairedWithPrevious = true;
    else if (active?.note) passive.note = active.note;
    out.push(passive);
  } else if (active && !hasActive) out.push(active);
  return out;
}

function romExamRow(movement: string, rows: RomRowV14[]): ExamRow | null {
  const r = rows.find((x) => x.side === 'R');
  const l = rows.find((x) => x.side === 'L');
  const v = rows.find((x) => x.side === 'Value' || !x.side);
  const diff = romDifference(rows);
  const lowSide = diff?.flagged ? diff.text.charAt(0) : '';
  const cell = (row: RomRowV14 | undefined, side: string): PrintCell | undefined => {
    const text = romValue(row);
    if (!row || (!text && !row.painful)) return undefined;
    if (!text) return { text: 'Painful', painOnly: true };
    return {
      text,
      ...(row.painful ? { painful: true } : {}),
      ...(lowSide && lowSide === side ? { flagged: true } : {}),
    };
  };
  // Notes carry end-feel and pain notes, grouped per side ("R: capsular end-feel, pain at end range"); passive range
  // has its own row below (owner, 2026-11-27).
  const notes = rows
    .slice()
    .sort((a, b) => SIDE_FIRST(a) - SIDE_FIRST(b))
    .flatMap((row) => {
      const side = row.side && row.side !== 'Value' ? row.side : '';
      const items = [
        trimmed(row.endFeel) ? `${trimmed(row.endFeel).toLowerCase()} end-feel` : '',
        trimmed(row.painNote),
        row.limitedBy?.length ? `likely limited by ${row.limitedBy.map((x) => x.toLowerCase()).join(', ')}` : '',
      ].filter(Boolean);
      if (!items.length) return [];
      return [
        items.length > 1
          ? `${side ? `${side}: ` : ''}${items.join(', ')}`
          : `${side ? `${side} ` : ''}${items[0]}`,
      ];
    });
  const out: ExamRow = { test: movement, kind: 'rom' };
  if (v && !r && !l) {
    const s = cell(v, '');
    if (s) out.single = s;
  } else {
    const rc = cell(r, 'R');
    const lc = cell(l, 'L');
    if (rc) out.r = rc;
    if (lc) out.l = lc;
  }
  if (diff) {
    out.difference =
      diff.text === 'equal'
        ? [t('Symmetrical')]
        : [t(diff.text, diff.flagged ? { flag: 'concern', strong: true } : {})];
  }
  if (notes.length) out.note = upperFirst(notes.join(' · '));
  return out.r || out.l || out.single || out.note ? out : null;
}

/**
 * A muscle's table rows: the dynamometer row when force was measured, and the manual-grade row whenever a grade is
 * shown — both when both were recorded (print review, 2026-11-27: the grade used to drop out of the table).
 */
function strengthExamRows(
  muscle: string,
  rows: StrengthRowV14[],
  complaintSide: string | undefined
): ExamRow[] {
  const measured = rows.some((r) => r.peak !== undefined || (r.trials?.length ?? 0) > 0);
  const graded = rows.some((r) => !r.gradeHidden && Boolean(r.grade));
  const out: ExamRow[] = [];
  if (measured || (!graded && rows.some((r) => r.gradeHidden))) {
    const row = strengthExamRow(muscle, rows, complaintSide, true);
    if (row) out.push(row);
  }
  if (graded || !measured) {
    const gradeRows = rows.map((r) => (r.gradeHidden ? { ...r, grade: undefined } : r));
    const row = strengthExamRow(muscle, gradeRows, complaintSide, false, out.length > 0);
    if (row) out.push(row);
  }
  if (out.length === 2) out[1]!.pairedWithPrevious = true;
  return out;
}

function strengthExamRow(
  muscle: string,
  rows: StrengthRowV14[],
  complaintSide: string | undefined,
  hhd: boolean,
  skipSetup = false
): ExamRow | null {
  const r = rows.find((x) => x.side === 'R');
  const l = rows.find((x) => x.side === 'L');
  const v = rows.find((x) => x.side === 'Value' || !x.side);
  const out: ExamRow = {
    test: muscle,
    kind: 'strength',
    method: hhd ? 'dynamometer' : 'manual grade',
  };

  if (hhd) {
    const unit = rows.find((x) => x.unit)?.unit ?? 'N';
    const lsi = strengthLsi(rows, complaintSide);
    const rv = r ? peakOf(r.trials, r.peak) : null;
    const lv = l ? peakOf(l.trials, l.peak) : null;
    const weak =
      lsi?.flagged && rv !== null && lv !== null ? (rv < lv ? 'R' : lv < rv ? 'L' : '') : '';
    const cell = (
      row: StrengthRowV14 | undefined,
      val: number | null,
      side: string
    ): PrintCell | undefined =>
      row && (val !== null || row.painful)
        ? {
            text: val !== null ? `${val} ${unit}` : '—',
            ...(row.painful ? { painful: true } : {}),
            ...(weak === side ? { flagged: true } : {}),
          }
        : undefined;
    const rc = cell(r, rv, 'R');
    const lc = cell(l, lv, 'L');
    if (rc) out.r = rc;
    if (lc) out.l = lc;
    if (v && !r && !l) {
      const sv = peakOf(v.trials, v.peak);
      if (sv !== null) out.single = { text: `${sv} ${unit}` };
    }
    if (lsi) {
      out.difference = lsi.flagged
        ? [
            t(`${lsi.label} ${lsi.pct}%`, { flag: 'concern', strong: true }),
            t(` (< ${HHD_LSI_FLAG}%)`),
          ]
        : [t(`${lsi.label} ${lsi.pct}%`)];
    }
  } else {
    const num = (g?: string) => (g && /^[0-5]/.test(g) ? Number(g[0]) : null);
    const cell = (row: StrengthRowV14 | undefined): PrintCell | undefined =>
      row && (row.grade || row.painful)
        ? {
            text: row.grade ? `${row.grade}/5` : '—',
            ...(row.painful ? { painful: true } : {}),
            ...(row.grade && (num(row.grade) ?? 5) < 5 ? { flagged: true } : {}),
          }
        : undefined;
    const rc = cell(r);
    const lc = cell(l);
    if (rc) out.r = rc;
    if (lc) out.l = lc;
    if (v && !r && !l) {
      const sc = cell(v);
      if (sc) out.single = sc;
    }
    if (r?.grade && l?.grade) {
      const gap = Math.abs(gradeRank(r.grade) - gradeRank(l.grade));
      // A gap of a full grade or more is flagged in rust, like a ROM or LSI flag (same rule as the editor).
      const weakText = gradeRank(r.grade) < gradeRank(l.grade) ? 'R weaker' : 'L weaker';
      out.difference =
        r.grade === l.grade
          ? [t('Symmetrical')]
          : gap >= 3
            ? [t(weakText, { flag: 'concern', strong: true })]
            : [t(weakText)];
    }
  }
  const setup = skipSetup ? undefined : rows.find((x) => x.method || trimmed(x.position));
  if (setup) {
    out.note = [setup.method ? `${upperFirst(setup.method)} test` : '', trimmed(setup.position)]
      .filter(Boolean)
      .join(' · ');
  }
  return out.r || out.l || out.single ? out : null;
}

/** MRC grade order including +/− ("4-" < "4" < "4+"). */
function gradeRank(g: string): number {
  const base = Number(g[0]);
  return base * 3 + (g.endsWith('-') ? 0 : g.endsWith('+') ? 2 : 1);
}

function groupInOrder<T>(rows: readonly T[], keyOf: (r: T) => string): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const k = keyOf(r);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(r);
  }
  return [...map.entries()];
}

/**
 * Folds NORMAL exam rows into one line per kind within a region (owner, 2026-12-22). Only a plain, painless, unannotated
 * normal result folds: ROM that reads "Full", and manual-grade strength that reads 5/5 on every recorded side. Anything
 * abnormal, painful, annotated, dynamometer-measured, passive or paired stays as its own row. A kind with fewer than two
 * normal rows is left alone (one row is already one line).
 */
export function condenseNormalExam(groups: readonly ExamGroup[]): ExamGroup[] {
  const cells = (r: ExamRow) => [r.r, r.l, r.single].filter((c): c is PrintCell => Boolean(c));
  const symmetricOrAbsent = (r: ExamRow) =>
    !r.difference || r.difference.every((sp) => sp.text === 'Symmetrical');
  const isNormal = (r: ExamRow, next: ExamRow | undefined): boolean => {
    if (r.pairedWithPrevious || next?.pairedWithPrevious || r.note || !symmetricOrAbsent(r)) return false;
    const cs = cells(r);
    if (!cs.length || cs.some((c) => c.painful || c.flagged || c.painOnly)) return false;
    if (r.kind === 'rom') return !r.method && cs.every((c) => c.text === 'Full');
    return r.method === 'manual grade' && cs.every((c) => c.text === '5/5');
  };
  return groups.map((g) => {
    const normalIdx = new Set<number>();
    g.rows.forEach((r, i) => {
      if (isNormal(r, g.rows[i + 1])) normalIdx.add(i);
    });
    const normal: NonNullable<ExamGroup['normal']> = {};
    const drop = new Set<number>();
    for (const kind of ['rom', 'strength'] as const) {
      const idx = [...normalIdx].filter((i) => g.rows[i]!.kind === kind);
      if (idx.length < 2) continue;
      // A side that was not tested is never implied: one-sided rows name their side, and only two sides are symmetrical.
      const rows = idx.map((i) => g.rows[i]!);
      const both = (r: ExamRow) => Boolean(r.r && r.l);
      const named = (r: ExamRow) => (both(r) || (!r.r && !r.l) ? r.test : `${r.test} (${r.r ? 'R' : 'L'} only)`);
      const list = (rs: ExamRow[]) => rs.map(named).join(', ');
      normal[kind] =
        kind === 'rom'
          ? `Full range: ${list(rows)}`
          : [
              rows.some(both) ? `5/5, symmetrical: ${list(rows.filter(both))}` : '',
              rows.some((r) => !both(r)) ? `5/5: ${list(rows.filter((r) => !both(r)))}` : '',
            ]
              .filter(Boolean)
              .join(' · ');
      idx.forEach((i) => drop.add(i));
    }
    if (!drop.size) return g;
    return { ...g, rows: g.rows.filter((_, i) => !drop.has(i)), normal };
  });
}

function examTableOf(p: AssessmentPayloadV14): ExamGroup[] {
  const primary = p.chiefComplaint.anatomicalRegion || '';
  const regionOf = (r: { region?: RegionKey }, name: string): string =>
    r.region ?? inferRegionFromFindingName(name) ?? primary ?? '';
  const regions: string[] = [];
  const note = (k: string) => {
    if (!regions.includes(k)) regions.push(k);
  };
  if (primary) note(primary);
  const rom = (p.objective.rom ?? []).filter((r) => trimmed(r.movement));
  const str = (p.objective.strength ?? []).filter((r) => trimmed(r.muscle));
  rom.forEach((r) => note(regionOf(r, r.movement)));
  str.forEach((r) => note(regionOf(r, r.muscle)));

  const groups: ExamGroup[] = [];
  for (const region of regions) {
    const rows: ExamRow[] = [];
    for (const [name, rs] of groupInOrder(
      rom.filter((r) => regionOf(r, r.movement) === region),
      (r) => r.movement.trim()
    )) {
      rows.push(...romExamRows(splitRegionPrefix(name).display, rs));
    }
    for (const [name, rs] of groupInOrder(
      str.filter((r) => regionOf(r, r.muscle) === region),
      (r) => r.muscle.trim()
    )) {
      rows.push(...strengthExamRows(splitRegionPrefix(name).display, rs, complaintSideFor(p.chiefComplaint, region || undefined)));
    }
    if (rows.length) groups.push({ region: region ? regionLabel(region) : 'Other', rows });
  }
  return groups;
}

/** " R", " L", or nothing: 'Value' only means the finding was typed without a side. */
const namedSide = (r: NamedFindingV14): string => (r.side && r.side !== 'Value' ? ` ${r.side}` : '');

function namedLine(r: NamedFindingV14, flagPositive = false): Span[] {
  const value = trimmed(r.value);
  if (!value) return [t(`${r.name.trim()}${namedSide(r)}: ${trimmed(r.note)}`)];
  const positive = flagPositive && /^pos/i.test(value);
  return [
    t(`${r.name.trim()}${namedSide(r)} `),
    t(lowerFirst(value), positive ? { flag: 'concern', strong: true } : {}),
    ...(trimmed(r.note) ? [t(` (${trimmed(r.note)})`)] : []),
  ];
}

function joinLines(items: Span[][], sep = '; '): Span[] {
  return items.flatMap((spans, i) => (i ? [t(sep), ...spans] : spans));
}

/**
 * Where a special test prints (print review, 2026-11-27). A name that belongs to one region only ("Talar tilt",
 * "Lachman") prints under that region even if it was recorded while another region was open; a shared name
 * ("Anterior drawer") keeps the region it was recorded under; with neither, the main complaint's region is used only
 * when the note involves one region, otherwise the test prints without a region heading.
 */
function specialTestRegion(
  p: AssessmentPayloadV14,
  s: NonNullable<AssessmentPayloadV14['objective']['specialTests']>[number]
): string {
  const inferred = inferRegionFromFindingName(s.test);
  if (inferred) return inferred;
  if (s.region) return s.region;
  const primary = p.chiefComplaint.anatomicalRegion || '';
  const others = (p.chiefComplaint.secondaryComplaints ?? []).some(
    (c) => c.region && c.region !== primary
  );
  return primary && !others ? primary : '';
}

type NeuroLevels = Record<string, { R?: string; L?: string }>;

/** One recorded result, for folding the normal ones into a single line. */
interface NormalItem {
  name: string;
  side?: string;
  normal: boolean;
}

/**
 * Normal results in one line instead of a line's worth of words each: "FADIR, FABER negative both sides; Slump
 * (R only) negative". A name folds only when every result recorded for it is normal and carries no note, so an abnormal
 * side always keeps its normal partner beside it. A side that was not tested is never implied. Fewer than two normal
 * results stay as they are.
 */
function foldNormal<T>(
  items: readonly T[],
  read: (item: T) => NormalItem,
  word: string
): { rest: T[]; line: string } {
  const byName = groupInOrder([...items], (i) => read(i).name);
  const folded = byName.filter(([, rs]) => rs.every((i) => read(i).normal));
  if (folded.reduce((n, [, rs]) => n + rs.length, 0) < 2) return { rest: [...items], line: '' };
  const names = new Set(folded.map(([n]) => n));
  const both: string[] = [];
  const other: string[] = [];
  for (const [name, rs] of folded) {
    const sides = new Set(rs.map((i) => read(i).side ?? ''));
    if (sides.has('Bilateral') || sides.has('Both') || (sides.has('R') && sides.has('L'))) both.push(name);
    else if (sides.has('R') || sides.has('L')) other.push(`${name} (${sides.has('R') ? 'R' : 'L'} only)`);
    else other.push(name);
  }
  return {
    rest: items.filter((i) => !names.has(read(i).name)),
    line: [
      both.length ? `${both.join(', ')} ${word} both sides` : '',
      other.length ? `${other.join(', ')} ${word}` : '',
    ]
      .filter(Boolean)
      .join('; '),
  };
}

const isNegative = (v: string | undefined): boolean => trimmed(v).toLowerCase() === 'negative';
/** Negative with nothing more to say; a graded test's 0 is its negative. */
const isPlainNegative = (s: { result: string; grade?: string; note?: string }): boolean =>
  isNegative(s.result) && !trimmed(s.note) && ['', '0'].includes(trimmed(s.grade));
const isNormalLength = (v: string | undefined): boolean => trimmed(v) === 'WNL';

/**
 * The opening line of an exam with nothing to report (owner, 2026-12-31): "No significant findings on hip
 * examination." It is written only from results recorded as normal: two kinds of examination or more, every one of them
 * normal, and nothing else noted. A measured number, a note or any other finding leaves it out, since the app can't tell
 * that those are normal.
 */
function nothingFoundLine(
  p: AssessmentPayloadV14,
  exam: readonly ExamGroup[],
  rows: readonly PrintRow[]
): string {
  const obj = p.objective;
  if (exam.some((g) => g.rows.length) || trimmed(p.notes?.objective)) return '';
  const tests = (obj.specialTests ?? []).filter((s) => trimmed(s.test) && s.result);
  const recorded = (list: NamedFindingV14[] | undefined) =>
    (list ?? []).filter((r) => trimmed(r.name) && (trimmed(r.value) || trimmed(r.note)));
  const mobility = recorded(obj.jointMobility);
  const length = recorded(obj.muscleLength);
  const tension = recorded(obj.neurodynamics);
  // The neuro rows colour everything that isn't normal (`toneSpan`).
  const neuro = rows.filter((r) => ['Dermatomes', 'Myotomes', 'Reflexes', 'UMN signs'].includes(r.label));
  const clean =
    tests.every(isPlainNegative) &&
    tension.every((r) => isNegative(r.value) && !trimmed(r.note)) &&
    mobility.every((r) => trimmed(r.value) === '3' && !trimmed(r.note)) &&
    length.every((r) => isNormalLength(r.value) && !trimmed(r.note));
  const known = new Set(['Vitals & body', 'Special tests', 'Joint mobility', 'Muscle length', 'Neurodynamics', ...neuro.map((r) => r.label)]);
  if (!clean || neuro.some((r) => r.lines.flat().some((span) => span.flag)) || rows.some((r) => !known.has(r.label))) return '';
  const kinds =
    Number(exam.some((g) => g.normal?.rom)) +
    Number(exam.some((g) => g.normal?.strength)) +
    [tests, mobility, length, tension, neuro].filter((l) => l.length).length;
  if (kinds < 2) return '';
  const keys = [...new Set([
    ...(obj.rom ?? []).map((r) => r.region ?? inferRegionFromFindingName(r.movement)),
    ...(obj.strength ?? []).map((r) => r.region ?? inferRegionFromFindingName(r.muscle)),
    ...tests.map((s) => specialTestRegion(p, s)),
  ].map((k) => k || p.chiefComplaint.anatomicalRegion || ''))];
  const named = keys.every((k) => k in REGION_PROSE) ? andList(keys.map((k) => REGION_PROSE[k as RegionKey])) : '';
  return `No significant findings on ${named ? `${named} ` : ''}examination.`;
}

/** Print colour for a finding tone: only caution / concern are coloured (normal stays plain). */
function toneSpan(text: string, tone: FindingTone): Span {
  if (tone === 'concern') return t(text, { flag: 'concern', strong: true });
  if (tone === 'caution') return t(text, { flag: 'caution', strong: true });
  return t(text);
}

const NEURO_GROUPS: readonly {
  key: 'dermatomes' | 'myotomes' | 'reflexes';
  label: string;
  show: (v: string) => string;
}[] = [
  { key: 'dermatomes', label: 'Dermatomes', show: (v) => v.toLowerCase() },
  { key: 'myotomes', label: 'Myotomes', show: (v) => `${v}/5` },
  { key: 'reflexes', label: 'Reflexes', show: (v) => v },
];

/** The neuro screen as one row per group: "C6 R reduced, L normal; C7 normal both sides". Abnormal values in rust. */
function neuroScreenRows(ns: AssessmentPayloadV14['objective']['neuroScreen'], condense: boolean): PrintRow[] {
  const rows: PrintRow[] = [];
  for (const g of NEURO_GROUPS) {
    const raw = ns?.[g.key];
    if (!raw || typeof raw !== 'object') continue;
    const items: Span[][] = [];
    // Levels that read the same normal value on both sides share one entry: "C5, C6, C7 normal both sides".
    const alike = new Map<string, Span>();
    for (const [level, sides] of Object.entries(raw as NeuroLevels)) {
      const r = trimmed(sides?.R);
      const l = trimmed(sides?.L);
      if (!r && !l) continue;
      const val = (v: string): Span => toneSpan(g.show(v), neuroTone(g.key, v));
      if (condense && r && r === l && neuroTone(g.key, r) === 'neutral') {
        const prev = alike.get(r);
        if (prev) prev.text = `${prev.text.trimEnd()}, ${level} `;
        else {
          const names = t(`${level} `);
          alike.set(r, names);
          items.push([names, val(r), t(' both sides')]);
        }
        continue;
      }
      if (r && l && r === l) items.push([t(`${level} `), val(r), t(' both sides')]);
      else
        items.push([
          t(`${level} `),
          ...(r ? [t('R '), val(r)] : []),
          ...(r && l ? [t(', ')] : []),
          ...(l ? [t('L '), val(l)] : []),
        ]);
    }
    if (items.length) rows.push({ label: g.label, lines: one(...joinLines(items)) });
  }
  // Upper motor neurone signs (owner, 2026-11-28): "Babinski R positive; Hoffmann's negative both sides".
  const umn = ns?.umn;
  if (umn && typeof umn === 'object') {
    const names = [
      ...UMN_SIGNS,
      ...Object.keys(umn).filter((k) => !(UMN_SIGNS as readonly string[]).includes(k)),
    ];
    const items: Span[][] = [];
    const clear = condense ? names.filter((n) => umn[n]?.R === 'Negative' && umn[n]?.L === 'Negative') : [];
    for (const name of names) {
      const r = umn[name]?.R;
      const l = umn[name]?.L;
      if (!r && !l) continue;
      const val = (v: string): Span =>
        toneSpan(v.toLowerCase(), v === 'Positive' ? 'concern' : 'neutral');
      if (clear.length > 1 && clear.includes(name)) continue;
      if (r && l && r === l) items.push([t(`${name} `), val(r), t(' both sides')]);
      else
        items.push([
          t(`${name} `),
          ...(r ? [t('R '), val(r)] : []),
          ...(r && l ? [t(', ')] : []),
          ...(l ? [t('L '), val(l)] : []),
        ]);
    }
    if (clear.length > 1) items.push([t(`${clear.join(', ')} negative both sides`)]);
    if (items.length) rows.push({ label: 'UMN signs', lines: one(...joinLines(items)) });
  }
  return rows;
}

function objectiveSection(p: AssessmentPayloadV14, ctx: PrintContext): PrintSection | null {
  const obj = p.objective;
  const rows: PrintRow[] = [];
  const condense = ctx.condenseNormal !== false;

  const vitals = vitalsLine(p.generalHealth);
  if (vitals) rows.push({ label: 'Vitals & body', lines: one(t(vitals)) });
  const pathway = pathwayPrintLines(p);
  if (pathway.length) rows.push({ label: 'Rehabilitation pathway', lines: [...pathway.map((l) => [t(l)]), ...(ctx.criteriaLine ? [[t(ctx.criteriaLine)]] : [])] });

  // Observation and palpation are separate rows (print review, 2026-11-27).
  const { observed, palpated } = findingsParts(obj);
  // Old entries print as before; located ones follow as sentences, one place per entry, the side on each.
  const locatedRow = (old: string[], located: string[]): string =>
    located.length
      ? `${[old.length ? asValue(andList(old.map(lowerFirst))) : '', ...located].filter(Boolean).join('. ')}.`
      : asValue(andList(old.map(lowerFirst)));
  const obsLocated = locatedObservationPrint(obj);
  const palpLocated = locatedPalpationPrint(obj);
  if (observed.length || obsLocated.length)
    rows.push({ label: 'Observation', lines: one(t(locatedRow(observed, obsLocated))) });
  if (palpated.length || palpLocated.length)
    rows.push({ label: 'Palpation', lines: one(t(locatedRow(palpated, palpLocated))) });
  const postureLines = posturePrintSentences(obj.posture);
  if (postureLines.length) rows.push({ label: 'Posture', lines: one(t(`${postureLines.join('. ')}.`)) });

  // Special tests: one line per region, the region in bold ("Knee (R): patellar grind positive, Lachman negative").
  const tests = (obj.specialTests ?? []).filter((s) => trimmed(s.test) && s.result);
  const byRegion = groupInOrder(tests, (s) => specialTestRegion(p, s));
  const testLines: Span[][] = [];
  byRegion.forEach(([region, list]) => {
    const sharedSide =
      list.length > 0 && list.every((s) => s.side && s.side === list[0].side)
        ? list[0].side
        : undefined;
    const hoistedSide = region ? sharedSide : undefined;
    const head = region ? `${regionLabel(region)}${hoistedSide ? ` (${hoistedSide})` : ''}: ` : '';
    const fold = condense
      ? foldNormal(
          list,
          (s) => ({
            name: splitRegionPrefix(s.test.trim()).display,
            side: hoistedSide ? '' : s.side,
            normal: isPlainNegative(s),
          }),
          'negative'
        )
      : { rest: list, line: '' };
    const items = fold.rest.map((s) => {
      const sideTag = s.side && !hoistedSide ? ` ${s.side}` : '';
      const res = s.result.toLowerCase();
      // Lachman's "positive (grade 2+)", pivot shift "positive (clunk)"; the therapist's note after it.
      const grade = trimmed(s.grade);
      const extra = [grade && (/^\d/.test(grade) ? `grade ${grade}` : grade.toLowerCase()), trimmed(s.note)].filter(Boolean).join(', ');
      return [
        t(`${splitRegionPrefix(s.test.trim()).display}${sideTag} `),
        t(res, s.result === 'Positive' ? { flag: 'concern', strong: true } : {}),
        ...(extra ? [t(` (${extra})`)] : []),
      ];
    });
    const first = items[0];
    if (!head && first?.[0]) first[0] = t(upperFirst(first[0].text));
    testLines.push([
      ...(head ? [t(head, { strong: true })] : []),
      ...joinLines(items, ', '),
      ...(fold.line ? [t(items.length ? `; ${fold.line}` : head ? fold.line : upperFirst(fold.line))] : []),
    ]);
  });
  // One "Special tests" row, one line per region (print review, 2026-11-27).
  if (testLines.length) rows.push({ label: 'Special tests', lines: testLines });

  const withFolded = (items: Span[][], line: string): Span[] =>
    line ? [...joinLines(items), t(items.length ? `; ${line}` : upperFirst(line))] : joinLines(items);
  const named = (
    label: string,
    list: NamedFindingV14[] | undefined,
    flagPositive = false,
    normal?: { is: (v: string | undefined) => boolean; word: string }
  ) => {
    // A note on its own prints too: what was seen counts even when no rating was picked.
    const withValue = (list ?? []).filter((r) => trimmed(r.name) && (trimmed(r.value) || trimmed(r.note)));
    if (!withValue.length) return;
    const fold =
      normal && condense
        ? foldNormal(withValue, (r) => ({ name: r.name.trim(), side: r.side, normal: normal.is(r.value) && !trimmed(r.note) }), normal.word)
        : { rest: withValue, line: '' };
    rows.push({ label, lines: one(...withFolded(fold.rest.map((r) => namedLine(r, flagPositive)), fold.line)) });
  };
  // Joint mobility: "grade 2 — slight hypomobility"; considerable 1 / 5 amber, 0 / 6 rust (review 2026-11-28, H4).
  const mobility = (obj.jointMobility ?? []).filter((r) => trimmed(r.name) && (trimmed(r.value) || trimmed(r.note)));
  const mobilityFold = condense
    ? foldNormal(mobility, (r) => ({ name: r.name.trim(), side: r.side, normal: trimmed(r.value) === '3' && !trimmed(r.note) }), 'normal (grade 3)')
    : { rest: mobility, line: '' };
  if (mobility.length)
    rows.push({
      label: 'Joint mobility',
      lines: one(
        ...withFolded(
          mobilityFold.rest.map((r) =>
            trimmed(r.value)
              ? [
                  t(`${r.name.trim()}${namedSide(r)} `),
                  toneSpan(jointMobilityText(r.value), mobilityTone(r.value)),
                  ...(trimmed(r.note) ? [t(` (${trimmed(r.note)})`)] : []),
                ]
              : namedLine(r)
          ),
          mobilityFold.line
        )
      ),
    });
  if (isBeightonScore(obj.beighton))
    rows.push({ label: 'Generalised hypermobility', lines: one(t(`Beighton ${obj.beighton}/9`)) });
  named('Muscle length', obj.muscleLength, false, { is: isNormalLength, word: 'within normal limits' });
  named('Neurodynamics', obj.neurodynamics, true, { is: isNegative, word: 'negative' });
  named('Functional tests', obj.functionalScreen);

  // Movement faults under their task: "Step-down: R dynamic knee valgus, trunk lean · Squat: weight shift to L".
  const faultItems = (obj.functionalScreen ?? [])
    .map((r) => {
      const faults = (r.faults ?? [])
        .filter((f) => f.fault.trim())
        .map(
          (f) =>
            `${f.side === 'Bilateral' ? 'bilateral ' : f.side ? `${f.side} ` : ''}${lowerFirst(f.fault.trim())}`
        );
      return faults.length && r.name.trim()
        ? [t(`${upperFirst(r.name.trim())}:`, { strong: true }), t(` ${faults.join(', ')}`)]
        : null;
    })
    .filter((x): x is Span[] => x !== null);
  if (faultItems.length)
    rows.push({ label: 'Movement faults', lines: one(...joinLines(faultItems, ' · ')) });

  const battery = batteryPrintLines(p);
  if (battery.length)
    rows.push({ label: 'Test battery', lines: battery.map((line) => [t(line)]), tests: batteryPrintRows(p) });

  rows.push(...neuroScreenRows(obj.neuroScreen, condense));

  // Swelling / girth & incision (C8)
  const sw = obj.swellingIncision;
  if (sw) {
    const swLines: Span[][] = [];
    for (const g of sw.girth ?? []) {
      const level = trimmed(g.level);
      const hasL = typeof g.left === 'number' && Number.isFinite(g.left);
      const hasR = typeof g.right === 'number' && Number.isFinite(g.right);
      if (!level && !hasL && !hasR) continue;
      const method = g.method === 'figure-of-8' ? ' (figure-of-8)' : '';
      const sides = [hasL ? `L ${g.left} cm` : '', hasR ? `R ${g.right} cm` : '']
        .filter(Boolean)
        .join(', ');
      let diff = '';
      if (hasL && hasR) {
        const d = Math.round((g.right! - g.left!) * 10) / 10;
        if (d !== 0) diff = ` (${d > 0 ? `+${d} cm R` : `+${Math.abs(d)} cm L`})`;
      }
      const prefix = level ? `${level}${method}: ` : method ? `Figure-of-8: ` : '';
      swLines.push([t(`${prefix}${sides}${diff}`.trim())]);
    }
    if (sw.sweepTest) {
      const flagged = sw.sweepTest === '2+' || sw.sweepTest === '3+';
      swLines.push([
        t('Sweep test effusion: '),
        t(sw.sweepTest, flagged ? { flag: 'caution', strong: true } : {}),
      ]);
    }
    if (sw.incisionStatus || trimmed(sw.incisionNote)) {
      const concern =
        sw.incisionStatus === 'Erythema / warmth' ||
        sw.incisionStatus === 'Drainage / dehiscence';
      const spans: Span[] = [t('Incision / scar: ')];
      if (sw.incisionStatus) {
        spans.push(t(sw.incisionStatus, concern ? { flag: 'concern', strong: true } : {}));
      }
      if (trimmed(sw.incisionNote)) {
        spans.push(t(sw.incisionStatus ? ` — ${trimmed(sw.incisionNote)}` : trimmed(sw.incisionNote)));
      }
      swLines.push(spans);
    }
    if (swLines.length) {
      rows.push({
        label: 'Swelling / girth & incision',
        lines: swLines,
        ...(swLines.length > 1 ? { list: 'bullet' as const } : {}),
      });
    }
  }

  // "Screened — no other deficits" is a quiet closing line, like "✓ No red flags" (print review, 2026-11-27).
  const closing: Span[] | undefined = p.statements?.screenedNoOtherDeficits
    ? [t('✓ Screened', { flag: 'clear', strong: true }), t(' — no other deficits')]
    : undefined;
  const notes = trimmed(p.notes?.objective);
  if (notes) rows.push({ label: 'Exam notes', lines: one(t(notes)) });

  const rawExam = examTableOf(p);
  const examTable = condense ? condenseNormalExam(rawExam) : rawExam;
  if (!rows.length && !examTable.length && !closing) return null;
  const nothingFound = condense ? nothingFoundLine(p, examTable, rows) : '';
  return {
    id: 'objective',
    title: 'Objective',
    ...(nothingFound ? { lead: one(t(nothingFound, { strong: true }))[0]! } : {}),
    rows,
    ...(examTable.length ? { examTable } : {}),
    ...(closing ? { closing } : {}),
  };
}

/* ---------------------------------------------------------------- treatment */

const CATEGORY_LABEL: Readonly<Record<InterventionDoseV14['category'], string>> = {
  'Manual therapy': 'Manual therapy',
  Modality: 'Modalities',
  'Therapeutic exercise': 'Exercises (in clinic and/or home program)',
};

/**
 * One treatment as printed (owner, 2026-11-26): grouped by category, region on each item only when some item was
 * applied away from the main complaint's region.
 *   "Joint mobilisation (R knee) — grade III, 5 min · contraindications checked"
 *   "Strengthening (general): clamshells — 3 × 12 (R hip); step-ups — 2 × 10, 5 kg (R knee) · RPE 6, Assisted"
 * Older notes: typed region text always prints. Treatment responses are not printed (owner, 2026-11-27).
 */
function doseLine(p: AssessmentPayloadV14, d: InterventionDoseV14, showPlace: boolean): string {
  const typedRegion =
    trimmed(d.region) && !isPickedPlace(trimmed(d.region)) ? trimmed(d.region) : '';
  const place = typedRegion || (showPlace ? placeText(resolvedPlace(p, d)) : '');
  const lines = d.category === 'Therapeutic exercise' ? exerciseLines(d) : [];
  const unnamedSingle = lines.length === 1 && !lines[0]!.name.trim();
  const lineTexts = unnamedSingle
    ? []
    : lines.map((e) => {
        const dose = exerciseDoseText(e);
        const own = showPlace && !typedRegion ? placeText(resolvedPlace(p, d, e)) : '';
        return `${e.name.trim()}${dose ? ` — ${dose}` : ''}${own ? ` (${own})` : ''}`;
      });
  const showHeadPlace = place && (lineTexts.length === 0 || typedRegion);
  const head = `${d.type.trim()}${showHeadPlace ? ` (${place})` : ''}${lineTexts.length ? `: ${lineTexts.join('; ')}` : ''}`;
  const tech = trimmed(d.technique);
  const techGrade =
    tech && d.grade ? `${tech} grade ${d.grade}` : tech ? tech : d.grade ? `grade ${d.grade}` : '';
  const bits = [
    unnamedSingle ? exerciseDoseText(lines[0]!) : '',
    techGrade,
    trimmed(d.duration),
    d.rpe !== undefined ? `RPE ${d.rpe}` : '',
    trimmed(d.assistance),
    trimmed(d.parameters),
    trimmed(d.location),
  ].filter(Boolean);
  const tail = [d.contraindicationsChecked ? 'contraindications checked' : ''].filter(Boolean);
  const sep = lineTexts.length ? ' · ' : ' — ';
  return `${head}${bits.length ? `${sep}${bits.join(', ')}` : ''}${tail.length ? ` · ${tail.join(' · ')}` : ''}`;
}

/** A list line with its item name semibold when the list has several items and detail follows ("**Clamshells** — 3 × 15, daily"). */
function nameFirst(line: string, name: string, emphasise: boolean): Span[] {
  if (!emphasise || !name || !line.startsWith(name) || line.length <= name.length) return [t(line)];
  return [t(name, { strong: true }), t(line.slice(name.length))];
}

/** Fascial Manipulation (only when the note holds FM data): the hypothesis, the sequence and the graded points as a
 *  list grouped by segment ("R La 2+ ✓ → 1") — never the 20-column grid. */
function fmSection(p: AssessmentPayloadV14): PrintSection | null {
  const block = fmPrintBlock(readFm(p), p.chiefComplaint.painProfile?.nrs.current);
  if (!block) return null;
  const rows: PrintRow[] = [];
  if (block.sinceLast) rows.push({ label: 'Since last treatment', lines: [[t(block.sinceLast)]] });
  if (block.hypothesis) rows.push({ label: 'Hypothesis', lines: [[t(block.hypothesis, { strong: true })]] });
  if (block.direction) rows.push({ label: 'Direction', lines: [[t(block.direction)]] });
  if (block.internal?.length) rows.push({ label: 'Internal', lines: [[t(block.internal.join(' · '))]] });
  if (block.sequence.length) {
    rows.push({ label: 'Sequence', lines: block.sequence.map((s) => [t(s.replace(/^\d+\. /, ''))]), list: 'number' });
  }
  for (const g of block.points) rows.push({ label: g.segment, lines: [[t(g.points.join(' · '))]] });
  const moVe = moVeRows(p).filter((m) => m.pre !== undefined || m.post !== undefined || m.plane !== undefined).map(moVeLine);
  if (moVe.length) rows.push({ label: 'MoVe', lines: moVe.map((m) => [t(m)]), ...(moVe.length > 1 ? { list: 'bullet' as const } : {}) });
  if (block.symptomTests?.length) {
    rows.push({
      label: 'Symptom tests',
      lines: block.symptomTests.map((s) => [t(s)]),
      ...(block.symptomTests.length > 1 ? { list: 'bullet' as const } : {}),
    });
  }
  if (block.overallPain) rows.push({ label: 'Overall pain', lines: [[t(block.overallPain)]] });
  const response = p.treatment.session?.response;
  if (response) rows.push({ label: 'Response', lines: [[t(String(response))]] });
  if (block.reasoning) rows.push({ label: 'Reasoning', lines: [[t(block.reasoning)]] });
  if (block.notes) rows.push({ label: 'Notes', lines: [[t(block.notes)]] });
  return { id: 'fm', title: block.heading, rows };
}

function treatmentSection(p: AssessmentPayloadV14): PrintSection | null {
  const rows: PrintRow[] = [];
  const doses = (p.treatment.interventionDosage ?? []).filter((d) => trimmed(d.type));
  const showPlace = treatmentRegionsDiffer(p);
  for (const [cat, list] of groupInOrder(doses, (d) => d.category)) {
    const category = cat as InterventionDoseV14['category'];
    // In a list of several, each treatment's name is semibold so the list scans quickly (print review, 2026-11-27).
    const lines = list.map((d) =>
      nameFirst(doseLine(p, d, showPlace), d.type.trim(), list.length > 1)
    );
    rows.push({
      label: CATEGORY_LABEL[category] ?? cat,
      lines,
      ...(lines.length > 1 ? { list: 'bullet' as const } : {}),
    });
  }
  // Owner, 2026-11-27: the treatment response (whole visit and per category) is not printed; it stays in the note.
  // On a page a patient or insurer reads, it invites disagreement about how a session went.
  const lm = p.treatment.loadManagement;
  const load = (
    [
      ['weight-bearing', lm?.weightBearing],
      ['ROM limit', lm?.romLimit],
      ['brace', lm?.brace],
      ['sling', lm?.sling],
      ['motion', lm?.motionPermission],
      ['lift limit', lm?.liftCap],
      ['pain ceiling', lm?.painCeiling],
      ['volume limit', lm?.volumeCap],
      ['restrictions', lm?.restrictions],
    ] as const
  )
    .filter(([, v]) => trimmed(v))
    .map(([k, v], i): Span[] => [
      t(`${i === 0 ? upperFirst(k) : k}:`, { strong: true }),
      t(` ${trimmed(v)}`),
    ]);
  // Load keys semibold for quick post-op protocol reading.
  if (load.length) rows.push({ label: 'Load management', lines: [joinLines(load, ' · ')] });
  const notes = trimmed(p.treatment.notes);
  if (notes) rows.push({ label: 'Notes', lines: one(t(notes)) });
  const advice = trimmed(p.treatment.adviceGiven);
  if (advice) rows.push({ label: 'Advice given', lines: one(t(advice)) });
  return rows.length ? { id: 'treatment', title: 'Treatment today', rows } : null;
}

/* ---------------------------------------------------------------- plan */

function hepLine(e: HepLineV14): string {
  const dose = [
    e.sets && e.reps
      ? `${e.sets} × ${e.reps}`
      : e.sets
        ? `${e.sets} sets`
        : e.reps
          ? `${e.reps} reps`
          : '',
    e.hold ? `${e.hold} s hold` : '',
    trimmed(e.load),
  ].filter(Boolean);
  const freq =
    e.frequency === 'EOD'
      ? 'every other day'
      : e.frequency === 'PRN'
        ? 'as needed'
        : (e.frequency?.toLowerCase() ?? '');
  const bits = [dose.join(', '), freq].filter(Boolean).join(', ');
  const cue = trimmed(e.cue);
  return `${e.name.trim()}${bits ? ` — ${bits}` : ''}${cue ? ` · cue: ${cue}` : ''}`;
}

/**
 * A home exercise as printed: name (semibold in a list) — dose, frequency · cue · progress. Adherence barrier
 * stays in the editor only (owner, 2026-11-27): judgemental to a patient, and usable by an insurer against
 * further sessions.
 */
function hepSpans(e: HepLineV14, emphasise: boolean): Span[] {
  const progress = trimmed(e.progression);
  return nameFirst(
    `${hepLine(e)}${progress ? ` · progress: ${progress}` : ''}`,
    e.name.trim(),
    emphasise
  );
}

function planSection(p: AssessmentPayloadV14): PrintSection | null {
  const pl = p.plan;
  const rows: PrintRow[] = [];
  const edited = override(p, 'sec-plan-goals');

  if (!edited) {
    const schedule: Span[] = [];
    const add = (spans: Span[]) => {
      if (schedule.length) schedule.push(t(' · '));
      schedule.push(...spans);
    };
    if (pl.phase) {
      const dReason =
        pl.phase === 'Discharge' && pl.dischargeReason
          ? ` (${pl.dischargeReason.toLowerCase()})`
          : '';
      add([t(`${pl.phase} phase${dReason}`)]);
    }
    const freq = pl.frequencyPerWeek ? `${pl.frequencyPerWeek}×/week` : '';
    const dur = pl.durationWeeks
      ? `${pl.durationWeeks} week${pl.durationWeeks === 1 ? '' : 's'}`
      : '';
    if (freq || dur)
      add([t(freq && dur ? `${freq} for ${dur}` : freq || `for ${dur}`, { strong: true })]);
    if (trimmed(pl.nextReview))
      add([t('review on '), t(dmy(trimmed(pl.nextReview)), { strong: true })]);
    if (schedule.length) rows.push({ label: 'Schedule', lines: [schedule] });

    const goals = (pl.goals ?? []).filter((g) => g.description.trim());
    if (goals.length) {
      rows.push({
        label: goals.length > 1 ? 'Goals' : 'Goal',
        list: goals.length > 1 ? 'number' : undefined,
        lines: goals.map((g) => {
          const bits = [
            g.term === 'Long-term' ? 'long-term' : '',
            trimmed(g.measureBaseline) ? `baseline ${trimmed(g.measureBaseline)}` : '',
            trimmed(g.target) ? `target ${trimmed(g.target)}` : '',
            trimmed(g.targetDate) ? `by ${dmy(trimmed(g.targetDate))}` : '',
            (g.status === 'Revised' || g.status === 'Discontinued') && trimmed(g.reason)
              ? `reason: ${trimmed(g.reason)}`
              : '',
          ].filter(Boolean);
          // Status stands out: met in moss, revised in amber, discontinued muted (print review, 2026-11-27).
          const status = g.status && g.status !== 'Active' ? g.status.toLowerCase() : '';
          const statusSpan: Span[] = status
            ? [
                t(status, {
                  strong: g.status === 'Met',
                  flag: g.status === 'Met' ? 'clear' : g.status === 'Revised' ? 'caution' : 'muted',
                }),
              ]
            : [];
          const inner: Span[] = [
            ...statusSpan,
            ...(statusSpan.length && bits.length ? [t('; ')] : []),
            ...(bits.length ? [t(bits.join('; '))] : []),
          ];
          return [t(g.description.trim()), ...(inner.length ? [t(' ('), ...inner, t(')')] : [])];
        }),
      });
    }
  }

  const hep = homeExercises(p);
  if (hep.length) {
    rows.push({
      label: 'Home program',
      lines: hep.map((e) => hepSpans(e, hep.length > 1)),
      ...(hep.length > 1 ? { list: 'bullet' as const } : {}),
    });
  }
  if (!edited) {
    if (trimmed(pl.criteria))
      rows.push({ label: 'Progress when', lines: one(t(asValue(trimmed(pl.criteria)))) });
    const edu = (pl.education ?? []).map((e) => e.trim()).filter(Boolean);
    if (edu.length) rows.push({ label: 'Education', lines: one(t(asValue(edu.join('; ')))) });
  }

  if (!edited && !rows.length) return null;
  return { id: 'plan', title: 'Plan & goals', ...(edited ? { lead: [t(edited)] } : {}), rows };
}

/* ---------------------------------------------------------------- model */

/**
 * What may print of this note. In a check-up the complaint entered before switching stays in the note but is folded away,
 * so it does not print anywhere: not in the text, the exam table's order or the body map. Work and sport stay.
 */
export function printablePayload(p: AssessmentPayloadV14): AssessmentPayloadV14 {
  if (!p.checkup) return p;
  const { occupation, activity, activities, sportLevel, specificDemands } = p.chiefComplaint;
  return {
    ...p,
    chiefComplaint: {
      ...emptyPayloadV14().chiefComplaint,
      ...(occupation ? { occupation } : {}),
      ...(activity ? { activity } : {}),
      ...(activities ? { activities } : {}),
      ...(sportLevel ? { sportLevel } : {}),
      ...(specificDemands ? { specificDemands } : {}),
    },
    ...(p.notes ? { notes: { ...p.notes, subjective: undefined } } : {}),
  };
}

/** "Knee (R), pain 3/10, affects training". */
export function niggleLine(n: NonNullable<AssessmentPayloadV14['niggles']>[number]): string {
  const side = n.side === 'Both' ? ' (both sides)' : n.side ? ` (${n.side.charAt(0)})` : '';
  return [
    `${regionLabel(n.region as RegionKey)}${side}`,
    n.nrs !== undefined ? `pain ${n.nrs}/10` : '',
    n.affectsTraining === undefined ? '' : n.affectsTraining ? 'affects training' : 'does not affect training',
  ]
    .filter(Boolean)
    .join(', ');
}

function checkupSection(p: AssessmentPayloadV14, ctx: PrintContext): PrintSection {
  const rows = chiefComplaintSection({ ...p, narrativeOverrides: undefined }, ctx)?.rows ?? [];
  const niggles = (p.niggles ?? []).map((n) => [t(niggleLine(n))]);
  return {
    id: 'chief-complaint',
    title: 'Check-up',
    lead: [t(niggles.length ? 'No problem today, apart from the niggles below.' : 'No problem today. No niggles recorded.')],
    rows: [
      ...(niggles.length
        ? [{ label: niggles.length > 1 ? 'Niggles' : 'Niggle', lines: niggles, ...(niggles.length > 1 ? { list: 'bullet' as const } : {}) }]
        : []),
      ...rows,
    ],
  };
}

export function assessmentPrintModel(
  full: AssessmentPayloadV14,
  ctx: PrintContext
): AssessmentPrintModel {
  const p = printablePayload(full);
  const side = p.chiefComplaint.side;
  const sections = [
    p.checkup ? checkupSection(p, ctx) : chiefComplaintSection(p, ctx),
    // Safety reads the whole note: a red flag answered before switching to a check-up still counts.
    historySafetySection(full, ctx),
    objectiveSection(p, ctx),
    fmSection(p),
    treatmentSection(p),
    planSection(p),
  ].filter((s): s is PrintSection => s !== null);
  return {
    kind: p.checkup
      ? 'Check-up'
      : p.plan.phase === 'Discharge'
        ? 'Discharge Summary'
        : p.noteMode === 'followup'
          ? 'Re-assessment'
          : 'Initial Assessment',
    ref: printRef(ctx.noteId),
    ...(side === 'Right'
      ? { complaintSide: 'R' as const }
      : side === 'Left'
        ? { complaintSide: 'L' as const }
        : {}),
    summary: summaryOf(p, full),
    sections,
  };
}
