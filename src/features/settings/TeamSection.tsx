import { askConfirm } from '@/lib/notify';
import { BackLink } from '@/components/BackLink';
import { edgeFunctionErrorMessage } from '@/lib/edgeFunctionError';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate } from '@tanstack/react-router';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { atSeatCap as seatCapReached } from '@/domain/seatCap';
import { clinicStaffService, repos, therapistService } from '@/services';
import { saveSharedDesk } from '@/features/team/people/personSave';
import { colorClashes, nextUnusedColor, therapistColor } from '@/components/schedule/scheduleColors';
import { useClinic } from '@/app/clinicContext';
import { useEntitlements } from '@/app/useEntitlements';
import { CLINIC_ROLE_LABELS, type ClinicRole } from '@/app/useClinicRole';
import { upgradeMailto } from '@/lib/support';
import { PLAN_TIER_LABELS, TIER_LIMITS, loginsLabel, nextTierWithMore } from '@/domain/plans';
import { rosterAddBlocked, rosterLimitMessage, rosterOverLimit, rosterUsed } from '@/domain/roster';
import { getSupabase, publicTherapistPhotoUrl } from '@/lib/supabase';
import { resizeImageToBlob } from '@/lib/resizeImage';
import { type Therapist } from '@/domain/types';
import { memberOnboardingStatus } from '@/domain/memberOnboarding';
import { Field, inputCls, btnPrimary, ErrorNote, ConfirmDialog, filterChip, pillSmNeutral } from '@/components/ui';
import { describeSchedule } from './shiftUtils';
import { countTherapistLinkedRecords } from './therapistLinks';
import { ShiftSheet } from './ShiftSheet';
import { StaffEditSheet, type LinkableStaffMember } from './StaffEditSheet';
import { LeaveSheet } from '@/features/leave/LeaveSheet';
import { LEAVE_CHANGED_EVENT } from '@/features/leave/useTeamLeaveNav';
import { useLeavePeople } from '@/features/leave/useLeavePeople';
import { PeopleSections } from '@/features/team/people/PeopleCards';
import { PersonView } from '@/features/team/people/PersonView';
import { buildPeopleRows, findRow, parsePeopleFilter, personTarget, rowMatchesFilter, type PeopleFilter, type PersonKind, type PeopleRow } from '@/features/team/people/peopleRows';
import type { ClinicStaff } from '@/domain/clinicStaff';
import { toFriendlyMessage } from '@/lib/errors';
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


