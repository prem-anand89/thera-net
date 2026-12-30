import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { adminCountNote } from '@/domain/adminCount';
import { useLiveQuery } from 'dexie-react-hooks';
import { TherapistColorPicker } from '@/components/schedule/TherapistColorPicker';
import { THERAPIST_PALETTE, THERAPIST_PALETTE_NAMES, therapistColor } from '@/components/schedule/scheduleColors';
import { PhoneField } from '@/components/PhoneField';
import { Field, inputCls, ErrorNote, btnPrimary, pillSmDanger, pillSmNeutral } from '@/components/ui';
import { clinicStaffService, repos } from '@/services';
import { CLINIC_ROLE_LABELS, type ClinicRole } from '@/app/useClinicRole';
import { clinicDepartments, DEPARTMENT_LABELS, DEPARTMENT_NAMES, type Department } from '@/domain/departments';
import { formatDateDM, formatDateDMY } from '@/domain/fiscalYear';
import { STAFF_ROLE_KINDS, STAFF_ROLE_LABELS, staffRoleLabel, type ClinicStaff, type StaffRoleKind } from '@/domain/clinicStaff';
import type { Clinic, Therapist } from '@/domain/types';
import { publicLogoUrl } from '@/lib/supabase';
import { upcomingBookings } from '@/domain/schedule';
import { toFriendlyMessage } from '@/lib/errors';
import { clearTherapistSignature } from '@/services/therapistSignatureService';
import { isUnlinked } from '@/features/settings/teamLinking';
import { LAST_DESK_WARNING } from '@/features/settings/deskLogins';
import type { TeamPerson } from '@/features/settings/teamModel';
import {
  currentRole,
  saveAccess,
  saveCalendar,
  saveProfile,
  saveSharedDesk,
  treatsAfterSave,
  treatsBoxStart,
  type PersonSaveContext,
} from './personSave';

type Role = Exclude<ClinicRole, 'unknown'>;

/** A card's saves share these: what the save functions need, and a way to tell the list to read again. */
export interface CardEnv {
  clinic: Clinic;
  ctx: PersonSaveContext;
  onSaved: () => void;
}

const SAVE_BTN = 'rounded-lg bg-[var(--teal)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--teal-strong)] disabled:opacity-50';
const CANCEL_BTN = 'px-3 py-2 text-sm font-medium text-[var(--muted)] hover:text-[var(--ink)] disabled:opacity-50';

export function Card({ title, note, action, children, flat }: { title: string; note?: ReactNode; action?: ReactNode; children: ReactNode; flat?: boolean }) {
  return (
    <section
      aria-label={title}
      className={flat ? 'p-4 sm:p-5' : 'rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm sm:p-5'}
    >
      <div className="mb-3 flex min-h-8 items-start justify-between gap-2 sm:items-center">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h2 className="font-display text-base font-semibold text-[var(--ink)]">{title}</h2>
            {note && <span className="font-sans text-xs font-normal text-[var(--muted)]">{note}</span>}
          </div>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </section>
  );
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-9 items-start justify-between gap-3 py-1.5 text-sm sm:items-center sm:gap-4 sm:py-1">
      <dt className="shrink-0 text-[var(--muted)]">{label}</dt>
      <dd className="min-w-0 break-words text-right font-medium text-[var(--ink)]">{children}</dd>
    </div>
  );
}

function AddLink({ onClick, children }: { onClick?: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-dashed border-[var(--border)] px-2.5 py-1 text-[12.5px] font-medium text-[var(--muted)] transition-colors hover:border-[var(--teal)] hover:bg-[var(--teal-mist)] hover:text-[var(--teal-strong)] motion-reduce:transition-none"
    >
      {children}
    </button>
  );
}

function EditFooter({ saving, onCancel, onSave, saveLabel = 'Save' }: { saving: boolean; onCancel: () => void; onSave: () => void; saveLabel?: string }) {
  return (
    <div className="mt-4 flex justify-end gap-2 border-t border-[var(--border)] pt-3">
      <button type="button" className={CANCEL_BTN} disabled={saving} onClick={onCancel}>
        Cancel
      </button>
      <button type="button" className={SAVE_BTN} disabled={saving} onClick={onSave}>
        {saving ? 'Saving…' : saveLabel}
      </button>
    </div>
  );
}

