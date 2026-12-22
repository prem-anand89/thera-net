/**
 * Participation status per note (spec section 5, athlete card): what the athlete is doing in their sport right now.
 * Asked fresh in every note, never carried forward. Stored as `participation` on an assessment or a session note.
 */
import type { EpisodeNote } from './episode';

export const PARTICIPATION_STATUSES = ['full', 'modified', 'out'] as const;
export type ParticipationStatus = (typeof PARTICIPATION_STATUSES)[number];

export const PARTICIPATION_LABELS: Record<ParticipationStatus, string> = {
  full: 'Full training',
  modified: 'Modified',
  out: 'Rehab only / out of sport',
};

export function isParticipationStatus(v: unknown): v is ParticipationStatus {
  return typeof v === 'string' && (PARTICIPATION_STATUSES as readonly string[]).includes(v);
}

export interface LatestParticipation {
  status: ParticipationStatus;
  /** Clinical date of the note that recorded it (YYYY-MM-DD). */
  date: string;
  noteId: string;
}

/**
 * The most recent recorded participation in the episode (notes oldest first, as `loadEpisodeNotes` returns them).
 * A note that did not ask the question is skipped; unknown values are ignored.
 */
export function latestParticipation(episode: readonly EpisodeNote[]): LatestParticipation | null {
  let best: LatestParticipation | null = null;
  for (const e of episode) {
    const p = e.note.assessmentPayload;
    const v = p && typeof p === 'object' ? (p as Record<string, unknown>).participation : undefined;
    if (!isParticipationStatus(v)) continue;
    if (!best || e.date >= best.date) best = { status: v, date: e.date, noteId: e.note.id };
  }
  return best;
}
