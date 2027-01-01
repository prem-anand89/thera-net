/**
 * Guided setup: the steps a new clinic works through, and how each one knows
 * it's done. Pure (no React, no Dexie) so it's testable on its own; the hooks
 * that feed it live in `src/features/setup/useSetupProgress.ts`.
 *
 * Moved here from the old First-Week Checklist. Step ids and the `db.meta`
 * keys below are unchanged on purpose: real devices already hold them, and
 * renaming either would make finished steps look unfinished again.
 */

import type { SettingsCardKey, SettingsTab } from '@/features/settings/sections';

/** `db.meta` is one global table shared by every clinic on the device, so
 *  every key is scoped by clinic id. */
export function setupDismissedKey(clinicId: string): string {
  return `firstWeekChecklistDismissed:${clinicId}`;
}
export function completedStepsKey(clinicId: string): string {
  return `firstWeekChecklistCompletedSteps:${clinicId}`;
}
/** Written by Settings → Account → Data backup on a successful export. */
export function lastBackupMetaKey(clinicId: string): string {
  return `lastBackupExportedAt:${clinicId}`;
}
/** Clinic-local date (YYYY-MM-DD) when every Finish setting up item first completed (F1). */
export function setupCompletedOnKey(clinicId: string): string {
  return `setupCompletedOn:${clinicId}`;
}
/** Set once the Finish setting up card has shown for a new/incomplete clinic or been reopened on this device (F1). */
export function setupCardActiveKey(clinicId: string): string {
  return `setupCardActive:${clinicId}`;
}

/** Focused sheet id opened directly from the Finish setting up card (F2). */
export type SetupSheetId = 'address' | 'upi' | 'registration' | 'branding' | 'hours' | 'password' | 'install' | 'alerts' | 'practice';

/** The steps about this phone or computer, not the clinic. Absent: not for this device. */
export interface DeviceSteps {
  install?: 'todo' | 'done';
  alerts?: 'todo' | 'done';
}

/** Facts about the clinic that a live query can confirm. */
export interface SetupSignals {
  clinicProfileSet: boolean;
  /** An active service has a price above 0, or the clinic said it does not charge patients (see `servicesPricedSignal`). */
  servicesPriced: boolean;
  /** At least one active therapist exists (visits are credited to a therapist). */
  hasTherapist: boolean;
  teamInvited: boolean;
  loginsMatched: boolean;
  visitLogged: boolean;
  backedUp: boolean;
  /** Raw counts behind the visibility rule (see `isSetupNudgeVisible`). */
  unmatchedLoginCount: number;
  catalogEmpty: boolean;
  /** `upiQrEnabled` is on with a valid UPI ID or QR image (F1). */
  upiReady?: boolean;
  /** The owner's therapist profile has a registration number (F1). */
  registrationReady?: boolean;
  /** Clinic logo or authorised signature uploaded (F1). */
  logoAndSignatureReady?: boolean;
  /** Clinic hours confirmed or saved (`Boolean(clinic.hoursConfirmedAt)`). */
  clinicHoursSet?: boolean;
}

export type SetupStepLink =
  | {
      kind: 'settings';
      tab: SettingsTab;
      card?: SettingsCardKey;
    }
  /** The Team page (People or Hours tab). */
  | { kind: 'team'; tab: 'people' | 'hours' }
  | { kind: 'new-visit' };

export type SetupGroup = 'essentials' | 'first-week' | 'optional';

export interface SetupStep {
  id: string;
  group: SetupGroup;
  title: string;
  /** One line on why it matters. */
  why: string;
  link?: SetupStepLink;
  /** Focused sheet opened from the Finish setting up card when available (F2). */
  sheet?: SetupSheetId;
  /** Button label, naming the action. */
  action?: string;
  /** Shown on the card and marked Optional in its copy; never counted, so the list can finish without it. */
  optional?: boolean;
  /** About this device, so its tick is kept here: done when the device says so, or when the person has said so. */
  device?: 'todo' | 'done';
  /** Derives done from signals. Steps without it are marked done by hand. */
  auto?: (signals: SetupSignals) => boolean;
}

