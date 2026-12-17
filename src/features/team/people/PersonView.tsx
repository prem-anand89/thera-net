import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { useSession } from '@/app/useSession';
import { clinicStaffService } from '@/services';
import { staffRoleLabel, type ClinicStaff } from '@/domain/clinicStaff';
import { clinicToday } from '@/domain/clinicRegion';
import { clinicCountryCode } from '@/domain/clinicRegion';
import { formatDateDMY } from '@/domain/fiscalYear';
import {
  LEAVE_STATUS_LABELS,
  leaveRangeLabel,
  leaveTypeShortLabel,
  type LeaveRequest,
} from '@/domain/leave';
import type { ShiftTemplate, TherapistShiftAssignment } from '@/domain/types';
import { ErrorNote, btnSecondary, pillSmNeutral } from '@/components/ui';
import { publicTherapistPhotoUrl } from '@/lib/supabase';
import { toFriendlyMessage } from '@/lib/errors';
import { leaveService } from '@/services/leaveService';
import { LeaveSheet } from '@/features/leave/LeaveSheet';
import { LEAVE_CHANGED_EVENT } from '@/features/leave/useTeamLeaveNav';
import { useLeaveLookup } from '@/features/leave/useLeaveLookup';
import { useLeavePeople } from '@/features/leave/useLeavePeople';
import { ShiftSheet } from '@/features/settings/ShiftSheet';
import { SupportStaffShiftsCard } from '@/features/settings/SupportStaffShiftsCard';
import { PersonEditor, type PersonEditorHandle, type PersonEditorProps } from '@/features/settings/TeamSection';
import { describeSchedule } from '@/features/settings/shiftUtils';
import { RolePill, therapistInitials } from '@/features/settings/teamBits';
import { DEPARTMENT_LABELS, type Department } from '@/domain/departments';
import type { PeopleRow } from './peopleRows';
import { weekPreview } from './weekPreview';

/** The things the page can do to a person; each is the same handler the old People card used. */
export interface PersonActions {
  onRevoke: () => void;
  onResend: () => void;
  onDeactivateTherapist: () => void;
  onDeleteTherapist: () => void;
  revoking: boolean;
  resending: boolean;
  /** Opens the staff add/edit window (owned by the list so the table's "+ Add support staff" shares it). */
  onEditStaff: (staff: ClinicStaff) => void;
  onStaffChanged: () => void;
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-base font-semibold text-[var(--ink)]">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
      <dt className="shrink-0 text-sm text-[var(--muted)]">{label}</dt>
      <dd className="min-w-0 truncate text-right font-medium text-[var(--ink)]">{children}</dd>
    </div>
  );
}

const DOT = { ok: 'bg-[var(--moss-strong)]', wait: 'bg-[var(--amber-strong)]', off: 'bg-[var(--muted)]' } as const;

/**
 * One person's page: who they are, their week, their leave, and (admins) their login. Sections depend on the kind of
 * person: a therapist, a support-staff member, or a login with neither roster row. Every window it opens is one the
 * People card used to open, so the rules (last admin, seat cap, roster limit) are unchanged.
 */
