import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { askConfirm } from '@/lib/notify';
import { Link, useBlocker, useNavigate, useSearch } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { useEntitlements } from '@/app/useEntitlements';
import { ConfirmDialog, LoadingRows } from '@/components/ui';
import { CatalogSection, ReferralSourcesCard, type CatalogView } from './CatalogSection';
import { AFTER_VISIT_CARD_ID, REFERRALS_CARD_ID, SETTINGS_TABS, SETTINGS_TAB_META, cardTabLabel, matchSettingsCards, moduleRowId, type SettingsCard, type SettingsTab, type TeamPageTab } from './sections';
import { useTeamHours } from '@/features/team/useTeamHours';
import { SetupProgressBar } from '@/features/setup/SetupProgressBar';
import { AdvancedFold, LockedCard } from './settingsShared';
import { PlanSection } from './PlanSection';
import { ClinicProfileSection, ClinicRegionSection, DailyAgendaSection, ClinicHoursSection, AfterVisitSection, PaymentsSection, CareLocationsSection } from './ClinicSections';
import { InpatientSettingsCard } from './InpatientSettingsCard';
import { ModulesSection } from './ModulesSection';
import { BillingSection, IpInvoicePrefixSection, PartnerSection } from './BillingSections';
import { PatientCommsSection } from './BookingSections';
import { cleanDepartmentHours, DepartmentHoursSection } from './DepartmentHoursSection';
import { clinicDepartments } from '@/domain/departments';
import { CLINIC_MODULES, moduleState, planAllows } from '@/domain/modules';
import { HistoricalData, DataBackup, DangerZone } from './DataSections';

/** Sections that edit a slice of the clinic row and report unsaved edits.
 *  A tab can hold more than one (Payments & billing holds payments, invoicing and partner). */
type FormKey = 'profile' | 'clinicHours' | 'dailyAgenda' | 'departmentHours' | 'clinicRegion' | 'afterVisit' | 'careLocations' | 'inpatient' | 'payments' | 'billing' | 'ipPrefix' | 'partner' | 'patientComms';

const FORM_TAB: Record<FormKey, SettingsTab> = {
  profile: 'general',
  clinicHours: 'booking',
  dailyAgenda: 'booking',
  departmentHours: 'booking',
  clinicRegion: 'general',
  afterVisit: 'notes',
  careLocations: 'general',
  inpatient: 'general',
  payments: 'billing',
  billing: 'billing',
  ipPrefix: 'billing',
  partner: 'billing',
  patientComms: 'booking',
};

const TAB_ICON_PATHS: Record<SettingsTab, string> = {
  general: 'M3 13.5v-11h6v11M9 6h4v7.5M1.5 13.5h13M5 5h2M5 7.5h2M5 10h2',
  modules: 'M2.5 2.5h4.5v4.5h-4.5zM9 2.5h4.5v4.5h-4.5zM2.5 9h4.5v4.5h-4.5zM11.2 9v4.5M9 11.2h4.5',
  notes: 'M4 2h6l2.5 2.5V14H4zM6 7.5h4.5M6 10h4.5',
  services: 'M3 4h10M3 8h10M3 12h6',
  booking: 'M2.5 3.5h11v10h-11zM2.5 6.5h11M5.5 2v3M10.5 2v3',
  billing: 'M2 4h12v8.5H2zM2 7h12M4.5 10h2.5',
  account: 'M8 8a2.7 2.7 0 100-5.4A2.7 2.7 0 008 8zM3 14c.4-2.8 2.3-4 5-4s4.6 1.2 5 4',
};