export interface SetupGuideOptions {
  /** Clinic is in India (+91) — gates the UPI item. Defaults to true. */
  isIndia?: boolean;
  /** Clinic charges patients (false when "No: I don't bill" was chosen). Defaults to true. */
  chargesPatients?: boolean;
  /** Owner treats patients (has their own therapist row). Defaults to true. */
  ownerTreats?: boolean;
  /** `registrationPrint` includes the therapist's own registration number (not `'clinic'` only). Defaults to true. */
  usesTherapistRegistration?: boolean;
  /** At least one active therapist exists on the roster. Defaults to true. */
  hasTherapist?: boolean;
  /** At least one teammate besides the creating admin has joined (`seatsUsed > 1`). Defaults to false. */
  hasJoinedTeammate?: boolean;
  /** At least one therapist login has no therapist matched to it. Defaults to false. */
  hasUnlinkedMember?: boolean;
  /** What this device still needs (`useDeviceSteps`). Left out once the list was finished here, so the card never returns for them. */
  device?: DeviceSteps;
  /** Offer a practice visit: until the first real one is logged. */
  practice?: boolean;
}

/**
 * "Price your services" is done when an active service costs more than 0, or the clinic chose "We don't charge
 * patients" (`chargesPatients === false`: its services are named at 0 on purpose). An empty catalog is never done.
 */
export function servicesPricedSignal(
  catalog: readonly { basePricePaise: number; active?: boolean }[],
  clinic: { chargesPatients?: boolean | null } | null | undefined
): boolean {
  if (clinic?.chargesPatients === false) return true;
  return catalog.some((c) => c.active !== false && c.basePricePaise > 0);
}

/**
 * Single source of truth for Finish setting up (Workspace card, Settings bar, and /setup).
 * Items in `essentials` appear on the Finish setting up card in this exact order; `optional` items
 * appear only on `/setup` under "More you can set up" and never count toward `done` / `total`.
 */
