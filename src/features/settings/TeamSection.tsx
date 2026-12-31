import { BackLink } from '@/components/BackLink';
import { edgeFunctionErrorMessage } from '@/lib/edgeFunctionError';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate } from '@tanstack/react-router';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { loginCapReached, loginLimitMessage, loginsUsed, officeCapReached, officeLoginsUsed } from '@/domain/seatCap';
import { officeLogins } from '@/domain/planNumbers';
import { clinicStaffService, repos, therapistService } from '@/services';
import { CLINIC_STAFF_CHANGED_EVENT } from '@/services/clinicStaffService';
import { weekHours, weekOfStaff } from './shiftWeek';
import { adminCountNote, countAdmins } from '@/domain/adminCount';
import { saveSharedDesk, unlinkRosterLogin } from '@/features/team/people/personSave';
import { nextUnusedColor, therapistColor } from '@/components/schedule/scheduleColors';
import { useClinic } from '@/app/clinicContext';
import { useEntitlements } from '@/app/useEntitlements';
import { CLINIC_ROLE_LABELS, type ClinicRole } from '@/app/useClinicRole';
import { PlanLock } from '@/components/PlanLock';
import { moreOnNextPlan } from '@/domain/plans';
import { therapistAddBlocked, therapistLimitMessage, therapistsOverLimit, therapistsUsed } from '@/domain/roster';
import { getSupabase, publicTherapistPhotoUrl } from '@/lib/supabase';
import { PhotoCropDialog } from '@/components/PhotoCropDialog';
import { type PlanTier, type Therapist } from '@/domain/types';
import { memberOnboardingStatus } from '@/domain/memberOnboarding';
import { Field, inputCls, btnPrimary, ErrorNote, ConfirmDialog, filterChip, pillSmAccent } from '@/components/ui';
import { describeSchedule } from './shiftUtils';
import { countTherapistLinkedRecords } from './therapistLinks';
import { ShiftSheet } from './ShiftSheet';
import { StaffEditSheet, type LinkableStaffMember } from './StaffEditSheet';
import { LeaveSheet } from '@/features/leave/LeaveSheet';
import { LEAVE_CHANGED_EVENT } from '@/features/leave/useTeamLeaveNav';
import { useLeavePeople } from '@/features/leave/useLeavePeople';
import { NeedsAttention } from '@/features/team/people/NeedsAttention';
import { attentionItems, findColourClashes } from '@/features/team/people/attentionItems';
import { PeopleSections } from '@/features/team/people/PeopleCards';
import { PersonView } from '@/features/team/people/PersonView';
import { buildPeopleRows, peopleSummaryParts, findRow, parsePeopleFilter, personTarget, rowMatchesFilter, type PeopleFilter, type PersonKind, type PeopleRow } from '@/features/team/people/peopleRows';
import type { ClinicStaff } from '@/domain/clinicStaff';
import { upcomingBookings } from '@/domain/schedule';
import { toFriendlyMessage } from '@/lib/errors';
import { notify } from '@/lib/notify';
import type { Department } from '@/domain/departments';
import { deskLoginCount, isLastDeskLogin, LAST_DESK_WARNING } from './deskLogins';
import {
  buildTeamList,
  isTeamPersonInactive,
  teamPersonRoleGroup,
  type ClinicMember,
  type TeamPerson,
  type TeamRoleGroupKey,
} from './teamModel';

export { buildTeamList, isTeamPersonInactive, teamPersonRoleGroup };
export type { TeamPerson, TeamRoleGroupKey };
import { QuickSetupSheet } from './QuickSetupSheet';


/** What the "+ Add staff" menu can add through the login form (support staff open their own sheet). */
export type AddKind = 'therapist' | 'leader' | 'desk';
const ADD_TITLES: Record<AddKind, string> = { therapist: 'Add therapist', leader: 'Add admin or manager', desk: 'Add shared desk login' };
const ADD_BUTTONS: Record<AddKind, string> = { therapist: 'Add therapist', leader: 'Add', desk: 'Add desk login' };

