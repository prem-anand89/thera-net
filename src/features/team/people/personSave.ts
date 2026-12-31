import { clinicStaffService, repos } from '@/services';
import { getSupabase } from '@/lib/supabase';
import { notify } from '@/lib/notify';
import { edgeFunctionErrorMessage } from '@/lib/edgeFunctionError';
import { therapistAddBlocked, therapistLimitMessage } from '@/domain/roster';
import { nextUnusedColor, therapistColor } from '@/components/schedule/scheduleColors';
import { clinicDepartments, type Department } from '@/domain/departments';
import type { Clinic, Therapist } from '@/domain/types';
import type { ClinicRole } from '@/app/useClinicRole';
import { isUnlinked, ONE_ROSTER_MESSAGE, onSupportRoster } from '@/features/settings/teamLinking';
import type { TeamPerson } from '@/features/settings/teamModel';

/**
 * The saves behind the person page's in-place cards (Profile, Access, Calendar & booking). They are the old edit
 * pop-up's one `save()` split by card, every rule kept. Each one:
 * - returns a refusal message (shown in the card, nothing written) or null when it saved;
 * - throws on a failed network or database call (the card shows `toFriendlyMessage`);
 * - reads the therapist row again right before writing it and changes only its own fields, so saving one card never
 *   writes another card's stale values back.
 */

type Role = Exclude<ClinicRole, 'unknown'>;

export interface PersonSaveContext {
  clinic: Clinic;
  /** False until the member list has loaded: a therapist with a login must not read as unlinked meanwhile. */
  membersLoaded: boolean;
  /** This person is the clinic's only admin. */
  isLastAdmin: boolean;
  /** Every login the plan includes is in use: an invite would be refused, so the email is dropped. */
  loginsLocked: boolean;
  /** Active therapists the plan includes; null = no limit. */
  therapistLimit: number | null;
}

export const LAST_ADMIN_MESSAGE = 'This clinic must keep at least one admin — make someone else admin first.';

/** The person's role today ("therapist" for a roster row with no login). */
export function currentRole(person: TeamPerson): Role {
  return person.member ? ((person.member.role as Role) ?? 'therapist') : 'therapist';
}

/**
 * Whether the person treats patients after the save. Front desk never does, admins and managers choose with the box,
 * and a therapist keeps what their roster row says (a new therapist treats).
 */
export function treatsAfterSave(roleDraft: Role, person: TeamPerson, treatsBox: boolean): boolean {
  if (roleDraft === 'front_desk') return false;
  if (roleDraft === 'admin' || roleDraft === 'manager') return treatsBox;
  return currentRole(person) === 'therapist' && person.therapist ? person.therapist.active !== false : true;
}

/** What the Treats patients box starts as when the Access card opens. */
export function treatsBoxStart(person: TeamPerson): boolean {
  const role = currentRole(person);
  return person.therapist ? person.therapist.active !== false : role !== 'front_desk' && role !== 'manager';
}

async function freshTherapist(clinicId: string, id: string): Promise<Therapist | null> {
  const all = await repos.therapists.list(clinicId, true);
  return all.find((t) => t.id === id) ?? null;
}

function supabaseOrThrow() {
  const supabase = getSupabase();
  if (!supabase) throw new Error('No Supabase connection');
  return supabase;
}

async function updateMember(clinicId: string, userId: string, patch: Record<string, unknown>): Promise<void> {
  const { error } = await supabaseOrThrow().from('clinic_members').update(patch).eq('clinic_id', clinicId).eq('user_id', userId);
  if (error) throw error;
}

/**
 * Clears a login from the clinic's therapist roster, on the server. Not from the local roster: right after an invite this
 * device has not read the row the invite created, and a link left behind blocks the next invite from finding it.
 */
export async function unlinkRosterLogin(clinicId: string, userId: string): Promise<void> {
  const { error } = await supabaseOrThrow().from('therapists').update({ user_id: null }).eq('clinic_id', clinicId).eq('user_id', userId);
  if (error) throw error;
}

/** The login the server holds for a roster row (null = none), or undefined when it could not be read. */
async function rosterLoginOnServer(clinicId: string, therapistId: string): Promise<string | null | undefined> {
  const { data, error } = await supabaseOrThrow().from('therapists').select('user_id').eq('clinic_id', clinicId).eq('id', therapistId).maybeSingle();
  return error ? undefined : ((data as { user_id: string | null } | null)?.user_id ?? null);
}

