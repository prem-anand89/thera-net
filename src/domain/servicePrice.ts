import { formatAmount, type Paise } from './money';
import type { CatalogItem } from './types';

/** The places a visit can be at ('clinic' is OP). */
export type PricePlace = 'clinic' | 'home' | 'ward';

/**
 * The ONE place that decides what a service costs at a place (plan 2026-12-10, part 2). A single-session service may
 * have its own Home and Inpatient price: `null` / absent means the same as the OP price, and `0` means free there
 * (always `??`, never `||`). A package may too (the price of the whole package at that place): it stays in the place it
 * was bought, so its per-session rate is that place's price divided by the session count.
 */
export function priceAt(
  item: Pick<CatalogItem, 'basePricePaise' | 'sessionCount' | 'homePricePaise' | 'wardPricePaise'>,
  place: PricePlace = 'clinic'
): Paise {
  if (place === 'clinic') return item.basePricePaise;
  const own = place === 'home' ? item.homePricePaise : item.wardPricePaise;
  return own ?? item.basePricePaise;
}

/** True when the service has a price of its own at `place` (so lists can show it). */
export function hasOwnPriceAt(
  item: Pick<CatalogItem, 'homePricePaise' | 'wardPricePaise'>,
  place: 'home' | 'ward'
): boolean {
  const own = place === 'home' ? item.homePricePaise : item.wardPricePaise;
  return own !== null && own !== undefined;
}

/** "Home ₹1,200 · Inpatient free": the place prices a service has of its own, for the Services list. '' when none. */
export function placePricesLine(
  item: Pick<CatalogItem, 'homePricePaise' | 'wardPricePaise'>,
  labels: { home: string; ward: string }
): string {
  return (['home', 'ward'] as const)
    .filter((p) => hasOwnPriceAt(item, p))
    .map((p) => {
      const v = (p === 'home' ? item.homePricePaise : item.wardPricePaise)!;
      return `${labels[p]} ${v === 0 ? 'free' : formatAmount(v)}`;
    })
    .join(' · ');
}
