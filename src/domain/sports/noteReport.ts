/** The phase report of one note, from the notes and visits on the device. Pure. */
import { latestPathwayNote } from '../assessment/freshAssessment';
import { PAYLOAD_VERSION_V14 } from '../assessment/payload';
import type { ConsultationNote } from '../types';
import { loadEpisodeNotes } from './episode';
import type { PathwayRecord } from './pathway';
import { noteClinicalDate } from './readMeasure';
import { buildPhaseReport, criteriaLine, type PhaseReport } from './report';
import { reportPayloadOf } from './sessionPathway';

interface Input {
  note: ConsultationNote | undefined;
  /** Every note of the patient on this device. */
  notes: readonly ConsultationNote[] | undefined;
  visits: readonly { id?: string; visitDate?: string }[] | undefined;
  timezone: string;
}

export const isCompletedNote = (n: Pick<ConsultationNote, 'status' | 'reopenedAt'> | undefined): boolean => Boolean(n && n.status === 'completed' && !n.reopenedAt);

/** Null for a note that is not completed, is an older format, or has no ACL pathway. */
export function phaseReportOfNote({ note, notes, visits, timezone }: Input): PhaseReport | null {
  if (!note || !isCompletedNote(note) || !note.enrollmentId || (note.noteMode !== 'session' && note.assessmentPayload?.version !== PAYLOAD_VERSION_V14)) return null;
  const visitDates = new Map<string, string>();
  for (const v of visits ?? []) if (v.id && v.visitDate) visitDates.set(v.id, v.visitDate);
  const own = note.assessmentPayload?.pathway as PathwayRecord | undefined;
  const all = [...(notes ?? [])];
  const pathway = own ?? (note.noteMode === 'session' ? (latestPathwayNote(all, note.enrollmentId)?.assessmentPayload?.pathway as PathwayRecord | undefined) : undefined);
  const episode = loadEpisodeNotes(all, note.enrollmentId, { visitDates, timezone, pathway });
  const upTo = episode.slice(0, episode.findIndex((e) => e.note.id === note.id) + 1 || episode.length);
  const payload = reportPayloadOf(note, upTo);
  return payload ? buildPhaseReport({ payload, episode: upTo, noteId: note.id, noteDate: noteClinicalDate(note, visitDates, timezone) }) : null;
}

/** The criteria count for the note's own print; nothing where the patient's notes are not on the device, since a count without them would be wrong. */
export function noteCriteriaLine(i: Input): string | undefined {
  if (!i.note || !i.notes?.some((n) => n.id === i.note!.id)) return undefined;
  const report = phaseReportOfNote(i);
  return report ? criteriaLine(report) : undefined;
}
