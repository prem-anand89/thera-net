/**
 * "Clinical picture" on the Patient Profile: a compact summary of where the patient stands, built from notes already
 * loaded. Its anchor is the latest COMPLETED assessment (drafts never count) and it always carries that assessment's
 * date, so an old picture is never read as current. It adds the latest completed session note, the recent pain scores
 * and whether a re-assessment is due. Pure: stores nothing, reads no clock (the caller passes today in the clinic's
 * zone). The home program's adherence is NOT here: the card reads it from the existing HEP data (`computeProgramAdherence`).
 * (Claude, 2026-11-30)
 */
import { DEFAULT_PROGRESS_CADENCE, type ConsultationNote, type ProgressReviewCadence } from '../types';
import {
  isProgressReviewPayload,
  upcastSessionPayload,
  type SessionAssessment,
  type SessionPlan,
  type SessionSinceLast,
} from '../sessionNote';
import type { AssessmentPayloadV14, GoalV14, TreatmentV14 } from './payload';
import { pinnedMeasures, type PinnedMeasure } from './pins';
import { regionLabel } from './regions';
import { upcastToV14 } from './upcast';

/** The most goals Details lists; the rest are a count. */
export const PICTURE_MAX_GOALS = 3;
/** Pain scores shown in the trend (oldest first). */
export const PICTURE_PAIN_POINTS = 5;
/** An assessment older than this is due for a re-assessment even without a review date (owner, 2026-11-30). */
export const REASSESS_AFTER_DAYS = 42;

export interface PicturePin extends PinnedMeasure {
  /** The same pin's value in the assessment before this one; absent when that assessment had none for it. */
  previousValue?: string;
  /** True only when both have a value and they differ. No direction is implied (a higher ROM is better, a higher pain is not). */
  changed: boolean;
}

export interface PictureLastSession {
  noteId: string;
  date: string;
  therapistId: string;
  painNrs: number | null;
  /** '' when not recorded. Labels: SESSION_ASSESSMENT_OPTIONS / PROGRESS_ASSESSMENT_OPTIONS. */
  response: SessionAssessment;
  /** '' when not recorded. Labels: SESSION_PLAN_OPTIONS / PROGRESS_PLAN_OPTIONS. */
  plan: SessionPlan;
  oneLiner: string;
  sinceLast?: SessionSinceLast | null;
  nextVisitMemo?: string;
}

export interface ProgressReviewDue {
  due: boolean;
  reason: 'visits' | 'days' | 'both' | null;
  visitsSince: number;
  daysSince: number;
  /** No completed review or assessment to count from: `visitsSince` is then the visits of the last 90 days. */
  noneYet?: true;
}

export type ReassessReason = 'review-date-passed' | 'over-6-weeks';

export interface PictureTrackedSymptom {
  id: string;
  label: string;
  measure: '0-10' | 'per-week';
  lastValue?: number;
  lastDate?: string;
}

export interface ClinicalPicture {
  noteId: string;
  therapistId: string;
  /** Date (YYYY-MM-DD) of the assessment the picture comes from (its last save). */
  asOf: string;
  /** Diagnosis line: the working diagnosis, else the presenting problem, else ''. */
  impression: string;
  /** Primary region label with its side, e.g. "Knee (right)". Empty when none was recorded. */
  region: string;
  irritability?: 'Low' | 'Moderate' | 'High';
  prognosis?: 'Favorable' | 'Guarded' | 'Poor';
  phase?: string;
  /** The assessment's precautions (one line in the UI). */
  precautions?: string;
  pins: PicturePin[];
  /** Tracked symptoms from the latest completed assessment, updated with the latest completed session value/date (C10). */
  trackedSymptoms?: PictureTrackedSymptom[];
  /** Latest assessment's load management rules (weight-bearing, brace, ROM limit…) with its clinical date (C8). */
  loadStatus?: { text: string; date: string };
  /** Active or progressing goals, at most `PICTURE_MAX_GOALS`. */
  goals: GoalV14[];
  moreGoals: number;
  nextReview?: string;
  /** The latest completed session note; absent when there is none. */
  lastSession?: PictureLastSession;
  /** Up to the last `PICTURE_PAIN_POINTS` pain scores from completed notes, oldest first; empty unless there are 2+. */
  painTrend: number[];
  /** Why a re-assessment is due, or null. */
  reassessDue: ReassessReason | null;
  /** Whether a periodic progress review is due based on the episode's cadence. */
  progressReviewDue?: ProgressReviewDue;
}

