/**
 * "Current clinical picture" on the Patient Profile: the essentials of the patient's latest COMPLETED assessment,
 * so a therapist can brief themselves in five seconds without opening a note. Pure: it reads notes already loaded,
 * stores nothing, and always carries the date it comes from so an old picture is never read as current.
 * (Claude, 2026-11-30)
 */
import type { ConsultationNote } from '../types';
import type { AssessmentPayloadV14, GoalV14 } from './payload';
import { pinnedMeasures, type PinnedMeasure } from './pins';
import { regionLabel } from './regions';
import { upcastToV14 } from './upcast';

/** The most goals the card lists; the rest are a count. */
export const PICTURE_MAX_GOALS = 3;

export interface PicturePin extends PinnedMeasure {
  /** The same pin's value in the assessment before this one; absent when that assessment had none for it. */
  previousValue?: string;
  /** True only when both have a value and they differ. No direction is implied (a higher ROM is better, a higher pain is not). */
  changed: boolean;
}

export interface ClinicalPicture {
  noteId: string;
  /** Local date (YYYY-MM-DD) the assessment was completed (its last save), shown as "from the assessment of …". */
  asOf: string;
  /** Primary region label with its side, e.g. "Knee (right)". Empty when none was recorded. */
  region: string;
  impression: string;
  irritability?: 'Low' | 'Moderate' | 'High';
  prognosis?: 'Favorable' | 'Guarded' | 'Poor';
  phase?: string;
  pins: PicturePin[];
  /** Active or progressing goals, at most `PICTURE_MAX_GOALS`. */
  goals: GoalV14[];
  /** How many more active goals there are than are listed. */
  moreGoals: number;
  nextReview?: string;
}

function completedAssessments(notes: readonly ConsultationNote[]): ConsultationNote[] {
  return notes
    .filter((n) => n.status === 'completed' && n.noteMode !== 'session' && n.assessmentPayload)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function regionWithSide(p: AssessmentPayloadV14): string {
  const key = p.chiefComplaint.anatomicalRegion;
  if (!key) return '';
  const label = regionLabel(key);
  const side = p.chiefComplaint.side;
  const word = side === 'Right' ? 'right' : side === 'Left' ? 'left' : side === 'Bilateral' ? 'both sides' : side === 'Central' ? 'central' : '';
  return word ? `${label} (${word})` : label;
}

/** The picture from the latest completed assessment, or null when the patient has none. */
export function clinicalPicture(notes: readonly ConsultationNote[]): ClinicalPicture | null {
  const [latest, before] = completedAssessments(notes);
  if (!latest?.assessmentPayload) return null;
  const p = upcastToV14(latest.assessmentPayload);
  const prevByPin = new Map(
    (before?.assessmentPayload ? pinnedMeasures(upcastToV14(before.assessmentPayload)) : []).map((m) => [m.id, m.value])
  );
  const pins: PicturePin[] = pinnedMeasures(p).map((m) => {
    const prev = prevByPin.get(m.id);
    return {
      ...m,
      ...(prev ? { previousValue: prev } : {}),
      changed: Boolean(prev && m.value && prev !== m.value),
    };
  });
  const active = (p.plan?.goals ?? []).filter(
    (g) => g.description.trim() && (g.status === 'Active' || g.status === 'Progressing')
  );
  return {
    noteId: latest.id,
    asOf: latest.updatedAt.slice(0, 10),
    region: regionWithSide(p),
    impression: (p.impression?.workingDiagnosis ?? '').trim(),
    ...(p.impression?.irritability ? { irritability: p.impression.irritability } : {}),
    ...(p.impression?.prognosis ? { prognosis: p.impression.prognosis } : {}),
    ...(p.plan?.phase ? { phase: p.plan.phase } : {}),
    pins,
    goals: active.slice(0, PICTURE_MAX_GOALS),
    moreGoals: Math.max(0, active.length - PICTURE_MAX_GOALS),
    ...(p.plan?.nextReview ? { nextReview: p.plan.nextReview } : {}),
  };
}
