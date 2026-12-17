import { notify } from '@/lib/notify';
import { TherapistColorPicker } from '@/components/schedule/TherapistColorPicker';
import { PhoneField } from '@/components/PhoneField';
import { edgeFunctionErrorMessage } from '@/lib/edgeFunctionError';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { atSeatCap as seatCapReached } from '@/domain/seatCap';
import { clinicStaffService, repos, therapistService } from '@/services';
import { colorClashes, nextUnusedColor, therapistColor } from '@/components/schedule/scheduleColors';
import { useClinic } from '@/app/clinicContext';
import { useEntitlements } from '@/app/useEntitlements';
import { CLINIC_ROLE_LABELS, type ClinicRole } from '@/app/useClinicRole';
import { upgradeMailto } from '@/lib/support';
import { PLAN_TIER_LABELS, TIER_LIMITS, loginsLabel, nextTierWithMore } from '@/domain/plans';
import { rosterAddBlocked, rosterLimitMessage, rosterOverLimit, rosterUsed } from '@/domain/roster';
import { getSupabase, publicLogoUrl, publicTherapistPhotoUrl } from '@/lib/supabase';
import { clearTherapistSignature } from '@/services/therapistSignatureService';
import { resizeImageToBlob } from '@/lib/resizeImage';
import { formatDateDM } from '@/domain/fiscalYear';
import { toLocalDateStr } from '@/domain/schedule';
import { type Clinic, type Therapist, type ShiftTemplate, type TherapistShiftAssignment } from '@/domain/types';
import { memberOnboardingStatus, MEMBER_ONBOARDING_LABELS, type MemberOnboardingStatus } from '@/domain/memberOnboarding';
import { Field, inputCls, btnPrimary, ErrorNote, SectionCard, ConfirmDialog, InfoTip, filterChip } from '@/components/ui';
import { describeSchedule } from './shiftUtils';
import { countTherapistLinkedRecords } from './therapistLinks';
import { ShiftSheet } from './ShiftSheet';
import { SupportStaffSection, type LinkableStaffMember } from './SupportStaffSection';
import { toFriendlyMessage } from '@/lib/errors';
import { Accent, ACCENT_VARS } from './settingsShared';
import { deskLoginCount, isLastDeskLogin, LAST_DESK_WARNING } from './deskLogins';
import { isUnlinked, ONE_ROSTER_MESSAGE, onSupportRoster } from './teamLinking';
import { QuickSetupSheet } from './QuickSetupSheet';
import { clinicDepartments, DEPARTMENT_LABELS, DEPARTMENT_NAMES, type Department } from '@/domain/departments';

interface ClinicMember {
  userId: string;
  email: string;
  role: string;
  displayName: string | null;
  departments?: Department[] | null;
  status: MemberOnboardingStatus;
  invitedAt: string | null;
  lastSignInAt: string | null;
  lastActiveAt: string | null;
}

/** Same accent per role everywhere a role shows up as a colored pill or
 *  avatar in Settings → Team — admin teal, therapist moss, front_desk amber. */
const ROLE_ACCENT: Record<Exclude<ClinicRole, 'unknown'>, Accent> = {
  admin: 'teal',
  manager: 'teal',
  therapist: 'moss',
  front_desk: 'amber',
};

function RolePill({ role }: { role: Exclude<ClinicRole, 'unknown'> }) {
  const { color, light } = ACCENT_VARS[ROLE_ACCENT[role]];
  return (
    <span
      className="inline-block self-start rounded-full px-2.5 py-0.5 text-caption font-semibold"
      style={{ background: light, color }}
    >
      {CLINIC_ROLE_LABELS[role]}
    </span>
  );
}

/** Slate (invited, nothing's happened yet) → amber (clicked the invite
 *  link, hasn't chosen a password) → moss (done). Caption dates from
 *  whichever timestamp actually moved for that state — invitedAt for the
 *  first, lastSignInAt (the moment the link was clicked) for the second —
 *  so the badge always answers "since when," not just "which state." */
function OnboardingBadge({ member }: { member: ClinicMember }) {
  const accent: Accent =
    member.status === 'active' ? 'moss' : member.status === 'link_opened' ? 'amber' : 'slate';
  const { color, light } = ACCENT_VARS[accent];
  const dateSuffix =
    member.status === 'invited' && member.invitedAt
      ? ` ${formatDateDM(member.invitedAt)}`
      : member.status === 'link_opened' && member.lastSignInAt
        ? ` ${formatDateDM(member.lastSignInAt)}`
        : '';
  return (
    <span
      className="inline-block self-start rounded-full px-2.5 py-0.5 text-caption font-semibold"
      style={{ background: light, color }}
    >
      {MEMBER_ONBOARDING_LABELS[member.status]}
      {dateSuffix}
    </span>
  );
}

/** Same split-on-whitespace, first-two-initials logic already duplicated
 *  across the patient avatar spots (PatientsPage/PatientProfilePage/
 *  NoteEditorPage) — matched here rather than introducing a shared helper
 *  for a one-line computation. */
