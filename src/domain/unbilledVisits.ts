import { departmentOf } from './departments';
import { isFullyPartnerCollected } from './paymentMethods';
import { addDaysIso } from './repeatDates';
import type { Visit } from './types';

/** How far back "Give bill" offers a patient's other unbilled visits by default; older ones are listed but left unticked. */
export const RECENT_UNBILLED_DAYS = 60;

type VisitLike = Pick<
  Visit,
  'id' | 'visitDate' | 'actualBillPaise' | 'invoiceId' | 'deleted' | 'location' | 'admissionId' | 'packageGroupId' | 'sessionIndex' | 'packageTotal'
>;

/**
 * The visits "Give bill" can put on one invoice with `anchor` (the visit just saved): the same patient's visits in the
 * same place that are not on an invoice yet. The same rule as ticking visits in Visit history: never an inpatient (ward)
 * session, never a visit paid entirely at the partner's counter, never a ₹0 session of a package that is already
 * invoiced. `recent` (the last RECENT_UNBILLED_DAYS days, and always the anchor) is ticked by default; `older` is offered
 * unticked. Both are oldest first. `partnerPaidByVisit` is what the partner's counter took per visit.
 */
export function unbilledVisitsFor<T extends VisitLike>(input: {
  anchor: T;
  visits: readonly T[];
  partnerPaidByVisit: ReadonlyMap<string, number>;
  today: string;
}): { recent: T[]; older: T[] } {
  const { anchor, visits, partnerPaidByVisit, today } = input;
  const place = departmentOf(anchor);
  const invoicedGroups = new Set(visits.filter((v) => v.invoiceId && v.packageGroupId).map((v) => v.packageGroupId as string));
  const billable = (v: T) =>
    !v.deleted &&
    !v.invoiceId &&
    departmentOf(v) === place &&
    place !== 'ward' &&
    !isFullyPartnerCollected(v.actualBillPaise, partnerPaidByVisit.get(v.id)) &&
    !(v.actualBillPaise === 0 && v.sessionIndex && v.packageTotal && v.packageGroupId && invoicedGroups.has(v.packageGroupId));
  const since = addDaysIso(today, -RECENT_UNBILLED_DAYS);
  const all = visits.filter((v) => v.id !== anchor.id && billable(v));
  const byDate = (a: T, b: T) => a.visitDate.localeCompare(b.visitDate);
  return {
    recent: [anchor, ...all.filter((v) => v.visitDate >= since)].sort(byDate),
    older: all.filter((v) => v.visitDate < since).sort(byDate),
  };
}
