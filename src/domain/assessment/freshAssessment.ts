/**
 * The starting payload of a NEW assessment (a first assessment or a re-assessment), built in one place so every way of
 * starting one (opening /notes/new, and "Start my own assessment" after a colleague's draft) behaves identically.
 *  - History is carried forward from the patient's latest completed assessment, marked unconfirmed (red flags are never carried).
 *  - A blood thinner or implant answered Yes before is brought in, marked unconfirmed. A No, and pregnancy, are only shown
 *    beside the question ("last time"), never filled in.
 *  - A re-assessment ('followup') also starts from last time's complaint (pain now and course asked fresh) and empty outcome
 *    rows with "last:" beside them, plus last time's goals (each with its status) marked unconfirmed.
 * Pure. (Claude, 2026-11-30)
 */
import { readFm, withFm } from '../fm/fmPayload';
import type { PathwayRecord } from '../sports/pathway';
import type { ConsultationNote } from '../types';
import { emptyPayloadV14 } from './catalogs';
import { carryChiefComplaint, hasCarriableComplaint } from './carryForward';
import { clinicalDateFor, compareNotesByClinicalDateDesc } from './clinicalPicture';
import { carryOutcomes } from './outcomes';
import type { AssessmentPayloadV14 } from './payload';
import type { SafetyHistory } from './safetyHistory';
import { upcastToV14 } from './upcast';

export interface NoteOrder {
  exceptId?: string;
  visitDates?: ReadonlyMap<string, string>;
  timeZone?: string;
  /** Only assessments before this one: an earlier day, or the same day and saved earlier. */
  before?: { date: string; updatedAt?: string };
}

/** The patient's latest completed assessment by clinical date (never a session note); the last save only settles a tie. */
export function latestCompletedAssessment(
  notes: readonly ConsultationNote[],
  { exceptId, visitDates, timeZone, before }: NoteOrder = {}
): ConsultationNote | undefined {
  return notes
    .filter((n) => n.id !== exceptId && n.status === 'completed' && n.noteMode !== 'session' && n.assessmentPayload)
    .filter((n) => !before || isBefore(n, before, visitDates, timeZone))
    .sort((a, b) => compareNotesByClinicalDateDesc(a, b, visitDates, timeZone))[0];
}

/** Whether a note comes before another in clinical order. Without `updatedAt` everything on the same day counts. */
export function isBefore(
  note: ConsultationNote,
  before: NonNullable<NoteOrder['before']>,
  visitDates?: ReadonlyMap<string, string>,
  timeZone?: string
): boolean {
  const date = clinicalDateFor(note, visitDates, timeZone);
  return date < before.date || (date === before.date && note.updatedAt < (before.updatedAt ?? '\uffff'));
}

/** The patient left or was referred back: that pathway stays with its own episode and is not brought into a new one. */
const ENDED: readonly PathwayRecord['status'][] = ['discharged', 'referred_back'];

const pathwayIn = (n: ConsultationNote): PathwayRecord | undefined => {
  const p = n.assessmentPayload?.pathway as PathwayRecord | undefined;
  return p?.status ? p : undefined;
};
const steps = (p: PathwayRecord) => (p.events?.length ?? 0) + (p.confirmations?.length ?? 0);

/**
 * The completed note that holds the pathway as it stands now: an assessment, or a session note that changed it (a move on
 * from an ordinary visit). Looked up on its own because an unrelated assessment (a sore shoulder in between) has none, and
 * the pathway must not be lost behind it. Every change adds an event, so of the copies of one pathway the one with most
 * recorded wins, then the last saved: saving an old assessment again never takes back a later move. Another episode's
 * pathway counts only while it is still open or cleared.
 */
export function latestPathwayNote(
  notes: readonly ConsultationNote[],
  enrollmentId: string | null | undefined,
  exceptId?: string
): ConsultationNote | undefined {
  const newest = new Map<string, ConsultationNote>();
  for (const n of notes) {
    const p = pathwayIn(n);
    if (!p || n.id === exceptId || n.status !== 'completed') continue;
    const held = newest.get(p.attachedAt);
    const by = held ? steps(p) - steps(pathwayIn(held)!) : 1;
    if (!held || by > 0 || (by === 0 && n.updatedAt > held.updatedAt)) newest.set(p.attachedAt, n);
  }
  return [...newest.values()]
    .filter((n) => n.enrollmentId === enrollmentId || !ENDED.includes(pathwayIn(n)!.status))
    .sort((a, b) => (pathwayIn(b)!.attachedAt ?? '').localeCompare(pathwayIn(a)!.attachedAt ?? ''))[0];
}

export interface FreshAssessment {
  payload: AssessmentPayloadV14;
  /** The latest completed assessment's payload, for the "last:" values; null when there is none. */
  previous: AssessmentPayloadV14 | null;
  /** Clinical date (YYYY-MM-DD) of that assessment; null when there is none. */
  previousDate: string | null;
}

export function buildFreshAssessment(opts: {
  enrollmentId: string;
  mode: 'initial' | 'followup';
  latestSigned: ConsultationNote | undefined;
  /** Clinical date of `latestSigned`, when the caller knows the visits' dates. */
  latestSignedOn?: string;
  /** The day of the new assessment (YYYY-MM-DD), stamped on it. */
  clinicalDate?: string;
  /** Where the pathway comes from (`latestPathwayNote`). */
  pathwayFrom?: ConsultationNote;
  /** Clinic today (YYYY-MM-DD) used when re-deriving Since on carry-forward (C12). */
  today?: string;
  /** The last answers to the medical precautions (`safetyHistory`, completed assessments only). */
  safety?: SafetyHistory;
}): FreshAssessment {
  const { enrollmentId, mode, latestSigned, latestSignedOn, clinicalDate, pathwayFrom, today, safety } = opts;
  const payload = emptyPayloadV14(enrollmentId, mode);
  if (clinicalDate) payload.clinicalDate = clinicalDate;
  // The attached pathway (attachedAt, milestones, events, last confirmed phase) continues into the new visit, also into a
  // new treatment episode.
  const pathway = pathwayFrom ? pathwayIn(pathwayFrom) : undefined;
  if (pathway) payload.pathway = structuredClone(pathway);
  for (const key of ['bloodThinner', 'implants'] as const) {
    const was = safety?.[key];
    if (was?.answer !== 'Yes') continue;
    payload.screening = {
      ...payload.screening,
      [key]: { yes: true, ...(was.details ? { details: was.details } : {}) },
      unconfirmed: { ...payload.screening.unconfirmed, [key]: was.on },
    };
  }
  const previous = latestSigned?.assessmentPayload ? upcastToV14(latestSigned.assessmentPayload) : null;
  if (latestSigned && previous) {
    const from = latestSignedOn ?? clinicalDateFor(latestSigned);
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
  return { payload, previous, previousDate: previous && latestSigned ? (latestSignedOn ?? clinicalDateFor(latestSigned)) : null };
}
