import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { BackLink } from '@/components/BackLink';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { useSession } from '@/app/useSession';
import { useLiveQuery } from 'dexie-react-hooks';
import { clinicStaffService, repos } from '@/services';
import type { ClinicStaff } from '@/domain/clinicStaff';
import { therapistColor } from '@/components/schedule/scheduleColors';
import { clinicToday, clinicCountryCode, clinicTimezone } from '@/domain/clinicRegion';
import { LEAVE_STATUS_LABELS, leaveRangeLabel, leaveTypeShortLabel, type LeaveRequest } from '@/domain/leave';
import type { Clinic, ShiftTemplate, TherapistShiftAssignment } from '@/domain/types';
import { ErrorNote, btnSecondary, linkChip, pillSmNeutral, pillSmPrimary } from '@/components/ui';
import { publicTherapistPhotoUrl } from '@/lib/supabase';
import { toFriendlyMessage } from '@/lib/errors';
import { leaveService } from '@/services/leaveService';
import { deskService, type OpenSession } from '@/services/deskService';
import { telHref } from '@/features/hep/programRows';
import { alsoAwayNames, bookedOnLeave } from '@/features/leave/leaveImpact';
import { shortWarning } from '@/features/team/approvals/LeaveApprovals';
import { notify } from '@/lib/notify';
import { LeaveSheet } from '@/features/leave/LeaveSheet';
import { LEAVE_CHANGED_EVENT } from '@/features/leave/useTeamLeaveNav';
import { useLeaveLookup } from '@/features/leave/useLeaveLookup';
import { useLeavePeople } from '@/features/leave/useLeavePeople';
import { ShiftSheet } from '@/features/settings/ShiftSheet';
import { StaffShiftsCard } from '@/features/settings/StaffShiftsCard';
import { describeSchedule } from '@/features/settings/shiftUtils';
import { RolePill, therapistInitials } from '@/features/settings/teamBits';
import { PersonLink } from './PersonLink';
import type { PeopleRow } from './peopleRows';
import { weekPreview } from './weekPreview';
import { todayLine } from './todayLine';
import { currentRole, treatsAfterSave } from './personSave';
import { ClockInOut, ClockingInCard, DeskPinCard, TrackAttendanceCard, useDeskPinOnly } from './DeskAttendance';
import { CompOffCard } from './CompOffCard';
import { AccessCard, CalendarCard, Card, ProfileCard, StaffProfileCard, type AccessExtras, type CardEnv } from './PersonCards';

/** The things the page can do to a person; each is the same handler the People list used. */
export interface PersonActions {
  onRevoke: () => void;
  onResend: () => void;
  onDeactivateTherapist: () => void;
  onDeleteTherapist: () => void;
  revoking: boolean;
  resending: boolean;
  /** Opens the staff add/edit window (owned by the list so "+ Add support staff" shares it): link a login, remove. */
  onEditStaff: (staff: ClinicStaff) => void;
  /** Opens the add-support-staff window (the shared desk's "+ Add desk person"). Omit when the viewer cannot add staff. */
  onAddDeskPerson?: () => void;
  onStaffChanged: () => void;
}

/** What the in-place cards need from the list: plan limits, hints, and how to tell the list to read again. */
export interface PersonPageEnv {
  clinicId: string;
  clinic: Clinic;
  onSaved: () => void;
  onPhotoUpload: (file: File) => void;
  loginsLocked?: boolean;
  loginsHint?: string;
  canAddManager?: boolean;
  /** Admins the clinic has now, for the note when making another. */
  adminCount?: number;
  lastDeskWarning?: boolean;
  /** Active therapists the plan includes; null = no limit. */
  therapistLimit?: number | null;
  /** Names of the front desk people who use the shared desk login (shown on that login's page). */
  usedBy?: string[];
  /** The same people with their staff ids, so their names open their pages. */
  usedByStaff?: { id: string; name: string }[];
}

const DOT = { ok: 'bg-[var(--moss-strong)]', wait: 'bg-[var(--amber-strong)]', off: 'bg-[var(--muted)]', away: 'bg-[var(--amber-strong)]' } as const;
const TONE_TEXT = { ok: 'text-[var(--moss-strong)]', wait: 'text-[var(--amber-strong)]', off: 'text-[var(--muted)]', away: 'text-[var(--amber-strong)]' } as const;