function therapistInitials(name: string): string {
  let text = name;
  if (text.includes('@')) {
    text = text.split('@')[0];
  }
  const parts = text.split(/[^a-zA-Z0-9]+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return '';
}

export interface TeamPerson {
  key: string;
  member: ClinicMember | null;
  therapist: Therapist | null;
}

export type TeamFilter = 'all' | 'admins' | 'managers' | 'therapists' | 'front_desk' | 'invited' | 'inactive' | 'unlinked';

export type TeamRoleGroupKey = 'admin' | 'manager' | 'therapist' | 'front_desk';

export interface TeamRoleGroup {
  key: TeamRoleGroupKey;
  label: string;
  people: TeamPerson[];
}

/**
 * A person is Inactive only if they have no active non-treating login (admin / manager / front_desk)
 * AND their therapist roster row is inactive. A front-desk, manager, or admin login whose historical
 * therapist row is inactive stays active in All and in their own role filter.
 */
export function isTeamPersonInactive(person: TeamPerson): boolean {
  const hasNonTreatingLogin = Boolean(
    person.member && (person.member.role === 'front_desk' || person.member.role === 'admin' || person.member.role === 'manager')
  );
  if (hasNonTreatingLogin) return false;
  return person.therapist?.active === false;
}

/** Role bucket for filters and All-view grouping: each person belongs to exactly one group. */
export function teamPersonRoleGroup(person: TeamPerson): TeamRoleGroupKey {
  if (person.member?.role === 'admin') return 'admin';
  if (person.member?.role === 'manager') return 'manager';
  if (person.member?.role === 'front_desk') return 'front_desk';
  return 'therapist';
}

export function filterTeamList(
  teamList: TeamPerson[],
  filter: TeamFilter,
  membersLoaded: boolean
): TeamPerson[] {
  if (filter === 'inactive') return teamList.filter(isTeamPersonInactive);
  const active = teamList.filter((p) => !isTeamPersonInactive(p));
  if (filter === 'admins') return active.filter((p) => teamPersonRoleGroup(p) === 'admin');
  if (filter === 'managers') return active.filter((p) => teamPersonRoleGroup(p) === 'manager');
  if (filter === 'therapists') return active.filter((p) => teamPersonRoleGroup(p) === 'therapist');
  if (filter === 'front_desk') return active.filter((p) => teamPersonRoleGroup(p) === 'front_desk');
  if (filter === 'invited') return active.filter((p) => Boolean(p.member && p.member.status !== 'active'));
  if (filter === 'unlinked') return active.filter((p) => isUnlinked(p, membersLoaded));
  return active;
}

const ROLE_GROUP_ORDER: { key: TeamRoleGroupKey; label: string }[] = [
  { key: 'admin', label: 'Admins' },
  { key: 'manager', label: 'Managers' },
  { key: 'therapist', label: 'Therapists' },
  { key: 'front_desk', label: 'Front desk' },
];

export function groupTeamByRole(people: TeamPerson[]): TeamRoleGroup[] {
  const byGroup = new Map<TeamRoleGroupKey, TeamPerson[]>([
    ['admin', []],
    ['manager', []],
    ['therapist', []],
    ['front_desk', []],
  ]);
  for (const p of people) {
    byGroup.get(teamPersonRoleGroup(p))!.push(p);
  }
  const byName = (a: TeamPerson, b: TeamPerson) => {
    const nameA = (a.member?.displayName || a.therapist?.name || a.member?.email || '').toLowerCase();
    const nameB = (b.member?.displayName || b.therapist?.name || b.member?.email || '').toLowerCase();
    return nameA.localeCompare(nameB);
  };
  return ROLE_GROUP_ORDER
    .map(({ key, label }) => ({ key, label, people: [...byGroup.get(key)!].sort(byName) }))
    .filter((g) => g.people.length > 0);
}

export function buildTeamList(members: ClinicMember[] | null, therapists: Therapist[] | null): TeamPerson[] {
  const map = new Map<string, TeamPerson>();

  if (members) {
    for (const m of members) {
      map.set(m.userId, { key: m.userId, member: m, therapist: null });
    }
  }

  if (therapists) {
    for (const t of therapists) {
      if (t.userId && map.has(t.userId)) {
        map.get(t.userId)!.therapist = t;
      } else {
        const key = t.userId ? t.userId : `t-${t.id}`;
        if (!map.has(key)) {
          map.set(key, { key, member: null, therapist: t });
        } else {
          map.get(key)!.therapist = t;
        }
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const nameA = (a.member?.displayName || a.therapist?.name || a.member?.email || '').toLowerCase();
    const nameB = (b.member?.displayName || b.therapist?.name || b.member?.email || '').toLowerCase();
    return nameA.localeCompare(nameB);
  });
}

export type TeamMemberCardProps = {
  /** False until the member list has loaded: a therapist with a login must not read as unlinked in the meantime. */
  membersLoaded: boolean;
  person: TeamPerson;
  clinicId: string;
  isLastAdmin: boolean;
  revoking: boolean;
  resending: boolean;
  onRevoke: () => void;
  onResend: () => void;
  onSaved: () => void;
  onDelete: () => void;
  onPhotoUpload: (file: File) => void;
  onDeactivate: () => void;
  assignments: TherapistShiftAssignment[];
  templates: ShiftTemplate[];
  clinic: Clinic;
  /** Team members with no login the plan includes; null = no limit. Switching one back on is refused past it. */
  rosterLimit?: number | null;
  /** Every login the plan includes is in use: a team member without a login can't be given one (an invite would be refused). */
  loginsLocked?: boolean;
  /** "Clinic includes 5 logins": which plan has room, shown with the locked email box. */
  loginsHint?: string;
  /** Clinic+ HR tier allows assigning the Manager role. */
  canAddManager?: boolean;
  /** This member is the only desk login and the clinic is on billing-staff mode: warns before changing their role. */
  lastDeskWarning?: boolean;
  /** Admins only: edit the person, resend or revoke an invite, deactivate, delete. A manager sees the card and edits hours. */
  canAdmin?: boolean;
};

export function TeamMemberCard({
  person,
  membersLoaded,
  clinicId,
  isLastAdmin,
  revoking,
  resending,
  onRevoke,
  onResend,
  onSaved,
  onDelete,
  onPhotoUpload,
  onDeactivate,
  assignments,
  templates,
  clinic,
  rosterLimit = null,
  loginsLocked = false,
  loginsHint = '',
  canAddManager = false,
  lastDeskWarning = false,
  canAdmin = true,
}: TeamMemberCardProps) {
  const { member, therapist } = person;
  const isUnlinkedTherapist = isUnlinked(person, membersLoaded);
  const displayName = member?.displayName || therapist?.name || member?.email || 'Unknown';
  const role = member ? ((member.role as Exclude<ClinicRole, 'unknown'>) ?? 'therapist') : 'therapist';
  const { color, light } = ACCENT_VARS[ROLE_ACCENT[role] ?? 'slate'];

  const scheduleDesc = therapist
    ? describeSchedule(therapist, assignments, templates, clinic)
    : null;

  const [editing, setEditing] = useState(false);
  const [showHoursFlow, setShowHoursFlow] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [linkedCount, setLinkedCount] = useState<number | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setEditing(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [editing]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen || !isUnlinkedTherapist || !therapist || typeof indexedDB === 'undefined') return;
    let cancelled = false;
    void countTherapistLinkedRecords(repos, clinicId, therapist.id)
      .then((n) => {
        if (!cancelled) setLinkedCount(n);
      })
      .catch(() => {
        if (!cancelled) setLinkedCount(null);
      });
    return () => {
      cancelled = true;
    };
  }, [menuOpen, isUnlinkedTherapist, therapist, clinicId]);

  const clinicDepts = clinicDepartments(clinic);
  const showDepartments = clinicDepts.length > 1;
  const initialDepts = (member?.departments ?? therapist?.careLocations ?? []) as Department[];
  const [deptDraft, setDeptDraft] = useState<Department[]>(initialDepts);
  const [nameDraft, setNameDraft] = useState(displayName);
  // The role the admin picked in the form, null until they pick one. Until then the form follows the real role, so a
  // form opened before the member list arrives can never save a guess over someone's actual role.
  const [rolePicked, setRolePicked] = useState<ClinicRole | null>(null);
  const roleDraft = rolePicked ?? role;
  // A linked therapist's role is unknown until the member list loads (or if it fails): the Role box waits for it.
  const roleKnown = Boolean(member) || isUnlinkedTherapist;
  const [emailDraft, setEmailDraft] = useState('');
  const [regDraft, setRegDraft] = useState(therapist?.registrationNo ?? '');
  const [qualDraft, setQualDraft] = useState(therapist?.qualification ?? '');
  const [desigDraft, setDesigDraft] = useState(therapist?.designation ?? '');
  const [clearingSig, setClearingSig] = useState(false);
  const [phoneDraft, setPhoneDraft] = useState(therapist?.phone ?? '');
  const [joinedDateDraft, setJoinedDateDraft] = useState(therapist?.joinedDate ?? '');
  const [colorDraft, setColorDraft] = useState(therapist?.color ?? '');
  // Colors other therapists already use, so the picker can mark them.
  const clinicRoster = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const colorsTakenByOthers = useMemo(
    () =>
      Object.fromEntries(
        (clinicRoster ?? [])
          .filter((t) => t.id !== therapist?.id && t.active !== false)
          .map((t) => [therapistColor(t.id, t.color).toLowerCase(), t.name])
      ),
    [clinicRoster, therapist?.id]
  );
  const [publicBookableDraft, setPublicBookableDraft] = useState(therapist ? therapist.publicBookable !== false : true);
  const [bookableDraft, setBookableDraft] = useState(
    therapist ? therapist.active !== false : role !== 'front_desk' && role !== 'manager'
  );
  // Admins and Managers choose whether they also treat patients; therapists always treat, front desk never does.
  const treatsDraft =
    roleDraft === 'front_desk'
      ? false
      : roleDraft === 'admin' || roleDraft === 'manager'
        ? bookableDraft
        : role === 'therapist' && therapist
          ? therapist.active !== false
          : true;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (isLastAdmin && roleDraft !== 'admin') {
      setError('This clinic must keep at least one admin — make someone else admin first.');
      return;
    }
    setSaving(true);
    setError(null);
    const resolvedDept =
      deptDraft.length === 0 || deptDraft.length === clinicDepts.length ? null : deptDraft;
    // The plan can fill up while this form is open: a box that now shows locked must not still send what was typed.
    const inviteEmail = loginsLocked ? '' : emailDraft.trim();
    try {
      // One roster row per person: a login on the support-staff roster does not also join the therapist roster. The
      // therapist row is written through the sync queue, so this is checked here, before anything is saved.
      if (member && treatsDraft && (!therapist || therapist.active === false)) {
        let staff: Awaited<ReturnType<typeof clinicStaffService.list>> = [];
        try {
          staff = await clinicStaffService.list(clinicId);
        } catch {
          // No support roster to read (HR off on this plan, or no access): nothing to clash with.
        }
        if (onSupportRoster(staff, member.userId)) {
          setError(ONE_ROSTER_MESSAGE);
          return;
        }
      }
      if (isUnlinkedTherapist && inviteEmail) {
        const supabase = getSupabase();
        if (!supabase) throw new Error('No Supabase connection');
        const { data: result, error: invokeError } = await supabase.functions.invoke(
          'invite-therapist',
          {
            body: {
              action: 'invite',
              clinicId,
              email: inviteEmail,
              name: nameDraft.trim(),
              role: roleDraft,
              redirectOrigin: window.location.origin,
            },
          }
        );
        if (invokeError) throw new Error(await edgeFunctionErrorMessage(invokeError));
        const payload = result as { error?: string; success?: boolean } | null;
        if (payload?.error) throw new Error(payload.error);
      } else if (member) {
        const supabase = getSupabase();
        if (!supabase) throw new Error('No Supabase connection');
        const { error: updateError } = await supabase
          .from('clinic_members')
          .update({
            display_name: nameDraft.trim() || null,
            ...(showDepartments ? { departments: resolvedDept } : {}),
            // Only touch role when the admin actually changed it; a stale
            // draft must never silently demote/promote a member.
            ...(rolePicked !== null && rolePicked !== role ? { role: rolePicked } : {}),
          })
          .eq('clinic_id', clinicId)
          .eq('user_id', member.userId);
        if (updateError) throw updateError;
      }

      const isNowFrontDesk = roleDraft === 'front_desk';
      const shouldBeBookable = treatsDraft;

      if (therapist) {
        // Switching a team member without a login back on needs room in the plan. Refuse here, in plain words, so a
        // write the server would reject never gets stuck in the sync queue. (Adding an email invites them to a login of
        // their own, so they stop counting as a team member without one and this check does not apply.)
        if (therapist.active === false && !therapist.userId && !inviteEmail && shouldBeBookable && rosterAddBlocked(clinicRoster ?? [], rosterLimit, therapist.id)) {
          setError(rosterLimitMessage(rosterLimit!));
          return;
        }
        await repos.therapists.put({
          ...therapist,
          name: nameDraft.trim() || therapist.name,
          active: shouldBeBookable,
          registrationNo: isNowFrontDesk ? null : regDraft.trim() || null,
          qualification: isNowFrontDesk ? null : qualDraft.trim() || null,
          designation: isNowFrontDesk ? null : desigDraft.trim() || null,
          phone: phoneDraft.trim() || null,
          ...(joinedDateDraft.trim() !== (therapist.joinedDate ?? '')
            ? { joinedDate: joinedDateDraft.trim() || null }
            : {}),
          color: colorDraft.trim() || null,
          publicBookable: shouldBeBookable ? publicBookableDraft : false,
          ...(showDepartments ? { careLocations: resolvedDept } : {}),
          updatedAt: new Date().toISOString(),
        });
      } else if (shouldBeBookable && member) {
        const existing = await repos.therapists.list(clinicId, true);
        const others = existing.filter((t) => t.active !== false);
        await repos.therapists.put({
          id: crypto.randomUUID(),
          clinicId,
          name: nameDraft.trim() || displayName || 'Therapist',
          active: true,
          userId: member.userId,
          publicBookable: publicBookableDraft,
          color: colorDraft.trim() || nextUnusedColor(others.map((t) => therapistColor(t.id, t.color))),
          registrationNo: regDraft.trim() || null,
          qualification: qualDraft.trim() || null,
          designation: desigDraft.trim() || null,
          phone: phoneDraft.trim() || null,
          ...(joinedDateDraft.trim() ? { joinedDate: joinedDateDraft.trim() } : {}),
          ...(showDepartments ? { careLocations: resolvedDept } : {}),
          updatedAt: new Date().toISOString(),
        });
      }

      setEditing(false);
      onSaved();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setSaving(false);
    }
  }

  const renderPhoto = (sizeClass: string) => (
    <label
      className={`block shrink-0 overflow-hidden rounded-full border border-[var(--border)] bg-[var(--paper)] ${canAdmin ? 'cursor-pointer' : ''} ${sizeClass}`}
      title={canAdmin ? (therapist ? "Change photo" : "No photo available") : undefined}
      onClick={(e) => { if (!therapist || !canAdmin) e.preventDefault(); }}
    >
      {therapist?.photoPath ? (
        <img
          src={publicTherapistPhotoUrl(therapist.photoPath) ?? ''}
          alt=""
          className="h-full w-full object-cover"
        />
      ) : (
        <span
          className="flex h-full w-full items-center justify-center font-display text-sm font-semibold text-white"
          style={{ background: color, boxShadow: `0 0 0 3px ${light}` }}
        >
          {therapistInitials(displayName)}
        </span>
      )}
      {therapist && canAdmin && (
        <input
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onPhotoUpload(file);
            e.target.value = '';
          }}
        />
      )}
    </label>
  );



  const personInactive = isTeamPersonInactive(person);
  const pendingInvite = Boolean(!personInactive && member && member.status !== 'active');
  const isBookable = !!therapist && role !== 'front_desk' && therapist.active !== false;
  const showClinicalRoster = Boolean(
    therapist && role !== 'front_desk' && !((role === 'admin' || role === 'manager') && therapist.active === false)
  );
  const isActiveToday = Boolean(
    member?.lastActiveAt && toLocalDateStr(new Date(member.lastActiveAt)) === toLocalDateStr(new Date())
  );
  const hasMenuActions = canAdmin && (showClinicalRoster || Boolean(member) || isUnlinkedTherapist);

  return (
    <div className={`flex h-full flex-col gap-3 rounded-2xl border ${personInactive ? 'border-dashed border-[var(--border)] bg-[var(--paper)] opacity-80' : 'border-[var(--border)] bg-[var(--surface)] shadow-sm'} p-4 transition-all`}>
      {/* Header section */}
      <div className="flex items-start gap-3">
        <div className="shrink-0">{renderPhoto('h-10 w-10')}</div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="truncate text-base font-semibold text-[var(--ink)] tracking-tight">{displayName}</h3>

            <div className="flex flex-wrap items-center gap-1.5">
              {member && <RolePill role={role} />}
              {member && member.status !== 'active' && <OnboardingBadge member={member} />}
              {isBookable && (
                <span className="inline-block rounded-full bg-[var(--sky-light)] px-2.5 py-0.5 text-caption font-semibold text-[var(--sky)]">
                  Treats patients
                </span>
              )}
              {showClinicalRoster && therapist && therapist.publicBookable === false && (
                <span className="inline-block rounded-full bg-[var(--paper)] px-2.5 py-0.5 text-caption font-semibold text-[var(--muted)]" title="Not offered on the public online-booking page">
                  Not on online booking
                </span>
              )}
              {isUnlinkedTherapist && (
                <span className="inline-block rounded-full bg-[var(--amber-light)] px-2.5 py-0.5 text-caption font-semibold text-[var(--amber-strong)]">
                  No login
                </span>
              )}
            </div>
          </div>

          <div className="flex items-start gap-1.5 mt-1.5 text-xs text-[var(--muted)]">
            <div
              className={`mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full ${
                personInactive
                  ? 'bg-[var(--muted)]'
                  : pendingInvite
                    ? 'bg-[var(--amber-strong)]'
                    : 'bg-[var(--moss-strong)]'
              }`}
            />
            <span className="leading-tight">
              {personInactive
                ? 'Inactive roster'
                : pendingInvite
                  ? member!.status === 'link_opened'
                    ? 'Setting up login'
                    : 'Invite pending'
                  : isActiveToday
                    ? 'Active today'
                    : 'Active'}
              {member?.lastSignInAt && ` · Last seen ${new Date(member.lastSignInAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`}
            </span>
          </div>
        </div>
      </div>

      <div className="space-y-2.5 text-xs text-[var(--ink)] mt-2">
        {member && (
          <div className="flex items-center gap-2.5">
            <svg className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
            <span className="truncate">{member.email}</span>
          </div>
        )}

        {showClinicalRoster && therapist && (
          <>
            <div className="flex items-center gap-2.5">
              <svg className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
              </svg>
              <span className="truncate">
                {therapist.registrationNo ? `Reg. ${therapist.registrationNo}` : 'No registration no.'}
              </span>
            </div>

            {scheduleDesc && (
              <div className="flex items-center gap-2.5" title={scheduleDesc.headline}>
                <svg className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span className="truncate">{scheduleDesc.summary}</span>
              </div>
            )}
          </>
        )}
      </div>

      <div className="flex-1" />

      {isLastAdmin && (
        <p className="text-hint text-[var(--muted)]">Last admin — can't be revoked or demoted.</p>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-3 mt-1 border-t border-[var(--border)]">
        {canAdmin && (
        <button
          type="button"
          className="text-xs font-medium text-[var(--teal)] hover:underline"
          onClick={(e) => {
            e.stopPropagation();
            setNameDraft(displayName);
            setRolePicked(null);
            setRegDraft(therapist?.registrationNo ?? '');
            setQualDraft(therapist?.qualification ?? '');
            setDesigDraft(therapist?.designation ?? '');
            setPhoneDraft(therapist?.phone ?? '');
            setJoinedDateDraft(therapist?.joinedDate ?? '');
            setError(null);
            setColorDraft(therapist?.color ?? '');
            setBookableDraft(therapist ? therapist.active !== false : role !== 'front_desk');
            setPublicBookableDraft(therapist ? therapist.publicBookable !== false : true);
            setDeptDraft((member?.departments ?? therapist?.careLocations ?? []) as Department[]);
            setEditing(true);
          }}
        >
          Edit
        </button>
        )}

        {showClinicalRoster && therapist && (
          <button
            type="button"
            className="text-xs font-medium text-[var(--teal)] hover:underline"
            onClick={(e) => {
              e.stopPropagation();
              setShowHoursFlow(true);
            }}
          >
            Edit hours
          </button>
        )}

        {canAdmin && member && member.status !== 'active' && (
          <button
            type="button"
            disabled={resending}
            className="text-xs font-medium text-[var(--teal)] hover:underline"
            onClick={(e) => { e.stopPropagation(); onResend(); }}
          >
            {resending ? 'Sending…' : 'Resend invite'}
          </button>
        )}

        {hasMenuActions && (
          <div ref={menuRef} className="relative ml-auto">
            <button
              type="button"
              aria-label={`More actions for ${displayName}`}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-sm font-semibold text-[var(--muted)] hover:border-[var(--border)] hover:bg-[var(--paper)] hover:text-[var(--ink)]"
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen((o) => !o);
              }}
            >
              ⋯
            </button>
            {menuOpen && (
              <div
                role="menu"
                aria-label={`Actions for ${displayName}`}
                className="absolute right-0 bottom-full z-30 mb-1.5 min-w-[200px] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] py-1 shadow-lg"
                onClick={(e) => e.stopPropagation()}
              >
                {showClinicalRoster && therapist && (
                  <button
                    type="button"
                    role="menuitem"
                    className={`flex min-h-11 w-full items-center px-3.5 text-left text-xs font-medium hover:bg-[var(--paper)] ${therapist.active !== false ? 'text-[var(--rust)]' : 'text-[var(--teal)]'}`}
                    onClick={() => {
                      setMenuOpen(false);
                      onDeactivate();
                    }}
                  >
                    {therapist.active !== false ? 'Deactivate' : 'Reactivate'}
                  </button>
                )}

                {member && (
                  <button
                    type="button"
                    role="menuitem"
                    className={`flex min-h-11 w-full items-center px-3.5 text-left text-xs font-medium hover:bg-[var(--paper)] ${isLastAdmin ? 'text-[var(--muted)] opacity-70' : 'text-[var(--rust)]'}`}
                    disabled={revoking}
                    onClick={() => {
                      setMenuOpen(false);
                      if (isLastAdmin) {
                        notify.error('This clinic must keep at least one admin — make someone else admin first to unlock this button.');
                        return;
                      }
                      onRevoke();
                    }}
                  >
                    {revoking ? 'Revoking…' : 'Revoke access'}
                  </button>
                )}

                {isUnlinkedTherapist && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={linkedCount !== null && linkedCount > 0}
                    className="flex min-h-11 w-full flex-col justify-center px-3.5 py-2 text-left text-xs font-medium text-[var(--rust)] hover:bg-[var(--paper)] disabled:cursor-not-allowed disabled:text-[var(--muted)] disabled:hover:bg-transparent"
                    onClick={() => {
                      setMenuOpen(false);
                      onDelete();
                    }}
                  >
                    <span>Delete record</span>
                    {linkedCount !== null && linkedCount > 0 && (
                      <span className="mt-0.5 text-[11px] font-normal text-[var(--muted)]">
                        {linkedCount} linked record{linkedCount === 1 ? '' : 's'} — deactivate instead
                      </span>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal Portal */}
      {editing && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--ink)]/40 p-4 backdrop-blur-sm"
          onClick={() => !saving && setEditing(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Edit team member"
            className="dialog-panel relative flex w-full max-w-[500px] flex-col rounded-2xl bg-[var(--surface)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Scrolling body; the Save/Cancel footer below stays pinned so a
                  short phone screen can always reach it. */}
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5 sm:flex-row sm:gap-6 sm:p-6">
              {/* Left Column: Avatar & Quick Info — a compact row on phones */}
              <div className="flex items-center gap-3 sm:w-1/3 sm:flex-col sm:gap-2 sm:border-r sm:border-[var(--border)] sm:pr-4 sm:text-center">
                {renderPhoto('h-14 w-14 shrink-0 sm:mb-2 sm:h-24 sm:w-24')}
                <div className="min-w-0 sm:w-full">
                  <div className="break-words font-semibold leading-tight text-[var(--ink)] sm:px-2">
                    {nameDraft || 'New Member'}
                  </div>
                  <div className="text-xs text-[var(--muted)]">
                    {!roleKnown ? null : roleDraft !== 'unknown' ? CLINIC_ROLE_LABELS[roleDraft] : 'Therapist'}
                  </div>
                </div>
              </div>

              {/* Right Column: Form Fields */}
              <div className="flex-1 flex flex-col gap-4">
                <Field label={
                  <>
                    Name
                    <InfoTip text="This clinic-wide name is printed on invoices and shown on schedules. The therapist's personal profile name is separate and only visible to them." />
                  </>
                }>
                  <input
                    className={inputCls}
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    autoFocus
                  />
                </Field>

                {roleKnown && (
                  <Field label="Role">
                    <select
                      className={inputCls}
                      value={roleDraft}
                      onChange={(e) => setRolePicked(e.target.value as Exclude<ClinicRole, 'unknown'>)}
                    >
                      <option value="therapist">Therapist</option>
                      <option value="front_desk">Front desk</option>
                      {(canAddManager || role === 'manager') && <option value="manager">Manager</option>}
                      <option value="admin">Admin</option>
                    </select>
                    {lastDeskWarning && rolePicked !== null && rolePicked !== role && roleDraft !== 'front_desk' && (
                      <p role="status" className="mt-1 text-hint text-[var(--amber-strong)]">
                        {LAST_DESK_WARNING}
                      </p>
                    )}
                  </Field>
                )}

                {isUnlinkedTherapist && (
                  <Field label="Email for login">
                    <input
                      type="email"
                      aria-label="Email for login"
                      className={inputCls}
                      placeholder={loginsLocked ? 'No logins left on your plan' : 'Optional'}
                      value={loginsLocked ? '' : emailDraft}
                      disabled={loginsLocked}
                      onChange={(e) => setEmailDraft(e.target.value)}
                    />
                    {loginsLocked && (
                      <p className="mt-1 text-hint text-[var(--muted)]">
                        Your plan&apos;s logins are all in use{loginsHint ? `; ${loginsHint}` : ''}. They stay on the schedule without a login.
                      </p>
                    )}
                  </Field>
                )}

                {showDepartments && (
                  // A group, not a Field: a Field wraps its children in one <label>, which would put each tick's own label
                  // inside another label (invalid, and every box would be named by the whole group).
                  <div role="group" aria-labelledby="member-departments-label">
                    <span id="member-departments-label" className="mb-1 block text-label font-medium text-[var(--muted)]">
                      {therapist ? 'Works in' : 'Places'}
                    </span>
                    <div className="flex flex-wrap gap-4 pt-1">
                      {clinicDepts.map((d) => (
                        <label key={d} className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={deptDraft.includes(d)}
                            onChange={(e) => {
                              setDeptDraft((prev) =>
                                e.target.checked ? [...prev, d] : prev.filter((x) => x !== d)
                              );
                            }}
                            className="h-4 w-4 rounded accent-[var(--teal)] cursor-pointer"
                          />
                          <span title={DEPARTMENT_NAMES[d]}>{DEPARTMENT_LABELS[d]}</span>
                        </label>
                      ))}
                    </div>
                    <p className="mt-1 text-hint text-[var(--muted)]">
                      {deptDraft.length === 0 || deptDraft.length === clinicDepts.length
                        ? 'All departments (leave unticked or tick all)'
                        : `Only ${deptDraft.map((d) => DEPARTMENT_LABELS[d]).join(', ')}`}
                    </p>
                  </div>
                )}

                {(roleDraft === 'admin' || roleDraft === 'manager') && (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--paper)]/60 p-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <div className="pr-2">
                        <label htmlFor="member-bookable-toggle" className="text-xs font-semibold text-[var(--ink)] cursor-pointer">
                          Treats patients
                        </label>
                        <p className="text-hint text-[var(--muted)] leading-tight">
                          Appears in the schedule and can be chosen on visits.
                        </p>
                      </div>
                      <input
                        id="member-bookable-toggle"
                        type="checkbox"
                        checked={bookableDraft}
                        onChange={(e) => setBookableDraft(e.target.checked)}
                        className="h-4 w-4 rounded accent-[var(--teal)] cursor-pointer"
                      />
                    </div>
                  </div>
                )}

                {treatsDraft && (
                  <>
                    <Field label="Registration no.">
                      <input
                        className={inputCls}
                        placeholder="Printed on notes and invoices"
                        value={regDraft}
                        onChange={(e) => setRegDraft(e.target.value)}
                      />
                    </Field>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Field label="Qualification">
                        <input
                          className={inputCls}
                          placeholder="e.g. MPT (Ortho)"
                          value={qualDraft}
                          onChange={(e) => setQualDraft(e.target.value)}
                        />
                      </Field>
                      <Field label="Designation">
                        <input
                          className={inputCls}
                          placeholder="e.g. Senior Physiotherapist"
                          value={desigDraft}
                          onChange={(e) => setDesigDraft(e.target.value)}
                        />
                      </Field>
                    </div>
                    {therapist && (
                      <div className="rounded-xl border border-[var(--border)] bg-[var(--paper)]/60 p-3 space-y-2">
                        <span className="block text-xs font-semibold text-[var(--ink)]">Signature</span>
                        {therapist.signaturePath ? (
                          <div className="flex flex-wrap items-center gap-3">
                            {publicLogoUrl(therapist.signaturePath) ? (
                              <img
                                src={publicLogoUrl(therapist.signaturePath) ?? ''}
                                alt={`${therapist.name} signature`}
                                className="h-12 w-32 rounded border border-[var(--border)] bg-[var(--surface)] object-contain p-1"
                              />
                            ) : (
                              <span className="text-xs text-[var(--muted)]">Signature on file</span>
                            )}
                            <button
                              type="button"
                              disabled={clearingSig}
                              className="text-xs font-medium text-[var(--rust)] hover:underline disabled:opacity-50"
                              onClick={() => {
                                setClearingSig(true);
                                setError(null);
                                void clearTherapistSignature(therapist)
                                  .then(() => onSaved())
                                  .catch((e) => setError(e instanceof Error ? e.message : toFriendlyMessage(e)))
                                  .finally(() => setClearingSig(false));
                              }}
                            >
                              {clearingSig ? 'Removing…' : 'Remove signature'}
                            </button>
                          </div>
                        ) : (
                          <p className="text-hint text-[var(--muted)]">
                            No signature on file. Therapists upload their own signature under My account.
                          </p>
                        )}
                      </div>
                    )}
                    <Field label="Phone" htmlFor="therapist-edit-phone">
                      <PhoneField id="therapist-edit-phone" placeholder="WhatsApp number" value={phoneDraft} onChange={setPhoneDraft} />
                    </Field>
                    <Field label="Joining date (optional)" htmlFor="therapist-edit-joined">
                      <input
                        id="therapist-edit-joined"
                        type="date"
                        className={inputCls}
                        value={joinedDateDraft}
                        onChange={(e) => setJoinedDateDraft(e.target.value)}
                      />
                    </Field>
                    <div>
                      <span className="mb-1 block text-xs font-medium text-[var(--muted)]">Schedule color</span>
                      <TherapistColorPicker
                        value={colorDraft || therapistColor(therapist?.id ?? 'new', therapist?.color)}
                        onChange={setColorDraft}
                        takenBy={colorsTakenByOthers}
                        name={nameDraft || displayName}
                      />
                      <button
                        type="button"
                        className="mt-1 min-h-11 text-xs text-[var(--muted)] hover:text-[var(--ink)]"
                        onClick={() => setColorDraft('')}
                      >
                        Reset to default
                      </button>
                    </div>

                    <div className="rounded-xl border border-[var(--border)] bg-[var(--paper)]/60 p-3 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <div className="pr-2">
                          <label htmlFor="public-bookable-toggle" className="text-xs font-semibold text-[var(--ink)] cursor-pointer">
                            Show in online booking
                          </label>
                          <p className="text-hint text-[var(--muted)] leading-tight">
                            Lets patients pick this therapist on your public booking page.
                          </p>
                        </div>
                        <input
                          id="public-bookable-toggle"
                          type="checkbox"
                          checked={publicBookableDraft}
                          onChange={(e) => setPublicBookableDraft(e.target.checked)}
                          className="h-4 w-4 rounded accent-[var(--teal)] cursor-pointer"
                        />
                      </div>
                      {!publicBookableDraft && (
                        <p className="text-hint text-[var(--muted)]">
                          Hidden from patients only. They stay on your team, in the schedule, and in shift planning — front desk can still book them.
                        </p>
                      )}
                    </div>
                  </>
                )}

                <ErrorNote message={error} />
              </div>
            </div>

            <div className="flex shrink-0 justify-end gap-3 border-t border-[var(--border)] px-5 py-3 sm:px-6 sm:py-4">
              <button
                type="button"
                className="px-2 text-sm font-medium text-[var(--muted)] hover:text-[var(--ink)]"
                disabled={saving}
                onClick={() => setEditing(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="rounded-lg bg-[var(--teal)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--teal-strong)] disabled:opacity-50"
                disabled={saving}
                onClick={() => void save()}
              >
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {showHoursFlow && therapist && roleDraft !== 'front_desk' && (
        <ShiftSheet
          open={showHoursFlow}
          therapistId={therapist.id}
          onClose={() => setShowHoursFlow(false)}
          onSaved={() => onSaved()}
        />
      )}

    </div>
  );
}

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

export function AddTeamMemberForm({
  clinicId,
  onAdded,
  loginsLocked = false,
  loginsHint = '',
  rosterLocked = false,
  rosterHint = '',
  canAddManager = false,
}: {
  clinicId: string;
  onAdded: (added: { name: string; role: ClinicRole }) => void;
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
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Exclude<ClinicRole, 'unknown'>>('therapist');
  const [needsLogin, setNeedsLogin] = useState(!loginsLocked);
  const [bookable, setBookable] = useState(true);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Auto-toggle bookable based on role
  useEffect(() => {
    if (role === 'therapist') {
      setBookable(true);
    } else {
      setBookable(false);
    }
  }, [role]);

  // Admins and Managers choose whether they also treat patients; therapists always treat; someone added without a login treats.
  const effectiveBookable =
    role === 'front_desk' ? false : (role === 'admin' || role === 'manager') && needsLogin ? bookable : true;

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
      setRole('therapist');
      setNeedsLogin(!loginsLocked);
      onAdded({ name: addedName, role });
    } catch (err) {
      setError(toFriendlyMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
      <h4 className="font-semibold text-sm text-[var(--ink)]">Add team member</h4>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Name">
          <input
            className={inputCls}
            placeholder="Jane Doe"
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
        {needsLogin && (
          <Field label="Role">
            <select
              className={inputCls}
              value={role}
              onChange={(e) => setRole(e.target.value as Exclude<ClinicRole, 'unknown'>)}
            >
              <option value="therapist">Therapist</option>
              <option value="front_desk">Front desk</option>
              {canAddManager && <option value="manager">Manager</option>}
              <option value="admin">Admin</option>
            </select>
          </Field>
        )}
      </div>

      <div className="flex flex-col gap-2 mt-1 border-t border-[var(--border)] pt-3">
        <label className="flex items-center gap-2 text-sm text-[var(--ink)]">
          <input
            type="checkbox"
            checked={needsLogin}
            disabled={loginsLocked}
            onChange={(e) => setNeedsLogin(e.target.checked)}
          />
          Needs login (can sign in to Theranet)
        </label>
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
        {(role === 'admin' || role === 'manager') && needsLogin && (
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
      </div>

      <div className="mt-2 flex items-center gap-3">
        <button
          type="submit"
          className={btnPrimary}
          disabled={busy || (!needsLogin && (!effectiveBookable || rosterLocked))}
        >
          {busy ? 'Adding…' : 'Add member'}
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
export function Therapists({ canAdmin = true }: { canAdmin?: boolean } = {}) {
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
  const [deactivateTarget, setDeactivateTarget] = useState<{ therapist: Therapist; upcoming: number } | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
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
  const [filter, setFilter] = useState<TeamFilter>('all');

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
        }[]
      ).map((m) => ({
        userId: m.user_id,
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

  const filteredTeam = useMemo(
    () => filterTeamList(teamList, filter, membersLoaded),
    [teamList, filter, membersLoaded]
  );

  const filterCounts = useMemo(
    () => ({
      all: filterTeamList(teamList, 'all', membersLoaded).length,
      admins: filterTeamList(teamList, 'admins', membersLoaded).length,
      managers: filterTeamList(teamList, 'managers', membersLoaded).length,
      therapists: filterTeamList(teamList, 'therapists', membersLoaded).length,
      front_desk: filterTeamList(teamList, 'front_desk', membersLoaded).length,
      invited: filterTeamList(teamList, 'invited', membersLoaded).length,
      inactive: filterTeamList(teamList, 'inactive', membersLoaded).length,
      unlinked: filterTeamList(teamList, 'unlinked', membersLoaded).length,
    }),
    [teamList, membersLoaded]
  );

  const unlinkedCount = filterCounts.unlinked;
  const groupedAll = useMemo(
    () => (filter === 'all' ? groupTeamByRole(filteredTeam) : null),
    [filter, filteredTeam]
  );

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
        setRosterError(
          `${t.name} has ${linked} linked record(s) (visits, notes, or invoices), so they can't be permanently deleted — deactivate instead.`
        );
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

  const renderCard = (p: TeamPerson) => {
    const isLastAdmin =
      p.member?.role === 'admin' &&
      (members?.filter((x) => x.role === 'admin').length ?? 0) <= 1;
    const therapistAssignments = (assignments ?? []).filter(
      (a) => a.therapistId === p.therapist?.id
    );

    return (
      <TeamMemberCard
        key={p.key}
        person={p}
        membersLoaded={membersLoaded}
        clinicId={clinic.id}
        isLastAdmin={isLastAdmin}
        revoking={revokeInProgress === p.member?.userId}
        resending={resendInProgress === p.member?.userId}
        onRevoke={() => {
          if (p.member) revokeMember(p.member.userId, p.member.email);
        }}
        onResend={() => {
          if (p.member) void resendInvite(p.member.userId);
        }}
        onSaved={() => void refetchMembers()}
        loginsLocked={Boolean(atSeatCap)}
        loginsHint={loginsHint}
        canAdmin={canAdmin}
        onDelete={() => {
          if (p.therapist) void startDeleteTherapist(p.therapist);
        }}
        onPhotoUpload={(file) => {
          if (p.therapist) void uploadPhoto(p.therapist, file);
        }}
        onDeactivate={() => {
          if (p.therapist) void requestToggleActive(p.therapist);
        }}
        assignments={therapistAssignments}
        rosterLimit={rosterLimit}
        templates={templates ?? []}
        clinic={clinic}
        canAddManager={entitlements.can('hr')}
        lastDeskWarning={
          clinic.invoicingAccess === 'billing_staff' &&
          Boolean(p.member && members && isLastDeskLogin(p.member, members, rawTherapists ?? []))
        }
      />
    );
  };

  const visibleFilters: { key: TeamFilter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'admins', label: 'Admins' },
    ...(filterCounts.managers > 0 ? [{ key: 'managers' as const, label: 'Managers' }] : []),
    { key: 'therapists', label: 'Therapists' },
    { key: 'front_desk', label: 'Front desk' },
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
        (m) => (m.role === 'front_desk' || m.role === 'manager' || m.role === 'admin') && !activeTherapistUserIds.has(m.userId)
      )
      .map((m) => ({
        userId: m.userId,
        label: m.displayName || m.email,
        role: CLINIC_ROLE_LABELS[m.role as Exclude<ClinicRole, 'unknown'>] ?? m.role,
      }));
  }, [members, rawTherapists]);

  return (
    <>
    <SectionCard
      id="settings-card-team-therapists"
      title="Team members"
      action={
        canAdmin ? (
          <button
            type="button"
            className={btnPrimary}
            onClick={() => setShowAddModal(true)}
          >
            + Add member
          </button>
        ) : undefined
      }
    >
      {canAdmin && rosterOver && rosterLimit !== null && (
        <p role="alert" className="mb-4 rounded-lg bg-[var(--amber-light)] px-3 py-2 text-sm text-[var(--amber-strong)]" data-testid="roster-over-limit">
          Your plan includes {rosterLimit} team member{rosterLimit === 1 ? '' : 's'} without a login; {rosterUsed(rawTherapists ?? [])} are active. Choose who stays active
          {nextForRoster ? `, or upgrade to ${PLAN_TIER_LABELS[nextForRoster]} (${TIER_LIMITS[nextForRoster].rosterWithoutLogin})` : ''}. Visits and existing staff keep working.
        </p>
      )}
      {canAdmin && showLockedInvite(entitlements) && (
        <LockedInviteRow clinicName={clinic.name} tierLabel={PLAN_TIER_LABELS[entitlements.tier]} clinicId={clinic.id} />
      )}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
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
                {key === 'unlinked' ? filterCounts[key] : `(${filterCounts[key]})`}
              </span>
            </button>
          ))}
        </div>
        <p className="text-xs text-[var(--muted)]">
          {filteredTeam.length} member{filteredTeam.length === 1 ? '' : 's'}
        </p>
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

      {groupedAll ? (
        <div className="space-y-6 mb-4">
          {groupedAll.map((group) => (
            <div key={group.key}>
              <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                {group.label} <span className="font-num font-normal">({group.people.length})</span>
              </h3>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 items-start">
                {group.people.map(renderCard)}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 mb-4 items-start">
          {filteredTeam.map(renderCard)}
        </div>
      )}

      {filteredTeam.length === 0 && (
        <p className="mb-4 text-sm text-[var(--muted)]">No team members found for this filter.</p>
      )}

      <ErrorNote message={membersError || rosterError} />

      {showAddModal && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--ink)]/40 p-4 backdrop-blur-sm"
          onClick={() => setShowAddModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Add team member"
            className="dialog-panel relative flex w-full max-w-[520px] flex-col rounded-2xl bg-[var(--surface)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5 sm:px-6">
              <h2 className="font-display text-base font-semibold text-[var(--ink)]">Add team member</h2>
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
            clinic.invoicingAccess === 'billing_staff' && revokeIsLastDesk ? ` ${LAST_DESK_WARNING}` : ''
          }`}
          confirmLabel="Revoke"
          cancelLabel="Cancel"
          destructive
          onConfirm={() => void confirmRevokeMember()}
          onCancel={() => setRevokeTarget(null)}
        />
      )}
    </SectionCard>
    <SupportStaffSection linkableMembers={linkableSupportMembers} />
    </>
  );
}