export function PersonView({
  row,
  filter,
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
  canAdmin: boolean;
  isLastAdmin: boolean;
  membersLoaded: boolean;
  editorProps: Omit<PersonEditorProps, 'person' | 'membersLoaded' | 'isLastAdmin'>;
  actions: PersonActions;
  templates: ShiftTemplate[];
  assignments: TherapistShiftAssignment[];
}) {
  const clinic = useClinic();
  const { canManageHr, canViewTeamPay } = usePermissions();
  const { session } = useSession();
  const editor = useRef<PersonEditorHandle>(null);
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
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [staffError, setStaffError] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const india = clinicCountryCode(clinic) === '+91';
  const today = clinicToday(clinic);
  const leaveKey = therapist ? `t:${therapist.id}` : staff ? `s:${staff.id}` : null;
  const leavePerson = leavePeople?.find((p) => p.key === leaveKey) ?? null;
  const isOwnStaffRow = Boolean(staff?.userId && staff.userId === session?.user?.id);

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

  const showLeave = canManageHr && Boolean(leaveKey);
  async function loadLeave() {
    if (!showLeave) return;
    try {
      const all = await leaveService.list(clinic.id);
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
        ? weekPreview({
            today,
            workingOn: leavePerson.workingOn,
            closedOn: leavePerson.closedOn,
            leaveOn: (date) => leaveLookup(therapist.id, date),
          })
        : [],
    [leavePerson, therapist, today, leaveLookup]
  );

  const schedule = therapist ? describeSchedule(therapist, assignments.filter((a) => a.therapistId === therapist.id), templates, clinic) : null;
  const photoUrl = therapist?.photoPath ? publicTherapistPhotoUrl(therapist.photoPath) : null;
  const role = member ? (member.role as Parameters<typeof RolePill>[0]['role']) : null;
  const upcoming = (leave ?? []).filter((r) => r.status === 'approved' && r.endDate >= today).sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
  const recent = (leave ?? []).slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3);

  const staffCanBeToggled = Boolean(staff) && (canAdmin || canManageHr) && !isOwnStaffRow;
  async function toggleStaffActive() {
    if (!staff) return;
    setStaffError(null);
    try {
      await clinicStaffService.save(clinic.id, {
        id: staff.id,
        name: staff.name,
        roleKind: staff.roleKind,
        phone: staff.phone,
        joinedDate: staff.joinedDate,
        userId: staff.userId,
        shiftSchedule: staff.shiftSchedule,
        active: !staff.active,
      });
      actions.onStaffChanged();
    } catch (e) {
      setStaffError(toFriendlyMessage(e));
    }
  }

  const hasAdminMenu = canAdmin && (Boolean(member) || row.kind === 'therapist');
  const departments = (member?.departments ?? therapist?.careLocations ?? null) as Department[] | null;
  const showDepartments = canAdmin;
  // A login-only person's email and role live in "Login and role" for an admin, so Details would repeat them.
  const loginOnlyAdminView = canAdmin && !therapist && !staff;
  const departmentFact =
    showDepartments && departments && departments.length > 0 ? (
      <Fact label="Departments">{departments.map((d) => DEPARTMENT_LABELS[d] ?? d).join(', ')}</Fact>
    ) : null;

  return (
    <div className="space-y-4">
      <h1 className="sr-only">{row.name}</h1>
      <Link to="/team" search={{ tab: 'people', filter: filter || undefined }} className="inline-flex items-center gap-1 text-xs font-medium text-[var(--teal)] hover:underline">
        ‹ People
      </Link>

      {/* Header */}
      <section aria-label="Person" className="flex flex-wrap items-start gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm sm:p-5">
        {photoUrl ? (
          <img src={photoUrl} alt="" className="h-16 w-16 shrink-0 rounded-full border border-[var(--border)] object-cover" />
        ) : (
          <span aria-hidden className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-[var(--teal-light)] font-display text-lg font-semibold text-[var(--teal-strong)]">
            {therapistInitials(row.name)}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-xl font-semibold text-[var(--ink)]" aria-hidden>{row.name}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {role ? <RolePill role={role} /> : <span className="inline-block rounded-full bg-[var(--paper)] px-2.5 py-0.5 text-caption font-semibold text-[var(--muted)]">{row.roleLabel}</span>}
            <span className="inline-flex items-center gap-1.5 text-sm text-[var(--ink)]">
              <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${DOT[row.tone]}`} />
              {row.statusDetail}
              {row.lastSeen ? ` · ${row.lastSeen}` : ''}
            </span>
          </div>
          <p className="mt-1.5 truncate text-sm text-[var(--muted)]">
            {[member?.email, therapist?.phone ?? staff?.phone].filter(Boolean).join(' · ') || 'No email or phone on file'}
          </p>
          {isLastAdmin && <p className="mt-1 text-hint text-[var(--muted)]">Last admin: can&apos;t be revoked or demoted.</p>}
        </div>
        <div className="flex items-center gap-2">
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
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] text-sm font-semibold text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]"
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
                  {therapist && (
                    <button type="button" role="menuitem" className={`flex min-h-11 w-full items-center px-3.5 text-left text-xs font-medium hover:bg-[var(--paper)] ${therapist.active !== false ? 'text-[var(--rust)]' : 'text-[var(--teal)]'}`} onClick={() => { setMenuOpen(false); actions.onDeactivateTherapist(); }}>
                      {therapist.active !== false ? 'Deactivate' : 'Reactivate'}
                    </button>
                  )}
                  {member && (
                    <button type="button" role="menuitem" disabled={actions.revoking} className="flex min-h-11 w-full items-center px-3.5 text-left text-xs font-medium text-[var(--rust)] hover:bg-[var(--paper)]" onClick={() => { setMenuOpen(false); actions.onRevoke(); }}>
                      {actions.revoking ? 'Revoking…' : 'Revoke access'}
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
      <ErrorNote message={staffError} />

      <div className="grid gap-4 desktop:grid-cols-2 desktop:items-start">
        <div className="space-y-4">
          {/* Details */}
          {!loginOnlyAdminView && (
          <Section
            title="Details"
            action={
              canAdmin || (staff && !therapist && canManageHr && !isOwnStaffRow) ? (
                <button type="button" className={pillSmNeutral} onClick={() => (staff && !therapist ? actions.onEditStaff(staff) : editor.current?.openEdit())}>
                  Edit
                </button>
              ) : undefined
            }
          >
            <dl className="divide-y divide-[var(--border)]">
              {therapist && (
                <>
                  <Fact label="Registration">{therapist.registrationNo || 'Not set'}</Fact>
                  <Fact label="Qualification">{therapist.qualification || 'Not set'}</Fact>
                  <Fact label="Designation">{therapist.designation || 'Not set'}</Fact>
                  <Fact label="Phone">{therapist.phone || 'Not set'}</Fact>
                  <Fact label="Joined">{therapist.joinedDate ? formatDateDMY(therapist.joinedDate) : 'Not set'}</Fact>
                  <Fact label="Colour">
                    <span className="inline-flex items-center gap-1.5">
                      <span aria-hidden className="h-3 w-3 rounded-full border border-[var(--border)]" style={{ background: therapist.color ?? 'transparent' }} />
                      {therapist.color ? 'Chosen' : 'Automatic'}
                    </span>
                  </Fact>
                </>
              )}
              {staff && !therapist && (
                <>
                  <Fact label="Role">{staffRoleLabel(staff.roleKind)}</Fact>
                  <Fact label="Phone">{staff.phone || 'Not set'}</Fact>
                  <Fact label="Joined">{staff.joinedDate ? formatDateDMY(staff.joinedDate) : 'Not set'}</Fact>
                </>
              )}
              {!therapist && !staff && (
                <>
                  <Fact label="Email">{member?.email ?? 'Not set'}</Fact>
                  <Fact label="Role">{row.roleLabel}</Fact>
                </>
              )}
              {departmentFact}
            </dl>
          </Section>
          )}

          {/* Login and role: admins, for a login or an unlinked therapist (to invite one) */}
          {canAdmin && (member || (therapist && !member)) && (
            <Section
              title="Login and role"
              action={
                person ? (
                  <button type="button" className={pillSmNeutral} onClick={() => editor.current?.openEdit()}>
                    Edit
                  </button>
                ) : undefined
              }
            >
              <dl className="divide-y divide-[var(--border)]">
                <Fact label="Role">{row.roleLabel}</Fact>
                <Fact label="Login">{member ? member.email : 'No login yet'}</Fact>
                {row.kind !== 'therapist' && member && <Fact label="Treats patients">No</Fact>}
                {therapist && <Fact label="Treats patients">{therapist.active !== false ? 'Yes' : 'No'}</Fact>}
                {loginOnlyAdminView && departmentFact}
              </dl>
            </Section>
          )}

          {staff && !therapist && staff.userId && !canAdmin && (
            <Section title="Login">
              <p className="text-sm text-[var(--muted)]">Has a login linked to this staff record.</p>
            </Section>
          )}
        </div>

        <div className="space-y-4">
          {/* This week (therapist) */}
          {therapist && (
            <Section
              title="This week"
              action={
                <button type="button" className={pillSmNeutral} onClick={() => setHoursOpen(true)}>
                  Edit hours
                </button>
              }
            >
              {schedule && <p className="mb-2 text-xs text-[var(--muted)]">{schedule.summary}</p>}
              {therapist.active === false ? (
                <p className="text-xs text-[var(--muted)]">Not on the schedule while inactive.</p>
              ) : week.length === 0 ? (
                <p className="text-xs text-[var(--muted)]">Loading…</p>
              ) : (
                <ul className="divide-y divide-[var(--border)]">
                  {week.map((d) => (
                    <li key={d.date} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5 text-sm">
                      <span className="text-[var(--ink)]">{d.label}</span>
                      <span className="text-xs text-[var(--muted)]">
                        {d.leave ? <span className="font-medium text-[var(--amber-strong)]">{d.leave}</span> : d.hours}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          )}

          {/* Shifts (staff) */}
          {staff && !therapist && canManageHr && <SupportStaffShiftsCard templates={templates} clinic={clinic} onlyStaffId={staff.id} />}

          {/* Leave */}
          {showLeave && (
            <Section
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
                  <p className="text-sm text-[var(--ink)]">
                    {upcoming ? `Next away: ${leaveRangeLabel(upcoming.startDate, upcoming.endDate)}` : 'No leave coming up.'}
                  </p>
                  {recent.length > 0 && (
                    <ul className="mt-2 divide-y divide-[var(--border)]">
                      {recent.map((r) => (
                        <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5 text-xs">
                          <span className="text-[var(--ink)]">
                            {leaveRangeLabel(r.startDate, r.endDate)} · {leaveTypeShortLabel(r.leaveType, india)}
                          </span>
                          <span className="text-[var(--muted)]">{LEAVE_STATUS_LABELS[r.status]}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <Link to="/team" search={{ tab: 'leave' }} className="mt-2 inline-block text-xs font-medium text-[var(--teal)] hover:underline">
                    All leave →
                  </Link>
                </>
              )}
            </Section>
          )}

          {/* Pay */}
          {canViewTeamPay && (therapist || staff) && (
            <Section title="Pay">
              <Link
                to="/insights"
                search={{ tab: 'payouts', ...(therapist ? { therapist: therapist.id } : {}) }}
                className="text-sm font-medium text-[var(--teal)] hover:underline"
              >
                Pay in Numbers →
              </Link>
            </Section>
          )}
        </div>
      </div>

      {person && (
        <PersonEditor
          ref={editor}
          person={person}
          membersLoaded={membersLoaded}
          isLastAdmin={isLastAdmin}
          {...editorProps}
        />
      )}
      {hoursOpen && therapist && (
        <ShiftSheet open={hoursOpen} therapistId={therapist.id} onClose={() => setHoursOpen(false)} onSaved={editorProps.onSaved} />
      )}
      {logOpen && leavePerson && (
        <LeaveSheet open={logOpen} clinic={clinic} people={[leavePerson]} mode="log" onClose={() => setLogOpen(false)} onSaved={() => { setLogOpen(false); void loadLeave(); window.dispatchEvent(new Event(LEAVE_CHANGED_EVENT)); }} />
      )}
    </div>
  );
}