export function buildSetupSteps(
  seatLimited: boolean,
  canInvoice: boolean,
  loginsFull = false,
  showSetPassword = false,
  opts: SetupGuideOptions = {}
): SetupStep[] {
  const isIndia = opts.isIndia ?? true;
  const chargesPatients = opts.chargesPatients ?? true;
  const ownerTreats = opts.ownerTreats ?? true;
  const usesTherapistRegistration = opts.usesTherapistRegistration ?? true;
  const hasTherapist = opts.hasTherapist ?? true;
  const hasJoinedTeammate = opts.hasJoinedTeammate ?? false;
  const hasUnlinkedMember = opts.hasUnlinkedMember ?? false;

  const cardSteps: SetupStep[] = [];
  if (opts.device?.install) {
    cardSteps.push({
      id: 'install',
      group: 'essentials',
      title: 'Add TheraNet to your home screen',
      why: 'It then opens in one tap, like any app.',
      sheet: 'install',
      action: 'Show me',
      device: opts.device.install,
    });
  }
  if (opts.device?.alerts) {
    cardSteps.push({
      id: 'alerts',
      group: 'essentials',
      title: 'Turn on alerts',
      why: 'For new booking requests and schedule changes.',
      sheet: 'alerts',
      action: 'Turn on',
      device: opts.device.alerts,
    });
  }
  if (opts.practice) {
    cardSteps.push({
      id: 'practice-visit',
      group: 'essentials',
      title: 'Try a practice visit',
      why: 'Optional · a sample patient, and nothing is saved',
      sheet: 'practice',
      action: 'Try it',
      optional: true,
    });
  }
  cardSteps.push(
    {
      id: 'log-visit',
      group: 'essentials',
      title: 'Log your first visit',
      why: 'Pick a patient, a service and save.',
      link: { kind: 'new-visit' },
      action: 'Log first visit',
      auto: (s) => s.visitLogged,
    },
    {
      id: 'clinic-profile',
      group: 'essentials',
      title: "Your clinic's address and phone",
      why: 'Printed on bills and notes.',
      sheet: 'address',
      link: { kind: 'settings', tab: 'general' },
      action: 'Add',
      auto: (s) => s.clinicProfileSet,
    }
  );

  if (isIndia && chargesPatients) {
    cardSteps.push({
      id: 'upi',
      group: 'essentials',
      title: 'Let patients scan and pay by UPI',
      why: 'About 30 seconds',
      sheet: 'upi',
      link: { kind: 'settings', tab: 'billing' },
      action: 'Add',
      auto: (s) => Boolean(s.upiReady),
    });
  }

  if (ownerTreats && usesTherapistRegistration) {
    cardSteps.push({
      id: 'registration',
      group: 'essentials',
      title: 'Your registration number',
      why: 'Printed on bills and notes.',
      sheet: 'registration',
      link: { kind: 'team', tab: 'people' },
      action: 'Add',
      auto: (s) => Boolean(s.registrationReady),
    });
  }

  if (canInvoice) {
    cardSteps.push({
      id: 'logo-signature',
      group: 'essentials',
      title: 'Logo and signature on your bills',
      why: 'Optional · take a photo or pick a file',
      sheet: 'branding',
      link: { kind: 'settings', tab: 'general' },
      action: 'Add',
      optional: true,
      auto: (s) => Boolean(s.logoAndSignatureReady),
    });
  }

  cardSteps.push({
    id: 'clinic-hours',
    group: 'essentials',
    title: 'Check your clinic hours',
    why: 'Confirm when you are open.',
    sheet: 'hours',
    link: { kind: 'settings', tab: 'booking' },
    action: 'Check hours',
    auto: (s) => Boolean(s.clinicHoursSet),
  });

  if (!ownerTreats && !hasTherapist) {
    cardSteps.push({
      id: 'add-therapist',
      group: 'essentials',
      title: 'Add the therapists who treat patients',
      why: 'Visits are credited to a therapist.',
      link: { kind: 'team', tab: 'people' },
      action: 'Add therapist',
      auto: (s) => s.hasTherapist,
    });
  }

  if (!seatLimited && !loginsFull) {
    cardSteps.push({
      id: 'invite-team',
      group: 'essentials',
      title: 'Invite your team',
      why: 'Optional · for the people who work with you',
      link: { kind: 'team', tab: 'people' },
      action: 'Invite',
      optional: true,
      auto: (s) => s.teamInvited,
    });
  }

  if (hasJoinedTeammate && hasUnlinkedMember) {
    cardSteps.push({
      id: 'link-therapist',
      group: 'essentials',
      title: 'Match each login to a therapist',
      why: 'A login with no therapist sees an empty Workspace.',
      link: { kind: 'team', tab: 'people' },
      action: 'Match logins',
      auto: (s) => s.loginsMatched,
    });
  }

  if (showSetPassword) {
    cardSteps.push({
      id: 'set-password',
      group: 'essentials',
      title: 'Set a password',
      why: 'Sign in with your email and password as well.',
      sheet: 'password',
      action: 'Set password',
    });
  }

  const moreSteps: SetupStep[] = [
    {
      id: 'price-services',
      group: 'optional',
      title: 'Price your services',
      why: 'Change default prices or add packages any time in Settings → Services.',
      link: { kind: 'settings', tab: 'services' },
      action: 'Open services & treatments',
      auto: (s) => s.servicesPriced,
    },
    {
      id: 'clinical-notes',
      group: 'optional',
      title: 'Decide on clinical notes',
      why: 'Start with one willing therapist rather than the whole team.',
      link: { kind: 'settings', tab: 'notes', card: 'after-visit' },
      action: 'Open After a visit',
    },
    {
      id: 'booking',
      group: 'optional',
      title: 'Set up online booking',
      why: 'Share a booking link so patients can request slots.',
      link: { kind: 'settings', tab: 'booking' },
      action: 'Open Schedule & Booking',
    },
    {
      id: 'notifications',
      group: 'optional',
      title: 'Turn on notifications',
      why: 'Open My account in the menu, then Notifications, to get push alerts on this device.',
    },
    {
      id: 'billing',
      group: 'optional',
      title: 'Set up payments & billing details',
      why: 'Add your GST number or partner revenue share if needed.',
      link: { kind: 'settings', tab: 'billing' },
      action: 'Open Payments & billing',
    },
    {
      id: 'backup',
      group: 'optional',
      title: 'Take a backup',
      why: 'Export once after your first real day, so you know the restore path.',
      link: { kind: 'settings', tab: 'account' },
      action: 'Open backup',
      auto: (s) => s.backedUp,
    },
  ];

  return [...cardSteps, ...moreSteps];
}

export type FinishCardMode = 'checklist' | 'all-set' | 'hidden';

/**
 * True for an established clinic that already satisfied every legacy setup basic
 * (address, priced services, therapist, linked logins) and has logged at least
 * one visit. Such clinics never saw a Workspace setup prompt before F1, so
 * introducing new card items (UPI, registration, clinic hours) must not make
 * the card reappear for them.
 */