/** The calendar date (YYYY-MM-DD) of an instant in the given IANA zone (the clinic's), not UTC or the device's zone. */
export function dateInZone(instant: Date | string, timeZone: string): string {
  const d = typeof instant === 'string' ? new Date(instant) : instant;
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** What a note needs to be dated. A Dexie or server row fits; a bare row without its payload is dated by visit or save. */
export type DatedNote = Pick<ConsultationNote, 'updatedAt'> & {
  visitId?: ConsultationNote['visitId'];
  assessmentPayload?: ConsultationNote['assessmentPayload'];
};

/** The assessment's own stamped date, when it has a valid one. */
export function stampedDate(note: Pick<DatedNote, 'assessmentPayload'>): string | undefined {
  const d = note.assessmentPayload?.clinicalDate;
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : undefined;
}

/**
 * Clinical date (YYYY-MM-DD) for a note: the linked visit's date when known, else the date stamped on the assessment, else
 * the day it was last saved (older notes). With `timeZone` (the clinic's) that day is read in the clinic's zone, not UTC (an
 * early-morning IST save is still "today"); without it the UTC date is used, as before.
 */
export function clinicalDateFor(
  note: DatedNote,
  visitDates?: ReadonlyMap<string, string>,
  timeZone?: string
): string {
  const known = (note.visitId && visitDates?.get(note.visitId)) || stampedDate(note);
  return known || savedDateFor(note, timeZone);
}

/** The day a note was last saved, in the clinic's zone. */
export function savedDateFor(note: Pick<ConsultationNote, 'updatedAt'>, timeZone?: string): string {
  if (timeZone && !Number.isNaN(new Date(note.updatedAt).getTime())) return dateInZone(note.updatedAt, timeZone);
  return note.updatedAt.slice(0, 10);
}

/** Sort newest clinical date first, breaking same-day ties by updatedAt descending. */
export function compareNotesByClinicalDateDesc(
  a: DatedNote,
  b: DatedNote,
  visitDates?: ReadonlyMap<string, string>,
  timeZone?: string
): number {
  const dateCmp = clinicalDateFor(b, visitDates, timeZone).localeCompare(clinicalDateFor(a, visitDates, timeZone));
  if (dateCmp !== 0) return dateCmp;
  return b.updatedAt.localeCompare(a.updatedAt);
}

function isStrictlyNewerClinical(
  a: DatedNote,
  b: DatedNote,
  visitDates?: ReadonlyMap<string, string>,
  timeZone?: string
): boolean {
  return compareNotesByClinicalDateDesc(a, b, visitDates, timeZone) < 0;
}

/** Formats `treatment.loadManagement` as one compact line, e.g. "PWB · hinged brace · 0–90°" (C8). */
export function formatLoadStatus(lm: TreatmentV14['loadManagement'] | undefined): string {
  if (!lm) return '';
  return [
    lm.weightBearing,
    lm.brace,
    lm.romLimit,
    lm.sling,
    lm.motionPermission,
    lm.liftCap,
    lm.restrictions,
    lm.painCeiling,
    lm.volumeCap,
  ]
    .map((v) => (typeof v === 'string' ? v.trim() : ''))
    .filter(Boolean)
    .join(' · ');
}

function regionWithSide(p: AssessmentPayloadV14): string {
  const key = p.chiefComplaint.anatomicalRegion;
  if (!key) return '';
  const label = regionLabel(key);
  const side = p.chiefComplaint.side;
  const word =
    side === 'Right' ? 'right' : side === 'Left' ? 'left' : side === 'Bilateral' ? 'both sides' : side === 'Central' ? 'central' : '';
  return word ? `${label} (${word})` : label;
}

function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.UTC(+fromIso.slice(0, 4), +fromIso.slice(5, 7) - 1, +fromIso.slice(8, 10));
  const b = Date.UTC(+toIso.slice(0, 4), +toIso.slice(5, 7) - 1, +toIso.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

/** Due when the next review date has passed, or the assessment is more than `REASSESS_AFTER_DAYS` old. */
export function reassessmentDue(asOf: string, nextReview: string | undefined, today: string): ReassessReason | null {
  // A review date on or before the assessment's own date was set against an older visit (a late-written note) and says
  // nothing about the future: only the 6-week rule applies then.
  if (nextReview && nextReview > asOf && nextReview < today) return 'review-date-passed';
  if (daysBetween(asOf, today) > REASSESS_AFTER_DAYS) return 'over-6-weeks';
  return null;
}

/** Without any review or assessment, only visits this recent count toward a first review. */
const NO_REVIEW_WINDOW_DAYS = 90;

/**
 * How many visits (with `visits`; else session notes) and days have elapsed since the latest completed progress review
 * (or since the latest completed assessment if none), and whether a review is due.
 */
export function progressReviewStatus(
  notes: readonly ConsultationNote[],
  today: string,
  cadence: ProgressReviewCadence | null | undefined = DEFAULT_PROGRESS_CADENCE,
  visitDates?: ReadonlyMap<string, string>,
  timeZone?: string,
  /** Dates of the logged visits. When given they are counted, not the notes: most visits have no note of their own. */
  visits?: readonly string[]
): ProgressReviewDue {
  const completed = notes
    .filter((n) => n.status === 'completed')
    .slice()
    .sort((a, b) => compareNotesByClinicalDateDesc(a, b, visitDates, timeZone));
  const latestAssessment = completed.find((n) => n.noteMode !== 'session' && n.assessmentPayload);
  const completedSessions = completed.filter((n) => n.noteMode === 'session' && n.assessmentPayload);
  // Only a v1.1 note with the review on counts: a v1.0 note is upcast to depth 'progress' but is not a review.
  const latestReview = completedSessions.find((n) => isProgressReviewPayload(upcastSessionPayload(n.assessmentPayload!)));

  // Anchor is the latest completed progress review, or the latest completed assessment if newer / no review yet.
  const anchor =
    latestReview &&
    (!latestAssessment || compareNotesByClinicalDateDesc(latestReview, latestAssessment, visitDates, timeZone) <= 0)
      ? latestReview
      : latestAssessment;
  const anchorDate = anchor ? clinicalDateFor(anchor, visitDates, timeZone) : today;

  const newerSessions = anchor
    ? completedSessions.filter((n) => isStrictlyNewerClinical(n, anchor, visitDates, timeZone))
    : completedSessions;
  const visitsSince = visits
    ? visits.filter((d) => d <= today && (anchor ? d > anchorDate : daysBetween(d, today) <= NO_REVIEW_WINDOW_DAYS)).length +
      // A note with no visit of its own counts only on a day without a logged visit.
      newerSessions.filter((n) => !n.visitId && !visits.includes(clinicalDateFor(n, visitDates, timeZone))).length
    : newerSessions.length;
  const noneYet = anchor ? {} : { noneYet: true as const };
  const daysSince = anchor ? Math.max(0, daysBetween(anchorDate, today)) : 0;

  if (cadence === 'off') {
    return { due: false, reason: null, visitsSince, daysSince, ...noneYet };
  }
  const effective = cadence ?? DEFAULT_PROGRESS_CADENCE;
  const byVisits = effective.visits != null && visitsSince >= effective.visits;
  const byDays = effective.days != null && daysSince >= effective.days;
  const reason = byVisits && byDays ? 'both' : byVisits ? 'visits' : byDays ? 'days' : null;
  return { due: reason !== null, reason, visitsSince, daysSince, ...noneYet };
}

/** What the notes say without an assessment: a patient who never had one still gets it. */
export interface SessionFollowUp {
  lastSession?: PictureLastSession;
  painTrend: number[];
  progressReviewDue: ProgressReviewDue;
}

export function sessionFollowUp(
  notes: readonly ConsultationNote[],
  today: string,
  cadence?: ProgressReviewCadence | null,
  visitDates?: ReadonlyMap<string, string>,
  timeZone?: string,
  visits?: readonly string[]
): SessionFollowUp {
  const completed = notes
    .filter((n) => n.status === 'completed')
    .slice()
    .sort((a, b) => compareNotesByClinicalDateDesc(a, b, visitDates, timeZone));
  const session = completed.find((n) => n.noteMode === 'session' && n.assessmentPayload);
  let lastSession: PictureLastSession | undefined;
  if (session?.assessmentPayload) {
    const s = upcastSessionPayload(session.assessmentPayload);
    const memo = typeof s.nextVisitMemo === 'string' ? s.nextVisitMemo.trim() : '';
    lastSession = {
      noteId: session.id,
      date: clinicalDateFor(session, visitDates, timeZone),
      therapistId: session.therapistId,
      painNrs: s.subjective.painNrs ?? session.nrsScore ?? null,
      response: s.assessment,
      plan: s.plan,
      oneLiner: s.subjective.oneLiner.trim(),
      ...(s.sinceLast ? { sinceLast: s.sinceLast } : {}),
      ...(memo ? { nextVisitMemo: memo } : {}),
    };
  }

  const scored = completed
    .filter((n) => typeof n.nrsScore === 'number' && Number.isFinite(n.nrsScore))
    .slice(0, PICTURE_PAIN_POINTS);
  // Knee 7 then back 3 is not an improvement: scores of different problems never make one line (`problems.ts` has each).
  const treated = new Set(
    scored.flatMap((n) =>
      n.noteMode === 'session' && n.assessmentPayload
        ? (upcastSessionPayload(n.assessmentPayload).problems ?? []).map((x) => x.key)
        : []
    )
  );
  const pain = treated.size > 1 ? [] : scored.map((n) => n.nrsScore as number).reverse();

  return {
    ...(lastSession ? { lastSession } : {}),
    painTrend: pain.length >= 2 ? pain : [],
    progressReviewDue: progressReviewStatus(notes, today, cadence, visitDates, timeZone, visits),
  };
}

/**
 * The picture, or null when the patient has no completed assessment (the card is then hidden and the header's
 * New assessment leads). `today` is the clinic-zone date (YYYY-MM-DD).
 */
export function clinicalPicture(
  notes: readonly ConsultationNote[],
  today: string,
  cadence?: ProgressReviewCadence | null,
  visitDates?: ReadonlyMap<string, string>,
  timeZone?: string,
  visits?: readonly string[]
): ClinicalPicture | null {
  const completed = notes
    .filter((n) => n.status === 'completed')
    .slice()
    .sort((a, b) => compareNotesByClinicalDateDesc(a, b, visitDates, timeZone));
  const assessments = completed.filter((n) => n.noteMode !== 'session' && n.assessmentPayload);
  const [latest, before] = assessments;
  if (!latest?.assessmentPayload) return null;

  const p = upcastToV14(latest.assessmentPayload);
  const prevByPin = new Map(
    (before?.assessmentPayload ? pinnedMeasures(upcastToV14(before.assessmentPayload)) : []).map((m) => [m.id, m.value])
  );
  const pins: PicturePin[] = pinnedMeasures(p).map((m) => {
    const prev = prevByPin.get(m.id);
    return { ...m, ...(prev ? { previousValue: prev } : {}), changed: Boolean(prev && m.value && prev !== m.value) };
  });
  const asOfDate = clinicalDateFor(latest, visitDates, timeZone);
  const trackedSymptoms: PictureTrackedSymptom[] = (p.chiefComplaint.trackedSymptoms ?? []).map(
    (t) => ({
      id: t.id,
      label: t.label,
      measure: t.measure,
      ...(t.value !== undefined ? { lastValue: t.value, lastDate: asOfDate } : {}),
    })
  );
  if (trackedSymptoms.length) {
    const newerSessions = completed
      .filter(
        (n) =>
          n.noteMode === 'session' &&
          n.assessmentPayload &&
          compareNotesByClinicalDateDesc(n, latest, visitDates, timeZone) <= 0
      )
      .reverse(); // oldest to newest so latest recorded value wins
    for (const sn of newerSessions) {
      const sp = upcastSessionPayload(sn.assessmentPayload!);
      const sDate = clinicalDateFor(sn, visitDates, timeZone);
      for (const entry of sp.trackedSymptoms ?? []) {
        if (entry.value === undefined) continue;
        const target = trackedSymptoms.find((x) => x.id === entry.id);
        if (target) {
          target.lastValue = entry.value;
          target.lastDate = sDate;
        }
      }
    }
  }

  const active = (p.plan?.goals ?? []).filter(
    (g) => g.description.trim() && (g.status === 'Active' || g.status === 'Progressing')
  );

  const session = completed.find((n) => n.noteMode === 'session' && n.assessmentPayload);
  if (session?.assessmentPayload) {
    const s = upcastSessionPayload(session.assessmentPayload);
    if (
      s.measures &&
      s.measures.length > 0 &&
      compareNotesByClinicalDateDesc(session, latest, visitDates, timeZone) <= 0
    ) {
      const byPin = new Map(s.measures.map((m) => [m.findingId ?? m.name, m]));
      for (let i = 0; i < pins.length; i++) {
        const m = byPin.get(pins[i].id);
        if (m?.value) {
          const baselineVal = pins[i].value;
          pins[i] = {
            ...pins[i],
            value: m.value,
            ...(baselineVal && baselineVal !== m.value ? { previousValue: baselineVal } : {}),
            changed: Boolean(baselineVal && baselineVal !== m.value),
          };
        }
      }
    }
  }

  const asOf = clinicalDateFor(latest, visitDates, timeZone);
  const impression = (p.impression?.workingDiagnosis ?? '').trim() || (p.chiefComplaint.presentingProblem ?? '').trim();
  const precautions = (p.impression?.precautions ?? '').trim();
  const loadText = formatLoadStatus(p.treatment?.loadManagement);
  return {
    noteId: latest.id,
    therapistId: latest.therapistId,
    asOf,
    impression,
    region: regionWithSide(p),
    ...(p.impression?.irritability ? { irritability: p.impression.irritability } : {}),
    ...(p.impression?.prognosis ? { prognosis: p.impression.prognosis } : {}),
    ...(p.plan?.phase ? { phase: p.plan.phase } : {}),
    ...(precautions ? { precautions } : {}),
    pins,
    ...(trackedSymptoms.length ? { trackedSymptoms } : {}),
    ...(loadText ? { loadStatus: { text: loadText, date: asOf } } : {}),
    goals: active.slice(0, PICTURE_MAX_GOALS),
    moreGoals: Math.max(0, active.length - PICTURE_MAX_GOALS),
    ...(p.plan?.nextReview ? { nextReview: p.plan.nextReview } : {}),
    ...sessionFollowUp(notes, today, cadence, visitDates, timeZone, visits),
    reassessDue: reassessmentDue(asOf, p.plan?.nextReview, today),
  };
}
