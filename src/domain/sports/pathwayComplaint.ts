/**
 * What the Start pathway form knows about the operation, written into Chief complaint so it is not asked twice. Only
 * blanks are filled: anything the physio said there stays. Pure.
 */
import { deriveSinceFromIsoDate, surgeryCategoryMatchesRegion } from '../assessment/catalogs';
import { withPrimaryAreas } from '../assessment/complaintSiteEdit';
import type { ChiefComplaintV14 } from '../assessment/payload';
import type { PathwayRecord } from './pathway';
import { weeksSinceSurgery } from './time';

export const ACL_SURGERY = { category: 'Knee', procedure: 'ACL Reconstruction' } as const;

/** Surgery is behind this athlete: the form says post-op, or its date has passed. */
export function hadSurgery(p: Pick<PathwayRecord, 'kind' | 'status' | 'surgeryDate'> | null | undefined, onDate: string): boolean {
  if (!p || p.kind === 'nonop') return false;
  const weeks = weeksSinceSurgery(p.surgeryDate, onDate)?.weeks;
  return weeks === undefined ? p.status !== 'planned_surgery' : weeks >= 0;
}

export function complaintWithSurgery(cc: ChiefComplaintV14, p: PathwayRecord, onDate: string, before?: PathwayRecord): ChiefComplaintV14 {
  const side = p.side === 'R' ? 'Right' : 'Left';
  const post = cc.postSurgical;
  const sameComplaint =
    (!cc.anatomicalRegion || cc.anatomicalRegion === 'Knee') &&
    (!cc.side || cc.side === side || cc.side === 'Bilateral') &&
    (!cc.onset || cc.onset === 'Post-Surgical') &&
    (!post?.category || surgeryCategoryMatchesRegion(post.category, 'Knee')) &&
    (!post?.procedure || /\bacl|cruciate/i.test(post.procedure));
  if (!hadSurgery(p, onDate) || !sameComplaint) return cc;

  // A date that came from the form follows it when the form is corrected.
  const typed = post?.surgeryDate && post.surgeryDate !== before?.surgeryDate ? post.surgeryDate : undefined;
  const surgeryDate = typed ?? p.surgeryDate;
  const next: ChiefComplaintV14 = {
    ...(cc.anatomicalRegion ? cc : withPrimaryAreas(cc, ['knee'])),
    side: cc.side ?? side,
    onset: 'Post-Surgical',
    postSurgical: { ...post, category: post?.category ?? ACL_SURGERY.category, procedure: post?.procedure || ACL_SURGERY.procedure, ...(surgeryDate ? { surgeryDate } : {}) },
  };
  // Asked only of a problem that did not start with an operation.
  delete next.episodePattern;
  const since = surgeryDate ? deriveSinceFromIsoDate(surgeryDate, onDate) : null;
  if (since && (!cc.since || cc.sinceDerivedFrom === 'surgeryDate')) {
    next.since = since.since;
    next.sinceExact = since.sinceExact;
    next.sinceDerivedFrom = 'surgeryDate';
  }
  return next;
}
