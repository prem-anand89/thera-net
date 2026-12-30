/**
 * The ACL pathway inside a session note. A session has no assessment cards, so the condition card works on a stand-in
 * assessment payload built from the session and the pathway as it stands, and only what changed is written back:
 * results to `tests`, and the pathway only when this visit changed it (so an ordinary session holds no copy). Pure.
 */
import { latestPathwayNote } from '../assessment/freshAssessment';
import { emptyPayloadV14 } from '../assessment/catalogs';
import type { AssessmentPayloadV14 } from '../assessment/payload';
import { upcastToV14 } from '../assessment/upcast';
import { upcastSessionPayload, type SessionMeasureEntry, type SessionNotePayload } from '../sessionNote';
import type { ConsultationNote } from '../types';
import type { EpisodeNote } from './episode';
import type { PathwayRecord } from './pathway';

/** The stand-in: this session's results and the pathway (the session's own copy, else the one it inherits). `injuryDate` is the complaint's, used when the pathway has none. */
export function sessionAsAssessment(s: SessionNotePayload, inherited: PathwayRecord | null, injuryDate?: string): AssessmentPayloadV14 | null {
  const pathway = s.pathway ?? inherited;
  if (!pathway) return null;
  const base = emptyPayloadV14(s.enrollmentId);
  return {
    ...base,
    pathway,
    ...(injuryDate ? { chiefComplaint: { ...base.chiefComplaint, injuryDate } } : {}),
    objective: { ...base.objective, ...(s.tests?.length ? { tests: s.tests } : {}) },
    ...(s.outcomes?.length ? { outcomes: s.outcomes } : {}),
    // Read by readMeasure / readBodyWeight, which know a session's own fields.
    ...({ ...(s.measures ? { measures: s.measures } : {}), ...(s.weightKg !== undefined ? { weightKg: s.weightKg } : {}) } as object),
  };
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

const idOf = (m: SessionMeasureEntry) => m.measureId ?? m.findingId;

/** A pinned measure without today's figures: the same test was just typed in the goals list, and one note holds one result. */
function emptied(m: SessionMeasureEntry): SessionMeasureEntry {
  const { right: _r, left: _l, afterValue: _a, carried: _c, measuredOn: _m, ...rest } = m;
  void [_r, _l, _a, _c, _m];
  return { ...rest, value: '' };
}

/** Writes a change made on the stand-in back to the session. */
export function applyToSession(
  s: SessionNotePayload, inherited: PathwayRecord | null, change: (p: AssessmentPayloadV14) => AssessmentPayloadV14,
): SessionNotePayload {
  const before = sessionAsAssessment(s, inherited);
  if (!before) return s;
  const after = change(before);
  if (after === before) return s;
  const next: SessionNotePayload = { ...s };
  if (after.pathway && !same(after.pathway, inherited)) next.pathway = after.pathway;
  else delete next.pathway;
  if (after.objective.tests?.length) {
    next.tests = after.objective.tests;
    if (after.pathway) next.testsInvolvedSide = after.pathway.side;
  } else {
    delete next.tests;
    delete next.testsInvolvedSide;
  }
  if (after.outcomes !== before.outcomes) {
    if (after.outcomes?.length) next.outcomes = after.outcomes;
    else delete next.outcomes;
  }
  const typed = new Set((next.tests ?? []).filter((t) => !t.fatigued && !(s.tests ?? []).includes(t)).map((t) => t.measureId));
  if (typed.size && s.measures?.some((m) => typed.has(idOf(m) ?? ''))) {
    next.measures = s.measures.map((m) => (typed.has(idOf(m) ?? '') ? emptied(m) : m));
  }
  return next;
}

/** The pinned measures changed: a test row of a measure just typed there gives way to it. */
export function applyMeasures(s: SessionNotePayload, measures: SessionMeasureEntry[]): SessionNotePayload {
  const old = s.measures ?? [];
  const typed = new Set(measures.filter((m) => !old.includes(m) && !m.carried && !m.measuredOn && (m.value || m.right || m.left)).map(idOf));
  const tests = (s.tests ?? []).filter((t) => t.fatigued || !typed.has(t.measureId));
  const next: SessionNotePayload = { ...s, measures };
  if (tests.length) next.tests = tests;
  else {
    delete next.tests;
    delete next.testsInvolvedSide;
  }
  return next;
}

/**
 * What the phase report reads for a session note: this visit's results and pathway, with the complaint, impression and
 * limits of the latest assessment before it. `upTo` is the episode up to and including the note.
 */
export function reportPayloadOf(note: ConsultationNote, upTo: readonly EpisodeNote<ConsultationNote>[]): AssessmentPayloadV14 | null {
  if (!note.assessmentPayload) return null;
  if (note.noteMode !== 'session') return upcastToV14(note.assessmentPayload);
  const before = upTo.map((e) => e.note).filter((n) => n.id !== note.id);
  const inherited = (latestPathwayNote(before, note.enrollmentId)?.assessmentPayload?.pathway as PathwayRecord | undefined) ?? null;
  const own = sessionAsAssessment(upcastSessionPayload(note.assessmentPayload), inherited);
  const last = [...before].reverse().find((n) => n.noteMode !== 'session' && n.assessmentPayload);
  if (!own || !last) return own;
  const from = upcastToV14(last.assessmentPayload!);
  return { ...own, chiefComplaint: from.chiefComplaint, impression: from.impression, treatment: from.treatment };
}
