/**
 * The starting payload of a NEW assessment (a first assessment or a re-assessment), built in one place so every way of
 * starting one (opening /notes/new, and "Start my own assessment" after a colleague's draft) behaves identically.
 *  - History is carried forward from the patient's latest completed assessment, marked unconfirmed (red flags are never carried).
 *  - A re-assessment ('followup') also starts from last time's complaint (pain now and course asked fresh) and empty outcome
 *    rows with "last:" beside them, plus last time's goals (each with its status) marked unconfirmed.
 * Pure. (Claude, 2026-11-30)
 */
import { readFm, withFm } from '../fm/fmPayload';
import type { ConsultationNote } from '../types';
import { emptyPayloadV14 } from './catalogs';
import { carryChiefComplaint, hasCarriableComplaint } from './carryForward';
import { carryOutcomes } from './outcomes';
import type { AssessmentPayloadV14 } from './payload';
import { upcastToV14 } from './upcast';

/** The patient's latest completed assessment (never a session note), optionally ignoring one note id. */
export function latestCompletedAssessment(
  notes: readonly ConsultationNote[],
  exceptId?: string
): ConsultationNote | undefined {
  return [...notes]
    .filter((n) => n.id !== exceptId && n.status === 'completed' && n.noteMode !== 'session' && n.assessmentPayload)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
}

export interface FreshAssessment {
  payload: AssessmentPayloadV14;
  /** The latest completed assessment's payload, for the "last:" values; null when there is none. */
  previous: AssessmentPayloadV14 | null;
  /** Date (YYYY-MM-DD) that assessment was last saved; null when there is none. */
  previousDate: string | null;
}

export function buildFreshAssessment(opts: {
  enrollmentId: string;
  mode: 'initial' | 'followup';
  latestSigned: ConsultationNote | undefined;
  /** Clinic today (YYYY-MM-DD) used when re-deriving Since on carry-forward (C12). */
  today?: string;
}): FreshAssessment {
  const { enrollmentId, mode, latestSigned, today } = opts;
  const payload = emptyPayloadV14(enrollmentId, mode);
  const previous = latestSigned?.assessmentPayload ? upcastToV14(latestSigned.assessmentPayload) : null;
  if (latestSigned && previous) {
    const from = latestSigned.updatedAt.slice(0, 10);
    const hasHistory = Boolean(
      previous.history.surgeries?.length ||
        previous.history.traumas?.length ||
        previous.history.previousPainHistory?.length ||
        previous.history.medicalConditions?.length ||
        previous.history.medications?.trim() ||
        previous.history.medicationList?.length ||
        previous.history.treatmentElsewhere?.length ||
        previous.history.allergies?.trim() ||
        previous.history.family?.length
    );
    if (hasHistory) {
      payload.history = previous.history;
      payload.historyCarried = { from, confirmed: false };
    }
    if (mode === 'followup') {
      // The attached pathway (attachedAt, milestones, events, last confirmed phase) continues into the new visit.
      if (previous.pathway) payload.pathway = structuredClone(previous.pathway);
      const carried = carryOutcomes(previous.outcomes);
      if (carried.length) payload.outcomes = carried;
      if (hasCarriableComplaint(previous.chiefComplaint)) {
        payload.chiefComplaint = carryChiefComplaint(previous.chiefComplaint, today);
        payload.chiefComplaintCarried = { from, confirmed: false };
      }
      // Goals ride along with their status so a re-assessment saved without retyping them does not wipe "Active goals" from
      // later session notes. Phase, schedule, review date, discharge reason and the next-visit memo are decided fresh.
      // Focus lenses carry too, so a Neuro / Cardio re-assessment does not reset to MSK only.
      if (previous.lenses) payload.lenses = { ...previous.lenses };
      const goals = (previous.plan.goals ?? []).filter((g) => g.description.trim()).map((g) => ({ ...g }));
      if (goals.length) {
        payload.plan = { ...payload.plan, goals };
        payload.planGoalsCarried = { from, confirmed: false };
      }
      const segments = (readFm(previous)?.segments ?? [])
        .filter((e) => e.role === 'Int' || e.segment === 'CP1' || e.segment === 'CP2' || e.segment === 'CP3')
        .map(({ vrs: _score, ...keep }) => keep);
      if (segments.length) payload.modules = withFm(payload, { version: '1.0', segments }).modules;
    }
  }
  return { payload, previous, previousDate: previous && latestSigned ? latestSigned.updatedAt.slice(0, 10) : null };
}
