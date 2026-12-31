import { setClinicSports, sportsOnForClinic } from '@/domain/sports/aclSwitch';
import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useActiveClinic } from '@/app/useActiveClinic';
import { db, ALL_SYNCED_TABLES } from '@/lib/db';
import { getSupabase, publicLogoUrl } from '@/lib/supabase';
import { toLocalDateStr } from '@/domain/schedule';
import { lastActivePingKey, shouldPingLastActive } from '@/domain/presence';
import { syncEngine } from '@/sync/engine';
import { syncStatus } from '@/sync/status';
import { useSession } from './useSession';
import { useClinicRole } from './useClinicRole';
import { DepartmentProvider } from './DepartmentContext';
import { DeskPresenceProvider } from './DeskPresence';
import { ClinicContext } from './clinicContext';
import { LoginPage } from '@/features/auth/LoginPage';
import { CreateClinicForm } from '@/features/settings/CreateClinicForm';
import { setClinicRuntime } from '@/domain/clinicRuntime';
import { clinicCountryCode, clinicToday } from '@/domain/clinicRegion';
import { enquiryAlertLabel, enquiryAlerts, type EnquiryAlert } from '@/domain/enquiry';
import { PatientFinder } from '@/components/PatientFinder';
import { activePhoneTab, isNavActive } from './navActive';
import { PAGE_WIDTH_CLS, pageWidthFor } from './pageWidth';
import { SyncBadge, SyncStatusBanners } from '@/components/SyncBadge';
import { NotificationBell } from '@/components/NotificationBell';
import {
  isPathAllowedDuringProfileConfirm,
  therapistNeedsProfileConfirm,
} from '@/domain/onboarding';
import { repos } from '@/services';
import {
  IconWorkspace,
  IconLedger,
  IconReports,
  IconHep,
  IconTeam,
  IconCalendar,
  IconMore,
} from '@/components/NavIcons';
import { AccountMenu } from './AccountMenu';
import { useTeamLeaveNav } from '@/features/leave/useTeamLeaveNav';
import { ClinicSwitcher } from './ClinicSwitcher';
import { ForeignPendingScreen } from './ForeignPendingScreen';
import { RemovedFromClinicScreen } from './RemovedFromClinicScreen';
import { readRemoved } from '@/sync/lostClinic';
import { purgeAllButOutbox } from './unsyncedWork';
import { PreparingEscape } from './PreparingEscape';
import {
  LAST_USER_META_KEY,
  consumeVoluntarySignOut,
  decideOnSessionStart,
  decideOnSignedOut,
} from './sessionLoss';
import { requestPersistentStorage } from '@/lib/persistStorage';
import { UpdateBanner } from '@/components/UpdateBanner';
import { trackAppHeaderHeight } from '@/lib/appHeaderHeight';
import { trackHeaderFit } from '@/lib/headerFit';
import { MAIN_SAFE_HORIZONTAL, mainContentTopPadding } from '@/lib/safeArea';
import { DepartmentSwitch } from '@/components/DepartmentSwitch';
import { AppLoading, BrandLogo, BrandMark } from '@/components/BrandMark';
import { Pill } from '@/components/ui';
import { DeskBar } from '@/features/desk/DeskBar';
import { SelfClockBanner } from '@/features/desk/SelfClockBanner';
import { ClockChip } from '@/features/desk/ClockChip';
import { SelfUndoNote } from '@/features/desk/useUndoClockOut';
import { SelfAttendanceProvider } from './SelfAttendance';
import { hepAvailableForClinic } from '@/domain/hep';
import { useHepPainDot } from '@/features/hep/hepSignals';
import { isChromelessPrintRoute, shouldShowPhoneAppHeader, shouldShowPhoneBottomNav } from './phoneChrome';

export { shouldShowPhoneAppHeader, shouldShowPhoneBottomNav };

export const NAV = [
  { to: '/workspace', label: 'Workspace', Icon: IconWorkspace },
  { to: '/schedule', label: 'Schedule', Icon: IconCalendar },
  { to: '/ledger', label: 'Ledger', Icon: IconLedger },
  { to: '/insights', label: 'Numbers', Icon: IconReports },
  { to: '/hep', label: 'HEP', Icon: IconHep },
  { to: '/team', label: 'Team', Icon: IconTeam },
] as const;