function TabIcon({ tab }: { tab: SettingsTab }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden className="shrink-0">
      <path
        d={TAB_ICON_PATHS[tab]}
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SettingsTabButton({
  tab,
  active,
  dirty,
  onSelect,
  variant,
}: {
  tab: SettingsTab;
  active: boolean;
  dirty: boolean;
  onSelect: () => void;
  variant: 'chip' | 'rail';
}) {
  const label = SETTINGS_TAB_META[tab].label;
  const base =
    variant === 'chip'
      ? 'flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-sm font-medium'
      : 'flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm font-medium';
  const state = active
    ? variant === 'chip'
      ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
      : 'bg-[var(--teal-light)] text-[var(--teal-strong)]'
    : variant === 'chip'
      ? 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
      : 'text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]';
  return (
    <button
      type="button"
      data-section={tab}
      aria-current={active ? 'page' : undefined}
      onClick={onSelect}
      className={`${base} ${state}`}
    >
      <TabIcon tab={tab} />
      <span className={variant === 'rail' ? 'flex-1' : undefined}>{label}</span>
      {dirty && (
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--rust)]" aria-label="Unsaved changes" />
      )}
    </button>
  );
}

/** Only add/remove `key` if that actually changes membership — keeps the
 *  Set reference stable across no-op updates so dirty-tracking effects
 *  downstream don't re-fire needlessly. */
function toggleSet<T>(set: Set<T>, key: T, present: boolean): Set<T> {
  if (present === set.has(key)) return set;
  const next = new Set(set);
  if (present) next.add(key);
  else next.delete(key);
  return next;
}

/**
 * Settings search. A pill with a magnifier; results float over the page in a
 * dropdown, so they never push content down. `compact` sits above the chips
 * on phones and iPads, `rail` at the top of the desktop sidebar.
 */
function SettingsSearch({
  variant,
  className,
  query,
  onQueryChange,
  onPick,
}: {
  variant: 'compact' | 'rail';
  className?: string;
  query: string;
  onQueryChange: (q: string) => void;
  onPick: (card: SettingsCard) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const results = matchSettingsCards(query);
  const listId = `settings-search-results-${variant}`;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const height = variant === 'rail' ? 'h-9 text-label' : 'h-10 text-sm';

  return (
    <div ref={ref} className={`relative ${className ?? ''}`}>
      <label className="sr-only" htmlFor={`settings-search-${variant}`}>
        Search settings
      </label>
      <svg
        aria-hidden
        viewBox="0 0 16 16"
        fill="none"
        className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]"
      >
        <circle cx="7" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.5" />
        <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      <input
        id={`settings-search-${variant}`}
        type="search"
        role="combobox"
        aria-expanded={open && query.trim() !== ''}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        value={query}
        placeholder="Search settings"
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onQueryChange(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            onQueryChange('');
            setOpen(false);
          } else if (e.key === 'Enter' && results[0]) {
            e.preventDefault();
            onPick(results[0]);
          }
        }}
        className={`${height} w-full rounded-full border border-[var(--border)] bg-[var(--surface)] pl-9 pr-3.5 text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/20`}
      />
      {open && query.trim() && (
        <ul
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-[60dvh] min-w-56 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] py-1 shadow-lg"
        >
          {results.map((card) => (
            <li key={card.id} role="option" aria-selected={false}>
              <button
                type="button"
                className="flex min-h-10 w-full items-center justify-between gap-3 px-3 py-1.5 text-left hover:bg-[var(--paper)]"
                onClick={() => {
                  setOpen(false);
                  onPick(card);
                }}
              >
                <span className="min-w-0 truncate text-sm font-medium text-[var(--ink)]">{card.title}</span>
                <span className="shrink-0 text-hint text-[var(--muted)]">{cardTabLabel(card)}</span>
              </button>
            </li>
          ))}
          {results.length === 0 && (
            <li className="px-3 py-2.5 text-sm text-[var(--muted)]">No settings match “{query.trim()}”.</li>
          )}
        </ul>
      )}
    </div>
  );
}

