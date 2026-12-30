/**
 * FM across an episode (FM plan rev 3.1, §4.3 / §6). Earlier visits are READ from the episode's earlier notes
 * (assessments hold `modules.fm`, session notes hold `fm`), never copied, and are ordered and labelled by each note's
 * CLINICAL date (`clinicalDateFor`), never by when it was last edited. Pure.
 */
import { clinicalDateFor } from '../assessment/clinicalPicture';
import { upcastToV14 } from '../assessment/upcast';
import { cleanFm, readFm, type FmModuleV1 } from './fmPayload';
import type { EarlierVisit } from './fmGrid';
import type { ConsultationNote } from '../types';

/** The FM data a stored note holds (undefined when it has none). */
export function fmOfNote(n: Pick<ConsultationNote, 'noteMode' | 'assessmentPayload'>): FmModuleV1 | undefined {
  const raw = n.assessmentPayload as Record<string, unknown> | null;
  if (!raw) return undefined;
  if (n.noteMode === 'session') return cleanFm(raw.fm);
  return readFm({ modules: raw.modules as never });
}

export interface EpisodeFmOptions {
  enrollmentId: string | null;
  /** The note being edited (never its own earlier visit). */
  exceptId?: string;
  /**
   * Where the current note sits on the clinical timeline. On the same date an assessment comes before a session note
   * (an assessment never counts a same-day session note as earlier); two notes of one kind go by when they were saved.
   */
  before: { date: string; updatedAt: string; kind: 'assessment' | 'session' };
  visitDates?: ReadonlyMap<string, string>;
  zone?: string;
}

const kindOf = (n: Pick<ConsultationNote, 'noteMode'>): 'assessment' | 'session' => (n.noteMode === 'session' ? 'session' : 'assessment');

/** Completed notes of this episode that sit before the current note, with their clinical date. */
function earlierNotes(notes: readonly ConsultationNote[], o: EpisodeFmOptions): { n: ConsultationNote; date: string; kind: 'assessment' | 'session' }[] {
  const out: { n: ConsultationNote; date: string; kind: 'assessment' | 'session' }[] = [];
  for (const n of notes) {
    if (n.status !== 'completed' || !n.assessmentPayload || n.id === o.exceptId) continue;
    // A note with no episode is left out too: nothing says it is about this problem.
    if (o.enrollmentId && n.enrollmentId !== o.enrollmentId) continue;
    const date = clinicalDateFor(n, o.visitDates, o.zone);
    const kind = kindOf(n);
    const sameDayEarlier =
      kind === o.before.kind ? n.updatedAt < o.before.updatedAt : kind === 'assessment'; // assessment before session
    if (!(date < o.before.date || (date === o.before.date && sameDayEarlier))) continue;
    out.push({ n, date, kind });
  }
  return out;
}

/** Earlier visits with graded FM points or movement tests, oldest first (the assessment before a session note on one date). */
export function episodeFmVisits(notes: readonly ConsultationNote[], o: EpisodeFmOptions): EarlierVisit[] {
  const out: EarlierVisit[] = [];
  for (const { n, date, kind } of earlierNotes(notes, o)) {
    const fm = fmOfNote(n);
    if (!fm || !((fm.cells ?? []).some((c) => c.grade) || fm.moVe?.length)) continue;
    out.push({ date, kind, fm });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === b.kind ? 0 : a.kind === 'assessment' ? -1 : 1));
}

/** The episode's latest earlier assessment, with or without FM: its complaint and history feed the FM module on a session note. */
export function latestEpisodeAssessment(notes: readonly ConsultationNote[], o: EpisodeFmOptions): ConsultationNote | undefined {
  const list = earlierNotes(notes, o).filter((x) => x.kind === 'assessment');
  list.sort((a, b) => a.date.localeCompare(b.date) || a.n.updatedAt.localeCompare(b.n.updatedAt));
  return list[list.length - 1]?.n;
}

/** A note's own pain score: a session note's pain today, an assessment's pain now (the stored score as a fallback). */
function painOfNote(n: ConsultationNote, kind: 'assessment' | 'session'): number | undefined {
  const raw = n.assessmentPayload as Record<string, unknown>;
  let v: unknown;
  if (kind === 'session') v = (raw.subjective as { painNrs?: unknown } | undefined)?.painNrs;
  else v = upcastToV14(raw).chiefComplaint.painProfile?.nrs.current;
  if (typeof v !== 'number') v = n.nrsScore;
  return typeof v === 'number' && v >= 0 && v <= 10 ? v : undefined;
}

/** The latest pain score recorded earlier in the episode, with its clinical date (Re-check's "last recorded"). */
export function latestEpisodePain(notes: readonly ConsultationNote[], o: EpisodeFmOptions): { value: number; date: string } | undefined {
  const list = earlierNotes(notes, o).sort(
    (a, b) => a.date.localeCompare(b.date) || (a.kind === b.kind ? a.n.updatedAt.localeCompare(b.n.updatedAt) : a.kind === 'assessment' ? -1 : 1),
  );
  for (let i = list.length - 1; i >= 0; i--) {
    const value = painOfNote(list[i].n, list[i].kind);
    if (value !== undefined) return { value, date: list[i].date };
  }
  return undefined;
}
