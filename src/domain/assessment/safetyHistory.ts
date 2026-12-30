/**
 * The last answer to each medical precaution (blood thinner, implants, pregnancy) across a patient's assessments. Each item
 * is looked up on its own, so a later assessment that skipped one does not hide it, and a session note never clears it.
 * Used by the patient profile and by a new assessment. Highlights only. Pure.
 */
import { upcastPayload } from '../coreAssessment';
import type { ConsultationNote } from '../types';
import { compareNotesByClinicalDateDesc, clinicalDateFor } from './clinicalPicture';
import { PAYLOAD_VERSION_V14, type ScreeningV14 } from './payload';
import { upcastToV14 } from './upcast';

export interface PrecautionAnswer {
  answer: 'Yes' | 'No' | 'N/A';
  details?: string;
  /** Clinical date of the assessment that recorded it (YYYY-MM-DD). */
  on: string;
  /** Known only from an assessment that is not completed yet. */
  fromDraft?: true;
}
export type PrecautionKey = 'bloodThinner' | 'implants' | 'pregnancy';
export type SafetyHistory = Partial<Record<PrecautionKey, PrecautionAnswer>>;

type Found = Pick<PrecautionAnswer, 'answer' | 'details'>;

/** What this assessment itself answered. An answer brought from before and never confirmed is not its own. */
function answersIn(note: ConsultationNote): Partial<Record<PrecautionKey, Found>> {
  const raw = note.assessmentPayload!;
  const yesNo = (yes: boolean, details?: string): Found => ({ answer: yes ? 'Yes' : 'No', ...(yes && details?.trim() ? { details: details.trim() } : {}) });
  if (raw.version === PAYLOAD_VERSION_V14) {
    const s: ScreeningV14 = upcastToV14(raw).screening;
    return {
      ...(s.bloodThinner && !s.unconfirmed?.bloodThinner ? { bloodThinner: yesNo(s.bloodThinner.yes, s.bloodThinner.details) } : {}),
      ...(s.implants && !s.unconfirmed?.implants ? { implants: yesNo(s.implants.yes, s.implants.details) } : {}),
      ...(s.pregnancy ? { pregnancy: { answer: s.pregnancy } } : {}),
    };
  }
  // The first format filled these in as "no", so only a Yes there is an answer.
  const h = upcastPayload(raw).history;
  return {
    ...(h.anticoagulant.onBloodThinner ? { bloodThinner: yesNo(true, h.anticoagulant.details) } : {}),
    ...(h.implants.present ? { implants: yesNo(true, h.implants.details) } : {}),
    ...(h.pregnancyStatus === 'yes' ? { pregnancy: { answer: 'Yes' as const } } : {}),
  };
}

export function safetyHistory(
  notes: readonly ConsultationNote[],
  opts: { exceptId?: string; drafts?: boolean; visitDates?: ReadonlyMap<string, string>; timeZone?: string } = {}
): SafetyHistory {
  const { exceptId, drafts = false, visitDates, timeZone } = opts;
  const sorted = notes
    .filter((n) => n.id !== exceptId && n.noteMode !== 'session' && n.assessmentPayload && n.status !== 'archived')
    .sort((a, b) => compareNotesByClinicalDateDesc(a, b, visitDates, timeZone))
    .map((n) => ({ status: n.status, on: clinicalDateFor(n, visitDates, timeZone), has: answersIn(n) }));
  const out: SafetyHistory = {};
  for (const key of ['bloodThinner', 'implants', 'pregnancy'] as const) {
    const done = sorted.find((n) => n.status === 'completed' && n.has[key]);
    const draft = drafts ? sorted.find((n) => n.status === 'draft' && n.has[key]) : undefined;
    // Completed first. A newer draft counts only when it adds a Yes: a draft never clears a warning.
    const useDraft = draft && (!done || (draft.has[key]!.answer === 'Yes' && done.has[key]!.answer !== 'Yes' && draft.on >= done.on));
    const pick = useDraft ? draft : done;
    if (pick) out[key] = { ...pick.has[key]!, on: pick.on, ...(useDraft ? { fromDraft: true as const } : {}) };
  }
  return out;
}