/** "12 Mar 2025 · 1 yr 9 mo" (length of service from the joined date). */
export function serviceLength(joined: string, today: string): string {
  const a = new Date(`${joined}T00:00:00`);
  const b = new Date(`${today}T00:00:00`);
  let months = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  if (b.getDate() < a.getDate()) months -= 1;
  if (months < 1) return '';
  const y = Math.floor(months / 12);
  const m = months % 12;
  return [y ? `${y} yr` : '', m ? `${m} mo` : ''].filter(Boolean).join(' ');
}

// ─── Profile ────────────────────────────────────────────────────────────────

/**
 * Name, registration, qualification, designation, phone, joined. Someone who does not treat patients has a name only
 * (their roster row, if any, is inactive and carries nothing printed on notes).
 */
export function ProfileCard({ person, env, canEdit, today, openSignal = 0, flat }: { person: TeamPerson; env: CardEnv; canEdit: boolean; today: string; openSignal?: number; flat?: boolean }) {
  const { member, therapist } = person;
  const displayName = member?.displayName || therapist?.name || member?.email || 'Unknown';
  const clinical = Boolean(therapist) && currentRole(person) !== 'front_desk' && treatsAfterSave(currentRole(person), person, true);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(displayName);
  const [reg, setReg] = useState('');
  const [qual, setQual] = useState('');
  const [desig, setDesig] = useState('');
  const [phone, setPhone] = useState('');
  const [joined, setJoined] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function open() {
    setName(displayName);
    setReg(therapist?.registrationNo ?? '');
    setQual(therapist?.qualification ?? '');
    setDesig(therapist?.designation ?? '');
    setPhone(therapist?.phone ?? '');
    setJoined(therapist?.joinedDate ?? '');
    setError(null);
    setEditing(true);
  }
  useEffect(() => {
    if (openSignal > 0 && canEdit) open();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- opens when the page asks (Needs attention's "+ Add")
  }, [openSignal]);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const refused = await saveProfile(env.ctx, person, { name, registrationNo: reg, qualification: qual, designation: desig, phone, joinedDate: joined });
      if (refused) return setError(refused);
      setEditing(false);
      env.onSaved();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setSaving(false);
    }
  }

  const unset = (v: string | null | undefined, label: string) =>
    v ? v : canEdit ? <AddLink onClick={open}>+ Add {label}</AddLink> : <span className="font-normal text-[var(--muted)]">Not set</span>;

  return (
    <Card flat={flat} title="Profile" action={canEdit && !editing ? <button type="button" className={pillSmNeutral} onClick={open}>Edit</button> : undefined}>
      {!editing ? (
        <dl className="divide-y divide-[var(--border)]">
          <Fact label="Name">{displayName}</Fact>
          {clinical && therapist && (
            <>
              <Fact label="Registration">{unset(therapist.registrationNo, 'registration')}</Fact>
              <Fact label="Qualification">{unset(therapist.qualification, 'qualification')}</Fact>
              <Fact label="Designation">{unset(therapist.designation, 'designation')}</Fact>
              <Fact label="Phone">{unset(therapist.phone, 'phone')}</Fact>
              <Fact label="Joined">
                {therapist.joinedDate
                  ? [formatDateDMY(therapist.joinedDate), serviceLength(therapist.joinedDate, today)].filter(Boolean).join(' · ')
                  : unset(null, 'joining date')}
              </Fact>
              <Fact label="Signature">
                <SignatureBlock therapist={therapist} canRemove={canEdit} onChanged={env.onSaved} />
              </Fact>
            </>
          )}
        </dl>
      ) : (
        <div className="space-y-3">
          <Field label="Name">
            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
          {clinical && (
            <>
              <Field label="Registration no.">
                <input className={inputCls} placeholder="Printed on notes and invoices" value={reg} onChange={(e) => setReg(e.target.value)} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Qualification">
                  <input className={inputCls} placeholder="e.g. MPT (Ortho)" value={qual} onChange={(e) => setQual(e.target.value)} />
                </Field>
                <Field label="Designation">
                  <input className={inputCls} placeholder="e.g. Senior Physiotherapist" value={desig} onChange={(e) => setDesig(e.target.value)} />
                </Field>
              </div>
              <Field label="Phone" htmlFor="person-phone">
                <PhoneField id="person-phone" placeholder="WhatsApp number" value={phone} onChange={setPhone} />
              </Field>
              <Field label="Joining date (optional)" htmlFor="person-joined">
                <input id="person-joined" type="date" className={inputCls} value={joined} onChange={(e) => setJoined(e.target.value)} />
              </Field>
            </>
          )}
          <ErrorNote message={error} />
          <EditFooter saving={saving} onCancel={() => setEditing(false)} onSave={() => void save()} />
        </div>
      )}
    </Card>
  );
}

