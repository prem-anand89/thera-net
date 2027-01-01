import { useEffect, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { signOutSafely } from './signOut';
import { checkForUpdateAndReload } from './registerServiceWorker';
import { CLINIC_ROLE_LABELS, type ClinicRole } from './useClinicRole';
import { ChangePasswordDialog } from '@/components/ChangePasswordDialog';
import { ShiftRequestSheet } from '@/components/schedule/ShiftRequestSheet';
import { InstallPrompt } from '@/features/notifications/InstallPrompt';
import { useInstallState } from '@/features/notifications/useInstallState';
import { DeskLeaveSheet } from '@/features/desk/DeskLeaveSheet';
import { MyAccountSheet } from '@/features/me/MyAccountSheet';
import { MyNotificationsSheet } from '@/features/me/MyNotificationsSheet';
import { MyAttendanceSheet } from '@/features/me/MyAttendanceSheet';
import { useMyTherapist } from '@/features/me/useMyTherapist';
import { useMySchedule } from '@/features/me/useMySchedule';
import { clinicStaffService } from '@/services';
import { useClinic } from './clinicContext';
import { useEntitlements } from './useEntitlements';
import { useSelfAttendance } from './SelfAttendance';
import { useClockActions } from '@/features/desk/useClockActions';
import { clinicTimezone } from '@/domain/clinicRegion';
import { formatClinicTime } from '@/features/desk/deskTime';
import { pillSmAccent, pillSmDanger, pillSmNeutral, pillSmPrimary } from '@/components/ui';
import { usePermissions } from './usePermissions';
import { useSession } from './useSession';
import { useMyLeaveLine } from '@/features/leave/useMyLeaveLine';
import { publicTherapistPhotoUrl } from '@/lib/supabase';
import { onOpenHelp, type HelpView } from '@/components/help';
import { HelpFeedbackDialog } from '@/components/HelpFeedbackDialog';
import { PlansSheet, useCanSeePlans } from '@/components/PlansSheet';
import { IconRupee } from '@/components/StatIcons';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import { IconBell, IconCalendar, IconSettings, IconUser } from '@/components/NavIcons';
import { SetupProgressBar } from '@/features/setup/SetupProgressBar';
import { useSetupProgress } from '@/features/setup/useSetupProgress';
import { BrandMark } from '@/components/BrandMark';
import { initialsFor } from './accountInitials';

const rowCls =
  'flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-[var(--ink)] hover:bg-[var(--paper)]';
const tileCls =
  'flex min-h-16 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl border border-[var(--border)] px-1.5 py-2 text-center text-[var(--ink)] hover:bg-[var(--paper)]';
const tileIcon = 'h-4 w-4 shrink-0 text-[var(--muted)]';
const rowIcon = 'h-4 w-4 shrink-0 text-[var(--muted)]';

function Avatar({ name, photoUrl, size }: { name: string; photoUrl: string | null; size: 'sm' | 'lg' }) {
  const dims = size === 'lg' ? 'h-10 w-10 text-sm' : 'h-8 w-8 text-xs';
  if (photoUrl) {
    return <img src={photoUrl} alt="" className={`${dims} shrink-0 rounded-full border border-[var(--border)] object-cover`} />;
  }
  return (
    <span
      aria-hidden="true"
      className={`${dims} flex shrink-0 items-center justify-center rounded-full bg-[var(--teal)] font-semibold text-white`}
    >
      {initialsFor(name)}
    </span>
  );
}

/**
 * The unified account and clinic hub. Houses personal profile, working hours,
 * notifications, and clinic settings & switching for admins and multi-clinic staff.
 */
export function AccountMenu({
  active = false,
  displayName,
  fallbackName,
  role,
  setDisplayName,
  clinicId,
  hasPasswordIdentity,
}: {
  /** True on Settings/Setup, which are reached from this menu on larger screens. */
  active?: boolean;
  displayName: string | null;
  fallbackName: string;
  role: ClinicRole;
  setDisplayName: (name: string) => Promise<void>;
  clinicId: string;
  /** False for a Google-only account with no email/password identity yet —
   *  relabels the password action from "Change" to "Set". */
  hasPasswordIdentity: boolean;
}) {
  const clinic = useClinic();
  // Only shows the link. The server checks who may see the page.
  const isPlatformOwner = useSession().session?.user?.app_metadata?.platform_owner === true;
  const navigate = useNavigate();
  const setup = useSetupProgress(clinicId);
  const [open, setOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  useEffect(() => {
    // The Workspace partner-signature card opens My account at its Signature section.
    const onOpen = () => {
      setAccountOpen(true);
      window.setTimeout(() => document.getElementById('my-signature-heading')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 150);
    };
    window.addEventListener('theranet:open-account-signature', onOpen);
    return () => window.removeEventListener('theranet:open-account-signature', onOpen);
  }, []);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [attendanceOpen, setAttendanceOpen] = useState(false);
  const [hoursOpen, setHoursOpen] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [plansOpen, setPlansOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpView, setHelpView] = useState<HelpView>('menu');
  useEffect(
    () =>
      onOpenHelp((view) => {
        setHelpView(view);
        setHelpOpen(true);
      }),
    []
  );

  const name = displayName ?? fallbackName;
  const roleLabel = role !== 'unknown' ? CLINIC_ROLE_LABELS[role] : '';
  const myTherapist = useMyTherapist(clinicId);
  const { hrOn, isSharedDesk } = usePermissions();
  const [deskLeaveOpen, setDeskLeaveOpen] = useState(false);
  // A support-staff login (no therapist row) still has leave of its own; read the record once, only when HR is on.
  const hasTherapist = Boolean(myTherapist);
  const [staffRecordId, setStaffRecordId] = useState<string | null>(null);
  const hasStaffRecord = staffRecordId !== null;
  useEffect(() => {
    if (!hrOn || hasTherapist) {
      setStaffRecordId(null);
      return;
    }
    let cancelled = false;
    void clinicStaffService.mine(clinicId).then((r) => {
      if (!cancelled) setStaffRecordId(r?.id ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [hrOn, hasTherapist, clinicId]);
  const mySchedule = useMySchedule(
    myTherapist?.id ?? '',
    clinicId,
    myTherapist?.workingHours ?? null
  );
  const photoUrl = myTherapist?.photoPath ? publicTherapistPhotoUrl(myTherapist.photoPath) : null;
  const install = useInstallState();
  const showInstall = !install.standalone && (install.canPromptInstall || install.iosSafari);

  const [seenAt, setSeenAt] = useState<string | null>(null);
  const myTherapistId = myTherapist?.id;
  useEffect(() => {
    if (!myTherapistId) return;
    try {
      setSeenAt(localStorage.getItem(`myHoursSeen:${myTherapistId}`));
    } catch {
      setSeenAt(null);
    }
  }, [myTherapistId]);

  const lastChangeAt = mySchedule?.lastChange?.at ?? null;
  const hasUpdatedDot = Boolean(lastChangeAt && (!seenAt || seenAt < lastChangeAt));
  const hoursSubtitle = mySchedule?.pending ? 'Request pending' : mySchedule?.summary ?? null;

  const plan = useEntitlements(clinicId);
  const teamPay = plan.can('teamPay');
  const canSeePlans = useCanSeePlans();
  const selfClock = useSelfAttendance();
  const clockActions = useClockActions();
  const showHours = Boolean(myTherapist);
  const showLeave = Boolean((myTherapist || hasStaffRecord) && hrOn);
  const leaveLine = useMyLeaveLine(clinic, open && showLeave, { therapistId: myTherapist?.id, staffId: staffRecordId });
  const showDeskLeave = Boolean(isSharedDesk && hrOn);
  let clockText = 'Not in yet';
  if (selfClock.open) clockText = `In since ${formatClinicTime(selfClock.open.startedAt, clinicTimezone(clinic))}`;
  else if (selfClock.deskPinOnly) clockText = 'Clock in with your PIN at the desk';
  else if (selfClock.dayOff) clockText = 'Day off';
  // A PIN-only person gets a pill only while clocked in (an admin or the desk clocked them in): clocking out is always their own.
  const showClockPill = !selfClock.deskPinOnly || Boolean(selfClock.open);

  function closeMenu() {
    setOpen(false);
  }
  function openSheet(set: (value: boolean) => void) {
    closeMenu();
    set(true);
  }
  function openHoursSheet() {
    if (myTherapist && lastChangeAt) {
      try {
        localStorage.setItem(`myHoursSeen:${myTherapist.id}`, lastChangeAt);
      } catch {
        // ignore storage unavailable
      }
      setSeenAt(lastChangeAt);
    }
    openSheet(setHoursOpen);
  }

  async function refreshApp() {
    await checkForUpdateAndReload();
  }

  return (
    <div className="relative">
      <button
        type="button"
        className={`flex shrink-0 items-center gap-1.5 rounded-full p-0.5 hover:bg-[var(--paper)] desktop:gap-2 desktop:rounded-lg desktop:px-1.5 desktop:py-1 ${active ? 'desktop:bg-[var(--teal-light)] desktop:ring-1 desktop:ring-[var(--teal)]/40' : ''
          }`}
        aria-label="Account"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Avatar name={name} photoUrl={photoUrl} size="sm" />
        {/* Phone & iPad portrait (< desktop): initials avatar alone so names like "Dr Prem Anand" never clip to "Dr".
            Wide screens (wide:, 1280px+): full name with shrink-0 and truncate. */}
        <div className="hidden shrink-0 flex-col text-left wide:flex wide:max-w-[9rem]">
          <span className="truncate text-xs font-semibold leading-tight text-[var(--ink)]">
            {name}
          </span>
          {roleLabel && (
            <span className="truncate text-[10px] leading-tight text-[var(--muted)] desktop:text-[11px]">
              {roleLabel}
            </span>
          )}
        </div>
      </button>
      {clockActions.confirm}

      {open && (
        <>
          <div className="fixed inset-0 z-10 bg-[var(--ink)]/30 sm:bg-transparent" onClick={closeMenu} />
          <div
            role="menu"
            className="fixed inset-x-0 bottom-0 z-20 max-h-[85dvh] overflow-y-auto rounded-t-[20px] border border-[var(--border)] bg-[var(--surface)] pb-[env(safe-area-inset-bottom)] shadow-lg sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mt-2 sm:max-h-none sm:w-72 sm:overflow-hidden sm:rounded-xl sm:pb-0"
          >
            <div className="bg-[var(--paper)] px-3 py-3">
              <div className="flex items-center gap-2.5">
                <Avatar name={name} photoUrl={photoUrl} size="lg" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-[var(--ink)]">{name}</p>
                  {roleLabel && <p className="text-xs text-[var(--muted)]">{roleLabel}</p>}
                </div>
              </div>
            </div>

            {/* Clock status: one line, one pill */}
            {selfClock.eligible && (
              <div className="border-t border-[var(--border)] px-3 py-2.5" data-testid="clock-status">
                <div className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    data-state={selfClock.open ? 'in' : 'out'}
                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${selfClock.open ? 'bg-[var(--teal)]' : 'bg-[var(--muted)]'}`}
                  />
                  <span className="min-w-0 flex-1 text-sm text-[var(--ink)]">{clockText}</span>
                  {showClockPill && (
                    <button
                      type="button"
                      className={selfClock.open ? pillSmNeutral : pillSmPrimary}
                      disabled={selfClock.busy}
                      onClick={() => (selfClock.open ? clockActions.clockOut() : clockActions.clockIn())}
                    >
                      {selfClock.open ? 'Clock out' : 'Clock in'}
                    </button>
                  )}
                </div>
                {selfClock.open?.offDay && (
                  <p className="mt-1 pl-[18px] text-xs text-[var(--muted)]">
                    Day off: counts toward comp off once an admin approves.
                  </p>
                )}
                {selfClock.error && showClockPill && <p className="mt-1 pl-[18px] text-xs text-[var(--rust)]">{selfClock.error}</p>}
              </div>
            )}

            <div className="border-t border-[var(--border)] px-2 py-2">
              <button type="button" role="menuitem" className={rowCls} onClick={() => openSheet(setAccountOpen)}>
                <IconUser className={rowIcon} />
                <span className="min-w-0 flex-1 text-left">
                  <span className="block leading-tight">My account</span>
                  <span className="mt-0.5 block text-xs text-[var(--muted)]">
                    {myTherapist && teamPay ? 'Profile, signature, password, payslips' : 'Profile, password'}
                  </span>
                </span>
              </button>
              {selfClock.eligible && !isSharedDesk && (
                <button type="button" role="menuitem" className={rowCls} onClick={() => openSheet(setAttendanceOpen)}>
                  <IconCalendar className={rowIcon} />
                  <span className="min-w-0 flex-1 text-left">
                    <span className="block leading-tight">My attendance</span>
                    <span className="mt-0.5 block text-xs text-[var(--muted)]">Clock-ins, hours, ask for a fix</span>
                  </span>
                </button>
              )}
            </div>

            {/* Clinic administration */}
            {role === 'admin' && (
              <div className="border-t border-[var(--border)] px-2 py-2">
                <Link
                  to="/settings"
                  role="menuitem"
                  className={rowCls}
                  onClick={closeMenu}
                >
                  <IconSettings className={rowIcon} />
                  <span className="min-w-0 flex-1 text-left">
                    <span className="block font-medium leading-tight">Clinic settings</span>
                    <span className="mt-0.5 block text-xs text-[var(--muted)]">
                      Profile, places, team, billing
                    </span>
                  </span>
                </Link>
                <div className="flex min-h-11 items-center gap-2.5 px-2.5 py-2">
                  <IconRupee className={rowIcon} />
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="block leading-tight text-[var(--ink)]">Plan{!plan.planPending && `: ${PLAN_TIER_LABELS[plan.tier]}`}</span>
                    {!plan.planPending && plan.enforcementEnabled && plan.visitCapPerMonth !== null && (
                      <span className="mt-0.5 block text-xs text-[var(--muted)]">
                        {plan.visitsThisMonth} of {plan.visitCapPerMonth} visits used this month
                      </span>
                    )}
                  </span>
                  {canSeePlans && (
                    <button type="button" role="menuitem" className={pillSmAccent} onClick={() => openSheet(setPlansOpen)}>
                      See plans
                    </button>
                  )}
                </div>
                <div className="mt-1 flex items-center gap-2 px-1">
                  <div className="min-w-0 flex-1" onClick={closeMenu}>
                    <SetupProgressBar clinicId={clinicId} />
                  </div>
                  {setup?.dismissed && !setup.allDone && (
                    <button
                      type="button"
                      role="menuitem"
                      className={pillSmAccent}
                      onClick={() => {
                        void setup.reopen().then(() => {
                          closeMenu();
                          void navigate({ to: '/workspace' });
                        });
                      }}
                    >
                      Reopen
                    </button>
                  )}
                </div>
              </div>
            )}

            {showHours || showLeave || showDeskLeave ? (
              <div
                className="grid gap-2 border-t border-[var(--border)] px-2 py-2"
                style={{ gridTemplateColumns: `repeat(${[showHours, showLeave, showDeskLeave].filter(Boolean).length}, minmax(0, 1fr))` }}
              >
                {showHours && (
                  <button type="button" role="menuitem" className={tileCls} onClick={openHoursSheet}>
                    <IconCalendar className={tileIcon} />
                    <span className="flex items-center gap-1.5 text-sm font-semibold leading-tight">
                      <span>Hours</span>
                      {hasUpdatedDot && (
                        <span
                          data-testid="hours-updated-dot"
                          className="h-2 w-2 rounded-full bg-[var(--teal)] shrink-0"
                          title="Updated"
                          aria-label="Updated"
                        />
                      )}
                    </span>
                    {hoursSubtitle && (
                      <span className="block max-w-full truncate text-[11px] text-[var(--muted)]">{hoursSubtitle}</span>
                    )}
                  </button>
                )}
                {showLeave && (
                  <Link to="/my-leave" role="menuitem" className={tileCls} onClick={closeMenu}>
                    <IconCalendar className={tileIcon} />
                    <span className="text-sm font-semibold leading-tight">Leave</span>
                    {leaveLine && <span className="block max-w-full text-hint text-[var(--muted)]">{leaveLine}</span>}
                  </Link>
                )}
                {showDeskLeave && (
                  <button type="button" role="menuitem" className={tileCls} onClick={() => openSheet(setDeskLeaveOpen)}>
                    <IconCalendar className={tileIcon} />
                    <span className="text-sm font-semibold leading-tight">Ask for leave for…</span>
                    <span className="block text-[11px] text-[var(--muted)]">Staff with no login</span>
                  </button>
                )}
              </div>
            ) : null}

            {showInstall && (
              <div className="border-t border-[var(--border)] px-3 py-2">
                <InstallPrompt />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] bg-[var(--paper)] px-3 py-2.5">
              <button type="button" role="menuitem" className={pillSmNeutral} onClick={() => openSheet(setHelpOpen)}>
                Help
              </button>
              <button type="button" role="menuitem" className={pillSmNeutral} onClick={() => openSheet(setNotificationsOpen)}>
                <IconBell className="h-3.5 w-3.5" />
                Alert settings
              </button>
              {isPlatformOwner && (
                <Link to="/platform-admin" role="menuitem" className={pillSmNeutral} onClick={closeMenu}>
                  TheraNet admin
                </Link>
              )}
              <button type="button" role="menuitem" className={`${pillSmDanger} ml-auto`} onClick={() => void signOutSafely()}>
                Sign out
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 border-t border-[var(--border)] px-3 py-2 text-[11px] text-[var(--muted)]">
              <BrandMark size={14} />
              <span>TheraNet v{__APP_VERSION__} · {__APP_BUILD__}</span>
              <button type="button" className={pillSmNeutral} onClick={() => void refreshApp()}>
                Refresh app
              </button>
            </div>
          </div>
        </>
      )}

      <MyAccountSheet
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        clinicId={clinicId}
        displayName={displayName}
        fallbackName={fallbackName}
        setDisplayName={setDisplayName}
        therapist={myTherapist}
        hasPasswordIdentity={hasPasswordIdentity}
        onChangePassword={() => {
          setAccountOpen(false);
          setChangingPassword(true);
        }}
      />
      {selfClock.eligible && !isSharedDesk && <MyAttendanceSheet open={attendanceOpen} onClose={() => setAttendanceOpen(false)} />}
      {isSharedDesk && hrOn && <DeskLeaveSheet open={deskLeaveOpen} onClose={() => setDeskLeaveOpen(false)} />}
      <MyNotificationsSheet
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        role={role}
        therapist={myTherapist}
      />
      {myTherapist && (
        <ShiftRequestSheet
          open={hoursOpen}
          therapistId={myTherapist.id}
          currentWorkingHours={myTherapist.workingHours ?? null}
          onClose={() => setHoursOpen(false)}
        />
      )}
      {changingPassword && (
        <ChangePasswordDialog
          isFirstPassword={!hasPasswordIdentity}
          onClose={() => setChangingPassword(false)}
        />
      )}
      <PlansSheet open={plansOpen} onClose={() => setPlansOpen(false)} />
      <HelpFeedbackDialog key={helpView} isOpen={helpOpen} start={helpView} onClose={() => { setHelpOpen(false); setHelpView('menu'); }} />
    </div>
  );
}
