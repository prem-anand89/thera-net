import { TIERS } from '@/features/platformAdmin/priceChange';
import type { AdminPrices } from '@/services/platformAdminService';
import { startingPlanNumbers } from './planNumbers';

export const first = startingPlanNumbers();
export const prices = (over: Partial<AdminPrices> = {}): AdminPrices => ({
  today: '2027-02-10',
  versions: [
    ...TIERS.map((tier) => ({ ...first.plans[tier], tier, startsOn: '2026-01-01' })),
    { ...first.plans.solo, monthlyPaise: 42900, tier: 'solo' as const, startsOn: '2027-01-01' },
    { ...first.plans.solo, monthlyPaise: 44900, tier: 'solo' as const, startsOn: '2027-03-01' },
  ],
  terms: [{ startsOn: '2026-01-01', launchUntil: '2027-06-30', extraClinicPercent: 50 }],
  notes: { '2027-01-01': 'Agreed in December' }, clinics: { lite: 21, clinic: 1, clinic_plus: 6 }, paying: 0, website: null, ...over,
});