/** Filter header nav items by user role / permissions. */
export function filterNavItems(role: string, treatsPatients = false, showTeam = false) {
  return NAV.filter(
    (item) =>
      (item.to !== '/schedule' || role !== 'unknown') &&
      (item.to !== '/insights' || role === 'admin' || role === 'front_desk' || role === 'manager') &&
      (item.to !== '/hep' || role === 'admin' || role === 'therapist' || (role === 'manager' && treatsPatients)) &&
      // Team: an admin or manager, only when HR is on until People and Hours move in (the caller works that out).
      (item.to !== '/team' || showTeam)
  );
}

/**
 * On desktop the navigation strip is hidden on /onboarding/profile because clicking app links redirects right back to it.
 */
export function shouldShowDesktopNav(pathname: string): boolean {
  return !pathname.startsWith('/onboarding');
}

// Serialises session-change work across effect runs (see the effect in Shell).
let sessionWork: Promise<void> = Promise.resolve();

async function clearLocalData() {
  await syncEngine.stop();
  for (const table of ALL_SYNCED_TABLES) await db.table(table).clear();
  await db.outbox.clear();
  await db.meta.clear();
  syncStatus.reset();
}

export function Shell() {
  const { loading, session } = useSession();
  // Keyed by user id, not the session object: Supabase hands out a new object on
  // every token refresh and tab-focus SIGNED_IN, which must not re-run this.
  const userId = session?.user?.id ?? null;
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // The address changes before the page does. Opened from inside the app, a page without a clinic around it (the payment
  // page, the owner's page) must wait for its turn: the page being left still needs its clinic.
  const stillLeaving = useRouterState({
    select: (s) => (s.matches?.length ?? 0) > 0 && s.matches[s.matches.length - 1].pathname.split('/')[1] !== s.location.pathname.split('/')[1],
  });
  const [syncKicked, setSyncKicked] = useState(false);
  const [foreignPending, setForeignPending] = useState<number | null>(null);
  const removedFrom = useLiveQuery(readRemoved, []);
  // Which person asked to set up a clinic after being removed from theirs; someone else signing in starts over.
  const [ownClinicFor, setOwnClinicFor] = useState<string | null>(null);
  const sync = useSyncExternalStore(syncStatus.subscribe, () => syncStatus.get());

  const { clinics, clinic, status: clinicStatus } = useActiveClinic();
  const logoUrl = useMemo(() => publicLogoUrl(clinic?.logoPath), [clinic?.logoPath]);
  // Can't use usePermissions()/useWorkspaceScope() here — both need
  // ClinicContext, and this component is the one that provides it further
  // down. useClinicRole takes a clinicId directly instead. Nav filtering
  // (not RLS) is display-only, same caveat as everywhere else this role
  // value is read; the real boundary is the settings tables' RLS policies.
  const { role, displayName, departments: memberDepartments, setDisplayName } = useClinicRole(
    clinic?.id ?? ''
  );
  const therapists = useLiveQuery(
    () => (clinic ? repos.therapists.list(clinic.id) : []),
    [clinic?.id]
  );
  // Same resolution useWorkspaceScope() uses — can't call that hook here,
  // it needs ClinicContext, and this component is the one that provides
  // it further down (same constraint noted on appointmentRequests below).
  const myTherapist = useMemo(
    () => therapists?.find((t) => t.userId === session?.user?.id),
    [therapists, session?.user?.id]
  );
  const myTherapistId = myTherapist?.id;
  const effectiveMemberDepartments = memberDepartments ?? myTherapist?.careLocations;

  const appointmentRequests = useLiveQuery(
    () =>
      clinic && (role === 'admin' || role === 'front_desk' || role === 'manager')
        ? repos.appointmentRequests.listByClinic(clinic.id)
        : undefined,
    [clinic?.id, role]
  );
  // New enquiries and calls that are due, not everyone still open.
  const enquiryAlert = enquiryAlerts(appointmentRequests ?? [], clinic ? clinicToday(clinic) : '');
  // Local-part of the email, not the full address — the account area used
  // to show the raw email everywhere; this is the fallback for anyone who
  // hasn't set a display name yet, not a full replacement for a real name.
  const fallbackName = session?.user?.email?.split('@')[0] ?? 'Account';
  // Reports (Dashboard + monthly statement) is admin/front_desk only —
  // aggregates stay off-limits to a plain therapist (decision 3), hidden
  // during 'unknown' role resolution too, not just for a confirmed
  // therapist, so the item never flashes visible before role settles.
  // The phone bar's + (Log visit) returns to the page it was tapped on.
  const newVisitFrom = (['/workspace', '/schedule', '/ledger', '/patients'] as const).find((p) =>
    pathname.startsWith(p)
  );
  const teamLeave = useTeamLeaveNav(clinic ?? undefined, role);
  const nav = useMemo(() => filterNavItems(role, Boolean(myTherapistId), teamLeave.show || role === 'admin'), [role, myTherapistId, teamLeave.show]);
  // The bell and the sync badge share a fixed-width slot below desktop (the badge overlays the bell when it has
  // something to say); a role with no bell needs no reserved slot, so no blank space is left in the header.
  const hasBell =
    role === 'admin' || role === 'front_desk' || role === 'manager' || (role === 'therapist' && Boolean(myTherapistId));
  const hepAvailable = hepAvailableForClinic(clinic);
  const hepPainDot = useHepPainDot(
    clinic?.id,
    (role === 'admin' || role === 'therapist' || (role === 'manager' && Boolean(myTherapistId))) && hepAvailable
  );

  const prevUserId = useRef<string | null>(null);

  useEffect(() => {
    // `loading` is true (and `session` is still its `null` initializer) for
    // one render on every mount, before the async getSession() call has
    // actually resolved — that's a placeholder, not a confirmed sign-out.
    // Without this guard, that transient null fired the clear branch below
    // on every single app launch/reload, wiping the outbox (any local
    // writes — e.g. a newly added patient — not yet pushed to the server)
    // before the real session even had a chance to load, silently and
    // permanently discarding unsynced work.
    if (loading) return;

    const currentUserId = userId;
    const isSwappingUsers = prevUserId.current != null && currentUserId !== null && currentUserId !== prevUserId.current;
    prevUserId.current = currentUserId;
    let cancelled = false;

    // Runs are queued: two overlapping runs (a quick sign-out/in, a dev
    // double-effect) must not interleave their clears, engine starts and meta
    // writes. A run that was superseded before it began is skipped.
    const run = async () => {
      if (cancelled) return;
      // Signed out. Clear local data so one account's cache can't leak into the
      // next login — EXCEPT when the session was lost involuntarily (expired or
      // revoked token, sign-out in another tab) with work still unsynced: that
      // outbox is the only copy, so keep it and let the login screen say so.
      if (currentUserId === null) {
        const outboxCount = await db.outbox.count();
        if (cancelled) return;
        if (decideOnSignedOut({ voluntary: consumeVoluntarySignOut(), outboxCount }) === 'keep') {
          await syncEngine.stop();
          // Nobody is signed in: keep only what the outbox needs, not the whole
          // readable patient cache (protected health data).
          await purgeAllButOutbox();
          syncStatus.reset();
          return;
        }
        await clearLocalData();
        return;
      }

      // Hot-swap to another account without a sign-out in between (e.g. a magic
      // link while logged in): wipe the old account's cache, but only when
      // nothing is waiting to sync. With pending work, fall through so the
      // owner check below asks before discarding it.
      if (isSwappingUsers && (await db.outbox.count()) === 0) {
        if (cancelled) return;
        await clearLocalData();
      }

      // A session is starting. If this device still holds ANOTHER account's
      // unsynced work, pause (syncing would push it under the wrong account).
      const lastUserId = ((await db.meta.get(LAST_USER_META_KEY))?.value as string | undefined) ?? null;
      const outboxCount = await db.outbox.count();
      const decision = decideOnSessionStart({ lastUserId, userId: currentUserId, outboxCount });
      if (cancelled) return;
      if (decision === 'confirm-discard') {
        await syncEngine.stop();
        setForeignPending(outboxCount);
        return;
      }
      if (decision === 'clear-then-resume') {
        await clearLocalData();
        if (cancelled) return;
      }
      await db.meta.put({ key: LAST_USER_META_KEY, value: currentUserId });
      setForeignPending(null);
      syncEngine.start();
      syncEngine.schedule(0);
      setSyncKicked(true);
      void requestPersistentStorage();
    };
    sessionWork = sessionWork.then(run).catch((e) => console.error('Session change failed', e));

    return () => {
      cancelled = true;
    };
  }, [userId, loading]);

  // Staff "Active today" presence — once per device per (clinic, user) per
  // day, so a shared front-desk kiosk logged into by two staff members on
  // the same day still records each of them. Fire-and-forget: this is
  // non-critical telemetry, never worth blocking the UI or showing an
  // error toast for. `pathname` is in the deps purely so a tab left open
  // across midnight re-checks (and re-pings for the new day) on the next
  // navigation, rather than only once per clinic/session for the device's
  // entire lifetime — the check itself is a cheap no-op once already
  // pinged today.
  useEffect(() => {
    const userId = session?.user?.id;
    if (!clinic?.id || !userId) return;
    const key = lastActivePingKey(clinic.id, userId);
    const today = toLocalDateStr(new Date());
    void (async () => {
      const stored = (await db.meta.get(key))?.value as string | undefined;
      if (!shouldPingLastActive(stored, today)) return;
      const supabase = getSupabase();
      if (!supabase) return;
      const { error } = await supabase.rpc('touch_last_active', { p_clinic_id: clinic.id });
      if (error) return;
      await db.meta.put({ key, value: today });
    })();
  }, [clinic?.id, session?.user?.id, pathname]);

  // Invited members who haven't chosen a password yet — Shell would otherwise
  // drop them straight into Workspace with a session but no password set.
  useEffect(() => {
    if (!session?.user || pathname === '/reset-password') return;
    if (session.user.user_metadata?.require_password_setup === true) {
      void navigate({ to: '/reset-password' });
    }
  }, [session, pathname, navigate]);

  // Linked roster members confirm invoice name / registration no. (server-backed).
  useEffect(() => {
    if (!clinic || !session?.user?.id || pathname === '/reset-password') return;
    if (therapists === undefined) return;
    const selfRow = therapists.find((t) => t.userId === session.user.id);
    const needsProfile = therapistNeedsProfileConfirm(selfRow, session.user.id);
    if (pathname === '/onboarding/profile') {
      if (!needsProfile) void navigate({ to: '/workspace' });
      return;
    }
    if (needsProfile && !isPathAllowedDuringProfileConfirm(pathname)) {
      void navigate({ to: '/onboarding/profile' });
    }
  }, [clinic, session, therapists, pathname, navigate, role]);

  // The recovery link's own auth flow doesn't need session/clinic gating —
  // it may be opened by someone whose local session has expired, and it
  // must render before those checks would otherwise redirect to login.
  if (pathname === '/reset-password') {
    return (
      <Suspense fallback={<AppLoading />}>
        <Outlet />
      </Suspense>
    );
  }

  // Public patient feedback link / public booking form — genuinely
  // unauthenticated (no session at all, not even a recovery one). Must
  // render before the `!session` check below would otherwise bounce an
  // anonymous patient to LoginPage.
  if (pathname.startsWith('/f/') || pathname.startsWith('/b/') || pathname.startsWith('/book/') || pathname.startsWith('/p/') || pathname.startsWith('/unsubscribe/') || (pathname.startsWith('/pay/') && !stillLeaving)) {
    return (
      <Suspense fallback={<AppLoading />}>
        <Outlet />
      </Suspense>
    );
  }

  if (loading) return <AppLoading />;
  if (!session) return <LoginPage />;
  if (pathname === '/platform-admin' && !stillLeaving) {
    return (
      <Suspense fallback={<AppLoading />}>
        <Outlet />
      </Suspense>
    );
  }
  if (foreignPending !== null) {
    return (
      <ForeignPendingScreen
        count={foreignPending}
        onDiscard={() => {
          void (async () => {
            await clearLocalData();
            await db.meta.put({ key: LAST_USER_META_KEY, value: session.user.id });
            setForeignPending(null);
            syncEngine.start();
            syncEngine.schedule(0);
            setSyncKicked(true);
          })();
        }}
        // Not marked voluntary: the other account's outbox is kept for its owner.
        onSignOut={() => void getSupabase()?.auth.signOut()}
      />
    );
  }

  // WhatsApp links are built in plain code with no context: tell it this clinic's country. Idempotent.
  setClinicRuntime(clinic ? { countryCode: clinicCountryCode(clinic) } : {});

  if (!clinic) {
    // `clinics`/`activeClinicId` are undefined until Dexie's own async
    // queries resolve — that's indistinguishable from `clinic === null`
    // below, so without this check, a hard refresh (where the session
    // resolves from localStorage faster than Dexie opens IndexedDB) briefly
    // renders CreateClinicForm before the real clinic loads in, since
    // `syncKicked` only tracks whether the session is ready, not Dexie.
    //
    // `syncKicked` alone also isn't enough on its own: it flips true the
    // instant syncEngine.start() is *called*, not once its first pull has
    // actually landed. On a brand-new device an invited member's own
    // clinic_members/clinics rows haven't arrived yet at that point — local
    // Dexie is genuinely empty, which reads identically to "this account
    // really has zero clinics." Submitting CreateClinicForm in that window
    // creates a second, empty clinic and hides the one they were invited
    // to. `sync.lastSyncAt` is only set once a push+pull cycle has fully
    // completed (see SyncEngine.sync()), by which point a real clinic
    // membership would already be sitting in `clinics` above — so waiting
    // for it here is what actually confirms "zero clinics," not just
    // "haven't checked yet."
    const initialSyncSettled = sync.lastSyncAt != null;
    if (!syncKicked || clinicStatus === 'loading' || !initialSyncSettled) {
      return (
        <AppLoading label="Preparing…">
          {syncKicked && !initialSyncSettled && sync.online === false && (
            <p className="text-xs text-[var(--muted)]">Waiting for a connection to check your clinic access…</p>
          )}
          {syncKicked && !initialSyncSettled && sync.online !== false && sync.error && (
            <p className="text-xs text-[var(--rust)]">Sync issue: {sync.error}</p>
          )}
          {syncKicked && !initialSyncSettled && <PreparingEscape error={sync.error} />}
        </AppLoading>
      );
    }

    // Removed from their last clinic: say that, and keep unsent work within reach, before offering a new clinic.
    if (removedFrom && removedFrom.length > 0 && ownClinicFor !== userId) {
      return <RemovedFromClinicScreen names={removedFrom.map((c) => c.name)} onCreateClinic={() => setOwnClinicFor(userId)} />;
    }

    // Confirmed zero clinics for this account — show clinic creation form
    return (
      <CreateClinicForm
        onSuccess={() => {
          // Force sync to pull the new clinic data
          void syncEngine.schedule(0);
        }}
      />
    );
  }

  // Set while rendering, so the pages below read the right value on their first render.
  setClinicSports(sportsOnForClinic(clinic));

  // Print views render without app chrome
  if (isChromelessPrintRoute(pathname)) {
    return (
      <ClinicContext.Provider value={clinic}>
        <DepartmentProvider clinic={clinic} userId={session?.user?.id} role={role} departments={effectiveMemberDepartments}>
          <Suspense fallback={<AppLoading />}>
            <Outlet />
          </Suspense>
        </DepartmentProvider>
      </ClinicContext.Provider>
    );
  }

  return (
    <ClinicContext.Provider value={clinic}>
      <DepartmentProvider clinic={clinic} userId={session?.user?.id} role={role} departments={effectiveMemberDepartments}>
        <DeskPresenceProvider>
        <SelfAttendanceProvider>
        <div className="min-h-screen bg-[var(--paper)]">
          <header ref={trackAppHeaderHeight} className={`no-print sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)] pt-[env(safe-area-inset-top)] ${shouldShowPhoneAppHeader(pathname) ? '' : 'max-sm:hidden'}`}>
            {/* Header layout. Left: the TheraNet mark (the product; wordmark
              from desktop:). Middle: nav, sm:-and-up only — the bottom tab
              bar replaces it on phones. Right: the clinic pill (where you
              are: the clinic's own logo + name, and the clinic switcher),
              then sync and the account avatar. Keeping the clinic on the
              right, as its own bordered pill, stops it blurring into the
              app brand. Width budget across the full-width header:
                1. Only the clinic name shrinks (truncates). Nav and the
                   sync/account cluster are shrink-0, so a tight row eats
                   into the name rather than squeezing things you click.
                2. Nav labels: beside the icon from desktop:; on iPad widths
                   (tab: to desktop:), and wherever the row is short, small
                   under the icon, because a tooltip can't be read by
                   touch; icons only below.
                3. SyncBadge is just a dot while there's nothing to say. When
                   it has a message it shows text at every width, but below
                   desktop: it overlays the bell slot so the account avatar
                   does not shift; from desktop: it can grow in the row.
                4. Whatever still does not fit (more places, clinics, the clock
                   pill) is dropped by measuring: see `lib/headerFit.ts`.
                5. The account trigger's name shows from wide: (1280px) only; the
                   dropdown repeats it anyway. */}
            <div ref={trackHeaderFit} className="group/hdr flex w-full items-center gap-2 px-3 py-2 sm:gap-3 sm:px-4 tab:gap-4 data-[tight3]:gap-2 desktop:px-6">
              {/* The logo shows on every phone that has the room; it steps aside only below 340px. */}
              <Link to="/workspace" aria-label="TheraNet — Workspace" className="flex min-h-11 shrink-0 items-center rounded-lg max-[340px]:hidden">
                <BrandMark size={26} className="desktop:hidden group-data-[tight2]/hdr:block" />
                <BrandLogo height={24} className="hidden desktop:block group-data-[tight2]/hdr:hidden" />
              </Link>
              {shouldShowDesktopNav(pathname) && (
                <DesktopNav
                  nav={nav}
                  pathname={pathname}
                  enquiryAlert={enquiryAlert}
                  teamLeavePending={teamLeave.total}
                  hepPainDot={hepPainDot}
                  hepComingSoon={!hepAvailable}
                />
              )}
              <div className="ml-auto flex min-w-0 max-w-full items-center gap-1 min-[400px]:gap-1.5 sm:gap-2 tab:gap-3 group-data-[tight3]/hdr:gap-1.5">
                <ClinicSwitcher
                  clinic={clinic}
                  clinics={clinics ?? []}
                  logoUrl={logoUrl}
                  isAdmin={role === 'admin'}
                />
                <DepartmentSwitch />
                <div className="flex shrink-0 items-center gap-1 tab:gap-2 group-data-[tight3]/hdr:gap-1">
                  <PatientFinder look="icon" />
                  {/* Phones and tablets: the bell and the sync badge share one fixed-width slot. While the badge has a
                      message it overlays the bell (which goes invisible but keeps its space), so the account avatar
                      never moves; desktop has room for the badge to grow in-flow instead. */}
                  <div className={`relative flex shrink-0 items-center justify-end ${hasBell ? 'max-desktop:w-[5.5rem]' : ''}`}>
                    <span className="flex items-center max-desktop:group-has-[[data-sync-expanded=true]]/hdr:invisible">
                      {(role === 'admin' || role === 'front_desk' || role === 'manager') && (
                        <NotificationBell
                          clinicId={clinic.id}
                          userId={session?.user?.id}
                          enquiryAlert={enquiryAlert}
                          isAdmin={role === 'admin'}
                        />
                      )}
                      {role === 'therapist' && myTherapistId && (
                        <NotificationBell
                          clinicId={clinic.id}
                          userId={session?.user?.id}
                          isAdmin={false}
                          therapistId={myTherapistId}
                        />
                      )}
                    </span>
                    <SyncBadge />
                  </div>
                  <ClockChip />
                  <AccountMenu
                    displayName={displayName}
                    fallbackName={fallbackName}
                    role={role}
                    setDisplayName={setDisplayName}
                    clinicId={clinic.id}
                    active={pathname.startsWith('/settings') || pathname.startsWith('/setup')}
                    hasPasswordIdentity={
                      session?.user.identities?.some((i) => i.provider === 'email') ?? true
                    }
                  />
                </div>
              </div>
            </div>
          </header>
          <DeskBar />
          <SelfClockBanner />
          <SelfUndoNote />
          <UpdateBanner />
          <SyncStatusBanners />
          <main
            className={`mx-auto ${PAGE_WIDTH_CLS[pageWidthFor(pathname)]} ${MAIN_SAFE_HORIZONTAL} ${pageWidthFor(pathname) === 'wide' ? 'desktop:px-6 ' : ''}${mainContentTopPadding(pathname)} ${shouldShowPhoneBottomNav(pathname)
              ? 'pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pb-6 [html[data-editor-focus]_&]:pb-6'
              : 'pb-6'
              }`}
          >
            <Suspense
              fallback={<div className="py-16 text-center text-sm text-[var(--muted)]">Loading…</div>}
            >
              <Outlet />
            </Suspense>
          </main>
          {/* Hidden while the v1.4 Assessment editor is open (it sets html[data-editor-focus] and has its own bottom
              action bar); every other page, the legacy editor and other clinics keep it. */}
          {shouldShowPhoneBottomNav(pathname) && (
            <nav
              className="no-print fixed inset-x-0 bottom-0 z-10 flex transform-gpu [html[data-editor-focus]_&]:hidden items-end [backface-visibility:hidden] [will-change:transform] border-t border-[var(--border)] bg-[var(--surface)] pb-[env(safe-area-inset-bottom)] sm:hidden"
              aria-label="Main"
            >
              <PhoneTab
                to="/workspace"
                label="Workspace"
                Icon={IconWorkspace}
                active={activePhoneTab(pathname) === '/workspace'}
              />
              <PhoneTab
                to="/schedule"
                label="Schedule"
                Icon={IconCalendar}
                active={activePhoneTab(pathname) === '/schedule'}
                badge={enquiryAlert.total}
              />
              <Link
                to="/visits/new"
                search={newVisitFrom ? { from: newVisitFrom } : {}}
                aria-label="Log visit"
                className="flex min-h-11 min-w-11 flex-1 flex-col items-center justify-center py-1"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--teal)] text-lg font-medium text-white">
                  +
                </span>
                <span className="sr-only">Log visit</span>
              </Link>
              <PhoneTab
                to="/ledger"
                label="Ledger"
                Icon={IconLedger}
                active={activePhoneTab(pathname) === '/ledger'}
              />
              <PhoneTab
                to="/more"
                label="More"
                Icon={IconMore}
                active={activePhoneTab(pathname) === '/more'}
              />
            </nav>
          )}
        </div>
        </SelfAttendanceProvider>
        </DeskPresenceProvider>
      </DepartmentProvider>
    </ClinicContext.Provider>
  );
}