// ─── Profile ────────────────────────────────────────────────────────────────

export interface ProfileDraft {
  name: string;
  registrationNo: string;
  qualification: string;
  designation: string;
  phone: string;
  joinedDate: string;
}

/** Name, registration, qualification, designation, phone and joined date. */
export async function saveProfile(ctx: PersonSaveContext, person: TeamPerson, draft: ProfileDraft): Promise<string | null> {
  const clinicId = ctx.clinic.id;
  const name = draft.name.trim();
  if (person.member) await updateMember(clinicId, person.member.userId, { display_name: name || null });
  if (person.therapist) {
    const fresh = await freshTherapist(clinicId, person.therapist.id);
    if (!fresh) return null;
    const frontDesk = currentRole(person) === 'front_desk';
    await repos.therapists.put({
      ...fresh,
      name: name || fresh.name,
      registrationNo: frontDesk ? null : draft.registrationNo.trim() || null,
      qualification: frontDesk ? null : draft.qualification.trim() || null,
      designation: frontDesk ? null : draft.designation.trim() || null,
      phone: draft.phone.trim() || null,
      ...(draft.joinedDate.trim() !== (fresh.joinedDate ?? '') ? { joinedDate: draft.joinedDate.trim() || null } : {}),
      updatedAt: new Date().toISOString(),
    });
  }
  return null;
}

// ─── Access ─────────────────────────────────────────────────────────────────

export interface AccessDraft {
  /** The role picked in the card, or null when the admin did not change it. */
  rolePicked: Role | null;
  /** An email to invite an unlinked therapist to a login of their own ('' = none). */
  inviteEmail: string;
  departments: Department[];
  /** The Treats patients box (used for admins and managers only; see `treatsAfterSave`). */
  treats: boolean;
}

