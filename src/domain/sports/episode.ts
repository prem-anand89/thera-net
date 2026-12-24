/**
 * Episode loader (pure). Takes notes (already fetched; a thin Dexie wrapper can live elsewhere) and
 * returns the completed notes of one enrollment, oldest clinical date first. The whole episode is
 * used even if the pathway was attached later.
 */
import type { ConsultationNote } from '../types';
import {
  noteClinicalDate, readBodyWeight, readMeasures,
  type MeasureReading, type NoteLike,
} from './readMeasure';
import type { PathwayRecord } from './pathway';
import type { WeightPoint } from './derive';

export interface EpisodeNote<N extends NoteLike = NoteLike> {
  note: N;
  /** Clinical date, YYYY-MM-DD. */
  date: string;
}

export interface EpisodeOptions {
  /** visitId to visit date (YYYY-MM-DD), used when a note has no date of its own. */
  visitDates?: ReadonlyMap<string, string>;
  /**
   * The note open in the editor (draft or reopened). It is included so gates and tiles update while the physio
   * types; every other note counts only once completed and closed.
   */
  currentNoteId?: string;
  /** The clinic's time zone: a note with no clinical date or visit falls on the clinic day it was saved. Clinic default when absent. */
  timezone?: string | null;
  /**
   * The attached pathway: a pathway carried into a new treatment episode keeps the results (and healthy baseline) of the
   * episodes it was attached in, and of the pathways it replaced after a re-injury.
   */
  pathway?: Pick<PathwayRecord, 'attachedAt' | 'previousPathways'> | null;
}

type AttachedPathway = { attachedAt?: unknown } | undefined;

/** The enrollments the pathway has been part of, beside the current one. */
function pathwayEnrollments(notes: readonly NoteLike[], pathway: EpisodeOptions['pathway']): Set<string> {
  const keys = new Set([pathway?.attachedAt, ...(pathway?.previousPathways ?? []).map((p) => p.attachedAt)].filter(Boolean));
  const out = new Set<string>();
  if (keys.size === 0) return out;
  for (const n of notes) {
    const at = (n.assessmentPayload?.pathway as AttachedPathway)?.attachedAt;
    if (n.enrollmentId && typeof at === 'string' && keys.has(at)) out.add(n.enrollmentId);
  }
  return out;
}

/** A completed note counts even when reopened for edit only if it is not currently open (reopenedAt null). */
function isFinal(n: NoteLike): boolean {
  return n.status === 'completed' && !n.reopenedAt;
}

/** Completed notes of the enrollment (assessments and session notes), sorted by clinical date then save time. */
export function loadEpisodeNotes<N extends NoteLike = ConsultationNote>(
  notes: readonly N[], enrollmentId: string, opts: EpisodeOptions = {},
): EpisodeNote<N>[] {
  const also = pathwayEnrollments(notes, opts.pathway);
  return notes
    .filter((n) => (n.enrollmentId === enrollmentId || (!!n.enrollmentId && also.has(n.enrollmentId))) && (isFinal(n) || n.id === opts.currentNoteId))
    .map((note) => ({ note, date: noteClinicalDate(note, opts.visitDates, opts.timezone) }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.note.updatedAt.localeCompare(b.note.updatedAt));
}

/** All readings of a measure across the episode, oldest first, optionally only from a date on. */
export function readingsOf(
  episode: readonly EpisodeNote[], measureId: string, sinceDate?: string,
): MeasureReading[] {
  const out: MeasureReading[] = [];
  for (const e of episode) {
    for (const r of readMeasures(e.note, measureId, { date: e.date })) {
      if (sinceDate && r.date < sinceDate) continue;
      out.push({ ...r, noteId: e.note.id });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The newest reading of a measure. Pass `{ fatigued }` to pick fatigued or fresh rows only; by
 * default fresh rows are preferred and fatigued rows are ignored.
 */
export function latestReading(
  episode: readonly EpisodeNote[], measureId: string, sinceDate?: string, fatigued = false,
): MeasureReading | null {
  const all = readingsOf(episode, measureId, sinceDate).filter((r) => !!r.fatigued === fatigued);
  return all.length ? all[all.length - 1]! : null;
}

/** Body weights typed anywhere in the episode, for the "latest within 30 days" fallback. */
export function weightsOf(episode: readonly EpisodeNote[]): WeightPoint[] {
  const out: WeightPoint[] = [];
  for (const e of episode) {
    const kg = readBodyWeight(e.note);
    if (kg !== undefined) out.push({ date: e.date, kg });
  }
  return out;
}