/** One figure in the stat strip: the number small enough to sit beside its label, never a card of its own. */
function Stat({ value, label, tone }: { value: ReactNode; label: string; tone?: string }) {
  return (
    <div className="min-w-0 flex-1 px-4 py-3">
      <div className={`font-display text-xl font-semibold leading-tight ${tone ?? 'text-[var(--ink)]'}`}>{value}</div>
      <div className="mt-0.5 text-xs text-[var(--muted)]">{label}</div>
    </div>
  );
}

function hoursLabel(minutes: number): string {
  return `${Math.round((minutes / 60) * 10) / 10} h`;
}

function localDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * One person's page: who they are today, what needs deciding, their week and leave, and (admins) their access, each card
 * edited in place. Sections depend on the kind of person: a therapist, a support-staff member, or a login with neither
 * roster row. Saves go through `personSave` (the old edit pop-up's rules, split by card).
 */
export function PersonView({
  row,
  filter,
  startInvite,
  canAdmin,
  isLastAdmin,
  membersLoaded,
  editorProps,
  actions,
  templates,
  assignments,
}: {
  row: PeopleRow;
  filter?: string;
  startInvite?: boolean;
  canAdmin: boolean;
  isLastAdmin: boolean;
  membersLoaded: boolean;
  editorProps: PersonPageEnv;
  actions: PersonActions;
  templates: ShiftTemplate[];
  assignments: TherapistShiftAssignment[];
}) {
  const clinic = useClinic();
  const { canManageHr, canViewTeamPay, hrOn } = usePermissions();
  const { session } = useSession();
  const therapist = row.kind === 'therapist' ? row.person?.therapist ?? null : null;
  const staff = row.staff;
  const member = row.person?.member ?? null;
  const person = row.person;
  const leavePeople = useLeavePeople(clinic, canManageHr);
  const leaveLookup = useLeaveLookup(clinic.id);
  const [hoursOpen, setHoursOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [leave, setLeave] = useState<LeaveRequest[] | null>(null);
  /** Everyone's leave, to say who else is away before this person's request is approved. */
  const [allLeave, setAllLeave] = useState<LeaveRequest[]>([]);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [openNow, setOpenNow] = useState<OpenSession[] | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const india = clinicCountryCode(clinic) === '+91';
  const today = clinicToday(clinic);
  const leaveKey = therapist ? `t:${therapist.id}` : staff ? `s:${staff.id}` : null;
  const leavePerson = leavePeople?.find((p) => p.key === leaveKey) ?? null;
  const isOwnStaffRow = Boolean(staff?.userId && staff.userId === session?.user?.id);
  const isOwnLogin = Boolean(member?.userId && member.userId === session?.user?.id);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const showClockedIn = row.section === 'shared' && hrOn && canManageHr;
  useEffect(() => {
    if (!showClockedIn) return;
    let live = true;
    deskService
      .openSessions(clinic.id)
      .then((s) => live && (setOpenNow(s), setOpenError(null)))
      .catch((e) => live && setOpenError(toFriendlyMessage(e)));
    return () => {
      live = false;
    };
  }, [showClockedIn, clinic.id, row.key]);

  const showLeave = canManageHr && Boolean(leaveKey);
  async function loadLeave() {
    if (!showLeave) return;
    try {
      const all = await leaveService.list(clinic.id);
      setAllLeave(all);
      setLeave(all.filter((r) => (therapist ? r.therapistId === therapist.id : r.staffId === staff?.id)));
      setLeaveError(null);
    } catch (e) {
      setLeaveError(toFriendlyMessage(e));
    }
  }
  useEffect(() => {
    void loadLeave();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when the person or the Leave tab changes
  }, [showLeave, therapist?.id, staff?.id]);
  useEffect(() => {
    const onChange = () => void loadLeave();
    window.addEventListener(LEAVE_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(LEAVE_CHANGED_EVENT, onChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showLeave, therapist?.id, staff?.id]);

  const week = useMemo(
    () =>
      leavePerson && therapist
        ? weekPreview({ today, workingOn: leavePerson.workingOn, closedOn: leavePerson.closedOn, leaveOn: (date) => leaveLookup(therapist.id, date) })
        : [],
    [leavePerson, therapist, today, leaveLookup]
  );
  // The hours most open days share; shown once in the card title row, so those days need no repeat.
  const usualHours = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of week) if (!d.leave && d.hours !== 'Closed' && d.hours !== 'Off') counts.set(d.hours, (counts.get(d.hours) ?? 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    return top && top[1] >= 3 ? top[0] : null;
  }, [week]);
  const weekMinutes = useMemo(() => {
    if (!leavePerson) return 0;
    const start = new Date(`${today}T00:00:00`);
    let total = 0;
    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const date = localDateStr(d);
      if (leavePerson.closedOn(date)) continue;
      total += leavePerson.workingOn(date).reduce((sum, iv) => sum + (iv.end - iv.start), 0);
    }
    return total;
  }, [leavePerson, today]);

  const todayText = todayLine({
    row,
    workingOn: leavePerson ? leavePerson.workingOn(today) : null,
    closed: leavePerson ? leavePerson.closedOn(today) : false,
    leave: therapist ? leaveLookup(therapist.id, today) : [],
    lastSeenAt: member?.lastSignInAt ?? null,
  });

  const schedule = therapist ? describeSchedule(therapist, assignments.filter((a) => a.therapistId === therapist.id), templates, clinic) : null;
  const photoUrl = therapist?.photoPath ? publicTherapistPhotoUrl(therapist.photoPath) : null;
  const role = member ? (member.role as Parameters<typeof RolePill>[0]['role']) : null;
  const treats = Boolean(therapist) && person ? treatsAfterSave(currentRole(person), person, therapist?.active !== false) : false;
  const colour = therapist ? therapistColor(therapist.id, therapist.color) : null;
  const ring = colour ? { boxShadow: `0 0 0 3px var(--surface), 0 0 0 5px ${colour}` } : undefined;
  const email = member?.email ?? null;
  const phone = therapist?.phone ?? staff?.phone ?? null;
  const tel = telHref(phone, clinicCountryCode(clinic));

  const year = today.slice(0, 4);
  const approvedThisYear = (leave ?? []).filter((r) => r.status === 'approved' && r.startDate.slice(0, 4) === year);
  // Taken = days that have come. Leave approved for later shows as "next away" until then.
  const takenDays = (r: LeaveRequest) => r.dayList.reduce((sum, d) => sum + (d.date <= today && d.date.slice(0, 4) === year ? (d.part === 'full' ? 1 : 0.5) : 0), 0);
  const leaveDaysThisYear = approvedThisYear.reduce((sum, r) => sum + takenDays(r), 0);
  const byType = new Map<LeaveRequest['leaveType'], number>();
  for (const r of approvedThisYear) if (takenDays(r) > 0) byType.set(r.leaveType, (byType.get(r.leaveType) ?? 0) + takenDays(r));
  const upcoming = (leave ?? []).filter((r) => r.status === 'approved' && r.endDate >= today).sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
  const pending = (leave ?? []).filter((r) => r.status === 'pending');
  // The same three facts Approvals shows before leave is approved: cover, who else is away, what is booked.
  const hasPending = pending.length > 0;
  const appointments = useLiveQuery(() => (hasPending ? repos.appointments.listByClinic(clinic.id) : []), [clinic.id, hasPending]);
  const nameOfLeave = (r: LeaveRequest) => leavePeople?.find((p) => p.key === (r.therapistId ? `t:${r.therapistId}` : `s:${r.staffId}`))?.label ?? r.personName ?? 'Someone';
  const bookedFor = (r: LeaveRequest) => (appointments ? bookedOnLeave(r, appointments, clinicTimezone(clinic), leavePerson?.workingOn).length : 0);
  const recent = (leave ?? []).slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 4);

  const staffCanBeToggled = Boolean(staff) && (canAdmin || canManageHr) && !isOwnStaffRow;
  async function toggleStaffActive() {
    if (!staff) return;
    setPageError(null);
    try {
      await clinicStaffService.save(clinic.id, {
        id: staff.id,
        name: staff.name,
        roleKind: staff.roleKind,
        phone: staff.phone,
        joinedDate: staff.joinedDate,
        userId: staff.userId,
        active: !staff.active,
      });
      actions.onStaffChanged();
    } catch (e) {
      setPageError(toFriendlyMessage(e));
    }
  }
  async function decide(r: LeaveRequest, approve: boolean) {
    setDeciding(r.id);
    setPageError(null);
    const toMove = approve ? bookedFor(r) : 0;
    try {
      await leaveService.decide(r.id, approve, undefined, r.updatedAt);
      if (toMove > 0) notify.info(`Leave approved. ${toMove} ${toMove === 1 ? 'appointment' : 'appointments'} to move: open the Leave tab and tap this leave.`);
      window.dispatchEvent(new Event(LEAVE_CHANGED_EVENT));
      await loadLeave();
    } catch (e) {
      setPageError(toFriendlyMessage(e));
    } finally {
      setDeciding(null);
    }
  }

  const hasAdminMenu = canAdmin && ((member && member.status !== 'active') || (!member && Boolean(therapist)));
  const env: CardEnv | null = person
    ? { clinic, ctx: { clinic, membersLoaded, isLastAdmin, loginsLocked: Boolean(editorProps.loginsLocked), therapistLimit: editorProps.therapistLimit ?? null }, onSaved: editorProps.onSaved }
    : null;
  const extras: AccessExtras = {
    loginsHint: editorProps.loginsHint ?? '',
    canAddManager: Boolean(editorProps.canAddManager),
    adminCount: editorProps.adminCount ?? 0,
    lastDeskWarning: Boolean(editorProps.lastDeskWarning),
  };
  // A person without a login of their own (the shared desk login is not a person).
  const deskPerson = row.section !== 'shared' && (therapist ? !member : Boolean(staff) && !staff?.userId);
  const deskKind: 'therapist' | 'staff' = therapist ? 'therapist' : 'staff';
  const deskId = therapist?.id ?? staff?.id ?? '';
  const deskWho = therapist ? { therapistId: therapist.id } : { staffId: staff?.id };
  const loginPerson = row.section !== 'shared' && (therapist ? Boolean(member) : Boolean(staff?.userId));
  const clockOk = Boolean(deskId) && hrOn && !isOwnStaffRow && !isOwnLogin;
  const showClock = (deskPerson || loginPerson) && clockOk && canManageHr;
  const showClockingIn = loginPerson && clockOk && canAdmin;
  // The admin's Track attendance switch: anyone on the roster (also the admin's own page), not the shared login.
  const showTrack = row.section !== 'shared' && Boolean(deskId) && hrOn && canAdmin;
  // A login person set to "PIN at the desk only" also needs a desk PIN, so both cards share this one read.
  // Comp-off balance: HR managers, and the person themselves.
  const showCompOff = row.section !== 'shared' && Boolean(deskId) && hrOn && (canManageHr || isOwnLogin || isOwnStaffRow);
  const pinOnlyState = useDeskPinOnly(clinic, deskWho, deskKind, deskId, showClockingIn);
  const showPin = (deskPerson || (loginPerson && pinOnlyState.pinOnly === true)) && Boolean(deskId) && hrOn && canAdmin && !isOwnStaffRow;
  const showAccess = Boolean(env && person) && canAdmin && (Boolean(member) || Boolean(therapist));
  // Only real waiting items belong in Needs attention; a missing optional field is shown in Profile, not as an alarm.
  const showAttention = pending.length > 0;
  const accountFooter = (
    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3">
      <span className="min-w-[10rem] flex-1 text-xs text-[var(--muted)]">
        {isOwnLogin ? 'You cannot revoke your own login here. Visits, notes and invoices are always kept.' : 'Visits, notes and invoices are always kept.'}
      </span>
      {therapist && (role === 'therapist' || !member) && (
        <button type="button" className={btnSecondary} onClick={actions.onDeactivateTherapist}>
          {therapist.active !== false ? 'Stop treating patients' : 'Start treating patients'}
        </button>
      )}
      {member && !isOwnLogin && (
        <button type="button" disabled={actions.revoking} className={`${btnSecondary} text-[var(--rust)]`} onClick={actions.onRevoke}>
          {actions.revoking ? 'Revoking…' : 'Revoke login'}
        </button>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-[1120px] space-y-4">
      <BackLink to="/team" search={{ tab: 'people', filter: filter || undefined }} label="Staff" />

      {/* Header */}
      <section aria-label="Person" className="flex flex-wrap items-center gap-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-sm sm:p-6">
        <div className="relative shrink-0">
          {photoUrl ? (
            <img src={photoUrl} alt="" className="h-20 w-20 rounded-full border border-[var(--border)] object-cover" style={ring} />
          ) : (
            <span aria-hidden className="flex h-20 w-20 items-center justify-center rounded-full bg-[var(--teal-light)] font-display text-2xl font-semibold text-[var(--teal-strong)]" style={ring}>
              {therapistInitials(row.name)}
            </span>
          )}
          {canAdmin && therapist && (
            <>
              <button
                type="button"
                aria-label="Change photo"
                className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--paper)]"
                onClick={() => photoInput.current?.click()}
              >
                <svg aria-hidden className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
              </button>
              <input
                ref={photoInput}
                type="file"
                accept="image/*"
                className="hidden"
                aria-label="Photo file"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) editorProps.onPhotoUpload(file);
                  e.target.value = '';
                }}
              />
            </>
          )}
        </div>
        <div className="min-w-[14rem] flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="mr-1 font-display text-2xl font-semibold text-[var(--ink)]">{row.name}</h1>
            {row.section === 'shared' ? (
              <span className="inline-block rounded-full bg-[var(--teal-light)] px-2.5 py-0.5 text-caption font-semibold text-[var(--teal)]">Shared desk login</span>
            ) : role ? <span className="inline-flex"><RolePill role={role} /></span> : <span className="inline-block rounded-full bg-[var(--paper)] px-2.5 py-0.5 text-caption font-semibold text-[var(--muted)]">{row.roleLabel}</span>}
            {treats && (role === 'admin' || role === 'manager') && (
              <span className="inline-block rounded-full bg-[var(--sky-light)] px-2.5 py-0.5 text-caption font-semibold text-[var(--sky)]">Treats patients</span>
            )}
          </div>
          <p className={`flex items-center gap-2 text-sm font-medium ${TONE_TEXT[todayText.tone]}`}>
            <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${DOT[todayText.tone]}`} />
            {todayText.text}
          </p>
          <div className="flex flex-wrap gap-2">
            {email && (
              <a href={`mailto:${email}`} className="inline-flex min-h-9 items-center rounded-full border border-[var(--border)] px-3 text-sm text-[var(--ink)] hover:bg-[var(--paper)]">
                {email}
              </a>
            )}
            {phone && (
              <a href={tel ?? undefined} className="inline-flex min-h-9 items-center rounded-full border border-[var(--border)] px-3 text-sm text-[var(--ink)] hover:bg-[var(--paper)]">
                {phone}
              </a>
            )}
            {!email && !phone && <span className="text-sm text-[var(--muted)]">No email or phone on file</span>}
          </div>
          {showClock && <ClockInOut key={deskId} clinic={clinic} who={deskWho} kind={deskKind} id={deskId} leavePerson={leavePerson} hasLogin={loginPerson} />}
          {isLastAdmin && <p className="text-xs text-[var(--muted)]">Last admin: can&apos;t be revoked or demoted.</p>}
        </div>
        <div className="flex items-center gap-2 self-start">
          {staff && staffCanBeToggled && (
            <button type="button" className={btnSecondary} onClick={() => void toggleStaffActive()}>
              {staff.active ? 'Deactivate' : 'Reactivate'}
            </button>
          )}
          {hasAdminMenu && (
            <div ref={menuRef} className="relative">
              <button
                type="button"
                aria-label={`More actions for ${row.name}`}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] text-sm font-semibold text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]"
                onClick={() => setMenuOpen((o) => !o)}
              >
                ⋯
              </button>
              {menuOpen && (
                <div role="menu" aria-label={`Actions for ${row.name}`} className="absolute right-0 top-full z-30 mt-1.5 min-w-[200px] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] py-1 shadow-lg">
                  {member && member.status !== 'active' && (
                    <button type="button" role="menuitem" disabled={actions.resending} className="flex min-h-11 w-full items-center px-3.5 text-left text-xs font-medium text-[var(--teal)] hover:bg-[var(--paper)]" onClick={() => { setMenuOpen(false); actions.onResend(); }}>
                      {actions.resending ? 'Sending…' : 'Resend invite'}
                    </button>
                  )}
                  {!member && therapist && (
                    <button type="button" role="menuitem" className="flex min-h-11 w-full items-center px-3.5 text-left text-xs font-medium text-[var(--rust)] hover:bg-[var(--paper)]" onClick={() => { setMenuOpen(false); actions.onDeleteTherapist(); }}>
                      Delete record
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </section>
      <ErrorNote message={pageError} />

      {/* Needs attention: only when something is waiting */}
      {showAttention && (
        <section aria-label="Needs attention" className="rounded-2xl border border-[var(--amber)]/40 bg-[var(--amber-light)]/50 px-5 py-3">
          <h2 className="mb-1 font-display text-sm font-semibold text-[var(--ink)]">Needs attention</h2>
          <ul className="divide-y divide-[var(--border)]">
            {pending.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span>
                  Leave request · {leaveRangeLabel(r.startDate, r.endDate)} · {leaveTypeShortLabel(r.leaveType, india)}
                  {r.reason ? <span className="text-[var(--muted)]"> · “{r.reason}”</span> : null}
                  <LeaveClash
                    short={shortWarning(r, allLeave, leavePeople ?? [], clinic.minTherapistsIn ?? null)}
                    away={alsoAwayNames(r, allLeave, nameOfLeave)}
                    booked={bookedFor(r)}
                  />
                </span>
                <span className="flex gap-2">
                  <button type="button" className={pillSmNeutral} disabled={deciding === r.id} onClick={() => void decide(r, false)}>
                    Decline
                  </button>
                  <button type="button" className={pillSmPrimary} disabled={deciding === r.id} onClick={() => void decide(r, true)}>
                    Approve
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Stat strip */}
      {(therapist || staff) && leavePerson && (
        <div className="flex divide-x divide-[var(--border)] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
          <Stat value={hoursLabel(weekMinutes)} label="on the schedule this week" />
          {showLeave && <Stat value={`${leaveDaysThisYear} ${leaveDaysThisYear === 1 ? 'day' : 'days'}`} label="leave taken this year" />}
          {showLeave && (
            <Stat
              value={upcoming ? leaveRangeLabel(upcoming.startDate, upcoming.endDate) : '—'}
              label={upcoming ? 'next away' : 'no leave planned'}
              tone={upcoming ? 'text-[var(--amber-strong)]' : 'text-[var(--muted)]'}
            />
          )}
        </div>
      )}

      {/* This week */}
      {therapist && (
        <Card
          title="This week"
          note={schedule ? `Usual hours: ${schedule.summary}` : undefined}
          action={
            <button type="button" className={`${pillSmNeutral} shrink-0`} onClick={() => setHoursOpen(true)}>
              Edit hours
            </button>
          }
        >
          {therapist.active === false ? (
            <p className="text-xs text-[var(--muted)]">Not on the schedule while inactive.</p>
          ) : week.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">Loading…</p>
          ) : (
            <ul className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              {week.map((d, i) => {
                // A day that matches the usual hours is just its date; only a day that differs says why.
                const detail = d.leave ?? (d.hours === usualHours ? null : d.hours);
                return (
                  <li
                    key={d.date}
                    className={`flex min-h-10 items-center justify-between gap-1.5 rounded-xl px-2.5 py-1.5 text-xs sm:justify-start sm:gap-2 sm:px-3 sm:text-sm ${i === 0 ? 'bg-[var(--teal-light)] outline outline-2 outline-[var(--teal)]' : d.leave ? 'bg-[var(--amber-light)]' : d.hours === 'Closed' ? 'bg-[var(--paper)]' : 'border border-[var(--border)] bg-[var(--paper)]/40'}`}
                  >
                    <span className="truncate font-semibold text-[var(--ink)]">{d.label}</span>
                    {detail && <span className={`shrink-0 font-medium ${d.leave ? 'text-[var(--amber-strong)]' : 'text-[var(--muted)]'}`}>{detail}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      <div className="grid gap-4 desktop:grid-cols-2 desktop:items-start">
        <div className="min-w-0 space-y-4">
          {row.section === 'shared' && person && env && showAccess ? (
            <div className="divide-y divide-[var(--border)] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-sm">
              <ProfileCard flat person={person} env={env} canEdit={canAdmin} today={today} />
              <AccessCard flat person={person} env={env} extras={extras} isLastAdmin={isLastAdmin} footer={accountFooter} />
            </div>
          ) : (
            person && env && <ProfileCard person={person} env={env} canEdit={canAdmin} today={today} />
          )}
          {staff && !therapist && (
            <StaffProfileCard
              staff={staff}
              clinicId={clinic.id}
              canEdit={(canAdmin || canManageHr) && !isOwnStaffRow}
              today={today}
              onSaved={actions.onStaffChanged}
              moreAction={
                canAdmin ? (
                  <button type="button" className={linkChip} onClick={() => actions.onEditStaff(staff)}>
                    Link a login or remove from the roster…
                  </button>
                ) : undefined
              }
            />
          )}
          {showClockingIn && <ClockingInCard key={deskId} state={pinOnlyState} />}
          {showTrack && <TrackAttendanceCard key={`track-${deskId}`} clinic={clinic} who={deskWho} kind={deskKind} id={deskId} />}
          {showCompOff && <CompOffCard key={`comp-${deskId}`} clinic={clinic} kind={deskKind} id={deskId} canChange={canManageHr && (canAdmin || (!isOwnLogin && !isOwnStaffRow))} />}
          {showPin && <DeskPinCard key={deskId} clinic={clinic} who={deskWho} kind={deskKind} id={deskId} name={row.name} />}
          {row.section !== 'shared' && showAccess && person && env && <AccessCard startInvite={startInvite} person={person} env={env} extras={extras} isLastAdmin={isLastAdmin} footer={accountFooter} />}
        </div>

        <div className="min-w-0 space-y-4">
          {row.section === 'shared' && (
            <Card
              title={showClockedIn ? 'Clocked in now' : 'Used by'}
              action={
                actions.onAddDeskPerson ? (
                  <button type="button" className={pillSmNeutral} onClick={actions.onAddDeskPerson}>
                    + Add desk person
                  </button>
                ) : undefined
              }
            >
              {showClockedIn ? (
                <>
                  <ErrorNote message={openError} />
                  {openNow === null ? (
                    !openError && <p className="text-xs text-[var(--muted)]">Loading…</p>
                  ) : openNow.length === 0 ? (
                    <p className="text-sm text-[var(--ink)]">Nobody is clocked in</p>
                  ) : (
                    <ul className="divide-y divide-[var(--border)]">
                      {openNow.map((s) => (
                        <li key={s.sessionId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                          <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--teal-light)] text-xs font-semibold text-[var(--teal)]">
                            {therapistInitials(s.name)}
                          </span>
                          <span className="text-sm font-semibold text-[var(--ink)]">
                            <PersonLink therapistId={s.kind === 'therapist' ? s.personId : null} staffId={s.kind === 'staff' ? s.personId : null}>{s.name}</PersonLink>
                          </span>
                          {s.atDesk && <span className="rounded-full bg-[var(--teal-light)] px-2 py-0.5 text-xs font-medium text-[var(--teal)]">At the desk</span>}
                          <span className="text-xs text-[var(--muted)]">
                            {new Date(s.startedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: clinicTimezone(clinic) })}
                            {s.clockedByName ? ` · by ${s.clockedByName}` : ''}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              ) : editorProps.usedByStaff && editorProps.usedByStaff.length > 0 ? (
                <ul className="divide-y divide-[var(--border)]">
                  {editorProps.usedByStaff.map((p) => (
                    <li key={p.id} className="flex items-center gap-3 py-2">
                      <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--teal-light)] text-xs font-semibold text-[var(--teal)]">
                        {therapistInitials(p.name)}
                      </span>
                      <span className="text-sm font-semibold text-[var(--ink)]">
                        <PersonLink staffId={p.id}>{p.name}</PersonLink>
                      </span>
                      <span className="text-xs text-[var(--muted)]">Front desk</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-[var(--ink)]">Nobody is listed yet.</p>
              )}
              <p className="mt-3 rounded-xl bg-[var(--paper)] px-3 py-2.5 text-xs leading-relaxed text-[var(--muted)]">
                This sign-in is the front desk itself, not a person. Each person at the desk has their own record under Staff, with their own hours, leave and pay.
              </p>
            </Card>
          )}
          {staff && !therapist && canManageHr && <StaffShiftsCard templates={templates} clinic={clinic} staffId={staff.id} />}

          {showLeave && (
            <Card
              title="Leave"
              action={
                leavePerson ? (
                  <button type="button" className={pillSmNeutral} onClick={() => setLogOpen(true)}>
                    Record leave
                  </button>
                ) : undefined
              }
            >
              <ErrorNote message={leaveError} />
              {leave === null && !leaveError ? (
                <p className="text-xs text-[var(--muted)]">Loading…</p>
              ) : (
                <>
                  <p className="text-sm text-[var(--ink)]">{upcoming ? `Next away: ${leaveRangeLabel(upcoming.startDate, upcoming.endDate)}` : 'No leave coming up.'}</p>
                  {byType.size > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {[...byType.entries()].map(([type, days]) => (
                        <span key={type} className="rounded-full bg-[var(--paper)] px-2.5 py-0.5 text-xs font-medium text-[var(--ink)]">
                          {leaveTypeShortLabel(type, india)} {days}
                        </span>
                      ))}
                    </div>
                  )}
                  {recent.length > 0 && (
                    <ul className="mt-2 divide-y divide-[var(--border)]">
                      {recent.map((r) => (
                        <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-3 py-2 text-sm">
                          <span className="text-[var(--ink)]">
                            {leaveRangeLabel(r.startDate, r.endDate)} · {leaveTypeShortLabel(r.leaveType, india)}
                          </span>
                          <span className="text-xs text-[var(--muted)]">{LEAVE_STATUS_LABELS[r.status]}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <Link to="/team" search={{ tab: 'leave' }} className={`mt-2 ${linkChip}`}>
                    All leave →
                  </Link>
                </>
              )}
            </Card>
          )}

          {canAdmin && therapist && therapist.active !== false && env && <CalendarCard therapist={therapist} name={row.name} env={env} />}

          {canViewTeamPay && (therapist || staff) && (
            <Card title="Pay">
              <Link to="/insights" search={{ tab: 'payouts', ...(therapist ? { therapist: therapist.id } : {}) }} className={linkChip}>
                Payouts in Numbers →
              </Link>
            </Card>
          )}
        </div>
      </div>

      {hoursOpen && therapist && <ShiftSheet open={hoursOpen} therapistId={therapist.id} onClose={() => setHoursOpen(false)} onSaved={editorProps.onSaved} />}
      {logOpen && leavePerson && (
        <LeaveSheet open={logOpen} clinic={clinic} people={[leavePerson]} mode="log" onClose={() => setLogOpen(false)} onSaved={() => { setLogOpen(false); void loadLeave(); window.dispatchEvent(new Event(LEAVE_CHANGED_EVENT)); }} />
      )}
    </div>
  );
}

/** What approving this leave would run into, in the words Approvals uses. Nothing to say, nothing shown. */
function LeaveClash({ short, away, booked }: { short: string | null; away: string[]; booked: number }) {
  if (!short && away.length === 0 && booked === 0) return null;
  return (
    <span className="mt-1 block space-y-0.5 text-xs text-[var(--amber-strong)]">
      {short && <span className="block">{short}</span>}
      {away.length > 0 && <span className="block">Also away: {away.join(', ')}</span>}
      {booked > 0 && (
        <span className="block">
          {booked} {booked === 1 ? 'appointment is' : 'appointments are'} booked on these days.
        </span>
      )}
    </span>
  );
}
