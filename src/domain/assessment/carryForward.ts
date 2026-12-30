/**
 * Re-assessment carry-forward of the Chief complaint (owner, 2026-11-27).
 *
 * On a re-assessment the editor starts from the last completed assessment's
 * complaint and shows it as one summary with "Still the same" / "Update".
 * Copied: everything the therapist recorded last time, except what changes
 * between visits and must be asked fresh:
 *   - pain now, best and worst (`painProfile.nrs`), and each secondary complaint's pain score (shown as "last:" instead)
 *   - course (`trend`)
 * "Since" is worked out again from the injury / surgery date when it was
 * derived from one; otherwise last time's answer is kept.
 * Red flags are never carried (they live in Safety, not here).
 */
import { deriveSinceFromIsoDate } from './catalogs';
import type { ChiefComplaintV14 } from './payload';

export function carryChiefComplaint(
  prev: ChiefComplaintV14,
  today: Date | string = new Date()
): ChiefComplaintV14 {
  const next: ChiefComplaintV14 = structuredClone(prev);
  delete next.trend;
  if (next.painProfile?.nrs) {
    next.painProfile = { ...next.painProfile, nrs: {} };
  }
  if (next.secondaryComplaints?.length) {
    next.secondaryComplaints = next.secondaryComplaints.map(({ nrs: _nrs, severity: _severity, ...keep }) => keep);
  }
  const date =
    next.sinceDerivedFrom === 'surgeryDate'
      ? next.postSurgical?.surgeryDate
      : next.sinceDerivedFrom === 'injuryDate'
        ? next.injuryDate
        : undefined;
  if (date) {
    const derived = deriveSinceFromIsoDate(date, today);
    if (derived) {
      next.since = derived.since;
      next.sinceExact = derived.sinceExact;
    }
  }
  if (next.trackedSymptoms?.length) {
    next.trackedSymptoms = next.trackedSymptoms.map(({ id, label, measure }) => ({
      id,
      label,
      measure,
    }));
  }
  return next;
}

/** Whether a previous complaint has anything worth carrying. */
export function hasCarriableComplaint(cc: ChiefComplaintV14 | undefined): boolean {
  if (!cc) return false;
  return Boolean(
    cc.presentingProblem?.trim() ||
      cc.anatomicalRegion ||
      cc.complaintAreas?.length ||
      cc.primaryComplaint?.length ||
      cc.onset ||
      cc.limitedActivities?.some((a) => a.trim()),
  );
}