/** Icon with its name beside it on a computer, and small under it on an iPad or when the row is short of room. */
const NAV_ITEM_STACK =
  'relative tab:max-desktop:flex-col tab:max-desktop:gap-0.5 tab:max-desktop:px-2 group-data-[tight1]/hdr:flex-col group-data-[tight1]/hdr:gap-0.5 group-data-[tight1]/hdr:px-2';
const NAV_LABEL =
  'hidden tab:inline tab:max-desktop:text-[11px] tab:max-desktop:leading-none group-data-[tight1]/hdr:text-[11px] group-data-[tight1]/hdr:leading-none group-data-[tight3]/hdr:hidden';
/** A count sits on the icon's corner when the name is under it, so it never pushes the row taller. */
const NAV_COUNT = 'tab:max-desktop:absolute tab:max-desktop:right-0.5 tab:max-desktop:top-0 group-data-[tight1]/hdr:absolute group-data-[tight1]/hdr:right-0.5 group-data-[tight1]/hdr:top-0';

export function DesktopNav({
  nav,
  pathname,
  enquiryAlert,
  teamLeavePending = 0,
  hepPainDot,
  hepComingSoon = false,
}: {
  nav: ReadonlyArray<(typeof NAV)[number]>;
  pathname: string;
  /** Counts for the Schedule badge. */
  enquiryAlert?: EnquiryAlert;
  teamLeavePending?: number;
  hepPainDot: boolean;
  hepComingSoon?: boolean;
}) {
  return (
    <nav className="hidden shrink-0 gap-1 group-data-[tight3]/hdr:gap-0 sm:flex">
      {nav.map((item) => {
        if (item.to === '/hep' && hepComingSoon) {
          return (
            <span
              key={item.to}
              aria-disabled="true"
              aria-label={`${item.label} (Coming soon)`}
              title={`${item.label} — Coming soon`}
              className={`flex min-h-10 cursor-not-allowed items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-[var(--muted)] opacity-75 desktop:px-3 group-data-[tight3]/hdr:px-1.5 ${NAV_ITEM_STACK}`}
            >
              <item.Icon className="shrink-0" />
              <span className={NAV_LABEL}>{item.label}</span>
              <span className="hidden wide:inline-flex group-data-[tight1]/hdr:hidden">
                <Pill tone="slate">Coming soon</Pill>
              </span>
            </span>
          );
        }
        const showHepDot = item.to === '/hep' && hepPainDot;
        return (
          <Link
            key={item.to}
            to={item.to}
            // Icon-only below tab:, so the accessible name has to
            // come from the attribute rather than the hidden span —
            // `hidden` is display:none, which screen readers skip.
            aria-label={showHepDot ? `${item.label}, pain report waiting` : item.label}
            aria-current={isNavActive(pathname, item.to) ? 'page' : undefined}
            title={item.label}
            activeProps={{}}
            className={`flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors motion-reduce:transition-none desktop:px-3 group-data-[tight3]/hdr:px-1.5 ${NAV_ITEM_STACK} ${isNavActive(pathname, item.to)
              ? 'bg-[var(--teal-light)] font-semibold text-[var(--teal-strong)]'
              : 'text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]'
              }`}
          >
            <item.Icon className={`shrink-0 ${isNavActive(pathname, item.to) ? '[&_path]:stroke-[2.1]' : ''}`} />
            <span className={NAV_LABEL}>{item.label}</span>
            {item.to === '/schedule' && enquiryAlert && enquiryAlert.total > 0 && (
              <span
                title={enquiryAlertLabel(enquiryAlert)}
                className={`flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--rust)] px-1 text-[10px] font-bold text-white ${NAV_COUNT}`}
              >
                {enquiryAlert.total}
              </span>
            )}
            {item.to === '/team' && teamLeavePending > 0 && (
              <span className={`flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--rust)] px-1 text-[10px] font-bold text-white ${NAV_COUNT}`}>
                {teamLeavePending}
              </span>
            )}
            {showHepDot && (
              <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full bg-[var(--rust)] ${NAV_COUNT}`} />
            )}
          </Link>
        );
      })}
    </nav>
  );
}

function PhoneTab({
  to,
  label,
  Icon,
  active,
  badge,
}: {
  to: '/workspace' | '/ledger' | '/more' | '/schedule';
  label: string;
  Icon: (props: { className?: string }) => ReactNode;
  active: boolean;
  badge?: number;
}) {
  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      className={`relative flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] ${active ? 'font-semibold text-[var(--teal-strong)]' : 'font-medium text-[var(--muted)]'
        }`}
    >
      <div
        className={`relative flex h-7 w-14 items-center justify-center rounded-full transition-colors motion-reduce:transition-none ${active ? 'bg-[var(--teal-light)] [&_path]:stroke-[2.1]' : ''
          }`}
      >
        <Icon />
        {badge !== undefined && badge > 0 && (
          <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full border-2 border-[var(--surface)] bg-[var(--rust)] px-0.5 text-[9px] font-bold text-white">
            {badge}
          </span>
        )}
      </div>
      {label}
    </Link>
  );
}