export function SettingsPage() {
  const clinic = useClinic();
  const { canEditSettings } = usePermissions();
  const search = useSearch({ from: '/settings' });
  const navigate = useNavigate({ from: '/settings' });
  const [activeTab, setActiveTabState] = useState<SettingsTab>(search.tab ?? 'general');
  const catalogView: CatalogView = search.catalogView ?? 'packages';
  const [, startTransition] = useTransition();
  const [dirtyForms, setDirtyForms] = useState<Set<FormKey>>(new Set());
  // A jump target: the tab (plus Services sub-view) and optionally the card to
  // scroll to. Used for tab clicks, search results and the discard dialog.
  type Target = { tab: SettingsTab; catalogView?: CatalogView; anchor?: string };
  const [pendingTarget, setPendingTarget] = useState<Target | null>(null);
  // Direct card links (e.g. ?card=referrals or ?card=after-visit) land on the tab and scroll to the card.
  const [anchor, setAnchor] = useState<string | null>(
    search.card === 'referrals'
      ? REFERRALS_CARD_ID
      : search.card === 'after-visit'
        ? AFTER_VISIT_CARD_ID
        : null
  );
  const [query, setQuery] = useState('');
  const mobileNavRef = useRef<HTMLDivElement>(null);
  // Hours & booking links to Team → Hours only when the clinic has shifts to show.
  const { showHours: showWorkingHours } = useTeamHours(clinic.id);
  const catalog = useLiveQuery(() => repos.catalog.list(clinic.id), [clinic.id]);
  const catalogEmpty = catalog !== undefined && catalog.length === 0;
  const entitlements = useEntitlements(clinic.id);
  // Partner revenue share shows on every plan: below the tier with `revenueSplit` its switch is disabled and names the plan
  // that has it (and a clinic that still has partner mode on can turn it off). Billing stays visible but locked:
  // hiding a paid feature is how you get zero upgrades.
  const canSeePartner = entitlements.can('revenueSplit');
  const canSeeBilling = entitlements.can('invoicing');

  const tabDirty = (tab: SettingsTab) => [...dirtyForms].some((k) => FORM_TAB[k] === tab);
  const anyDirtyRef = useRef(false);
  anyDirtyRef.current = dirtyForms.size > 0;

  // Leaving Settings entirely (another page, reload, closing the tab) with
  // unsaved edits. Switching tabs inside Settings has its own dialog below.
  useBlocker({
    shouldBlockFn: async ({ next }) => {
      if (!anyDirtyRef.current || next.pathname === '/settings') return false;
      return !(await askConfirm({
        title: 'Leave without saving?',
        message: 'You have unsaved changes in Settings.',
        confirmLabel: 'Leave without saving',
        cancelLabel: 'Stay here',
        destructive: true,
      }));
    },
    enableBeforeUnload: () => anyDirtyRef.current,
  });

  function setCatalogView(view: CatalogView) {
    void navigate({
      search: (prev) => ({ ...prev, tab: 'services', catalogView: view }),
      replace: true,
    });
  }

  // `replace` so switching tabs doesn't fill browser history. The state
  // update runs in a transition: a tab swap renders a whole heavy section in
  // one commit, which otherwise shows up as a slow-input (INP) warning on
  // the nav click.
  function setActiveTab(tab: SettingsTab, view?: CatalogView) {
    startTransition(() => {
      setActiveTabState(tab);
    });
    void navigate({
      search: (prev) => {
        const next = tab === 'services' && view ? { tab, catalogView: view } : { tab };
        return prev.fromSetup ? { ...next, fromSetup: true } : next;
      },
      replace: true,
    });
  }

  function goTo(target: Target) {
    if (target.tab !== activeTab && tabDirty(activeTab)) {
      setPendingTarget(target);
      return;
    }
    setAnchor(target.anchor ?? null);
    setActiveTab(target.tab, target.catalogView);
  }

  // After a card jump, the target tab may still be loading its data, so the
  // card can appear a few frames late. Retry briefly, then highlight it.
  useEffect(() => {
    if (!anchor) return;
    let tries = 0;
    let frame = 0;
    const attempt = () => {
      const el = document.getElementById(anchor);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        el.classList.add('settings-card-highlight');
        window.setTimeout(() => el.classList.remove('settings-card-highlight'), 1600);
        setAnchor(null);
        return;
      }
      if (tries++ < 60) frame = requestAnimationFrame(attempt);
      else setAnchor(null);
    };
    frame = requestAnimationFrame(attempt);
    return () => cancelAnimationFrame(frame);
  }, [anchor, activeTab, catalogView]);



  // Default landing when no ?tab= was given: Services while the catalog is empty (the week-one blocker), else General.
  const [landedOnDefault, setLandedOnDefault] = useState(!!search.tab);
  useEffect(() => {
    if (landedOnDefault || catalog === undefined) return;
    setActiveTab(catalogEmpty ? 'services' : 'general');
    setLandedOnDefault(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landedOnDefault, catalog, catalogEmpty]);

  // A link (setup step, closed-days sheet) can change ?tab= or ?card= while Settings is
  // already open; follow it.
  useEffect(() => {
    if (search.tab && search.tab !== activeTab) setActiveTabState(search.tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.tab]);

  useEffect(() => {
    if (search.card === 'referrals') setAnchor(REFERRALS_CARD_ID);
    else if (search.card === 'after-visit') setAnchor(AFTER_VISIT_CARD_ID);
  }, [search.card]);

  // Keep the active chip visible in the horizontal strip.
  useEffect(() => {
    const el = mobileNavRef.current?.querySelector(`[data-section="${activeTab}"]`);
    el?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
  }, [activeTab]);


  // Sections that edit the clinic row report unsaved state up here, so
  // switching tabs or leaving can warn before discarding it. Team, Services
  // and Account act immediately per row or button and never report dirty.
  const setProfileDirty = useCallback((d: boolean) => setDirtyForms((s) => toggleSet(s, 'profile', d)), []);
  const setClinicHoursDirty = useCallback((d: boolean) => setDirtyForms((s) => toggleSet(s, 'clinicHours', d)), []);
  const setDailyAgendaDirty = useCallback((d: boolean) => setDirtyForms((s) => toggleSet(s, 'dailyAgenda', d)), []);
  const setDepartmentHoursDirty = useCallback((d: boolean) => setDirtyForms((s) => toggleSet(s, 'departmentHours', d)), []);
  const setClinicRegionDirty = useCallback((d: boolean) => setDirtyForms((s) => toggleSet(s, 'clinicRegion', d)), []);
  const setAfterVisitDirty = useCallback((d: boolean) => setDirtyForms((s) => toggleSet(s, 'afterVisit', d)), []);
  const setCareLocationsDirty = useCallback((d: boolean) => setDirtyForms((s) => toggleSet(s, 'careLocations', d)), []);
  const setInpatientDirty = useCallback((d: boolean) => setDirtyForms((s) => toggleSet(s, 'inpatient', d)), []);
  const setPaymentsDirty = useCallback((d: boolean) => setDirtyForms((s) => toggleSet(s, 'payments', d)), []);
  const setBillingDirty = useCallback((d: boolean) => setDirtyForms((s) => toggleSet(s, 'billing', d)), []);
  const setIpPrefixDirty = useCallback((d: boolean) => setDirtyForms((s) => toggleSet(s, 'ipPrefix', d)), []);
  const setPartnerDirty = useCallback((d: boolean) => setDirtyForms((s) => toggleSet(s, 'partner', d)), []);
  const setPatientCommsDirty = useCallback(
    (d: boolean) => setDirtyForms((s) => toggleSet(s, 'patientComms', d)),
    []
  );
  const depts = clinicDepartments(clinic);
  const hasMultipleDepts = depts.length > 1;
  const hasIp = depts.includes('ward');
  const hasDepartmentHoursOverride = cleanDepartmentHours(clinic.departmentHours) !== null;

  function selectTab(tab: SettingsTab) {
    if (tab === activeTab) return;
    goTo({ tab });
  }

  /** Attendance opens at its rules card: that is the only thing Settings sends anyone there for. */
  function openTeam(tab: TeamPageTab) {
    void navigate({ to: '/team', search: tab === 'attendance' ? { tab, card: 'rules' } : { tab } });
  }

  function pickCard(card: SettingsCard) {
    setQuery('');
    // A card that is only there while its module is on: otherwise its row on Modules is the place
    // to go. (HR left on after a move to a smaller plan has no Attendance tab to open either.)
    const owner = card.module && CLINIC_MODULES.find((m) => m.key === card.module);
    const isThere =
      owner && moduleState(owner, clinic, entitlements.can) === 'on' && (card.tab !== 'team' || planAllows(owner, entitlements.can));
    if (owner && !isThere) {
      goTo({ tab: 'modules', anchor: moduleRowId(owner.key) });
      return;
    }
    // Team cards live on the Team page now.
    if (card.tab === 'team') {
      openTeam(card.teamTab ?? 'people');
      return;
    }
    goTo({ tab: card.tab, catalogView: card.catalogView, anchor: card.id });
  }

  // Nav already hides Settings for non-admins; this covers a direct URL hit.
  // The real boundary is RLS on clinics/therapists/service_catalog.
  if (!canEditSettings) {
    return (
      <div className="space-y-4">
        <h1 className="font-display text-lg font-semibold text-[var(--ink)]">Settings</h1>
        <p className="text-sm text-[var(--muted)]">
          Settings are managed by your clinic admin. Your own profile and notifications are in the account menu.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* The title: one heading for screen readers at every width, and a visible copy on phones only (Settings isn't in
          the phone tab bar and the header doesn't name the page). From `sm:` the top nav already highlights Settings, so
          the visible title goes and gives its height back, like Ledger and Reports. The row then exists only on a wide
          screen when "Back to setup" does. */}
      <h1 className="sr-only">Settings</h1>
      <div className={`flex flex-wrap items-center justify-between gap-3 ${search.fromSetup ? 'sm:justify-end' : 'sm:hidden'}`}>
        <p aria-hidden="true" className="font-display text-lg font-semibold text-[var(--ink)] sm:hidden">
          Settings
        </p>
        {search.fromSetup && (
          <Link
            to="/setup"
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--teal-light)] px-3 py-1 text-sm font-medium text-[var(--teal-strong)] hover:bg-[var(--teal)]/20"
          >
            ← Back to setup
          </Link>
        )}
      </div>

      <SetupProgressBar clinicId={clinic.id} />

      <SettingsSearch
        variant="compact"
        className="desktop:hidden"
        query={query}
        onQueryChange={setQuery}
        onPick={pickCard}
      />

      <div className="desktop:flex desktop:items-start desktop:gap-6">
        {/* Chips on phones and through iPad portrait; the side rail only once
            there's laptop width to spare (a `tab:` rail left iPad portrait
            with a ~500px content column). */}
        <nav
          ref={mobileNavRef}
          aria-label="Settings sections"
          className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] desktop:hidden"
        >
          {SETTINGS_TABS.map((tab) => (
            <SettingsTabButton
              key={tab}
              tab={tab}
              active={activeTab === tab}
              dirty={tabDirty(tab)}
              onSelect={() => selectTab(tab)}
              variant="chip"
            />
          ))}
        </nav>
        <div className="hidden desktop:sticky desktop:top-20 desktop:block desktop:w-52 desktop:shrink-0">
          <SettingsSearch
            variant="rail"
            className="mb-3"
            query={query}
            onQueryChange={setQuery}
            onPick={pickCard}
          />
          <nav
            aria-label="Settings sections"
            className="flex flex-col gap-0.5"
          >
          {SETTINGS_TABS.map((tab) => (
            <SettingsTabButton
              key={tab}
              tab={tab}
              active={activeTab === tab}
              dirty={tabDirty(tab)}
              onSelect={() => selectTab(tab)}
              variant="rail"
            />
          ))}
          </nav>
        </div>

        {/* Cards stay at most 45rem wide so a switch is never far from its words; General also has the invoice preview beside them. */}
        <div className={`mx-auto min-w-0 max-w-2xl flex-1 space-y-6 desktop:mx-0 ${activeTab === 'general' ? 'desktop:max-w-none' : 'desktop:max-w-[45rem]'}`}>
          <div>
            <h2 className="font-display text-xl font-semibold text-[var(--ink)]">
              {SETTINGS_TAB_META[activeTab].label}
            </h2>
            <p className="mt-0.5 text-sm text-[var(--muted)]">{SETTINGS_TAB_META[activeTab].description}</p>
          </div>
          {activeTab === 'general' && (
            <ClinicProfileSection onDirtyChange={setProfileDirty} invoicing={canSeeBilling}>
              <CareLocationsSection onDirtyChange={setCareLocationsDirty} />
              <InpatientSettingsCard onDirtyChange={setInpatientDirty} />
              <ClinicRegionSection onDirtyChange={setClinicRegionDirty} />
            </ClinicProfileSection>
          )}
          {activeTab === 'modules' && (
            <ModulesSection
              onOpen={({ tab, card }) => (tab === 'team' ? openTeam('attendance') : goTo({ tab, anchor: card }))}
            />
          )}
          {activeTab === 'notes' && (
            <>
              <AfterVisitSection onDirtyChange={setAfterVisitDirty} />
              <ReferralSourcesCard />
            </>
          )}
          {activeTab === 'services' && <CatalogSection view={catalogView} onViewChange={setCatalogView} />}
          {activeTab === 'booking' && (
            <>
              <ClinicHoursSection
                onDirtyChange={setClinicHoursDirty}
                onOpenWorkingHours={showWorkingHours ? () => void navigate({ to: '/team', search: { tab: 'hours' } }) : undefined}
              />
              <DailyAgendaSection onDirtyChange={setDailyAgendaDirty} />
              <PatientCommsSection onDirtyChange={setPatientCommsDirty} allowed={entitlements.planPending || entitlements.can('booking')} />
              {hasMultipleDepts && (
                <AdvancedFold
                  id="settings-fold-department-hours"
                  title="Advanced: department hours"
                  summary="Separate booking hours for Home care or Inpatient"
                  defaultOpen={hasDepartmentHoursOverride}
                  forceOpen={anchor === 'settings-card-department-hours'}
                >
                  <DepartmentHoursSection onDirtyChange={setDepartmentHoursDirty} />
                </AdvancedFold>
              )}
            </>
          )}
          {activeTab === 'billing' && (
            <>
              <PaymentsSection onDirtyChange={setPaymentsDirty} />
              {entitlements.planPending ? (
                <LoadingRows rows={2} label="Loading plan" />
              ) : (
                <>
                  {canSeeBilling ? (
                    <BillingSection onDirtyChange={setBillingDirty} />
                  ) : (
                    <LockedCard id="settings-card-billing-invoicing" title="Invoicing" feature="invoicing" />
                  )}
                  <PartnerSection onDirtyChange={setPartnerDirty} allowed={canSeePartner} />
                  {canSeeBilling && hasIp && (
                    <AdvancedFold
                      id="settings-fold-billing-advanced"
                      title="Advanced"
                      summary="Inpatient invoice prefix"
                      defaultOpen={Boolean(clinic.ipInvoicePrefix?.trim())}
                      forceOpen={anchor === 'settings-card-billing-ip-prefix'}
                    >
                      <IpInvoicePrefixSection onDirtyChange={setIpPrefixDirty} />
                    </AdvancedFold>
                  )}
                </>
              )}
            </>
          )}
          {activeTab === 'account' && (
            <>
              <PlanSection onOpenModules={() => goTo({ tab: 'modules' })} />
              <DataBackup />
              <HistoricalData />
              <DangerZone />
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={pendingTarget !== null}
        title="Discard unsaved changes?"
        message="This section has unsaved changes. Discard them and switch?"
        confirmLabel="Discard and switch"
        destructive
        onCancel={() => setPendingTarget(null)}
        onConfirm={() => {
          if (pendingTarget) {
            setAnchor(pendingTarget.anchor ?? null);
            setActiveTab(pendingTarget.tab, pendingTarget.catalogView);
          }
          setPendingTarget(null);
        }}
      />
    </div>
  );
}
