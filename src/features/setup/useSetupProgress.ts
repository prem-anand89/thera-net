import { useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import { repos } from '@/services';
import { useEntitlements } from '@/app/useEntitlements';
import { useSession } from '@/app/useSession';
import { clinicCountryCode, clinicToday } from '@/domain/clinicRegion';
import { loginCapReached } from '@/domain/seatCap';
import { hasPasswordIdentity } from '@/domain/onboarding';
import { isValidUpiVpa } from '@/domain/upiPay';
import {
  buildSetupSteps,
  completedStepsKey,
  finishCardMode,
  isEstablishedClinic,
  isSetupNudgeVisible,
  lastBackupMetaKey,
  parseCompletedSteps,
  setupCardActiveKey,
  setupCompletedOnKey,
  setupDismissedKey,
  servicesPricedSignal,
  unmatchedLogins,
  summarizeSetup,
  type FinishCardMode,
  type SetupProgress,
  type SetupSignals,
} from '@/domain/setupGuide';
import { useDeviceSteps } from './useDeviceSteps';

export interface SetupState extends SetupProgress {
  /** Whether the pinned bar on Settings/account menu shows. */
  nudgeVisible: boolean;
  /** Whether the Workspace "Finish setting up" card shows its checklist, "You're all set", or stays hidden. */
  cardMode: FinishCardMode;
  /** Whether the user hid the card on this device (AccountMenu offers Reopen when true). */
  dismissed: boolean;
  /** The facts behind the steps (a therapist exists, a service is priced, a visit was logged). */
  signals: SetupSignals;
  /** Always true: the card/bar can be hidden any time (reopen from AccountMenu or /setup). */
  canHide: boolean;
  /** Hide the card/bar on this device (the same flag the old checklist's dismissal wrote). */
  hide: () => Promise<void>;
  /** Reopen a previously hidden Finish setting up card on this device. */
  reopen: () => Promise<void>;
  /** Tick or untick a manual step. */
  setManualDone: (stepId: string, done: boolean) => Promise<void>;
}

/**
 * Live setup progress for a clinic. `undefined` while any underlying query is
 * still loading, so callers render nothing rather than flashing a wrong count.
 * Takes `clinicId` (not `useClinic()`) because the account menu also uses it.
 */
export function useSetupProgress(clinicId: string): SetupState | undefined {
  const entitlements = useEntitlements(clinicId);
  const { session } = useSession();
  const clinic = useLiveQuery(() => repos.clinics.get(clinicId), [clinicId]);
  const therapists = useLiveQuery(() => repos.therapists.list(clinicId, true), [clinicId]);
  const catalog = useLiveQuery(() => repos.catalog.list(clinicId), [clinicId]);
  const hasVisits = useLiveQuery(() => repos.visits.list({ clinicId }).then((v) => v.length > 0), [clinicId]);
  // A missing row and "still loading" both read as undefined from useLiveQuery,
  // so map a missing row to an explicit empty value.
  const metaRows = useLiveQuery(async () => {
    const [backup, completed, dismissed, completedOn, activated] = await Promise.all([
      db.meta.get(lastBackupMetaKey(clinicId)),
      db.meta.get(completedStepsKey(clinicId)),
      db.meta.get(setupDismissedKey(clinicId)),
      db.meta.get(setupCompletedOnKey(clinicId)),
      db.meta.get(setupCardActiveKey(clinicId)),
    ]);
    return {
      backup: backup?.value ?? '',
      completed: completed?.value ?? '',
      dismissed: dismissed?.value === '1',
      completedOn: completedOn?.value ?? '',
      activated: activated?.value === '1',
    };
  }, [clinicId]);

  // Once the list was finished here, this device is not asked again, so the card does not come back.
  const device = useDeviceSteps(metaRows !== undefined && !metaRows.completedOn);

  const ready =
    clinic !== undefined &&
    therapists !== undefined &&
    catalog !== undefined &&
    hasVisits !== undefined &&
    metaRows !== undefined &&
    device !== undefined &&
    !entitlements.loading;

  const today = clinic ? clinicToday(clinic) : clinicToday({});
  const seatLimited = entitlements.enforcementEnabled && entitlements.maxTherapists !== null && entitlements.maxTherapists <= 1;
  const loginsFull = loginCapReached(entitlements, entitlements.members, 'therapist');
  const safeTherapists = therapists ?? [];
  const safeCatalog = catalog ?? [];
  const unmatchedLoginCount = unmatchedLogins(entitlements.members, safeTherapists);
  const myTherapist = session?.user?.id
    ? safeTherapists.find((t) => t.userId === session.user.id && t.active !== false)
    : undefined;
  const hasTherapist = safeTherapists.some((t) => t.active !== false);
  const hasJoinedTeammate = (entitlements.seatsUsed ?? 0) > 1;
  const upiReady = Boolean(
    clinic?.upiQrEnabled &&
      ((clinic.upiVpa && isValidUpiVpa(clinic.upiVpa)) || Boolean(clinic.upiQrPath))
  );
  const signals: SetupSignals = {
    clinicProfileSet: Boolean(clinic?.address?.trim()),
    servicesPriced: servicesPricedSignal(safeCatalog, clinic),
    hasTherapist,
    teamInvited: hasJoinedTeammate,
    loginsMatched: unmatchedLoginCount === 0,
    visitLogged: Boolean(hasVisits),
    backedUp: Boolean(metaRows?.backup),
    unmatchedLoginCount,
    catalogEmpty: safeCatalog.length === 0,
    upiReady,
    registrationReady: Boolean(myTherapist?.registrationNo?.trim()),
    logoAndSignatureReady: Boolean(clinic?.logoPath || clinic?.signaturePath),
    clinicHoursSet: Boolean(clinic?.hoursConfirmedAt),
  };
  const established = isEstablishedClinic(signals);
  const steps = buildSetupSteps(
    seatLimited,
    entitlements.can('invoicing'),
    loginsFull,
    !hasPasswordIdentity(session?.user?.identities),
    {
      isIndia: clinicCountryCode(clinic) === '+91',
      chargesPatients: clinic?.chargesPatients !== false,
      ownerTreats: Boolean(myTherapist),
      usesTherapistRegistration: clinic?.registrationPrint !== 'clinic',
      hasTherapist,
      hasJoinedTeammate,
      hasUnlinkedMember: unmatchedLoginCount > 0,
      // A clinic that was up and running before this list is not asked, unless it opened the list itself.
      device: established && !metaRows?.activated ? undefined : device,
      practice: hasVisits === false,
    }
  );
  const completed = parseCompletedSteps(metaRows?.completed);
  const progress = summarizeSetup(steps, signals, completed);

  const cardMode = finishCardMode({
    dismissed: metaRows?.dismissed ?? false,
    allDone: progress.allDone,
    completedOn: metaRows?.completedOn || null,
    today,
    established,
    activated: metaRows?.activated ?? false,
  });

  // Remember once the card has shown for a new/incomplete clinic so logging the first visit doesn't hide it early.
  useEffect(() => {
    if (!ready || cardMode !== 'checklist' || metaRows.activated) return;
    void db.meta.put({ key: setupCardActiveKey(clinicId), value: '1' });
  }, [ready, cardMode, metaRows?.activated, clinicId]);

  // Stamp the clinic-local date once when all items complete so "You're all set" shows for the rest of that day only.
  useEffect(() => {
    if (!ready || !progress.allDone || metaRows.completedOn) return;
    if (established && !metaRows.activated) return;
    void db.meta.put({ key: setupCompletedOnKey(clinicId), value: today });
  }, [ready, progress.allDone, metaRows?.completedOn, established, metaRows?.activated, clinicId, today]);

  if (!ready) return undefined;

  return {
    ...progress,
    signals,
    nudgeVisible: isSetupNudgeVisible(signals, progress, metaRows.dismissed),
    cardMode,
    dismissed: metaRows.dismissed,
    canHide: true,
    hide: async () => {
      await db.meta.put({ key: setupDismissedKey(clinicId), value: '1' });
    },
    reopen: async () => {
      await db.meta.put({ key: setupCardActiveKey(clinicId), value: '1' });
      await db.meta.delete(setupDismissedKey(clinicId));
    },
    setManualDone: async (stepId, done) => {
      const next = new Set(completed);
      if (done) next.add(stepId);
      else next.delete(stepId);
      await db.meta.put({ key: completedStepsKey(clinicId), value: JSON.stringify([...next]) });
    },
  };
}
