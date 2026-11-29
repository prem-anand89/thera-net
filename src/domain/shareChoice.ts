/**
 * The one "+ Share" control on a service row (New Visit and the visit editor).
 *
 * A colleague on a service is stored in one of two existing ways, and nothing about storage changes:
 *  - **did this service**: `assistingTherapistId` = them. They are the line's deliverer, so they get the whole line's
 *    net, its time and the clinical credit (`deliverer()` in `visitLines.ts`).
 *  - **helped, with a percentage**: `sessionShare` = { therapistId, pct }. They get that % of the line's net (rounded
 *    half-up to the rupee); whoever did the service keeps the rest. Money only. On a package line the money moves
 *    through package attribution instead, never through `autoCredits`.
 *
 * Until now the form had two controls ("Done by" and "Share"). This module is the single place the new control turns
 * a choice into those two fields and back, so the form, the editor and the tests agree. Pure: no storage, no UI.
 * (Claude, 2026-11-30)
 */
import type { UUID } from './types';

export interface ShareFields {
  /** null = the visit's primary does the service. */
  assistingTherapistId: UUID | null;
  /** `pct` may be NaN while a custom percentage is still being typed (the form's existing "pending" state). */
  sessionShare?: { therapistId: UUID; pct: number } | null;
}

export type ShareChoice =
  | { kind: 'did'; therapistId: UUID }
  | { kind: 'pct'; therapistId: UUID; pct: number };

/** The quick percentages offered next to "Custom %". */
export const SHARE_PCT_CHIPS = [50, 30, 20] as const;

export const SHARE_PCT_MIN = 1;
export const SHARE_PCT_MAX = 99;

/** A whole number from 1 to 99. NaN (still typing) is not valid; callers show a prompt for it. */
export function isValidSharePct(pct: number): boolean {
  return Number.isInteger(pct) && pct >= SHARE_PCT_MIN && pct <= SHARE_PCT_MAX;
}

/** Who does the service: the tagged therapist, else the visit's primary. */
export function runnerOf(fields: Pick<ShareFields, 'assistingTherapistId'>, primaryId: UUID): UUID {
  return fields.assistingTherapistId ?? primaryId;
}

/**
 * A service row can legitimately hold both ("BM did it and Sama helped at 30%"), so the control shows what is stored:
 * up to two chips, a "did" chip then a "pct" chip. Nothing stored → no chips (the control shows "+ Share").
 */
export function shareChips(fields: ShareFields): ShareChoice[] {
  const out: ShareChoice[] = [];
  if (fields.assistingTherapistId) out.push({ kind: 'did', therapistId: fields.assistingTherapistId });
  if (fields.sessionShare) {
    out.push({ kind: 'pct', therapistId: fields.sessionShare.therapistId, pct: fields.sessionShare.pct });
  }
  return out;
}

/** Therapists who can be chosen for this row: active, and not the one who already does the service. */
export function shareCandidates<T extends { id: UUID; active: boolean }>(
  therapists: readonly T[],
  fields: Pick<ShareFields, 'assistingTherapistId'>,
  primaryId: UUID,
): T[] {
  const runner = runnerOf(fields, primaryId);
  return therapists.filter((t) => t.active && t.id !== runner);
}

/**
 * Applies a choice and returns the row's two fields. Rules (the same ones the old two controls enforced):
 *  - "did" by the visit's primary clears the tag (null = the primary); the visit's primary can't be "tagged".
 *  - a percentage can't go to the therapist who does the service; it is dropped instead.
 *  - choosing "did" for someone who currently holds the percentage drops that percentage (nobody shares with the
 *    person who now does it).
 *  - choosing a percentage replaces any earlier percentage; choosing "did" replaces any earlier "did".
 *  - the other kind is left alone, so "did" + "pct" together (two colleagues) stays possible and is never merged.
 */
export function applyShareChoice(fields: ShareFields, choice: ShareChoice, primaryId: UUID): ShareFields {
  if (choice.kind === 'did') {
    const assistingTherapistId = choice.therapistId === primaryId ? null : choice.therapistId;
    const runner = assistingTherapistId ?? primaryId;
    const keepShare = fields.sessionShare && fields.sessionShare.therapistId !== runner ? fields.sessionShare : null;
    return { assistingTherapistId, sessionShare: keepShare };
  }
  const runner = runnerOf(fields, primaryId);
  if (choice.therapistId === runner) return { assistingTherapistId: fields.assistingTherapistId, sessionShare: null };
  return {
    assistingTherapistId: fields.assistingTherapistId,
    sessionShare: { therapistId: choice.therapistId, pct: choice.pct },
  };
}

/** Removes one kind of colleague from the row (the × on a chip). */
export function clearShareKind(fields: ShareFields, kind: ShareChoice['kind'], primaryId: UUID): ShareFields {
  if (kind === 'did') {
    // Back to the visit's primary doing it; a percentage that was going to the primary no longer makes sense.
    const keep = fields.sessionShare && fields.sessionShare.therapistId !== primaryId ? fields.sessionShare : null;
    return { assistingTherapistId: null, sessionShare: keep };
  }
  return { assistingTherapistId: fields.assistingTherapistId, sessionShare: null };
}