/** Two therapists showing in one color are hard to tell apart on the schedule: say so and fix it in one tap. */
function ColorClashNotice({ therapists }: { therapists: Therapist[] }) {
  // Admins only (the caller decides): fixing a clash writes the therapist row, which only an admin may change.
  const clashes = useMemo(() => colorClashes(therapists), [therapists]);
  const [busyId, setBusyId] = useState<string | null>(null);
  if (clashes.length === 0) return null;

  async function giveNewColor(target: Therapist) {
    setBusyId(target.id);
    try {
      const others = therapists.filter((t) => t.id !== target.id && t.active !== false);
      await repos.therapists.put({
        ...target,
        color: nextUnusedColor(others.map((t) => therapistColor(t.id, t.color))),
        updatedAt: new Date().toISOString(),
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div role="status" className="mb-4 space-y-2 rounded-xl border border-[var(--amber)]/40 bg-[var(--amber-light)] px-3 py-2.5 text-sm text-[var(--ink)]" data-color-clash>
      {clashes.map((clash) => {
        const [, ...rest] = clash.therapists;
        return (
          <div key={clash.color} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span aria-hidden className="h-3 w-3 shrink-0 rounded-full" style={{ background: clash.color }} />
            <span className="min-w-0 flex-1">
              {clash.therapists.map((t) => t.name).join(' and ')} share one color on the schedule.
            </span>
            {rest.map((t) => (
              <button
                key={t.id}
                type="button"
                disabled={busyId === t.id}
                className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--teal)] hover:bg-[var(--paper)] disabled:opacity-50"
                onClick={() => void giveNewColor(t)}
              >
                Give {t.name.split(/\s+/)[0]} a new color
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** What the "+ Add staff" menu can add through the login form (support staff open their own sheet). */
export type AddKind = 'therapist' | 'leader' | 'desk';
const ADD_TITLES: Record<AddKind, string> = { therapist: 'Add therapist', leader: 'Add admin or manager', desk: 'Add shared desk login' };
const ADD_BUTTONS: Record<AddKind, string> = { therapist: 'Add therapist', leader: 'Add', desk: 'Add desk login' };

export function AddTeamMemberForm({
  clinicId,
  onAdded,
  loginsLocked = false,
  loginsHint = '',
  rosterLocked = false,
  rosterHint = '',
  canAddManager = false,
  canTrack = false,
  kind,
}: {
  clinicId: string;
  onAdded: (added: { name: string; role: ClinicRole }) => void;
  /**
   * What the "+ Add staff" menu chose: a therapist (treats patients; login now or later), an admin or manager (always a
   * login, can also be tracked for hours, leave and pay), or the shared desk login (an account, not a person). Omit for
   * the general form.
   */
  kind?: AddKind;
  /** The plan's login seats are used up: only roster (no-login) therapists can still be added. */
  loginsLocked?: boolean;
  /** "Clinic includes 5 logins." style tail for the logins-used-up note. */
  loginsHint?: string;
  /** The plan's team-members-without-a-login are used up: adding one without a login is refused. */
  rosterLocked?: boolean;
  /** Plain message shown when `rosterLocked` (names the limit and the upgrade). */
  rosterHint?: string;
  /** Clinic+ HR tier allows inviting a Manager. */
  canAddManager?: boolean;
  /** HR is on, so an admin or manager can also get a support-staff record (hours, leave, pay). */
  canTrack?: boolean;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Exclude<ClinicRole, 'unknown'>>(kind === 'desk' ? 'front_desk' : kind === 'leader' ? 'admin' : 'therapist');
  const [needsLogin, setNeedsLogin] = useState(kind === 'leader' || kind === 'desk' ? true : !loginsLocked);
  const [bookable, setBookable] = useState(kind === 'leader' ? false : true);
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
    kind === 'desk' ? false : role === 'front_desk' ? false : (role === 'admin' || role === 'manager') && needsLogin ? bookable : true;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError('Name is required');
    if (needsLogin && !email.trim()) return setError('Email is required for login');
    if (!needsLogin && !effectiveBookable) return setError('Must either need a login or treat patients');
    if (!needsLogin && rosterLocked) return setError(rosterHint);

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
        {loginsLocked && (
          <p className="-mt-1 ml-6 text-xs text-[var(--muted)]">
            Your plan's logins are all in use{loginsHint ? `; ${loginsHint}` : ''}. Logins already set up keep working{rosterLocked ? '.' : ', and you can still add a therapist to the schedule without a login.'}
          </p>
        )}
        {!needsLogin && rosterLocked && (
          <p role="status" className="-mt-1 ml-6 text-xs text-[var(--amber-strong)]" data-testid="roster-locked">
            {rosterHint}
          </p>
        )}
        {(role === 'admin' || role === 'manager') && needsLogin && kind !== 'desk' && (
          <label className="flex items-start gap-2 text-sm text-[var(--ink)]">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={bookable}
              onChange={(e) => setBookable(e.target.checked)}
            />
            <span>
              Treats patients
              <span className="block text-hint text-[var(--muted)]">Appears in the schedule and can be chosen on visits.</span>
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
          disabled={busy || (!needsLogin && (!effectiveBookable || rosterLocked))}
        >
          {busy ? 'Adding…' : kind ? ADD_BUTTONS[kind] : 'Add member'}
        </button>
      </div>
      <ErrorNote message={error} />
    </form>
  );
}

/** One-login plans (Lite, Solo) cannot invite a colleague with their own login: the row below is shown instead. */
export function showLockedInvite(e: { enforcementEnabled: boolean; loading: boolean; maxMembers: number }): boolean {
  return e.enforcementEnabled && !e.loading && e.maxMembers <= 1;
}

/** A locked "Invite a colleague with their own login" row with the way to upgrade; not a disabled form. */
export function LockedInviteRow({ clinicName, tierLabel, clinicId }: { clinicName: string; tierLabel: string; clinicId: string }) {
  const href = upgradeMailto(clinicName, tierLabel, { clinicId });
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
        <span className="font-medium text-[var(--ink)]">Invite a colleague with their own login</span>
        {' · '}Available on Clinic and Clinic+
      </span>
      {href ? (
        <a href={href} className="text-xs font-medium text-[var(--teal)] underline hover:no-underline">
          Ask to upgrade
        </a>
      ) : (
        <span className="text-xs">Contact us to upgrade</span>
      )}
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
}: {
  canAdmin?: boolean;
  /** Admins and managers with HR on: the support-staff roster is read and shown as rows. */
  canManageHr?: boolean;
  /** The list filter, kept in the URL so Back from a person's page returns to it. */
  filter?: string;
  onFilterChange?: (next: PeopleFilter) => void;
  /** Set on a person's page: show that person instead of the list. */
  person?: { kind: PersonKind; id: string };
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

  const atSeatCap = members !== null && seatCapReached(entitlements, members.length);

  // Team members without a login: the plan's own limit (null = none, including while it is unknown), checked here
  // first so the server's trigger is only a backstop.
  const rosterLimit = entitlements.enforcementEnabled && !entitlements.loading ? entitlements.maxRosterTherapists : null;
  const rosterAtLimit = rosterAddBlocked(rawTherapists ?? [], rosterLimit);
  const rosterOver = rosterOverLimit(rawTherapists ?? [], rosterLimit);
  const nextForSeats = nextTierWithMore(entitlements.tier, 'seats');
  const nextForRoster = nextTierWithMore(entitlements.tier, 'rosterWithoutLogin');
  const loginsHint = nextForSeats ? `${PLAN_TIER_LABELS[nextForSeats]} includes ${loginsLabel(TIER_LIMITS[nextForSeats].seats)}` : '';
  const rosterHint =
    rosterLimit === null
      ? ''
      : `${rosterLimitMessage(rosterLimit)}${nextForRoster ? ` ${PLAN_TIER_LABELS[nextForRoster]} includes ${TIER_LIMITS[nextForRoster].rosterWithoutLogin}.` : ''}`;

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
      const now = Date.now();
      const rows = await repos.appointments.listByClinic(clinic.id);
      const upcoming = rows.filter(
        (a) =>
          a.therapistId === t.id &&
          a.status !== 'cancelled' &&
          a.status !== 'no_show' &&
          new Date(a.scheduledAt).getTime() >= now
      ).length;
      setDeactivateTarget({ therapist: t, upcoming });
    } catch (e) {
      setRosterError(toFriendlyMessage(e));
    }
  }

  async function handleToggleActive(t: Therapist) {
    setRosterError(null);
    if (t.active === false && !t.userId && rosterAddBlocked(rawTherapists ?? [], rosterLimit, t.id)) {
      setRosterError(rosterHint);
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

  async function uploadPhoto(t: Therapist, file: File) {
    setRosterError(null);
    const supabase = getSupabase();
    if (!supabase || !navigator.onLine) {
      setRosterError('Photo upload needs a connection.');
      return;
    }
    try {
      const resized = await resizeImageToBlob(file, 256);
      const path = `${clinic.id}/therapist-${t.id}-${Date.now()}.jpg`;
      const { error: uploadError } = await supabase.storage
        .from('clinic-assets')
        .upload(path, resized, { contentType: 'image/jpeg' });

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
    } catch (e) {
      setMembersError(toFriendlyMessage(e));
    } finally {
      setResendInProgress(null);
    }
  }

  const rowsAll = useMemo(() => buildPeopleRows(teamList, staff ?? [], membersLoaded), [teamList, staff, membersLoaded]);
  const countFor = (k: PeopleFilter) => rowsAll.filter((r) => rowMatchesFilter(r, k, membersLoaded)).length;
  const unlinkedCount = countFor('unlinked');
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
      const days = Object.keys(row.staff.shiftSchedule ?? {}).length;
      return days > 0 ? `${days} day${days === 1 ? '' : 's'} a week` : '—';
    }
    return '—';
  };
  const photoFor = (row: PeopleRow): string | null =>
    row.person?.therapist?.photoPath ? publicTherapistPhotoUrl(row.person.therapist.photoPath) : null;

  const [hoursFor_, setHoursFor_] = useState<string | null>(null);
  const [leaveFor, setLeaveFor] = useState<PeopleRow | null>(null);
  const leavePeople = useLeavePeople(clinic, canManageHr);
  const pendingInvites = (members ?? []).filter((m) => m.status !== 'active');
  async function resendAllInvites() {
    const ok = await askConfirm({
      title: `Resend ${pendingInvites.length} invite${pendingInvites.length === 1 ? '' : 's'}?`,
      message: 'Each person who has not signed in yet gets a fresh invite email.',
      confirmLabel: 'Resend',
    });
    if (!ok) return;
    for (const m of pendingInvites) await resendInvite(m.userId);
  }

  const sharedCount = rowsAll.filter((r) => r.section === 'shared' && r.tone !== 'off').length;
  const peopleCount = rowsAll.filter((r) => r.section !== 'shared' && r.tone !== 'off').length;
  const summaryParts = [
    `${peopleCount} ${peopleCount === 1 ? 'person' : 'people'}`,
    ...(sharedCount > 0 ? [`${sharedCount} shared login${sharedCount === 1 ? '' : 's'}`] : []),
    ...(canAdmin && pendingInvites.length > 0 ? [`${pendingInvites.length} invite${pendingInvites.length === 1 ? '' : 's'} not accepted`] : []),
  ];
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
            <div className="max-h-[80vh] overflow-y-auto p-5 sm:p-6">
              <AddTeamMemberForm
                key={atSeatCap ? 'roster-only' : 'full'}
                clinicId={clinic.id}
                loginsLocked={Boolean(atSeatCap)}
                loginsHint={loginsHint}
                rosterLocked={rosterAtLimit}
                rosterHint={rosterHint}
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
          message={`Revoke ${revokeTarget.email}'s access to this clinic?${
            members?.some((m) => m.userId === revokeTarget.userId && m.sharedDesk)
              ? ' This is the shared desk login: the desk will be signed out on every device, and nobody can use it until you add a new one.'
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
              if (rowTherapist) void uploadPhoto(rowTherapist, file);
            },
            rosterLimit,
            loginsLocked: Boolean(atSeatCap),
            loginsHint,
            canAddManager: entitlements.can('hr'),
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
      <div className="relative flex flex-wrap items-center justify-end gap-2">
        {canAdmin ? (
          <>
            <button type="button" className={btnPrimary} aria-haspopup="menu" aria-expanded={addMenuOpen} onClick={() => setAddMenuOpen((o) => !o)}>
              + Add staff ▾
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

      {canAdmin && rosterOver && rosterLimit !== null && (
        <p role="alert" className="mb-3 rounded-lg bg-[var(--amber-light)] px-3 py-2 text-sm text-[var(--amber-strong)]" data-testid="roster-over-limit">
          Your plan includes {rosterLimit} team member{rosterLimit === 1 ? '' : 's'} without a login; {rosterUsed(rawTherapists ?? [])} are active. Choose who stays active
          {nextForRoster ? `, or upgrade to ${PLAN_TIER_LABELS[nextForRoster]} (${TIER_LIMITS[nextForRoster].rosterWithoutLogin})` : ''}. Visits and existing staff keep working.
        </p>
      )}
      {canAdmin && showLockedInvite(entitlements) && (
        <LockedInviteRow clinicName={clinic.name} tierLabel={PLAN_TIER_LABELS[entitlements.tier]} clinicId={clinic.id} />
      )}
      <p className="mb-3 text-sm text-[var(--muted)]" data-testid="team-summary">
        {summaryParts.join(' · ')}
        {canAdmin && pendingInvites.length > 0 && (
          <>
            {' · '}
            <button type="button" className={pillSmNeutral} onClick={() => void resendAllInvites()}>
              Resend
            </button>
          </>
        )}
      </p>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {visibleFilters.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
              className={filterChip(filter === key)}
            >
              {label}
              <span className={`ml-1.5 font-num text-caption ${key === 'unlinked' ? 'rounded-full bg-[var(--rust)] px-1.5 py-0.5 text-white' : 'opacity-75'}`}>
                {key === 'unlinked' ? unlinkedCount : `(${countFor(key)})`}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Held until the member list and the plan have both loaded, so the message can't change a moment later. */}
      {canAdmin && unlinkedCount > 0 && members !== null && !entitlements.loading && (
        <div className="mb-3 rounded-2xl border border-[var(--amber)] bg-[var(--amber-light)] px-4 py-3 text-sm text-[var(--ink)]" data-testid="unlinked-banner">
          {atSeatCap ? (
            <>
              {unlinkedCount} therapist{unlinkedCount === 1 ? ' is' : 's are'} on the schedule without a login. Your plan&apos;s logins are all in use
              {loginsHint ? `; ${loginsHint}` : ''}, so they can&apos;t be invited yet.
            </>
          ) : (
            <>
              {unlinkedCount} therapist{unlinkedCount === 1 ? '' : 's'} not linked to a login. Open them below and add their email to invite them, so their Workspace isn’t empty.
            </>
          )}
        </div>
      )}

      {canAdmin && <ColorClashNotice therapists={rawTherapists ?? []} />}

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