/** Role, login (invite), departments and whether the person treats patients. */
export async function saveAccess(ctx: PersonSaveContext, person: TeamPerson, draft: AccessDraft): Promise<string | null> {
  const clinicId = ctx.clinic.id;
  const { member, therapist } = person;
  const role = currentRole(person);
  const roleDraft = draft.rolePicked ?? role;
  if (ctx.isLastAdmin && roleDraft !== 'admin') return LAST_ADMIN_MESSAGE;

  const clinicDepts = clinicDepartments(ctx.clinic);
  const showDepartments = clinicDepts.length > 1;
  const resolvedDept = draft.departments.length === 0 || draft.departments.length === clinicDepts.length ? null : draft.departments;
  // The plan can fill up while the card is open: a box that now shows locked must not still send what was typed.
  const inviteEmail = ctx.loginsLocked ? '' : draft.inviteEmail.trim();
  const treats = treatsAfterSave(roleDraft, person, draft.treats);
  const fresh = therapist ? await freshTherapist(clinicId, therapist.id) : null;

  // Every refusal comes before any write, so a refused save changes nothing.
  // One roster row per person: a login on the support-staff roster does not also join the therapist roster.
  if (member && treats && (!fresh || fresh.active === false)) {
    let staff: Awaited<ReturnType<typeof clinicStaffService.list>> = [];
    try {
      staff = await clinicStaffService.list(clinicId);
    } catch {
      // No support roster to read (HR off on this plan, or no access): nothing to clash with.
    }
    if (onSupportRoster(staff, member.userId)) return ONE_ROSTER_MESSAGE;
  }
  // Someone who starts treating patients counts toward the plan's therapists. (An invite is checked by the server
  // function before it creates the login.)
  if (member && treats && (!fresh || fresh.active === false) && ctx.therapistLimit !== null) {
    const all = await repos.therapists.list(clinicId, true);
    if (therapistAddBlocked(all, ctx.therapistLimit, fresh?.id)) return therapistLimitMessage(ctx.therapistLimit);
  }

  // undefined = no invite sent, so the roster row keeps the login it has.
  let invitedLogin: string | null | undefined;
  if (isUnlinked(person, ctx.membersLoaded) && inviteEmail) {
    // A login that was revoked but still sits on the row would stop the invite linking to it.
    if (fresh?.userId) await unlinkRosterLogin(clinicId, fresh.userId);
    const { data, error } = await supabaseOrThrow().functions.invoke('invite-therapist', {
      body: {
        action: 'invite',
        clinicId,
        email: inviteEmail,
        name: (fresh?.name ?? therapist?.name ?? '').trim(),
        role: roleDraft,
        redirectOrigin: window.location.origin,
      },
    });
    if (error) throw new Error(await edgeFunctionErrorMessage(error));
    const payload = data as { error?: string; warning?: string } | null;
    if (payload?.error) throw new Error(payload.error);
    // The invite is out, but something after it was not done (the roster row): say so, or nobody finishes it.
    if (payload?.warning) notify.info(payload.warning);
    // The invite linked the new login to this row on the server. Saving the local copy without it would unlink them.
    if (fresh) {
      invitedLogin = await rosterLoginOnServer(clinicId, fresh.id);
      if (invitedLogin === undefined) return null; // The invite is out; leave the row to the next sync.
    }
  } else if (member) {
    // Only touch role when the admin actually changed it; a stale draft must never silently demote or promote.
    const patch: Record<string, unknown> = {
      ...(showDepartments ? { departments: resolvedDept } : {}),
      ...(draft.rolePicked !== null && draft.rolePicked !== role ? { role: draft.rolePicked } : {}),
    };
    if (Object.keys(patch).length > 0) await updateMember(clinicId, member.userId, patch);
  }

  const frontDesk = roleDraft === 'front_desk';
  if (fresh) {
    await repos.therapists.put({
      ...fresh,
      ...(invitedLogin !== undefined ? { userId: invitedLogin } : {}),
      active: treats,
      publicBookable: treats ? fresh.publicBookable : false,
      ...(frontDesk ? { registrationNo: null, qualification: null, designation: null } : {}),
      ...(showDepartments ? { careLocations: resolvedDept } : {}),
      updatedAt: new Date().toISOString(),
    });
  } else if (treats && member) {
    const existing = await repos.therapists.list(clinicId, true);
    const others = existing.filter((t) => t.active !== false);
    await repos.therapists.put({
      id: crypto.randomUUID(),
      clinicId,
      name: member.displayName || member.email || 'Therapist',
      active: true,
      userId: member.userId,
      publicBookable: true,
      color: nextUnusedColor(others.map((t) => therapistColor(t.id, t.color))),
      registrationNo: null,
      qualification: null,
      designation: null,
      phone: null,
      ...(showDepartments ? { careLocations: resolvedDept } : {}),
      updatedAt: new Date().toISOString(),
    });
  }
  return null;
}

// ─── Calendar & booking ─────────────────────────────────────────────────────

export interface CalendarChange {
  /** A hex colour, or '' for the automatic one. */
  color?: string;
  publicBookable?: boolean;
}

/** Schedule colour and online booking: saved as soon as they change. */
export async function saveCalendar(ctx: Pick<PersonSaveContext, 'clinic'>, therapistId: string, change: CalendarChange): Promise<string | null> {
  const fresh = await freshTherapist(ctx.clinic.id, therapistId);
  if (!fresh) return null;
  // Someone who does not treat patients cannot be offered for online booking.
  if (change.publicBookable && fresh.active === false) return 'Turn on Treats patients first: only someone who treats patients can be booked online.';
  await repos.therapists.put({
    ...fresh,
    ...(change.color !== undefined ? { color: change.color.trim() || null } : {}),
    ...(change.publicBookable !== undefined ? { publicBookable: change.publicBookable } : {}),
    updatedAt: new Date().toISOString(),
  });
  return null;
}

/**
 * Marks a front desk login as the clinic's shared desk (an account, not a person) or back. Admins only; the server
 * refuses a login that belongs to a person on the team (linked to a staff record or an active therapist row) and
 * returns that refusal as text. Network errors throw.
 */
export async function saveSharedDesk(clinicId: string, userId: string, on: boolean): Promise<string | null> {
  const supabase = getSupabase();
  if (!supabase) throw new Error('No Supabase connection');
  const { error } = await supabase.rpc('set_member_shared_desk', { p_clinic: clinicId, p_user: userId, p_on: on });
  if (!error) return null;
  if (/belongs to a person|Only a front desk|not in this clinic|Not authorized/.test(error.message)) return error.message;
  throw new Error(error.message);
}
