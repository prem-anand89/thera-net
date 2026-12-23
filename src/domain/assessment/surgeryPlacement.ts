/**
 * Where a surgery belongs: in the complaint (it started today's problem) or in History (it did not), and which History
 * surgeries are recent enough to matter for today's treatment. Highlights only; nothing here blocks (owner, 2026-12-22).
 */
import { deriveSinceFromIsoDate, surgeryCategoryMatchesRegion, surgRegionOf } from './catalogs';
import { historyAreaFields } from './complaintAreas';
import type { AssessmentPayloadV14, ChiefComplaintV14, ComplaintAreaKey, HistoryV14 } from './payload';

/**
 * "Recent · 3 weeks ago" for a surgery in the last 12 weeks, else null. A month-only date reads "≈ 5 weeks ago";
 * a year alone is too vague to call recent.
 */
export function recentSurgeryLabel(date: string | undefined, today: string): string | null {
  const derived = date && date.length > 4 ? deriveSinceFromIsoDate(date, today) : null;
  // deriveSinceFromIsoDate counts in days or weeks up to 12 weeks, then in months.
  if (!derived || (derived.sinceExact.unit !== 'days' && derived.sinceExact.unit !== 'weeks')) return null;
  return `Recent · ${derived.readout.split(' · ')[0]}`;
}

/** "After surgery" was chosen but the surgery is in another part of the body from the complaint. */
export function isSurgeryElsewhere(cc: ChiefComplaintV14): boolean {
  const category = cc.postSurgical?.category;
  return Boolean(
    cc.onset === 'Post-Surgical' &&
      category &&
      cc.anatomicalRegion &&
      !surgeryCategoryMatchesRegion(category, cc.anatomicalRegion),
  );
}

const CATEGORY_AREA: Readonly<Record<string, ComplaintAreaKey>> = { Abdomen: 'abdomen', Chest: 'chest' };

/**
 * The surgery did not start the problem: it becomes a History row (date, place, procedure), and the complaint goes back
 * to "onset not chosen" so the right one can be picked. A Since worked out from the surgery date goes with it.
 */
export function moveSurgeryToHistory(p: AssessmentPayloadV14): AssessmentPayloadV14 {
  const post = p.chiefComplaint.postSurgical;
  const cc: ChiefComplaintV14 = { ...p.chiefComplaint };
  delete cc.postSurgical;
  delete cc.onset;
  if (cc.sinceDerivedFrom === 'surgeryDate') {
    delete cc.since;
    delete cc.sinceExact;
    delete cc.sinceDerivedFrom;
  }
  const category = post?.category ?? '';
  const region = surgRegionOf(category);
  const area = CATEGORY_AREA[category];
  const detail =
    post?.procedure && post.procedure !== 'Other…' ? post.procedure : post?.surgeryType?.trim() || undefined;
  const row: NonNullable<HistoryV14['surgeries']>[number] = {
    ...(post?.surgeryDate ? { date: post.surgeryDate } : {}),
    ...(area ? historyAreaFields(area) : region ? { region } : {}),
    ...(detail ? { detail } : {}),
  };
  return {
    ...p,
    chiefComplaint: cc,
    history: { ...p.history, surgeries: [...(p.history.surgeries ?? []), row] },
    ...(p.statements?.noRelevantHistory
      ? { statements: { ...p.statements, noRelevantHistory: undefined } }
      : {}),
    ...(p.template?.source === 'auto' ? { template: undefined } : {}),
  };
}
