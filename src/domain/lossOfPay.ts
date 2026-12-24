import { monthDateRange, type FyMonth } from './fiscalYear';
import { leaveRangeLabel, type LeavePart, type LeaveRequest } from './leave';
import { dayText } from './leaveCalendar';
import { roundToRupeeHalfUp, type Paise } from './money';
import type { LossDay, PayAdjustment } from './payAdjustments';
import type { UUID } from './types';

/**
 * Loss of pay: unpaid leave and absences taken off a therapist's fixed pay. One day = the month's fixed pay ÷ the
 * calendar days in that month. What is still open = the month's unpaid leave and absences less the days already on any
 * live loss-of-pay row, whichever month that row sits in. Nothing here deducts; the app only offers.
 */
export interface LossItem {
  id: string;
  why: LossDay['why'];
  days: LossDay[];
  /** Days, a half counting 0.5. */
  count: number;
  amountPaise: Paise;
  /** When the leave last changed (null for an absence). */
  changedAt: string | null;
}

type Half = 'am' | 'pm';
const halves = (p: LeavePart): Half[] => (p === 'full' ? ['am', 'pm'] : [p]);
const slot = (date: string, h: Half) => `${date}:${h}`;
const slotsOf = (days: readonly { date: string; part: LeavePart }[]) => days.flatMap((d) => halves(d.part).map((h) => slot(d.date, h)));
const countOf = (days: readonly { part: LeavePart }[]) => days.reduce((n, d) => n + halves(d.part).length / 2, 0);

/** One day of this fixed pay in this month, not rounded. */
export function dayRatePaise(salaryPaise: Paise, month: FyMonth): number {
  return salaryPaise / Number(monthDateRange(month).to.slice(8));
}

const isUnpaidLeaveOf = (l: LeaveRequest, therapistId: UUID) => l.therapistId === therapistId && l.leaveType === 'unpaid' && l.status === 'approved';

/** What is still open for one therapist in one month: an item per unpaid leave and one per absence, by date. */
export function lossItems(i: {
  therapistId: UUID;
  month: FyMonth;
  /** The fixed pay in force in `month`. */
  salaryPaise: Paise;
  leave: readonly LeaveRequest[];
  absentDates: readonly string[];
  taken: readonly PayAdjustment[];
}): LossItem[] {
  if (!(i.salaryPaise > 0)) return [];
  const { from, to } = monthDateRange(i.month);
  const rate = dayRatePaise(i.salaryPaise, i.month);
  const used = new Set(i.taken.filter((a) => a.therapistId === i.therapistId && !a.deleted).flatMap((a) => slotsOf(a.days ?? [])));
  const out: LossItem[] = [];
  const add = (id: string, why: LossDay['why'], days: readonly { date: string; part: LeavePart }[], changedAt: string | null) => {
    const open: LossDay[] = [];
    for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date))) {
      if (d.date < from || d.date > to) continue;
      const left = halves(d.part).filter((h) => !used.has(slot(d.date, h)));
      if (left.length === 0) continue;
      left.forEach((h) => used.add(slot(d.date, h)));
      open.push({ date: d.date, part: left.length === 2 ? 'full' : left[0], why });
    }
    if (open.length === 0) return;
    const count = countOf(open);
    out.push({ id, why, days: open, count, amountPaise: roundToRupeeHalfUp(rate * count), changedAt });
  };
  for (const l of i.leave) if (isUnpaidLeaveOf(l, i.therapistId)) add(`leave:${l.id}:${from}`, 'unpaid', l.dayList, l.updatedAt ?? l.decidedAt);
  for (const date of i.absentDates) add(`absent:${date}`, 'absent', [{ date, part: 'full' }], null);
  return out.sort((a, b) => a.days[0].date.localeCompare(b.days[0].date));
}

/** Unpaid leave changed after the month was locked; leave skipped before the lock stays skipped. */
export function changedAfter(items: readonly LossItem[], lockedAt: string): LossItem[] {
  return items.filter((i) => i.why === 'unpaid' && i.changedAt !== null && Date.parse(i.changedAt) > Date.parse(lockedAt));
}

/**
 * Deducted days that are no longer unpaid leave or an absence (leave cancelled, attendance corrected). `absentDates`
 * null = attendance could not be read: nothing is said, since any of the days could be an absence.
 */
export function noLongerLost(days: readonly LossDay[], therapistId: UUID, leave: readonly LeaveRequest[], absentDates: readonly string[] | null): LossDay[] {
  if (!absentDates) return [];
  const lost = new Set([
    ...leave.filter((l) => isUnpaidLeaveOf(l, therapistId)).flatMap((l) => slotsOf(l.dayList)),
    ...slotsOf(absentDates.map((date) => ({ date, part: 'full' as const }))),
  ]);
  return days.filter((d) => slotsOf([d]).some((s) => !lost.has(s)));
}

const nextDay = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** "12–13 Nov, 16 Nov (morning)": runs of full days joined, a run never crossing a month. */
export function lossDates(days: readonly LossDay[]): string {
  const runs: { from: string; to: string; part: LeavePart }[] = [];
  for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date))) {
    const last = runs[runs.length - 1];
    if (last && last.part === 'full' && d.part === 'full' && nextDay(last.to) === d.date && last.to.slice(0, 7) === d.date.slice(0, 7)) last.to = d.date;
    else runs.push({ from: d.date, to: d.date, part: d.part });
  }
  return runs.map((r) => `${leaveRangeLabel(r.from, r.to)}${r.part === 'am' ? ' (morning)' : r.part === 'pm' ? ' (afternoon)' : ''}`).join(', ');
}

/** "2 days unpaid leave", "½ day absent". */
export function lossCountText(count: number, why: LossDay['why']): string {
  return `${dayText(count)} ${count > 1 ? 'days' : 'day'} ${why === 'unpaid' ? 'unpaid leave' : 'absent'}`;
}

/** The reason saved with a deduction and shown on the payslip: "2 days unpaid leave, 12–13 Nov; 1 day absent, 21 Nov". */
export function lossNote(days: readonly LossDay[]): string {
  return (['unpaid', 'absent'] as const)
    .map((why) => days.filter((d) => d.why === why))
    .filter((list) => list.length > 0)
    .map((list) => `${lossCountText(countOf(list), list[0].why)}, ${lossDates(list)}`)
    .join('; ');
}