// ─── Access ─────────────────────────────────────────────────────────────────

export interface AccessExtras {
  loginsHint: string;
  canAddManager: boolean;
  /** Admins the clinic has now, for the note when making another. */
  adminCount?: number;
  lastDeskWarning: boolean;
}

/** Role, login, Works in, Treats patients; admins only. The account actions sit at the foot of the card. */
export function AccessCard({
  person,
  env,
  extras,
  isLastAdmin,
  footer,
  flat,
  startInvite,
}: {
  flat?: boolean;
  /** Open ready to type the email, once it is known this person has no login. */
  startInvite?: boolean;
  person: TeamPerson;
  env: CardEnv;
  extras: AccessExtras;
  isLastAdmin: boolean;
  /** Stop treating patients, Revoke login: owned by the list (they confirm first). */
  footer: ReactNode;
}) {
  const { member, therapist } = person;
  const role = currentRole(person);
  const unlinked = isUnlinked(person, env.ctx.membersLoaded);
  const roleKnown = Boolean(member) || unlinked;
  const depts = clinicDepartments(env.clinic);
  const showDepartments = depts.length > 1;
  const current = (member?.departments ?? therapist?.careLocations ?? []) as Department[];
  const [editing, setEditing] = useState(false);
  const [rolePicked, setRolePicked] = useState<Role | null>(null);
  const [email, setEmail] = useState('');
  const [deptDraft, setDeptDraft] = useState<Department[]>(current);
  const [treats, setTreats] = useState(true);
  const [shared, setShared] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const roleDraft = rolePicked ?? role;
  const treatsNow = treatsAfterSave(role, person, treatsBoxStart(person));
  // Leaving the schedule by a change of role or an unticked box deserves the same warning as Stop treating patients.
  const leavingId = editing && therapist && treatsNow && !treatsAfterSave(roleDraft, person, treats) ? therapist.id : null;
  const booked = useLiveQuery(
    async () => (leavingId ? upcomingBookings(await repos.appointments.listByClinic(env.clinic.id), leavingId) : 0),
    [leavingId, env.clinic.id]
  );

  function open() {
    setRolePicked(null);
    setEmail('');
    setDeptDraft(current);
    setTreats(treatsBoxStart(person));
    setShared(Boolean(member?.sharedDesk));
    setError(null);
    setEditing(true);
  }
  const emailRef = useRef<HTMLInputElement>(null);
  const inviteOpened = useRef(false);
  useEffect(() => {
    if (!startInvite || !unlinked || inviteOpened.current) return;
    inviteOpened.current = true;
    open();
  });
  // After the render that shows the box.
  useEffect(() => {
    if (editing && inviteOpened.current) emailRef.current?.focus();
  }, [editing]);
  const inviting = unlinked && !env.ctx.loginsLocked && email.trim() !== '';
  async function save() {
    setSaving(true);
    setError(null);
    try {
      const refused = await saveAccess(env.ctx, person, { rolePicked, inviteEmail: email, departments: deptDraft, treats });
      if (refused) return setError(refused);
      if (member && roleDraft === 'front_desk' && shared !== Boolean(member.sharedDesk)) {
        const sharedRefusal = await saveSharedDesk(env.clinic.id, member.userId, shared);
        if (sharedRefusal) {
          env.onSaved();
          return setError(sharedRefusal);
        }
      }
      setEditing(false);
      env.onSaved();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setSaving(false);
    }
  }

  const worksIn = current.length === 0 || current.length === depts.length ? 'All departments' : current.map((d) => DEPARTMENT_LABELS[d] ?? d).join(', ');

  return (
    <Card flat={flat} title="Access" note="admins only" action={!editing ? <button type="button" className={pillSmNeutral} onClick={open}>Edit</button> : undefined}>
      {!editing ? (
        <dl className="divide-y divide-[var(--border)]">
          <Fact label="Role">{roleKnown ? CLINIC_ROLE_LABELS[role] : '…'}</Fact>
          <Fact label="Login">
            {member ? member.email : (
              <span className="inline-flex flex-wrap items-center justify-end gap-2">
                No login yet
                {unlinked && (
                  <button type="button" className={pillSmNeutral} onClick={() => { inviteOpened.current = true; open(); }}>
                    Invite to log in
                  </button>
                )}
              </span>
            )}
          </Fact>
          {showDepartments && <Fact label="Works in">{worksIn}</Fact>}
          {member?.sharedDesk ? <Fact label="Shared desk login">Yes · not a person</Fact> : <Fact label="Treats patients">{treatsNow ? 'Yes' : 'No'}</Fact>}
        </dl>
      ) : (
        <div className="space-y-3">
          {roleKnown && (
            <Field label="Role">
              <select className={inputCls} value={roleDraft} onChange={(e) => setRolePicked(e.target.value as Role)}>
                <option value="therapist">Therapist</option>
                <option value="front_desk">Front desk</option>
                {(extras.canAddManager || role === 'manager') && <option value="manager">Manager</option>}
                <option value="admin">Admin</option>
              </select>
              {rolePicked === 'admin' && role !== 'admin' && adminCountNote(extras.adminCount ?? 0) && (
                <p role="status" className="mt-1 text-xs text-[var(--amber-strong)]">{adminCountNote(extras.adminCount ?? 0)}</p>
              )}
              {isLastAdmin && rolePicked !== null && rolePicked !== 'admin' && (
                <p role="status" className="mt-1 text-xs text-[var(--amber-strong)]">This clinic must keep at least one admin.</p>
              )}
              {extras.lastDeskWarning && rolePicked !== null && rolePicked !== role && roleDraft !== 'front_desk' && (
                <p role="status" className="mt-1 text-xs text-[var(--amber-strong)]">{LAST_DESK_WARNING}</p>
              )}
            </Field>
          )}
          {unlinked && (
            <Field label="Email for login">
              <input
                ref={emailRef}
                type="email"
                aria-label="Email for login"
                className={inputCls}
                placeholder={env.ctx.loginsLocked ? 'No logins left on your plan' : 'Optional'}
                value={env.ctx.loginsLocked ? '' : email}
                disabled={env.ctx.loginsLocked}
                onChange={(e) => setEmail(e.target.value)}
              />
              {env.ctx.loginsLocked && (
                <p className="mt-1 text-xs text-[var(--muted)]">
                  Your plan&apos;s logins are all in use{extras.loginsHint ? `; ${extras.loginsHint}` : ''}. They stay on the schedule without a login.
                </p>
              )}
            </Field>
          )}
          {showDepartments && (
            <div role="group" aria-labelledby="person-departments-label">
              <span id="person-departments-label" className="mb-1 block text-label font-medium text-[var(--muted)]">
                {therapist ? 'Works in' : 'Places'}
              </span>
              <div className="flex flex-wrap gap-4 pt-1">
                {depts.map((d) => (
                  <label key={d} className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[var(--ink)]">
                    <input
                      type="checkbox"
                      checked={deptDraft.includes(d)}
                      onChange={(e) => setDeptDraft((prev) => (e.target.checked ? [...prev, d] : prev.filter((x) => x !== d)))}
                      className="h-4 w-4 cursor-pointer rounded accent-[var(--teal)]"
                    />
                    <span title={DEPARTMENT_NAMES[d]}>{DEPARTMENT_LABELS[d]}</span>
                  </label>
                ))}
              </div>
              <p className="mt-1 text-xs text-[var(--muted)]">
                {deptDraft.length === 0 || deptDraft.length === depts.length ? 'All departments (leave unticked or tick all)' : `Only ${deptDraft.map((d) => DEPARTMENT_LABELS[d]).join(', ')}`}
              </p>
            </div>
          )}
          {(roleDraft === 'admin' || roleDraft === 'manager') && (
            <div className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--paper)]/60 p-3">
              <div className="pr-2">
                <label htmlFor="person-treats" className="cursor-pointer text-xs font-semibold text-[var(--ink)]">Treats patients</label>
                <p className="text-xs leading-tight text-[var(--muted)]">Appears in the schedule and can be chosen on visits.</p>
              </div>
              <input id="person-treats" type="checkbox" checked={treats} onChange={(e) => setTreats(e.target.checked)} className="h-4 w-4 cursor-pointer rounded accent-[var(--teal)]" />
            </div>
          )}
          {member && roleDraft === 'front_desk' && (
            <div className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--paper)]/60 p-3">
              <div className="pr-2">
                <label htmlFor="person-shared-desk" className="cursor-pointer text-xs font-semibold text-[var(--ink)]">Shared desk login</label>
                <p className="text-xs leading-tight text-[var(--muted)]">One sign-in the whole desk uses: an account, not a person. Each person at the desk has their own staff record for hours and leave.</p>
              </div>
              <input id="person-shared-desk" type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} className="h-4 w-4 cursor-pointer rounded accent-[var(--teal)]" />
            </div>
          )}
          {leavingId && (
            <p role="status" className="text-xs text-[var(--amber-strong)]">
              {therapist?.name} will leave the schedule.
              {booked ? ` They still have ${booked} upcoming ${booked === 1 ? 'appointment' : 'appointments'}: reassign or cancel ${booked === 1 ? 'it' : 'them'} separately.` : ''}
            </p>
          )}
          <ErrorNote message={error} />
          <EditFooter saving={saving} onCancel={() => setEditing(false)} onSave={() => void save()} saveLabel={inviting ? 'Send invite' : undefined} />
        </div>
      )}
      {!editing && footer}
    </Card>
  );
}

