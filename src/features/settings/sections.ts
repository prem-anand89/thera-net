import { CLINIC_MODULES, type ModuleKey } from '@/domain/modules';

/**
 * The one list of Settings tabs. The router validates `?tab=` against it and
 * SettingsPage renders from it, so the two can't drift apart. Kept free of
 * React so the route file can import it.
 */
export const SETTINGS_TABS = ['general', 'modules', 'notes', 'services', 'booking', 'billing', 'account'] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

/** The two lists on the Services & treatments tab. (Referral sources moved to General: see `card` below.) */
export const CATALOG_VIEWS = ['packages', 'treatments'] as const;
export type CatalogViewKey = (typeof CATALOG_VIEWS)[number];

/** The Team page tabs a Settings link can point at (old `?tab=team&teamView=members|shifts` links became People and Hours). */
export type TeamPageTab = 'people' | 'hours' | 'attendance';

export const SETTINGS_TAB_META: Record<SettingsTab, { label: string; description: string }> = {
  general: { label: 'General', description: 'Clinic profile, places you see patients and region.' },
  modules: { label: 'Modules', description: 'Turn whole features on or off for your clinic.' },
  notes: { label: 'Notes & referrals', description: 'What happens after a visit and how patients find you.' },
  services: { label: 'Services & treatments', description: 'What patients pay for, and what you record doing in each session.' },
  booking: { label: 'Hours & booking', description: 'Clinic hours, daily agenda email, online booking page and department hours.' },
  billing: { label: 'Payments & billing', description: 'How patients pay, invoices and GST, and partner revenue share.' },
  account: { label: 'Account', description: 'Your plan, data backup, import and clinic deletion.' },
};

/** Tab values from before the 7-section layout. Old links, bookmarks and
 *  saved setup steps keep landing in the right place. */
const LEGACY_TABS: Record<string, { tab: SettingsTab; catalogView?: CatalogViewKey; card?: SettingsCardKey }> = {
  profile: { tab: 'general' },
  patientComms: { tab: 'booking' },
  partner: { tab: 'billing' },
  catalog: { tab: 'services' },
  plan: { tab: 'account' },
  data: { tab: 'account' },
  // Pre-catalog-merge names.
  treatments: { tab: 'services', catalogView: 'treatments' },
  // Referral sources moved to Notes & referrals.
  referrals: { tab: 'notes', card: 'referrals' },
};

/** A card a link can scroll to on landing. */
export type SettingsCardKey = 'referrals' | 'after-visit';
export const REFERRALS_CARD_ID = 'settings-card-general-referrals';
export const AFTER_VISIT_CARD_ID = 'settings-card-after-visit';

export interface SettingsSearch {
  tab?: SettingsTab;
  catalogView?: CatalogViewKey;
  /** Open the tab and scroll to this card: lands on the card with a highlight. */
  card?: SettingsCardKey;
  /** Set only for an old `?tab=team` link: the route sends it to the Team page's People or Hours tab. */
  team?: TeamPageTab;
  fromSetup?: boolean;
}

export function parseSettingsSearch(search: Record<string, unknown>): SettingsSearch {
  const rawTab = typeof search.tab === 'string' ? search.tab : undefined;
  const rawView =
    typeof search.catalogView === 'string' && (CATALOG_VIEWS as readonly string[]).includes(search.catalogView)
      ? (search.catalogView as CatalogViewKey)
      : undefined;

  // Team moved out of Settings: an old link names the Team page tab it became.
  if (rawTab === 'team') return { team: search.teamView === 'shifts' ? 'hours' : 'people' };

  const legacy = rawTab ? LEGACY_TABS[rawTab] : undefined;
  const tab = legacy
    ? legacy.tab
    : rawTab && (SETTINGS_TABS as readonly string[]).includes(rawTab)
      ? (rawTab as SettingsTab)
      : undefined;
  const fromSetup = search.fromSetup === true || search.fromSetup === 'true' ? true : undefined;
  // Referral sources and After a visit moved to Notes & referrals (T1):
  // every legacy link (`?catalogView=referrals`, `?tab=referrals`, `?card=referrals`, `?card=after-visit`) lands there.
  if (search.catalogView === 'referrals' || legacy?.card === 'referrals' || search.card === 'referrals') {
    return fromSetup ? { tab: 'notes', card: 'referrals', fromSetup } : { tab: 'notes', card: 'referrals' };
  }
  if (search.card === 'after-visit') {
    return fromSetup ? { tab: 'notes', card: 'after-visit', fromSetup } : { tab: 'notes', card: 'after-visit' };
  }
  if (!tab) return search.fromSetup ? { fromSetup: true } : {};

  const catalogView = rawView ?? legacy?.catalogView;
  if (catalogView && tab === 'services') return { tab, catalogView, fromSetup };
  return fromSetup ? { tab, fromSetup } : { tab };
}

