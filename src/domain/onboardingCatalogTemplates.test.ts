import { describe, expect, it } from 'vitest';
import {
  catalogDraftsReadyToSave,
  zeroCatalogDrafts,
  createStarterCatalogDrafts,
  createDefaultStarterCatalogDrafts,
  restoreStarterDefaultPrices,
  groupCatalogDrafts,
  STARTER_CATALOG_TEMPLATE,
  createBlankStarterCatalogDrafts,
  hasPositivePricedDraft,
  catalogItemsFromDrafts,
  servicesReadyToStart,
} from './onboardingCatalogTemplates';

describe('onboardingCatalogTemplates', () => {
  it('starter template includes single-session and package rows without a hardcoded session count in the package name', () => {
    const drafts = createStarterCatalogDrafts();
    expect(drafts.some((d) => d.sessionCount === 1)).toBe(true);
    const pkg = drafts.find((d) => d.sessionCount > 1);
    expect(pkg?.name).toBe('Physiotherapy Package');
    expect(drafts.every((d) => d.enabled)).toBe(true);
  });

  it('groupCatalogDrafts preserves template and insertion order instead of sorting alphabetically', () => {
    const drafts = createStarterCatalogDrafts();
    expect(drafts).toHaveLength(6);
    const groups = groupCatalogDrafts(drafts);
    expect(groups.get('Consultation')?.map((d) => d.name)).toEqual([
      'Initial Consultation',
    ]);
    expect(groups.get('Physiotherapy')?.map((d) => d.name)).toEqual([
      'Physiotherapy Session',
      'Physiotherapy Package',
      'Manual Therapy Session',
      'Exercise Therapy Session',
      'Modality Session (ultrasound / TENS / IFT)',
    ]);
    expect(drafts.find((d) => d.name === 'Modality Session (ultrasound / TENS / IFT)')?.basePricePaise).toBe(40000);
  });

  it('starter groups are only Consultation and Physiotherapy: none is named after a treatment', () => {
    const groups = [...new Set(createStarterCatalogDrafts().map((d) => d.group))].sort();
    expect(groups).toEqual(['Consultation', 'Physiotherapy']);
  });

  it('createDefaultStarterCatalogDrafts fills suggested prices only for +91 and keeps other countries blank', () => {
    const india = createDefaultStarterCatalogDrafts('+91');
    expect(india).toHaveLength(6);
    expect(india.map((d) => d.basePricePaise)).toEqual([50000, 80000, 350000, 100000, 70000, 40000]);
    expect(india.every((d) => d.suggestedPrice === true)).toBe(true);
    expect(servicesReadyToStart(india, true)).toBe(true);

    const uk = createDefaultStarterCatalogDrafts('+44');
    expect(uk).toHaveLength(6);
    expect(uk.every((d) => d.basePricePaise === null)).toBe(true);
    expect(uk.every((d) => !d.suggestedPrice)).toBe(true);
    expect(servicesReadyToStart(uk, true)).toBe(false);

    const unknown = createDefaultStarterCatalogDrafts(null);
    expect(unknown.every((d) => d.basePricePaise === null)).toBe(true);
  });

  it('restoreStarterDefaultPrices restores +91 defaults while preserving renamed rows, and blanks non-+91', () => {
    const india = createDefaultStarterCatalogDrafts('+91');
    india[0] = { ...india[0], name: 'My First Assessment', basePricePaise: null, suggestedPrice: false };
    const restored = restoreStarterDefaultPrices(india, '+91');
    expect(restored[0].name).toBe('My First Assessment');
    expect(restored[0].basePricePaise).toBe(50000);
    expect(restored[0].suggestedPrice).toBe(true);

    const nonIndia = restoreStarterDefaultPrices(india, '+44');
    expect(nonIndia.every((d) => d.basePricePaise === null)).toBe(true);
  });

  it('requires at least one enabled priced row', () => {
    const drafts = createStarterCatalogDrafts().map((d) => ({
      ...d,
      basePricePaise: null as number | null,
    }));
    expect(catalogDraftsReadyToSave(drafts)).toBe(false);
    drafts[0].basePricePaise = 100;
    expect(catalogDraftsReadyToSave(drafts)).toBe(true);
  });

  it('accepts ₹0 as a price, for a clinic that does not charge patients', () => {
    const blank = createStarterCatalogDrafts().map((d) => ({ ...d, basePricePaise: null as number | null }));
    expect(catalogDraftsReadyToSave(zeroCatalogDrafts(blank))).toBe(true);
    expect(zeroCatalogDrafts(blank).every((d) => d.basePricePaise === 0)).toBe(true);
  });
});

describe('onboarding services (priced above 0)', () => {
  const blank = () => createBlankStarterCatalogDrafts();
  const withPrice = (idx: number, price: number | null, enabled = true) => {
    const d = blank();
    d[idx] = { ...d[idx], basePricePaise: price, enabled };
    return d;
  };
  it('blank drafts have the template length and no prices', () => {
    const d = blank();
    expect(d).toHaveLength(STARTER_CATALOG_TEMPLATE.length);
    expect(d.every((r) => r.basePricePaise === null)).toBe(true);
  });
  it('hasPositivePricedDraft', () => {
    expect(hasPositivePricedDraft(blank())).toBe(false);
    expect(hasPositivePricedDraft(withPrice(0, 0))).toBe(false);
    expect(hasPositivePricedDraft(withPrice(0, 80000, false))).toBe(false);
    expect(hasPositivePricedDraft(withPrice(0, 80000))).toBe(true);
  });
  it('catalogItemsFromDrafts when charging keeps only rows above 0', () => {
    const d = blank();
    d[0] = { ...d[0], basePricePaise: 0 };
    d[1] = { ...d[1], basePricePaise: 80000, enabled: false };
    d[2] = { ...d[2], basePricePaise: 350000 };
    const items = catalogItemsFromDrafts('c1', d, 'now', true);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: d[2].key, clinicId: 'c1', basePricePaise: 350000, sessionCount: 5, active: true, updatedAt: 'now', category: 'Physiotherapy' });
  });
  it('catalogItemsFromDrafts when not charging keeps enabled named rows at 0', () => {
    const d = blank();
    d[1] = { ...d[1], enabled: false };
    d[2] = { ...d[2], name: '  ' };
    const items = catalogItemsFromDrafts('c1', d, 'now', false);
    expect(items).toHaveLength(STARTER_CATALOG_TEMPLATE.length - 2);
    expect(items.every((i) => i.basePricePaise === 0)).toBe(true);
  });
  it('servicesReadyToStart', () => {
    expect(servicesReadyToStart(blank(), false)).toBe(true);
    expect(servicesReadyToStart(blank(), true)).toBe(false);
  });
});
