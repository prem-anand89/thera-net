import { DEPARTMENT_LABELS, type Department } from './departments';
import { formatAmount, type Paise } from './money';

/** What a day is closed for: one place, or every place the Daybook shows together. */
export type DayClosePlace = Department | 'all';

export interface DayClose {
  /** The cash the Daybook showed when the day was closed. */
  expectedPaise: Paise;
  countedPaise: Paise;
  note: string | null;
  closedAt: string;
  closedByName: string | null;
  /** 1 = counted once; more means it was counted again (the earlier counts are kept on the server). */
  timesCounted: number;
}

export const dayClosePlaceLabel = (place: DayClosePlace) => (place === 'all' ? 'All places' : DEPARTMENT_LABELS[place]);

/** Counted cash against expected, in words. `tone` is for the colour only; the words carry the meaning. */
export function cashDifference(expectedPaise: Paise, countedPaise: Paise): { text: string; tone: 'ok' | 'short' | 'over' } {
  const diff = countedPaise - expectedPaise;
  if (diff === 0) return { text: 'Matches', tone: 'ok' };
  return diff < 0 ? { text: `${formatAmount(-diff)} short`, tone: 'short' } : { text: `${formatAmount(diff)} over`, tone: 'over' };
}

export type DaybookMethod = 'cash' | 'upi' | 'card' | 'other' | 'partner';
export type MethodTotals = Record<DaybookMethod, Paise>;

/** The Daybook's columns: anything that is not cash, UPI, card or the partner is "other". */
export function daybookMethod(method: string): DaybookMethod {
  return method === 'cash' || method === 'upi' || method === 'card' || method === 'partner' ? method : 'other';
}

/** Money by method for each place. What the partner collected never reached the clinic, so it is not in `collected`. */
export function totalsByPlace(
  rows: readonly { place: Department; method: string; amount: Paise }[],
  places: readonly Department[]
): { place: Department; totals: MethodTotals; collected: Paise }[] {
  return places.map((place) => {
    const totals: MethodTotals = { cash: 0, upi: 0, card: 0, other: 0, partner: 0 };
    for (const r of rows) if (r.place === place) totals[daybookMethod(r.method)] += r.amount;
    return { place, totals, collected: totals.cash + totals.upi + totals.card + totals.other };
  });
}