export function AddTeamMemberForm({
  clinicId,
  onAdded,
  loginsLocked = false,
  loginsMessage = '',
  officeLocked = false,
  officeMessage = '',
  therapistsLocked = false,
  therapistsMessage = '',
  canAddManager = false,
  canTrack = false,
  adminCount = 0,
  kind,
}: {
  clinicId: string;
  /** Admins the clinic has now, for the note when adding another. */
  adminCount?: number;
  onAdded: (added: { name: string; role: ClinicRole }) => void;
  /**
   * What the "+ Add staff" menu chose: a therapist (treats patients; login now or later), an admin or manager (always a
   * login, can also be tracked for hours, leave and pay), or the shared desk login (an account, not a person). Omit for
   * the general form.
   */
  kind?: AddKind;
  /** The plan has no login left of the kind being added (front desk logins are counted on their own). */
  loginsLocked?: boolean;
  /** Plain message shown when `loginsLocked`: the limit, and the plan with more. */
  loginsMessage?: string;
  /** The plan has no office login left: an admin or manager can only be added if they treat patients. */
  officeLocked?: boolean;
  /** Plain message shown when `officeLocked`. */
  officeMessage?: string;
  /** The plan's therapists are all in use: nobody else who treats patients can be added, with or without a login. */
  therapistsLocked?: boolean;
  /** Plain message shown when `therapistsLocked`. */
  therapistsMessage?: string;
  /** The plan includes the Manager role (HR). */
  canAddManager?: boolean;
  /** HR is on, so an admin or manager can also get a support-staff record (hours, leave, pay). */
  canTrack?: boolean;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Exclude<ClinicRole, 'unknown'>>(kind === 'desk' ? 'front_desk' : kind === 'leader' ? 'admin' : 'therapist');
  const [needsLogin, setNeedsLogin] = useState(kind === 'leader' || kind === 'desk' ? true : !loginsLocked);
  const [bookable, setBookable] = useState(kind === 'leader' || therapistsLocked ? false : true);
  const [track, setTrack] = useState(false);
  /** The invite went out but a step after it did not: say so, and offer Done (sending again would re-invite). */
  const [sentButIncomplete, setSentButIncomplete] = useState<{ name: string; role: ClinicRole; message: string } | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Auto-toggle bookable based on role
  useEffect(() => {
    if (kind === 'leader') return; // the Treats patients tick is the person's own choice
    if (role === 'therapist') {
      setBookable(true);
    } else {
      setBookable(false);
    }
  }, [role, kind]);

  // Admins and Managers choose whether they also treat patients; therapists always treat; someone added without a login treats.
  const effectiveBookable =
    kind === 'desk' ? false : role === 'front_desk' ? false : (role === 'admin' || role === 'manager') && needsLogin ? bookable && !therapistsLocked : true;
  // What the plan does not allow. The server checks the same limits before it creates a login.
  const isOffice = needsLogin && !effectiveBookable && (role === 'admin' || role === 'manager');
  const planRefusal = effectiveBookable && therapistsLocked ? therapistsMessage : isOffice && officeLocked ? officeMessage : needsLogin && loginsLocked ? loginsMessage : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError('Name is required');
    if (needsLogin && !email.trim()) return setError('Email is required for login');
    if (!needsLogin && !effectiveBookable) return setError('Must either need a login or treat patients');
    if (planRefusal !== null) return setError(planRefusal);

    setBusy(true);
    setError(null);
    try {
      if (needsLogin) {
        const supabase = getSupabase();
        if (!supabase) throw new Error('No Supabase connection');
        const { data: result, error: invokeError } = await supabase.functions.invoke(
          'invite-therapist',
          {
            body: {
              action: 'invite',
              clinicId,
              email: email.trim(),
              name: name.trim(),
              role,
              bookable: effectiveBookable,
              redirectOrigin: window.location.origin,
            },
          }
        );
        if (invokeError) throw new Error(await edgeFunctionErrorMessage(invokeError));
        const payload = result as { error?: string; success?: boolean } | null;
        if (payload?.error) throw new Error(payload.error);
        if (kind === 'desk' || (kind === 'leader' && track && canTrack)) {
          // The invite is out. A step after it can still fail; then say what is left rather than inviting again.
          const fixHint =
            kind === 'desk'
              ? 'Turn on "Shared desk login" in the Access card on its page.'
              : 'Add them under + Add staff, Front desk or support, and link their login there.';
          let problem: string | null = null;
          try {
            // The invite does not return the new login's id: find it by email in the member list.
            const { data: list } = await supabase.rpc('list_clinic_members_with_email', { p_clinic_id: clinicId });
            const found = ((list ?? []) as { user_id: string; email: string }[]).find((m) => m.email.toLowerCase() === email.trim().toLowerCase());
            if (!found) problem = 'the new login was not found yet.';
            else if (kind === 'desk') problem = await saveSharedDesk(clinicId, found.user_id, true);
            else await clinicStaffService.save(clinicId, { name: name.trim(), roleKind: 'manager', userId: found.user_id, active: true });
          } catch (followErr) {
            problem = toFriendlyMessage(followErr);
          }
          if (problem) {
            setSentButIncomplete({ name: name.trim(), role, message: `The invite was sent, but ${problem.replace(/^./, (c) => c.toLowerCase())} ${fixHint}` });
            return;
          }
        }
      } else if (effectiveBookable) {
        // Just a roster entry
        const existing = await repos.therapists.list(clinicId, true);
        await repos.therapists.put({
          id: crypto.randomUUID(),
          clinicId,
          name: name.trim(),
          active: true,
          userId: null,
          // A new therapist starts with a color nobody else uses.
          color: nextUnusedColor(existing.filter((t) => t.active !== false).map((t) => therapistColor(t.id, t.color))),
          updatedAt: new Date().toISOString(),
        });
      }

      const addedName = name.trim();
      setName('');
      setEmail('');
      setRole(kind === 'desk' ? 'front_desk' : kind === 'leader' ? 'admin' : 'therapist');
      setNeedsLogin(kind === 'leader' || kind === 'desk' ? true : !loginsLocked);
      setTrack(false);
      onAdded({ name: addedName, role });
    } catch (err) {
      setError(toFriendlyMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (sentButIncomplete) {
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
        <p role="status" className="text-sm text-[var(--amber-strong)]" data-testid="sent-but-incomplete">
          {sentButIncomplete.message}
        </p>
        <div>
          <button type="button" className={btnPrimary} onClick={() => onAdded({ name: sentButIncomplete.name, role: sentButIncomplete.role })}>
            Done
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
      <h4 className="font-semibold text-sm text-[var(--ink)]">{kind ? ADD_TITLES[kind] : 'Add team member'}</h4>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label={kind === 'desk' ? 'Name for the desk' : 'Name'}>
          <input
            className={inputCls}
            placeholder={kind === 'desk' ? 'Front desk' : 'Jane Doe'}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        {needsLogin && (
          <Field label="Email">
            <input
              type="email"
              className={inputCls}
              placeholder="jane@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
        )}
        {needsLogin && (kind === undefined || kind === 'leader') && (
          <Field label="Role">
            <select
              className={inputCls}
              value={role}
              onChange={(e) => setRole(e.target.value as Exclude<ClinicRole, 'unknown'>)}
            >
              {kind === undefined && <option value="therapist">Therapist</option>}
              {kind === undefined && <option value="front_desk">Front desk</option>}
              {canAddManager && <option value="manager">Manager</option>}
              <option value="admin">Admin</option>
            </select>
            {role === 'admin' && adminCountNote(adminCount) && (
              <p role="status" className="mt-1 text-xs text-[var(--amber-strong)]">{adminCountNote(adminCount)}</p>
            )}
          </Field>
        )}
      </div>

      <div className="flex flex-col gap-2 mt-1 border-t border-[var(--border)] pt-3">
        {kind === undefined || kind === 'therapist' ? (
          <label className="flex items-center gap-2 text-sm text-[var(--ink)]">
            <input
              type="checkbox"
              checked={needsLogin}
              disabled={loginsLocked}
              onChange={(e) => setNeedsLogin(e.target.checked)}
            />
            {kind === 'therapist' ? 'Invite them to log in (they can sign in to Theranet)' : 'Needs login (can sign in to Theranet)'}
          </label>
        ) : (
          <p className="text-xs text-[var(--muted)]">
            {kind === 'desk'
              ? 'One sign-in for the front desk. It is an account, not a person: each person at the desk gets their own staff record for hours and leave.'
              : 'Admins and managers sign in, so an email is needed.'}
          </p>
        )}
        {planRefusal !== null ? (
          <p role="status" className="text-xs text-[var(--amber-strong)]" data-testid="plan-limit">
            {planRefusal}
          </p>
        ) : (
          loginsLocked && (
            <p className="-mt-1 ml-6 text-xs text-[var(--muted)]">
              {loginsMessage} You can still add a therapist to the schedule without a login.
            </p>
          )
        )}
        {(role === 'admin' || role === 'manager') && needsLogin && kind !== 'desk' && (
          <label className="flex items-start gap-2 text-sm text-[var(--ink)]">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={bookable && !therapistsLocked}
              disabled={therapistsLocked}
              onChange={(e) => setBookable(e.target.checked)}
            />
            <span>
              Treats patients
              <span className="block text-hint text-[var(--muted)]">{therapistsLocked ? therapistsMessage : 'Appears in the schedule and can be chosen on visits.'}</span>
            </span>
          </label>
        )}
        {kind === 'leader' && canTrack && (
          <label className="flex items-start gap-2 text-sm text-[var(--ink)]">
            <input type="checkbox" className="mt-0.5" checked={track} onChange={(e) => setTrack(e.target.checked)} />
            <span>
              Track their hours, leave and pay
              <span className="block text-hint text-[var(--muted)]">Adds them to the support-staff list (Operations) so they have shifts, leave and a salary record. Leave unticked for an owner who needs none of that.</span>
            </span>
          </label>
        )}
      </div>

      <div className="mt-2 flex items-center gap-3">
        <button
          type="submit"
          className={btnPrimary}
          disabled={busy || planRefusal !== null || (!needsLogin && !effectiveBookable)}
        >
          {busy ? 'Adding…' : kind ? ADD_BUTTONS[kind] : 'Add member'}
        </button>
      </div>
      <ErrorNote message={error} />
    </form>
  );
}

/**
 * "3 of 5 therapists · 1 of 3 office logins · front desk logins are free": where the clinic stands against its plan's people, in one line.
 * Null when limits are off, still loading, or unknown.
 */
export function teamLimitsLine(
  e: { enforcementEnabled: boolean; loading: boolean; maxMembers: number; maxTherapists: number | null; maxFrontDesk: number | null },
  therapistCount: number,
  officeCount: number,
  deskCount: number
): string | null {
  if (!e.enforcementEnabled || e.loading || e.maxTherapists === null) return null;
  const therapists = `${therapistCount} of ${e.maxTherapists} therapist${e.maxTherapists === 1 ? '' : 's'}`;
  const officeMax = officeLogins({ therapists: e.maxTherapists, otherLogins: e.maxMembers });
  const office = `${officeCount} of ${officeMax} office login${officeMax === 1 ? '' : 's'}`;
  if (e.maxFrontDesk === 0) return `Your plan: ${therapists} · ${office}`;
  const desk = e.maxFrontDesk === null ? 'front desk logins are free' : `${deskCount} of ${e.maxFrontDesk} front desk login${e.maxFrontDesk === 1 ? '' : 's'}`;
  return `Your plan: ${therapists} · ${office} · ${desk}`;
}

/** The "Add another therapist" row once the plan's therapists are all in use: which plan has more, and the way to ask. */
export function LockedInviteRow({ tier }: { tier: PlanTier }) {
  const more = moreOnNextPlan(tier, 'therapists');
  if (!more) return null;
  return (
    <div
      className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--paper)] px-3 py-2.5 text-sm text-[var(--muted)]"
      data-testid="locked-invite-row"
    >
      <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true" className="shrink-0">
        <rect x="4.5" y="9" width="11" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
        <path d="M7 9V6.5a3 3 0 016 0V9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      <span className="min-w-0 flex-1">
        <span className="font-medium text-[var(--ink)]">Add another therapist</span>
        {' · '}
        {more}
      </span>
      <PlanLock ask={{ limit: 'therapists' }} className={pillSmAccent}>
        See what you get
      </PlanLock>
    </div>
  );
}

/** The team list. `canAdmin` (admins) adds members, invites, edits and removes; a manager sees the list and edits hours. */
export function Therapists({
  canAdmin = true,
  canManageHr = false,
  filter: filterProp,
  onFilterChange,
  person,
  startInvite,
}: {
  canAdmin?: boolean;
  /** Admins and managers with HR on: the support-staff roster is read and shown as rows. */
  canManageHr?: boolean;
  /** The list filter, kept in the URL so Back from a person's page returns to it. */
  filter?: string;
  onFilterChange?: (next: PeopleFilter) => void;
  /** Set on a person's page: show that person instead of the list. */
  person?: { kind: PersonKind; id: string };
  /** Opens that person's Access card ready to type the email to invite (the list's "Invite to log in"). */
  startInvite?: boolean;
} = {}) {
  const navigate = useNavigate();
  const clinic = useClinic();
  const entitlements = useEntitlements(clinic.id);
  const rawTherapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const templates = useLiveQuery(() => repos.shiftTemplates.list(clinic.id, true), [clinic.id]);
  const assignments = useLiveQuery(
    () => repos.therapistShiftAssignments.listByClinic(clinic.id),
    [clinic.id]
  );
  const [members, setMembers] = useState<ClinicMember[] | null>(null);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const [revokeInProgress, setRevokeInProgress] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<{ userId: string; email: string } | null>(null);
  const [resendInProgress, setResendInProgress] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Therapist | null>(null);
  /** A delete the clinic's records refuse: the dialog explains and offers to stop treating patients instead. */
  const [deleteBlocked, setDeleteBlocked] = useState<{ therapist: Therapist; linked: number } | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<{ therapist: Therapist; upcoming: number } | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [addKind, setAddKind] = useState<AddKind | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [offerBillingStaff, setOfferBillingStaff] = useState(false);
  // After adding someone who treats patients, offer their hours and pay once their new row shows up (an invited
  // login's row arrives by sync). Only a row that did not exist before the add counts, so a namesake never matches.
  const [setupFor, setSetupFor] = useState<{ name: string; knownIds: Set<string> } | null>(null);
  const [setupForId, setSetupForId] = useState<string | null>(null);
  useEffect(() => {
    if (!setupFor || !rawTherapists) return;
    const found = rawTherapists.find((t) => !setupFor.knownIds.has(t.id) && t.name === setupFor.name && t.active !== false);
    if (found) {
      setSetupForId(found.id);
      setSetupFor(null);
    }
  }, [setupFor, rawTherapists]);

  // Filter states
  const [localFilter, setLocalFilter] = useState<PeopleFilter>('all');
  const filter: PeopleFilter = filterProp === undefined ? localFilter : parsePeopleFilter(filterProp);
  const setFilter = onFilterChange ?? setLocalFilter;
  // One scrolling row of chips on phones: bring the selected one into view (also when it came from the URL).
  const chipRowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = chipRowRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [filter]);
  const [staff, setStaff] = useState<ClinicStaff[] | null>(canManageHr ? null : []);
  const [staffSheet, setStaffSheet] = useState<ClinicStaff | 'new' | null>(null);
  const reloadStaff = useCallback(async () => {
    if (!canManageHr) return;
    try {
      setStaff(await clinicStaffService.list(clinic.id));
    } catch {
      setStaff([]);
    }
  }, [canManageHr, clinic.id]);
  useEffect(() => {
    void reloadStaff();
    // Shifts are saved from their own card and sheet, on this page too.
    const again = () => void reloadStaff();
    window.addEventListener(CLINIC_STAFF_CHANGED_EVENT, again);
    return () => window.removeEventListener(CLINIC_STAFF_CHANGED_EVENT, again);
  }, [reloadStaff]);

  useEffect(() => {
    if (!showAddModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setShowAddModal(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [showAddModal]);

  const refetchMembers = useCallback(async () => {
    const supabase = getSupabase();
    if (!supabase) return;
    const [{ data, error }, memberRows] = await Promise.all([
      supabase.rpc('list_clinic_members_with_email', {
        p_clinic_id: clinic.id,
      }),
      supabase.from('clinic_members').select('user_id, departments').eq('clinic_id', clinic.id),
    ]);
    if (error) {
      setMembersError(toFriendlyMessage(new Error(error.message)));
      return;
    }
    const deptMap = new Map<string, Department[] | null>();
    if (!memberRows.error && memberRows.data) {
      for (const row of memberRows.data as { user_id: string; departments?: Department[] | null }[]) {
        deptMap.set(row.user_id, row.departments ?? null);
      }
    }
    setMembers(
      (
        data as {
          user_id: string;
          email: string;
          role: string;
          display_name: string | null;
          invited_at: string | null;
          last_sign_in_at: string | null;
          require_password_setup: boolean | null;
          last_active_at: string | null;
          shared_desk?: boolean | null;
        }[]
      ).map((m) => ({
        userId: m.user_id,
        sharedDesk: m.shared_desk === true,
        email: m.email,
        role: m.role,
        displayName: m.display_name,
        departments: deptMap.get(m.user_id) ?? null,
        status: memberOnboardingStatus({
          lastSignInAt: m.last_sign_in_at,
          requirePasswordSetup: m.require_password_setup === true,
        }),
        invitedAt: m.invited_at,
        lastSignInAt: m.last_sign_in_at,
        lastActiveAt: m.last_active_at,
      }))
    );
  }, [clinic.id]);

  useEffect(() => {
    void refetchMembers();
  }, [refetchMembers]);

  const teamList = useMemo(
    () => buildTeamList(members, rawTherapists ?? null),
    [members, rawTherapists]
  );

  const membersLoaded = members !== null;

  // The plan's limits (server triggers `enforce_member_seat_cap` and `enforce_roster_cap`), checked here first so the
  // app says why before anything is refused. Everyone counts once: `domain/seatCap.ts`.
  const loginsFull = loginCapReached(entitlements, members, 'therapist');
  const deskFull = loginCapReached(entitlements, members, 'front_desk');
  const officeFull = officeCapReached(entitlements, members, rawTherapists);
  const therapistLimit = entitlements.enforcementEnabled && !entitlements.loading ? entitlements.maxTherapists : null;
  const therapistsFull = therapistAddBlocked(rawTherapists ?? [], therapistLimit);
  const therapistsOver = therapistsOverLimit(rawTherapists ?? [], therapistLimit);
  const therapistsMessage = therapistLimit === null ? '' : therapistLimitMessage(therapistLimit, entitlements.tier);
  const loginsHint = moreOnNextPlan(entitlements.tier, 'therapists');
  const planLine =
    canAdmin && members !== null && rawTherapists !== undefined
      ? teamLimitsLine(entitlements, therapistsUsed(rawTherapists), officeLoginsUsed(members, rawTherapists), loginsUsed(members, 'front_desk'))
      : null;

  const colourClashes = useMemo(() => findColourClashes(rawTherapists ?? []), [rawTherapists]);
  const [colourBusyId, setColourBusyId] = useState<string | null>(null);
  /** One-tap fix for a colour clash: the therapist takes a colour no other active therapist has. */
  async function giveNewColour(id: string) {
    const target = (rawTherapists ?? []).find((t) => t.id === id);
    if (!target) return;
    setColourBusyId(id);
    try {
      const others = (rawTherapists ?? []).filter((t) => t.id !== id && t.active !== false);
      await repos.therapists.put({
        ...target,
        color: nextUnusedColor(others.map((t) => therapistColor(t.id, t.color))),
        updatedAt: new Date().toISOString(),
      });
    } finally {
      setColourBusyId(null);
    }
  }
  async function startDeleteTherapist(t: Therapist) {
    setRosterError(null);
    try {
      const linked = await countTherapistLinkedRecords(repos, clinic.id, t.id);
      if (linked > 0) {
        setDeleteBlocked({ therapist: t, linked });
        return;
      }
      setDeleteTarget(t);
    } catch (e) {
      setRosterError(toFriendlyMessage(e));
    }
  }

  async function confirmDeleteTherapist() {
    if (!deleteTarget) return;
    setRosterError(null);
    try {
      await therapistService.hardDelete(deleteTarget.id);
      setDeleteTarget(null);
      if (person) void navigate({ to: '/team', search: { tab: 'people' }, replace: true });
    } catch (e) {
      setRosterError(toFriendlyMessage(e));
    }
  }

  async function requestToggleActive(t: Therapist) {
    if (t.active === false) {
      await handleToggleActive(t);
      return;
    }
    setRosterError(null);
    try {
      const upcoming = upcomingBookings(await repos.appointments.listByClinic(clinic.id), t.id);
      setDeactivateTarget({ therapist: t, upcoming });
    } catch (e) {
      setRosterError(toFriendlyMessage(e));
    }
  }

  async function handleToggleActive(t: Therapist) {
    setRosterError(null);
    if (t.active === false && therapistAddBlocked(rawTherapists ?? [], therapistLimit, t.id)) {
      setRosterError(therapistsMessage);
      return;
    }
    try {
      await repos.therapists.put({
        ...t,
        active: !t.active,
        updatedAt: new Date().toISOString(),
      });
    } catch (e) {
      setRosterError(toFriendlyMessage(e));
    }
  }

  const [cropping, setCropping] = useState<{ therapist: Therapist; file: File } | null>(null);

  async function uploadPhoto(t: Therapist, photo: Blob) {
    setRosterError(null);
    const supabase = getSupabase();
    if (!supabase || !navigator.onLine) {
      setRosterError('Photo upload needs a connection.');
      return;
    }
    try {
      const path = `${clinic.id}/therapist-${t.id}-${Date.now()}.jpg`;
      const { error: uploadError } = await supabase.storage
        .from('clinic-assets')
        .upload(path, photo, { contentType: 'image/jpeg' });

      if (uploadError) throw uploadError;

      await repos.therapists.put({ ...t, photoPath: path, updatedAt: new Date().toISOString() });
    } catch (e) {
      setRosterError(toFriendlyMessage(e));
    }
  }

  const revokeIsLastDesk = Boolean(
    revokeTarget && members && members.some((m) => m.userId === revokeTarget.userId && isLastDeskLogin(m, members, rawTherapists ?? []))
  );

  function revokeMember(userId: string, email: string) {
    const target = members?.find((m) => m.userId === userId);
    const isLastAdmin =
      target?.role === 'admin' && (members?.filter((m) => m.role === 'admin').length ?? 0) <= 1;
    if (isLastAdmin) {
      setMembersError(
        'This clinic must keep at least one admin — revoke or demote another admin first.'
      );
      return;
    }
    setRevokeTarget({ userId, email });
  }

  async function confirmRevokeMember() {
    if (!revokeTarget) return;
    const { userId } = revokeTarget;
    setRevokeTarget(null);
    setMembersError(null);
    setRevokeInProgress(userId);
    try {
      const supabase = getSupabase();
      if (!supabase) throw new Error('No Supabase connection');

      const { error } = await supabase
        .from('clinic_members')
        .delete()
        .eq('clinic_id', clinic.id)
        .eq('user_id', userId);

      if (error) throw error;

      await unlinkRosterLogin(clinic.id, userId);
      const linked = (rawTherapists ?? []).filter((t) => t.userId === userId);
      for (const t of linked) {
        await repos.therapists.put({
          ...t,
          userId: null,
          updatedAt: new Date().toISOString(),
        });
      }

      setMembers((prev) => prev?.filter((m) => m.userId !== userId) ?? null);
      if (person) void navigate({ to: '/team', search: { tab: 'people' }, replace: true });
    } catch (e) {
      setMembersError(toFriendlyMessage(e));
    } finally {
      setRevokeInProgress(null);
    }
  }

  async function resendInvite(userId: string) {
    setMembersError(null);
    setResendInProgress(userId);
    try {
      const supabase = getSupabase();
      if (!supabase) throw new Error('No Supabase connection');
      const { data: result, error: invokeError } = await supabase.functions.invoke(
        'invite-therapist',
        {
          body: {
            action: 'resend',
            clinicId: clinic.id,
            userId,
            redirectOrigin: window.location.origin,
          },
        }
      );
      if (invokeError) throw new Error(await edgeFunctionErrorMessage(invokeError));
      const payload = result as { error?: string; message?: string } | null;
      if (payload?.error) throw new Error(payload.error);
      notify.info(payload?.message ?? 'Invite sent again.');
    } catch (e) {
      setMembersError(toFriendlyMessage(e));
    } finally {
      setResendInProgress(null);
    }
  }

  const rowsAll = useMemo(() => buildPeopleRows(teamList, staff ?? [], membersLoaded), [teamList, staff, membersLoaded]);
  const countFor = (k: PeopleFilter) => rowsAll.filter((r) => rowMatchesFilter(r, k, membersLoaded)).length;
  const unlinkedCount = countFor('unlinked');
  const attention = attentionItems({
    seatCapHit: loginsFull && unlinkedCount > 0,
    seatHint: `Your plan's logins are all in use${loginsHint ? `; ${loginsHint}` : ''}, so unlinked therapists can't be invited yet.`,
    therapistsOver,
    therapistsHint: `Your plan includes ${therapistLimit} therapist${therapistLimit === 1 ? '' : 's'}; ${therapistsUsed(rawTherapists ?? [])} are active. Everyone keeps working, but you can't add another. ${moreOnNextPlan(entitlements.tier, 'therapists')}`.trim(),
    unlinkedCount,
    colourClashes,
  });
  const rows = useMemo(() => rowsAll.filter((r) => rowMatchesFilter(r, filter, membersLoaded)), [rowsAll, filter, membersLoaded]);

  const hoursFor = (row: PeopleRow): string => {
    if (row.person?.therapist && row.kind === 'therapist') {
      return describeSchedule(
        row.person.therapist,
        (assignments ?? []).filter((x) => x.therapistId === row.person?.therapist?.id),
        templates ?? [],
        clinic
      ).summary;
    }
    if (row.staff) {
      const own = Object.keys(row.staff.shiftSchedule ?? {}).length > 0;
      return own ? `${weekHours(weekOfStaff(row.staff.shiftSchedule, { templates: templates ?? [], clinic }), { templates: templates ?? [], clinic })}h a week` : 'Clinic hours';
    }
    return '—';
  };
  const photoFor = (row: PeopleRow): string | null =>
    row.person?.therapist?.photoPath ? publicTherapistPhotoUrl(row.person.therapist.photoPath) : null;

  const [hoursFor_, setHoursFor_] = useState<string | null>(null);
  const [leaveFor, setLeaveFor] = useState<PeopleRow | null>(null);
  const leavePeople = useLeavePeople(clinic, canManageHr);
  const pendingInvites = (members ?? []).filter((m) => m.status !== 'active');

  const summaryParts = peopleSummaryParts(rowsAll, membersLoaded, canAdmin ? pendingInvites.length : 0);
  const cardProps = {
    rows,
    filter,
    hoursFor,
    photoFor,
    onEditHours: (row: PeopleRow) => setHoursFor_(row.id),
    onRecordLeave: canManageHr ? (row: PeopleRow) => setLeaveFor(row) : undefined,
    usedBy: rowsAll.filter((r) => r.kind === 'staff' && r.staff?.roleKind === 'front_desk' && !r.staff.userId && r.tone !== 'off').map((r) => r.name),
    onResend: (row: PeopleRow) => {
      if (row.person?.member) void resendInvite(row.person.member.userId);
    },
    resendingUserId: resendInProgress,
  };

  const visibleFilters: { key: PeopleFilter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'therapists', label: 'Therapists' },
    { key: 'leaders', label: 'Admins & managers' },
    { key: 'support', label: 'Front desk & support' },
    ...(countFor('shared') > 0 ? [{ key: 'shared' as const, label: 'Shared logins' }] : []),
    { key: 'invited', label: 'Invited' },
    { key: 'inactive', label: 'Inactive' },
    ...(unlinkedCount > 0 ? [{ key: 'unlinked' as const, label: 'Unlinked' }] : []),
  ];

  const linkableSupportMembers = useMemo<LinkableStaffMember[]>(() => {
    const activeTherapistUserIds = new Set(
      (rawTherapists ?? []).filter((t) => t.active !== false && t.userId).map((t) => t.userId!)
    );
    return (members ?? [])
      .filter(
        // Admins too: an employed admin who does not treat patients is tracked through a support-staff row.
        // Never the shared desk login: it is an account, not a person.
        (m) => (m.role === 'front_desk' || m.role === 'manager' || m.role === 'admin') && !m.sharedDesk && !activeTherapistUserIds.has(m.userId)
      )
      .map((m) => ({
        userId: m.userId,
        label: m.displayName || m.email,
        role: CLINIC_ROLE_LABELS[m.role as Exclude<ClinicRole, 'unknown'>] ?? m.role,
      }));
  }, [members, rawTherapists]);

  const dialogs = (
    <>
      {showAddModal && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--ink)]/40 p-4 backdrop-blur-sm"
          onClick={() => setShowAddModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={addKind ? ADD_TITLES[addKind] : 'Add team member'}
            className="dialog-panel relative flex w-full max-w-[520px] flex-col rounded-2xl bg-[var(--surface)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5 sm:px-6">
              <h2 className="font-display text-base font-semibold text-[var(--ink)]">{addKind ? ADD_TITLES[addKind] : 'Add team member'}</h2>
              <button
                type="button"
                aria-label="Close"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]"
                onClick={() => setShowAddModal(false)}
              >
                ✕
              </button>
            </div>
            <div className="max-h-[80dvh] overflow-y-auto p-5 sm:p-6">
              <AddTeamMemberForm
                key={loginsFull ? 'roster-only' : 'full'}
                adminCount={countAdmins(members)}
                clinicId={clinic.id}
                loginsLocked={addKind === 'desk' ? deskFull : loginsFull}
                loginsMessage={addKind === 'desk' ? loginLimitMessage(entitlements, 'front_desk') : `Your plan's logins are all in use.${loginsHint ? ` ${loginsHint}.` : ''}`}
                officeLocked={officeFull}
                officeMessage={loginLimitMessage(entitlements, 'office')}
                therapistsLocked={therapistsFull}
                therapistsMessage={therapistsMessage}
                canAddManager={entitlements.can('hr')}
                canTrack={canManageHr}
                kind={addKind ?? undefined}
                onAdded={({ name, role }) => {
                  setShowAddModal(false);
                  // The clinic's first front desk login while everyone can still bill: offer billing-staff mode once.
                  if (
                    role === 'front_desk' &&
                    clinic.invoicingAccess !== 'billing_staff' &&
                    deskLoginCount(members ?? [], rawTherapists ?? []) === 0
                  ) {
                    setOfferBillingStaff(true);
                  }
                  setSetupFor({ name, knownIds: new Set((rawTherapists ?? []).map((t) => t.id)) });
                  void refetchMembers();
                }}
              />
            </div>
          </div>
        </div>,
        document.body
      )}

      {setupForId && <QuickSetupSheet therapistId={setupForId} onClose={() => setSetupForId(null)} />}

      {cropping && (
        <PhotoCropDialog
          file={cropping.file}
          onCancel={() => setCropping(null)}
          onDone={async (photo) => {
            await uploadPhoto(cropping.therapist, photo);
            setCropping(null);
          }}
        />
      )}
      {deleteTarget && (
        <ConfirmDialog
          open={true}
          title="Remove from team"
          message={`Are you sure you want to remove ${deleteTarget.name} from the team? This cannot be undone.`}
          confirmLabel="Delete"
          cancelLabel="Keep record"
          destructive
          onConfirm={() => void confirmDeleteTherapist()}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      {deleteBlocked && (
        <ConfirmDialog
          open={true}
          title={`${deleteBlocked.therapist.name} can't be deleted`}
          message={`${deleteBlocked.therapist.name} has ${deleteBlocked.linked} linked ${deleteBlocked.linked === 1 ? 'record' : 'records'} (visits, notes or invoices), and those are always kept.${
            deleteBlocked.therapist.active !== false
              ? ' You can stop treating patients instead: they leave the schedule and all their history stays.'
              : ' They are already off the schedule, so there is nothing more to do.'
          }`}
          confirmLabel={deleteBlocked.therapist.active !== false ? 'Stop treating patients' : 'OK'}
          cancelLabel={deleteBlocked.therapist.active !== false ? 'Keep as is' : 'Close'}
          onConfirm={() => {
            const t = deleteBlocked.therapist;
            setDeleteBlocked(null);
            if (t.active !== false) void requestToggleActive(t);
          }}
          onCancel={() => setDeleteBlocked(null)}
        />
      )}

      {deactivateTarget && (
        <ConfirmDialog
          open={true}
          title="Deactivate therapist"
          message={`${deactivateTarget.therapist.name} will no longer treat patients or appear in the schedule. Past records stay intact; you can reactivate anytime.${deactivateTarget.upcoming > 0
            ? ` They still have ${deactivateTarget.upcoming} upcoming appointment(s) — reassign or cancel those separately.`
            : ''
            }`}
          confirmLabel="Deactivate"
          cancelLabel="Cancel"
          destructive
          onConfirm={() => {
            const t = deactivateTarget.therapist;
            setDeactivateTarget(null);
            void handleToggleActive(t);
          }}
          onCancel={() => setDeactivateTarget(null)}
        />
      )}

      {offerBillingStaff && (
        <ConfirmDialog
          open={true}
          title="Let the front desk collect payments?"
          message="Today anyone who logs a visit can bill and collect. You can switch to: therapists log visits and the front desk collects, from a To collect list on the Workspace. You can change this later under Settings → Invoicing."
          confirmLabel="Switch to front desk collects"
          cancelLabel="Keep everyone"
          onConfirm={() => {
            setOfferBillingStaff(false);
            void (async () => {
              const current = await repos.clinics.get(clinic.id);
              if (current) {
                await repos.clinics.put({ ...current, invoicingAccess: 'billing_staff', updatedAt: new Date().toISOString() });
              }
            })().catch((e) => setMembersError(toFriendlyMessage(e)));
          }}
          onCancel={() => setOfferBillingStaff(false)}
        />
      )}

      {revokeTarget && (
        <ConfirmDialog
          open={true}
          title="Revoke login access"
          message={`Revoke ${revokeTarget.email}'s access to this clinic? They can't open it any more, and its records leave each of their devices the next time it connects.${
            members?.some((m) => m.userId === revokeTarget.userId && m.sharedDesk)
              ? ' This is the shared desk login: the desk loses this clinic on every device, and nobody can use it until you add a new one.'
              : ''
          }${
            clinic.invoicingAccess === 'billing_staff' && revokeIsLastDesk ? ` ${LAST_DESK_WARNING}` : ''
          }`}
          confirmLabel="Revoke"
          cancelLabel="Cancel"
          destructive
          onConfirm={() => void confirmRevokeMember()}
          onCancel={() => setRevokeTarget(null)}
        />
      )}
    </>
  );

  const staffSheetEl = staffSheet !== null && (
    <StaffEditSheet
      editing={staffSheet}
      linkableMembers={linkableSupportMembers}
      onClose={() => setStaffSheet(null)}
      onSaved={({ removed }) => {
        setStaffSheet(null);
        void reloadStaff();
        if (removed && person) void navigate({ to: '/team', search: { tab: 'people' }, replace: true });
      }}
    />
  );

  // A person's page: the same data and handlers as the list, one person at a time.
  if (person) {
    if (!membersLoaded || rawTherapists === undefined || staff === null) {
      return <p className="text-sm text-[var(--muted)]">Loading…</p>;
    }
    const row = findRow(rowsAll, person.kind, person.id);
    if (!row) {
      return (
        <div className="space-y-2" data-testid="person-not-found">
          <p className="text-sm text-[var(--ink)]">We couldn&apos;t find that person.</p>
          <BackLink to="/team" search={{ tab: 'people' }} label="Staff" />
        </div>
      );
    }
    if (row.kind !== person.kind) return <Navigate {...personTarget(row)} search={{ filter: filterProp }} replace />;
    const rowTherapist = row.person?.therapist ?? null;
    const rowMember = row.person?.member ?? null;
    const lastAdmin = rowMember?.role === 'admin' && (members?.filter((x) => x.role === 'admin').length ?? 0) <= 1;
    return (
      <>
        {/* Refusals (a delete that is not allowed, a revoke that is blocked) show at the top, where the click happened. */}
        <ErrorNote message={membersError || rosterError} />
        <PersonView
          row={row}
          filter={filterProp}
          startInvite={startInvite}
          canAdmin={canAdmin}
          isLastAdmin={Boolean(lastAdmin)}
          membersLoaded={membersLoaded}
          templates={templates ?? []}
          assignments={assignments ?? []}
          editorProps={{
            clinicId: clinic.id,
            clinic,
            onSaved: () => void refetchMembers(),
            onPhotoUpload: (file) => {
              if (rowTherapist) setCropping({ therapist: rowTherapist, file });
            },
            therapistLimit,
            loginsLocked: loginsFull,
            loginsHint,
            canAddManager: entitlements.can('hr'),
            adminCount: countAdmins(members),
            usedBy: rowsAll.filter((r) => r.kind === 'staff' && r.staff?.roleKind === 'front_desk' && !r.staff.userId && r.tone !== 'off').map((r) => r.name),
            usedByStaff: rowsAll
              .filter((r) => r.kind === 'staff' && r.staff?.roleKind === 'front_desk' && !r.staff.userId && r.tone !== 'off')
              .map((r) => ({ id: r.id, name: r.name })),
            lastDeskWarning:
              clinic.invoicingAccess === 'billing_staff' &&
              Boolean(rowMember && members && isLastDeskLogin(rowMember, members, rawTherapists ?? [])),
          }}
          actions={{
            onRevoke: () => rowMember && revokeMember(rowMember.userId, rowMember.email),
            onResend: () => rowMember && void resendInvite(rowMember.userId),
            onDeactivateTherapist: () => rowTherapist && void requestToggleActive(rowTherapist),
            onDeleteTherapist: () => rowTherapist && void startDeleteTherapist(rowTherapist),
            revoking: revokeInProgress === rowMember?.userId,
            resending: resendInProgress === rowMember?.userId,
            onEditStaff: (st) => setStaffSheet(st),
            onAddDeskPerson: canManageHr ? () => setStaffSheet('new') : undefined,
            onStaffChanged: () => void reloadStaff(),
          }}
        />
        {dialogs}
        {staffSheetEl}
      </>
    );
  }

  return (
    <div className="space-y-3" data-testid="team-people">
      <div className="relative flex items-center justify-between gap-2">
        <p className="min-w-0 text-sm text-[var(--muted)]" data-testid="team-summary">
          {summaryParts.join(' · ')}
          {planLine && <span className="block text-xs" data-testid="team-plan-line">{planLine}</span>}
        </p>
        {canAdmin ? (
          <>
            <button type="button" className={`${btnPrimary} shrink-0`} aria-label="Add staff" aria-haspopup="menu" aria-expanded={addMenuOpen} onClick={() => setAddMenuOpen((o) => !o)}>
              <span className="sm:hidden">+ Add ▾</span>
              <span className="hidden sm:inline">+ Add staff ▾</span>
            </button>
            {addMenuOpen && (
              <>
                <div className="fixed inset-0 z-30" aria-hidden onClick={() => setAddMenuOpen(false)} />
                <div role="menu" aria-label="Add staff" className="absolute right-0 top-full z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-xl">
                  {(
                    [
                      { key: 'therapist', title: 'Therapist', hint: 'Treats patients · invite to log in now or later' },
                      ...(canManageHr ? [{ key: 'support', title: 'Front desk or support', hint: 'Has hours and leave · can also get a front desk login' }] : []),
                      { key: 'leader', title: 'Admin or manager', hint: 'Runs the clinic · needs a login' },
                      { key: 'desk', title: 'Shared desk login', hint: 'One sign-in for the desk, not a person' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      role="menuitem"
                      className="block w-full rounded-xl px-3 py-2.5 text-left hover:bg-[var(--paper)]"
                      onClick={() => {
                        setAddMenuOpen(false);
                        if (item.key === 'support') setStaffSheet('new');
                        else {
                          setAddKind(item.key as AddKind);
                          setShowAddModal(true);
                        }
                      }}
                    >
                      <span className="block font-display text-sm font-semibold text-[var(--ink)]">{item.title}</span>
                      <span className="block text-xs text-[var(--muted)]">{item.hint}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        ) : (
          canManageHr && (
            <button type="button" className={btnPrimary} onClick={() => setStaffSheet('new')}>
              + Add support staff
            </button>
          )
        )}
      </div>

      {/* Over the limit is said in Needs attention instead. */}
      {canAdmin && therapistsFull && !therapistsOver && <LockedInviteRow tier={entitlements.tier} />}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div ref={chipRowRef} className="-mx-4 flex flex-nowrap gap-2 overflow-x-auto px-4 pointer-coarse:-my-1 pointer-coarse:py-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden">
          {visibleFilters.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
              className={`${filterChip(filter === key)} shrink-0`}
            >
              {label}
              <span className={`ml-1.5 font-num text-caption ${key === 'unlinked' ? 'rounded-full bg-[var(--rust)] px-1.5 py-0.5 text-white' : 'opacity-75'}`}>
                {key === 'unlinked' ? unlinkedCount : `(${countFor(key)})`}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Held until the member list and the plan have both loaded, so the messages can't change a moment later. */}
      {canAdmin && members !== null && !entitlements.loading && (
        <NeedsAttention
          items={attention}
          onAction={() => setFilter('unlinked')}
          onGiveColour={(id) => void giveNewColour(id)}
          busyId={colourBusyId}
        />
      )}

      {rows.length > 0 && (
        <PeopleSections {...cardProps} />
      )}
      {leaveFor && leavePeople && (() => {
        const lp = leavePeople.find((p) => (leaveFor.kind === 'therapist' ? p.therapistId === leaveFor.id : p.staffId === leaveFor.id));
        return lp ? (
          <LeaveSheet
            open
            clinic={clinic}
            people={[lp]}
            mode="log"
            onClose={() => setLeaveFor(null)}
            onSaved={() => {
              setLeaveFor(null);
              window.dispatchEvent(new Event(LEAVE_CHANGED_EVENT));
            }}
          />
        ) : null;
      })()}
      {hoursFor_ && <ShiftSheet open therapistId={hoursFor_} onClose={() => setHoursFor_(null)} onSaved={() => setHoursFor_(null)} />}

      {rows.length === 0 && <p className="text-sm text-[var(--muted)]">No team members found for this filter.</p>}

      <ErrorNote message={membersError || rosterError} />

      {dialogs}
      {staffSheetEl}
    </div>
  );
}