export interface SettingsCard {
  /** DOM id of the card (`SectionCard id`), also the scroll target. */
  id: string;
  title: string;
  /** A Settings tab, or 'team' for a card that lives on the Team page (search sends you there). */
  tab: SettingsTab | 'team';
  /** Services & treatments only: which list the card lives in. */
  catalogView?: CatalogViewKey;
  /** Team cards only: which Team page tab the card lives on. */
  teamTab?: TeamPageTab;
  /** The card is only there while this module is on; search opens the module's row otherwise. */
  module?: ModuleKey;
  /** Words an admin might type to find this card. */
  keywords: string[];
}

/** The row of a module on the Modules tab. */
export const moduleRowId = (key: ModuleKey) => `settings-module-${key}`;
const INPATIENT_CARD_ID = 'settings-card-inpatient';

export const SETTINGS_CARDS: SettingsCard[] = [
  { id: 'settings-card-general-profile', title: 'Clinic profile', tab: 'general', keywords: ['clinic name', 'logo', 'signature', 'address', 'phone', 'email', 'contact', 'clinic code', 'prefix', 'invoice prefix', 'patient id', 'walk-in', 'mrno'] },
  { id: 'settings-card-care-locations', title: 'Places you see patients', tab: 'general', keywords: ['home visit', 'home care', 'home', 'clinic', 'location', 'address', 'domiciliary'] },
  { id: INPATIENT_CARD_ID, title: 'Inpatient settings', tab: 'general', keywords: ['ward', 'wards', 'units', 'who bills inpatients', 'preset wards'], module: 'inpatient' },
  { id: 'settings-card-region', title: 'Region (set automatically)', tab: 'general', keywords: ['region', 'time zone', 'timezone', 'country code', 'phone country', 'financial year', 'fiscal year'] },
  // One row per module, from the same list the page draws. A module with a card of its own is found by that card.
  ...CLINIC_MODULES.filter((m) => m.control !== 'form').map((m): SettingsCard => ({ id: moduleRowId(m.key), title: m.name, tab: 'modules', keywords: m.keywords ?? [] })),
  { id: 'settings-card-after-visit', title: 'After a visit', tab: 'notes', keywords: ['clinical notes', 'notes', 'clinical', 'soap', 'documentation', 'consultation', 'feedback', 'patient feedback', 'google review', 'review link', 'rating'] },
  { id: REFERRALS_CARD_ID, title: 'Referral sources', tab: 'notes', keywords: ['referral', 'referrals', 'referral sources', 'how patients found you', 'found you', 'referred by', 'source', 'doctor', 'word of mouth', 'walk-in'] },
  { id: 'settings-card-team-therapists', title: 'Team members', tab: 'team', teamTab: 'people', keywords: ['therapist', 'roster', 'invite', 'login', 'linked login', 'role', 'working hours', 'photo', 'staff'] },
  { id: 'settings-card-team-shifts', title: 'Shifts', tab: 'team', teamTab: 'hours', keywords: ['working hours', 'custom hours', 'shift', 'shift type', 'shift template', 'coverage', 'weekly shifts', 'own hours', 'roster', 'break', 'shift request', 'swap'] },
  { id: 'team-card-attendance-rules', title: 'Leave and attendance rules', tab: 'team', teamTab: 'attendance', keywords: ['late', 'clock out', 'clocking out', 'clock in', 'comp-off', 'minimum therapists'], module: 'hr' },
  { id: 'settings-card-services-packages', title: 'Services and prices', tab: 'services', catalogView: 'packages', keywords: ['services', 'service', 'prices', 'price', 'price list', 'package', 'session', 'catalog', 'group', 'fees'] },
  { id: 'settings-card-services-treatments', title: 'Treatments', tab: 'services', catalogView: 'treatments', keywords: ['treatments', 'treatment', 'manual therapy', 'exercise', 'taping', 'checklist', 'quick picks'] },
  { id: 'settings-card-booking-hours', title: 'Hours & closures', tab: 'booking', keywords: ['booking hours', 'hours', 'opening hours', 'open days', 'closed day', 'holiday', 'closure', 'split', 'lunch', 'break', 'different hours', 'staff can book outside', 'appointment duration'] },
  { id: 'settings-card-daily-agenda', title: 'Daily agenda email', tab: 'booking', keywords: ['daily agenda', 'agenda email', 'evening email', 'agenda', 'email'] },
  { id: 'settings-card-booking-online', title: 'Online booking page', tab: 'booking', keywords: ['whatsapp', 'booking page', 'booking link', 'slug', 'patient messages', 'online booking', 'public booking'] },
  { id: 'settings-card-department-hours', title: 'Department hours', tab: 'booking', keywords: ['department hours', 'home care hours', 'inpatient hours', 'ward hours'] },
  { id: 'settings-card-payments', title: 'Payments', tab: 'billing', keywords: ['payment', 'upi', 'qr', 'vpa', 'upi id', 'scan to pay', 'payee', 'collect'] },
  { id: 'settings-card-billing-invoicing', title: 'Invoicing', tab: 'billing', keywords: ['gst', 'gstin', 'invoice', 'receipt', 'who can bill', 'who can issue', 'bill', 'refund', 'terms', 'non-refundable'] },
  { id: 'settings-card-billing-partner', title: 'Partner revenue share', tab: 'billing', keywords: ['partner', 'split', 'revenue share', 'tds', 'tax', 'hospital', 'share', 'collects', 'collected by', 'partner logo', 'partner name'] },
  { id: 'settings-card-billing-ip-prefix', title: 'Inpatient invoice prefix', tab: 'billing', keywords: ['ip invoice prefix', 'inpatient invoice', 'inpatient prefix', 'ward invoice'] },
  { id: 'settings-card-account-plan', title: 'Your plan', tab: 'account', keywords: ['plan', 'tier', 'limit', 'seats', 'subscription'] },
  { id: 'settings-card-account-included', title: "What's included", tab: 'account', keywords: ['plan', 'features', 'included', 'tier'] },
  { id: 'settings-card-account-backup', title: 'Data backup', tab: 'account', keywords: ['backup', 'restore', 'export', 'download'] },
  { id: 'settings-card-account-historical', title: 'Import Historical Data', tab: 'account', keywords: ['import', 'historical', 'visits', 'csv', 'migrate'] },
  { id: 'settings-card-account-danger', title: 'Danger zone', tab: 'account', keywords: ['wipe', 'delete', 'reset', 'danger', 'clear', 'delete clinic'] },
];

