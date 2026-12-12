import { describe, expect, it } from 'vitest';
import { hasOwnPriceAt, placePricesLine, priceAt } from './servicePrice';

const session = { basePricePaise: 80000, sessionCount: 1 };

describe('priceAt', () => {
  it('uses the OP price at the clinic and where no place price is set', () => {
    expect(priceAt({ ...session, homePricePaise: 120000 }, 'clinic')).toBe(80000);
    expect(priceAt(session, 'home')).toBe(80000);
    expect(priceAt({ ...session, homePricePaise: null }, 'home')).toBe(80000);
  });
  it('uses the place price, and ₹0 means free there (not "same as OP")', () => {
    expect(priceAt({ ...session, homePricePaise: 120000 }, 'home')).toBe(120000);
    expect(priceAt({ ...session, wardPricePaise: 0 }, 'ward')).toBe(0);
    expect(priceAt({ ...session, wardPricePaise: 0 }, 'home')).toBe(80000);
  });
  it('a package has a price per place, and the OP price where none is set', () => {
    const pkg = { basePricePaise: 350000, sessionCount: 5, homePricePaise: 500000, wardPricePaise: null };
    expect(priceAt(pkg, 'clinic')).toBe(350000);
    expect(priceAt(pkg, 'home')).toBe(500000);
    expect(priceAt(pkg, 'ward')).toBe(350000);
    expect(hasOwnPriceAt(pkg, 'home')).toBe(true);
    expect(hasOwnPriceAt(pkg, 'ward')).toBe(false);
  });
  it('hasOwnPriceAt is true for a set price, ₹0 included', () => {
    expect(hasOwnPriceAt({ homePricePaise: 0 }, 'home')).toBe(true);
    expect(hasOwnPriceAt({ homePricePaise: null }, 'home')).toBe(false);
  });
});

describe('placePricesLine', () => {
  it('lists only the places with a price of their own', () => {
    const labels = { home: 'Home', ward: 'IP' };
    expect(placePricesLine({ sessionCount: 1 }, labels)).toBe('');
    expect(placePricesLine({ homePricePaise: 120000, wardPricePaise: 0 }, labels)).toMatch(/^Home .*1,200 · IP free$/);
  });
});
