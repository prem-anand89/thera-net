/**
 * "Clinical picture" on the Patient Profile: a compact summary of where the patient stands, built from notes already
 * loaded. Its anchor is the latest COMPLETED assessment (drafts never count) and it always carries that assessment's
 * date, so an old picture is never read as current. It adds the latest completed session note, the recent pain scores
 * and whether a re-assessment is due. Pure: stores nothing, reads no clock (the caller passes today in the clinic's
 * zone). The home program's adherence is NOT here: the card reads it from the existing HEP data (`computeProgramAdherence`).
 * (Claude, 2026-11-30)
 */
import type { ConsultationNote } from '../types';
import { upcastSessionPayload, type SessionAssessment, type SessionPlan } from '../sessionNote';
import type { AssessmentPayloadV14, GoalV14 } from './payload';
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
  /** '' when not recorded. Labels: SESSION_ASSESSMENT_OPTIONS. */
  response: SessionAssessment;
  /** '' when not recorded. Labels: SESSION_PLAN_OPTIONS. */
  plan: SessionPlan;
  oneLiner: string;
}

export type ReassessReason = 'review-date-passed' | 'over-6-weeks';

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
}

const byNewest = (a: ConsultationNote, b: ConsultationNote) => b.updatedAt.localeCompare(a.updatedAt);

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

/**
 * The picture, or null when the patient has no completed assessment (the card is then hidden and the header's
 * New assessment leads). `today` is the clinic-zone date (YYYY-MM-DD).
 */
export function clinicalPicture(notes: readonly ConsultationNote[], today: string): ClinicalPicture | null {
  const completed = notes.filter((n) => n.status === 'completed').slice().sort(byNewest);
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
  const active = (p.plan?.goals ?? []).filter(
    (g) => g.description.trim() && (g.status === 'Active' || g.status === 'Progressing')
  );

  const session = completed.find((n) => n.noteMode === 'session' && n.assessmentPayload);
  let lastSession: PictureLastSession | undefined;
  if (session?.assessmentPayload) {
    const s = upcastSessionPayload(session.assessmentPayload);
    lastSession = {
      noteId: session.id,
      date: session.updatedAt.slice(0, 10),
      therapistId: session.therapistId,
      painNrs: s.subjective.painNrs ?? session.nrsScore ?? null,
      response: s.assessment,
      plan: s.plan,
      oneLiner: s.subjective.oneLiner.trim(),
    };
  }

  const pain = completed
    .filter((n) => typeof n.nrsScore === 'number' && Number.isFinite(n.nrsScore))
    .slice(0, PICTURE_PAIN_POINTS)
    .map((n) => n.nrsScore as number)
    .reverse();

  const asOf = latest.updatedAt.slice(0, 10);
  const impression = (p.impression?.workingDiagnosis ?? '').trim() || (p.chiefComplaint.presentingProblem ?? '').trim();
  const precautions = (p.impression?.precautions ?? '').trim();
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
    goals: active.slice(0, PICTURE_MAX_GOALS),
    moreGoals: Math.max(0, active.length - PICTURE_MAX_GOALS),
    ...(p.plan?.nextReview ? { nextReview: p.plan.nextReview } : {}),
    ...(lastSession ? { lastSession } : {}),
    painTrend: pain.length >= 2 ? pain : [],
    reassessDue: reassessmentDue(asOf, p.plan?.nextReview, today),
  };
}