/** Cards whose title, keywords or tab label contain the query, in page order. */
/** The section name shown beside a search result. */
export function cardTabLabel(card: SettingsCard): string {
  return card.tab === 'team' ? 'Team page' : SETTINGS_TAB_META[card.tab].label;
}

export function matchSettingsCards(query: string): SettingsCard[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return SETTINGS_CARDS.filter((card) => {
    const haystack = [card.title, cardTabLabel(card), ...card.keywords].join(' ').toLowerCase();
    return haystack.includes(q);
  });
}

/**
 * T2: True when the clinic already has custom shifts or per-therapist working hours,
 * so hiding Team → Shifts on solo clinics never locks anyone out of hours they set.
 */
export function hasCustomShifts(opts: {
  therapists?: readonly { active?: boolean; workingHours?: Record<string, unknown> | null }[];
  shiftAssignments?: readonly { status?: string }[];
  shiftTemplates?: readonly { active?: boolean }[];
}): boolean {
  const hasOwnHours = (opts.therapists ?? []).some(
    (t) => t.active !== false && t.workingHours != null && Object.keys(t.workingHours).length > 0
  );
  const hasAssignment = (opts.shiftAssignments ?? []).some(
    (a) => a.status !== 'rejected' && a.status !== 'cancelled'
  );
  const hasTemplate = (opts.shiftTemplates ?? []).some((t) => t.active !== false);
  return hasOwnHours || hasAssignment || hasTemplate;
}

/** T2: Team → Shifts shows when there are 2+ active therapists or custom shifts already exist. */
export function shouldShowWorkingHours(activeTherapistCount: number, customShifts: boolean): boolean {
  return activeTherapistCount >= 2 || customShifts;
}