export function isEstablishedClinic(
  signals: Pick<
    SetupSignals,
    'clinicProfileSet' | 'catalogEmpty' | 'servicesPriced' | 'hasTherapist' | 'unmatchedLoginCount' | 'visitLogged'
  >
): boolean {
  return (
    signals.visitLogged &&
    signals.clinicProfileSet &&
    !signals.catalogEmpty &&
    signals.servicesPriced &&
    signals.hasTherapist &&
    signals.unmatchedLoginCount === 0
  );
}

/**
 * Visibility of the Workspace "Finish setting up" card (F1):
 * - Hidden when dismissed.
 * - Hidden for established existing clinics that never started/reopened the card (nothing reappears).
 * - Shows "You're all set" for the rest of the clinic-local day it finished (`completedOn === today`),
 *   then disappears for good on any later day (`completedOn < today`).
 */
export function finishCardMode(opts: {
  dismissed: boolean;
  allDone: boolean;
  completedOn: string | null | undefined;
  today: string;
  established?: boolean;
  activated?: boolean;
}): FinishCardMode {
  if (opts.dismissed) return 'hidden';
  if (opts.established && !opts.activated && !opts.completedOn) return 'hidden';
  if (!opts.allDone) return 'checklist';
  if (!opts.completedOn || opts.completedOn === opts.today) return 'all-set';
  return 'hidden';
}

/**
 * Therapist logins that no therapist is matched to: the person signs in and sees an empty Workspace. A therapist
 * without a login is allowed and never counted. Matched the same way as `useWorkspaceScope`.
 */
export function unmatchedLogins(
  members: readonly { role: string; userId: string }[] | null,
  therapists: readonly { userId?: string | null }[]
): number {
  return (members ?? []).filter((m) => m.role === 'therapist' && !therapists.some((t) => t.userId === m.userId)).length;
}

export type SetupStatus = 'done' | 'next' | 'pending';

export interface SetupProgress {
  steps: (SetupStep & { status: SetupStatus; manual: boolean })[];
  done: number;
  total: number;
  next: SetupStep | null;
  allDone: boolean;
}

export function stepIsDone(step: SetupStep, signals: SetupSignals, completed: Set<string>): boolean {
  if (step.device) return step.device === 'done' || completed.has(step.id);
  return step.auto ? step.auto(signals) : completed.has(step.id);
}

/** Whether a step counts toward "3 of 5 done" and toward finishing the list. */
export function isCountedStep(step: Pick<SetupStep, 'group' | 'optional'>): boolean {
  return step.group !== 'optional' && !step.optional;
}

export function summarizeSetup(
  steps: SetupStep[],
  signals: SetupSignals,
  completed: Set<string>
): SetupProgress {
  const doneFlags = steps.map((s) => stepIsDone(s, signals, completed));
  // Optional steps never count toward progress, "next" or completion.
  const isRequired = (i: number) => isCountedStep(steps[i]);
  const nextIndex = doneFlags.findIndex((d, i) => !d && isRequired(i));
  const requiredIdx = steps.map((_, i) => i).filter(isRequired);
  return {
    steps: steps.map((s, i) => ({
      ...s,
      manual: !s.auto && !s.device && s.id !== 'practice-visit',
      status: doneFlags[i] ? 'done' : i === nextIndex ? 'next' : 'pending',
    })),
    done: requiredIdx.filter((i) => doneFlags[i]).length,
    total: requiredIdx.length,
    next: nextIndex === -1 ? null : steps[nextIndex],
    allDone: nextIndex === -1,
  };
}

/**
 * Whether the pinned setup bar (Workspace, Settings, account menu) shows.
 * Only while the clinic still lacks the basics: a profile address, a priced
 * catalog, a therapist, or a therapist for every therapist login. Established clinics that
 * never ticked the manual first-week steps don't get a nudge back; the full
 * list stays reachable at /setup. A clinic that dismissed the old checklist
 * stays dismissed.
 */
export function isSetupNudgeVisible(
  signals: SetupSignals,
  progress: SetupProgress,
  dismissed: boolean
): boolean {
  if (dismissed || progress.allDone) return false;
  return (
    !signals.clinicProfileSet ||
    signals.catalogEmpty ||
    !signals.servicesPriced ||
    !signals.hasTherapist ||
    signals.unmatchedLoginCount > 0
  );
}

export function parseCompletedSteps(raw: string | undefined): Set<string> {
  if (!raw) return new Set();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) return new Set(parsed.filter((x): x is string => typeof x === 'string'));
  } catch {
    // corrupt value: treat as nothing completed
  }
  return new Set();
}
