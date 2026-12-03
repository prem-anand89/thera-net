/**
 * FM across an episode (FM plan rev 3.1, §4.3 / §6). Earlier visits are READ from the episode's earlier notes
 * (assessments hold `modules.fm`, session notes hold `fm`), never copied, and are ordered and labelled by each note's
 * CLINICAL date (`clinicalDateFor`), never by when it was last edited. Pure.
 */
import { clinicalDateFor } from '../assessment/clinicalPicture';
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
  /** Where the current note sits on the clinical timeline: only notes strictly before it count. */
  before: { date: string; updatedAt: string };
  visitDates?: ReadonlyMap<string, string>;
  zone?: string;
}

/** Earlier visits with graded FM points, oldest first (the assessment before a session note on one date). */
export function episodeFmVisits(notes: readonly ConsultationNote[], o: EpisodeFmOptions): EarlierVisit[] {
  const out: EarlierVisit[] = [];
  for (const n of notes) {
    if (n.status !== 'completed' || !n.assessmentPayload || n.id === o.exceptId) continue;
    if (o.enrollmentId && n.enrollmentId && n.enrollmentId !== o.enrollmentId) continue;
    const date = clinicalDateFor(n, o.visitDates, o.zone);
    if (!(date < o.before.date || (date === o.before.date && n.updatedAt < o.before.updatedAt))) continue;
    const fm = fmOfNote(n);
    if (!fm || !(fm.cells ?? []).some((c) => c.grade)) continue;
    out.push({ date, kind: n.noteMode === 'session' ? 'session' : 'assessment', fm });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === b.kind ? 0 : a.kind === 'assessment' ? -1 : 1));
}