// ─── Calendar & booking ─────────────────────────────────────────────────────

/** Schedule colour and online booking: saved as soon as they change. Therapists only. */
export function CalendarCard({ therapist, name, env }: { therapist: Therapist; name: string; env: CardEnv }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const roster = useLiveQuery(() => repos.therapists.list(env.clinic.id, true), [env.clinic.id]);
  const taken = useMemo(
    () => Object.fromEntries((roster ?? []).filter((t) => t.id !== therapist.id && t.active !== false).map((t) => [therapistColor(t.id, t.color).toLowerCase(), t.name])),
    [roster, therapist.id]
  );
  const colour = therapistColor(therapist.id, therapist.color);
  const swatchName = THERAPIST_PALETTE_NAMES[THERAPIST_PALETTE.findIndex((c) => c.toLowerCase() === colour.toLowerCase())] ?? 'Custom';

  async function change(change: { color?: string; publicBookable?: boolean }) {
    setBusy(true);
    setError(null);
    try {
      const refused = await saveCalendar(env, therapist.id, change);
      if (refused) return setError(refused);
      env.onSaved();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Calendar &amp; booking" note="saves as you go">
      <div className="space-y-4">
        <div>
          <span className="mb-1 block text-xs font-medium text-[var(--muted)]">Schedule color · {swatchName}</span>
          <TherapistColorPicker value={colour} onChange={(hex) => void change({ color: hex })} takenBy={taken} name={name} />
          <button type="button" className="mt-1 min-h-11 text-xs text-[var(--muted)] hover:text-[var(--ink)]" disabled={busy || !therapist.color} onClick={() => void change({ color: '' })}>
            Reset to default
          </button>
        </div>
        <div className="space-y-1.5 rounded-xl border border-[var(--border)] bg-[var(--paper)]/60 p-3">
          <div className="flex items-center justify-between">
            <div className="pr-2">
              <label htmlFor="person-public-bookable" className="cursor-pointer text-xs font-semibold text-[var(--ink)]">Show in online booking</label>
              <p className="text-xs leading-tight text-[var(--muted)]">Lets patients pick this therapist on your public booking page.</p>
            </div>
            <input
              id="person-public-bookable"
              type="checkbox"
              checked={therapist.publicBookable !== false}
              disabled={busy}
              onChange={(e) => void change({ publicBookable: e.target.checked })}
              className="h-4 w-4 cursor-pointer rounded accent-[var(--teal)]"
            />
          </div>
          {therapist.publicBookable === false && (
            <p className="text-xs text-[var(--muted)]">Hidden from patients only. They stay on your team, in the schedule, and in shift planning — front desk can still book them.</p>
          )}
        </div>
        <ErrorNote message={error} />
      </div>
    </Card>
  );
}

// ─── Signature ──────────────────────────────────────────────────────────────

/** The signature on file (therapists upload their own under My account); an admin can remove it. */
export function SignatureBlock({ therapist, canRemove, onChanged }: { therapist: Therapist; canRemove: boolean; onChanged: () => void }) {
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = therapist.signaturePath ? publicLogoUrl(therapist.signaturePath) : null;
  return (
    <div className="space-y-2">
      {therapist.signaturePath ? (
        <div className="flex flex-wrap items-center justify-end gap-3">
          {url ? (
            <img src={url} alt={`${therapist.name} signature`} className="h-9 w-24 rounded border border-[var(--border)] bg-[var(--surface)] object-contain p-0.5" />
          ) : (
            <span className="text-xs text-[var(--muted)]">Signature on file</span>
          )}
          {canRemove && (
            <button
              type="button"
              disabled={clearing}
              className={pillSmDanger}
              onClick={() => {
                setClearing(true);
                setError(null);
                void clearTherapistSignature(therapist)
                  .then(() => onChanged())
                  .catch((e) => setError(e instanceof Error ? e.message : toFriendlyMessage(e)))
                  .finally(() => setClearing(false));
              }}
            >
              {clearing ? 'Removing…' : 'Remove signature'}
            </button>
          )}
        </div>
      ) : (
        <span className="block text-right text-xs font-normal text-[var(--muted)] sm:text-sm">
          Not uploaded · they add it under My account
        </span>
      )}
      <ErrorNote message={error} />
    </div>
  );
}

// ─── Support staff profile ──────────────────────────────────────────────────

/** A support-staff member's name, role, phone and joined date, edited in place. */
export function StaffProfileCard({
  staff,
  clinicId,
  canEdit,
  today,
  onSaved,
  moreAction,
}: {
  staff: ClinicStaff;
  clinicId: string;
  canEdit: boolean;
  today: string;
  onSaved: () => void;
  /** "Link login or remove…" (opens the staff sheet; admins). */
  moreAction?: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(staff.name);
  const [roleKind, setRoleKind] = useState<StaffRoleKind>(staff.roleKind);
  const [phone, setPhone] = useState(staff.phone ?? '');
  const [joined, setJoined] = useState(staff.joinedDate ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function open() {
    setName(staff.name);
    setRoleKind(staff.roleKind);
    setPhone(staff.phone ?? '');
    setJoined(staff.joinedDate ?? '');
    setError(null);
    setEditing(true);
  }
  async function save() {
    setSaving(true);
    setError(null);
    try {
      await clinicStaffService.save(clinicId, {
        id: staff.id,
        name,
        roleKind,
        phone,
        joinedDate: joined,
        userId: staff.userId,
        active: staff.active,
      });
      setEditing(false);
      onSaved();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setSaving(false);
    }
  }
  const unset = (v: string | null, label: string) => (v ? v : canEdit ? <AddLink onClick={open}>+ Add {label}</AddLink> : <span className="font-normal text-[var(--muted)]">Not set</span>);

  return (
    <Card title="Profile" action={canEdit && !editing ? <button type="button" className={pillSmNeutral} onClick={open}>Edit</button> : undefined}>
      {!editing ? (
        <>
          <dl className="divide-y divide-[var(--border)]">
            <Fact label="Name">{staff.name}</Fact>
            <Fact label="Role">{staffRoleLabel(staff.roleKind)}</Fact>
            <Fact label="Phone">{unset(staff.phone, 'phone')}</Fact>
            <Fact label="Joined">
              {staff.joinedDate ? [formatDateDMY(staff.joinedDate), serviceLength(staff.joinedDate, today)].filter(Boolean).join(' · ') : unset(null, 'joining date')}
            </Fact>
          </dl>
          {moreAction && <div className="mt-3 border-t border-[var(--border)] pt-3">{moreAction}</div>}
        </>
      ) : (
        <div className="space-y-3">
          <Field label="Name">
            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
          <Field label="Role">
            <select className={inputCls} value={roleKind} onChange={(e) => setRoleKind(e.target.value as StaffRoleKind)}>
              {STAFF_ROLE_KINDS.map((k) => (
                <option key={k} value={k}>{STAFF_ROLE_LABELS[k]}</option>
              ))}
            </select>
          </Field>
          <Field label="Phone" htmlFor="staff-phone">
            <PhoneField id="staff-phone" placeholder="Phone number" value={phone} onChange={setPhone} />
          </Field>
          <Field label="Joining date (optional)" htmlFor="staff-joined">
            <input id="staff-joined" type="date" className={inputCls} value={joined} onChange={(e) => setJoined(e.target.value)} />
          </Field>
          <ErrorNote message={error} />
          <EditFooter saving={saving} onCancel={() => setEditing(false)} onSave={() => void save()} />
        </div>
      )}
    </Card>
  );
}

export { btnPrimary, formatDateDM };
